import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/db/store.js';
import { type CompList, CompSource } from '../src/tft/comps.js';
import { teamCode } from '../src/tft/planner.js';
import { parseComps } from '../src/tft/tftactics.js';

const HOUR = 60 * 60_000;

describe('código del creador de equipos', () => {
  it('coincide con un código publicado para los mismos campeones', () => {
    const champions = ['Annie', 'Ashe', 'Ziggs', 'Lulu', 'Syndra', 'Zac', 'Taric', 'Yorick'];
    const slots = (code: string) => code.slice(2, 32).match(/.{3}/g)!.sort();
    const code = teamCode(champions, 19)!;
    expect(code).toMatch(/^02[0-9a-f]{30}TFTSet19$/);
    expect(slots(code)).toEqual(slots('023f03f241642e43043f442444000000TFTSet19'));
  });

  it('distingue las dos Akali y no depende de los signos', () => {
    expect(teamCode(['Akali K/DA'], 19)).toContain('023ec');
    expect(teamCode(['Akali True Damage'], 19)).toContain('023ea');
    expect(teamCode(["Kai'Sa", 'Dr. Mundo'], 19)).toBe(teamCode(['Kaisa', 'Dr Mundo'], 19));
  });

  it('no inventa códigos', () => {
    expect(teamCode(['Annie', 'Nadie'], 19)).toBeNull();
    expect(teamCode(['constructor'], 19)).toBeNull();
    expect(teamCode(['Annie'], 20)).toBeNull();
    expect(teamCode([], 19)).toBeNull();
  });
});

describe('lectura de TFTactics', () => {
  const comp = (rank: string, name: string, champions: string[], extra = '') =>
    `<div class="team-portrait"><div class="team-name"><div class="team-rank tone">${rank}</div><div class="team-name-elipsis">${name}<div class="team-name-extra"><div class="team-playstyle">Fast 8</div>${extra}</div></div></div>${champions.map((c) => `<div class="team-character-name">${c}</div>`).join('')}</div>`;
  const patch = '<div class="update-patch">Patch 19.2b</div>';

  it('lee las S y A y descarta las demás y las que dependen de un aumento', () => {
    const augment = '<div class="team-playstyle augment">Augment</div>';
    const html = patch + comp('S', 'R&amp;B', ['Annie', 'Kaisa']) + comp('A', 'Otra', ['Ashe']) + comp('B', 'Mala', ['Zac']) + comp('A', 'Con aumento', ['Vi'], augment);
    expect(parseComps(html)).toEqual({
      patch: '19.2b',
      comps: [
        { name: 'R&B', tier: 'S', style: 'Fast 8', champions: ['Annie', "Kai'Sa"] },
        { name: 'Otra', tier: 'A', style: 'Fast 8', champions: ['Ashe'] },
      ],
    });
  });

  it('falla si la página ya no es como se espera', () => {
    expect(() => parseComps(patch)).toThrow();
    expect(() => parseComps(comp('S', 'X', ['Annie']))).toThrow();
    expect(() => parseComps(patch + comp('S', 'X', []))).toThrow();
  });
});

describe('CompSource', () => {
  const list = (name: string, champion = 'Annie'): CompList => ({
    patch: '19.2b',
    comps: [{ name, tier: 'S', style: null, champions: [champion] }],
  });
  let time: number;
  let store: Store;
  const fetchComps = vi.fn();
  const source = () => new CompSource(store, fetchComps, () => time);

  beforeEach(() => {
    time = 1_000 * HOUR;
    store = new Store(':memory:');
    fetchComps.mockReset().mockResolvedValue(list('primera'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('lee la web una vez al día, también tras reiniciar o con dos peticiones a la vez', async () => {
    const comps = source();
    await Promise.all([comps.pick(), comps.pick()]);
    time += 23 * HOUR;
    await source().pick();
    expect(fetchComps).toHaveBeenCalledOnce();
    time += 2 * HOUR;
    fetchComps.mockResolvedValue(list('segunda'));
    expect((await comps.pick())?.name).toBe('segunda');
  });

  it('si la web falla usa la última lista y espera una hora para reintentar', async () => {
    const comps = source();
    await comps.pick();
    time += 25 * HOUR;
    fetchComps.mockRejectedValue(new Error('caída'));
    expect((await comps.pick())?.name).toBe('primera');
    await comps.pick();
    expect(fetchComps).toHaveBeenCalledTimes(2);
    time += HOUR;
    await comps.pick();
    expect(fetchComps).toHaveBeenCalledTimes(3);
  });

  it('filtra por tier y prefiere las que tienen código', async () => {
    const comps: CompList['comps'] = [
      { name: 'sin', tier: 'A', style: null, champions: ['Nadie'] },
      { name: 'con', tier: 'A', style: null, champions: ['Annie'] },
    ];
    fetchComps.mockResolvedValue({ patch: '19.2', comps });
    expect((await source().pick('A', () => 0))?.name).toBe('con');
    expect(await source().pick('S')).toBeNull();
  });
});
