import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { Store } from '../src/db/store.js';
import { type CompList, CompSource } from '../src/tft/comps.js';
import { parseMeta } from '../src/tft/metatft.js';

const english = {
  champions: {
    DA_19_Ahri: { name: 'Ahri' },
    DA_AkaliKDA19: { name: 'Akali' },
    DA_Akali_TrueDamage19: { name: 'Akali' },
    DA_Nunu19: { name: 'Nunu & Willump' },
    DA_Elise19: { name: 'Elise' },
  },
  traits: { DA_KDA19: { name: 'K/DA' }, DA_TrueDamage19: { name: 'True Damage' } },
  items: { DA_BlueBuff: { name: 'Blue Buff' }, DA_VoidStaff: { name: 'Void Staff' }, DA_KDA19_Emblem: { name: 'K/DA Emblem' } },
};

const cluster = (name: string, levelling: string, extra = {}) => ({
  units_string: 'DA_19_Ahri, DA_AkaliKDA19, DA_Nunu19',
  traits_string: 'DA_KDA19_2',
  name_string: name,
  levelling,
  builds: [{ unit: 'DA_19_Ahri', buildName: ['DA_BlueBuff', 'DA_VoidStaff', 'DA_VoidStaff'], count: 500 }],
  ...extra,
});

/** Todas las partidas en dos puestos, a partes iguales. */
const places = (first: number, second: number, games = 10_000) =>
  Array.from({ length: 9 }, (_, i) => (i === 8 ? games : (Number(i + 1 === first) + Number(i + 1 === second)) * (games / 2)));

const read = (clusters: Record<string, ReturnType<typeof cluster>>, results: Record<string, number[]>, clusterId = 432) =>
  parseMeta(
    { results: { data: { cluster_id: 432, cluster_details: clusters } } },
    {
      cluster_id: clusterId,
      resolved_patch: { patch: '19.2', b_patch_version: 'b' },
      results: [{ cluster: '', places: [99] }, { cluster: '-1', places: places(1, 1) }, ...Object.entries(results).map(([id, list]) => ({ cluster: id, places: list }))],
    },
    english,
  );

describe('MetaTFT', () => {
  it('junta cada composición con su puesto medio y las ordena de mejor a peor', () => {
    const list = read(
      { 1: cluster('DA_KDA19, DA_19_Ahri', 'Fast 8'), 2: cluster('DA_TrueDamage19, DA_Akali_TrueDamage19', 'lvl 6') },
      { 1: places(1, 8), 2: places(2, 5) },
    );
    expect(list.patch).toBe('19.2b');
    expect(list.names).toContain('Akali True Damage');
    expect(list.comps).toEqual([
      expect.objectContaining({ name: 'True Damage Akali True Damage', tier: 'S', style: 'Slow Roll (6)', average: 3.5 }),
      {
        name: 'K/DA Ahri', tier: 'A', style: 'Fast 8', average: 4.5,
        champions: ['Ahri', 'Akali K/DA', 'Nunu'],
        traits: ['K/DA'],
        builds: [{ champion: 'Ahri', items: ['Blue Buff', 'Void Staff', 'Void Staff'] }],
      },
    ]);
  });

  it('descarta las peores que la media, las de un aumento y las que tienen pocas partidas', () => {
    const good = cluster('DA_19_Ahri', 'Fast 8');
    const list = read(
      { 1: good, 2: good, 3: cluster('DA_Elise19_HeroAugment', 'lvl 5'), 4: good },
      { 1: places(3, 4), 2: places(4, 6), 3: places(1, 2), 4: places(1, 1, 200) },
    );
    expect(list.comps.map(({ average }) => average)).toEqual([3.5]);
  });

  it('no recomienda objetos sueltos, con pocas partidas o que no conoce', () => {
    const builds = [
      { unit: 'DA_19_Ahri', buildName: ['DA_BlueBuff'], count: 500 },
      { unit: 'DA_19_Ahri', buildName: ['DA_BlueBuff', 'DA_BlueBuff', 'DA_BlueBuff'], count: 20 },
      { unit: 'DA_19_Ahri', buildName: ['DA_BlueBuff', 'DA_BlueBuff', 'DA_Nuevo'], count: 500 },
    ];
    expect(read({ 1: cluster('DA_19_Ahri', 'Fast 8', { builds }) }, { 1: places(1, 2) }).comps[0]!.builds).toEqual([]);
  });

  it('si faltan partidas, pone los objetos más usados con ese campeón en otras composiciones', () => {
    const build = (count: number, ...buildName: string[]) => cluster('DA_19_Ahri', 'Fast 8', { builds: [{ unit: 'DA_19_Ahri', buildName, count }] });
    const list = read(
      {
        1: build(20, 'DA_BlueBuff', 'DA_BlueBuff', 'DA_BlueBuff'),
        2: build(300, 'DA_BlueBuff', 'DA_BlueBuff', 'DA_VoidStaff'),
        3: build(400, 'DA_BlueBuff', 'DA_VoidStaff', 'DA_VoidStaff'),
        4: build(900, 'DA_BlueBuff', 'DA_VoidStaff', 'DA_KDA19_Emblem'),
      },
      { 1: places(1, 1), 2: places(1, 2), 4: places(1, 3) },
    );
    expect(list.comps.map(({ builds }) => builds![0]!.items)).toEqual([
      ['Blue Buff', 'Void Staff', 'Void Staff'],
      ['Blue Buff', 'Blue Buff', 'Void Staff'],
      ['Blue Buff', 'Void Staff', 'K/DA Emblem'],
    ]);
  });

  it('avisa si los datos no encajan o han cambiado', () => {
    const good = cluster('DA_19_Ahri', 'Fast 8');
    expect(() => read({ 1: good }, { 1: places(1, 2) }, 433)).toThrow('cálculos distintos');
    expect(() => read({ 1: cluster('DA_19_Ahri', 'Fast 8', { units_string: 'DA_Nuevo19' }) }, { 1: places(1, 2) })).toThrow('DA_Nuevo19');
    expect(() => read({}, {})).toThrow('No se reconocen los datos');
  });

  it('guarda su lista aparte de la de TFTactics', async () => {
    const store = new Store(':memory:');
    const list = (name: string): CompList => ({ patch: '19.2', names: [name], comps: [{ name, tier: 'S', style: null, champions: ['Ahri'], traits: [] }] });
    const tactics = new CompSource(store, async () => list('táctica'));
    const meta = new CompSource(store, async () => list('meta'), Date.now, 'metatft');
    expect((await tactics.pick())!.name).toBe('táctica');
    expect((await meta.pick())!.name).toBe('meta');
    expect((await tactics.pick())!.name).toBe('táctica');
  });

  it('conserva la lista guardada por la 0.2.0', () => {
    const folder = mkdtempSync(join(tmpdir(), 'teafortwo-'));
    const path = join(folder, 'bot.db');
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE comp_list (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL, saved_at INTEGER NOT NULL);
      INSERT INTO comp_list VALUES (1, '{"patch":"19.2b"}', 7)`);
    old.close();
    new Store(path).close();
    const store = new Store(path);
    expect(store.compList('tftactics')).toEqual({ value: { patch: '19.2b' }, savedAt: 7 });
    expect(store.compList('metatft')).toBeNull();
    store.close();
    rmSync(folder, { recursive: true });
  });
});
