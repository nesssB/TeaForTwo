import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/db/store.js';
import { comparePatches, findLatestPatch, type Patch, readMeta, reuseForAMinute } from '../src/tft/patch.js';
import { htmlToMarkdown, parseDate, parseUpdates, type PatchUpdate } from '../src/tft/patchUpdates.js';
import { PatchWatcher } from '../src/tft/patchWatcher.js';
import { translator } from '../src/i18n/index.js';
import type { Tiers } from '../src/tft/tiers.js';
import { tiersEmbed, updateEmbed } from '../src/ui.js';

const update = (id: string): PatchUpdate => ({ id, date: null, order: 0, text: id, translated: true });
const patch = (version: string, ...updates: string[]): Patch => ({
  version,
  url: 'https://teamfighttactics.leagueoflegends.com/es-es/x',
  description: null,
  image: null,
  updates: updates.map(update),
});

describe('lectura de la web', () => {
  it('ordena los parches por número, no como texto', () => {
    expect(comparePatches('19.10', '19.9')).toBeGreaterThan(0);
    expect(comparePatches('20.1', '19.10')).toBeGreaterThan(0);
    expect(comparePatches('19.2', '19.2')).toBe(0);
  });

  it('encuentra el más reciente aunque no salga el primero', () => {
    const html = '<a href="/x/teamfight-tactics-patch-19-1"></a><a href="/x/teamfight-tactics-patch-19-10-notes"></a><a href="/x/teamfight-tactics-patch-19-2"></a>';
    expect(findLatestPatch(html, 'es-es')).toEqual({
      version: '19.10',
      url: 'https://teamfighttactics.leagueoflegends.com/es-es/news/game-updates/teamfight-tactics-patch-19-10-notes',
    });
    expect(findLatestPatch('<p>nada</p>', 'es-es')).toBeNull();
  });

  it('lee los metadatos en cualquier orden y con entidades', () => {
    expect(readMeta('<meta content="K&#x27;Sante &amp; Jax" property="og:description"/>', 'og:description')).toBe("K'Sante & Jax");
    expect(readMeta('<meta name="otro" content="x">', 'og:description')).toBeNull();
  });
});

describe('actualizaciones intermedias', () => {
  const page = (...changes: [string, string][]) => {
    const characters = [{ changes: changes.map(([title, body]) => ({ title, description: { body } })) }];
    const blades = [{ type: 'riotbar' }, { fragmentId: 'MID-PATCH UPDATES', characters }];
    return `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { page: { blades } } } })}</script>`;
  };

  it('lee la fecha igual en español que en inglés', () => {
    expect(parseDate('DECEMBER 18TH')).toEqual({ month: 12, day: 18 });
    expect(parseDate('18 DE DICIEMBRE')).toEqual({ month: 12, day: 18 });
    expect(parseDate('AUGUST 31ST AND SEPTEMBER 1ST')).toEqual({ month: 8, day: 31 });
    expect(parseDate('2-COST UNITS')).toBeNull();
    expect(parseDate('BUG FIXES')).toBeNull();
  });

  it('las ordena de antigua a reciente y junta los apartados sin fecha', () => {
    const updates = parseUpdates(page(['DECEMBER 8TH', '<p>B</p>'], ['BUG FIXES', '<p>C</p>'], ['DECEMBER 2ND', '<p>A</p>']));
    expect(updates.map(({ id, text }) => [id, text])).toEqual([
      ['12-02', 'A'],
      ['12-08', 'B\n\n**BUG FIXES**\nC'],
    ]);
  });

  it('acepta una sección sin fechas y las páginas sin sección', () => {
    expect(parseUpdates(page(['BUG FIXES', '<p>C</p>']))).toMatchObject([{ id: 'sin-fecha', date: null }]);
    expect(parseUpdates('<p>nada</p>')).toEqual([]);
  });

  it('convierte el HTML en listas de Discord', () => {
    expect(htmlToMarkdown('<p><meta>Hola&nbsp;</p><h2>X</h2><ul><li>Garen<ul><li>6s &amp; 4s</li></ul></li><li>Yone</li></ul>')).toBe(
      'Hola\n\n**X**\n\n- Garen\n  - 6s & 4s\n- Yone',
    );
  });

  it('escribe la fecha en español, avisa si falta la traducción y respeta el límite de Discord', () => {
    const long: PatchUpdate = { ...update('12-18'), date: { month: 12, day: 18 }, text: '- cambio\n'.repeat(1000), translated: false };
    const embed = updateEmbed(translator('es'), 'es', patch('19.2'), long).toJSON();
    expect(embed.title).toBe('Actualización del 18 de diciembre');
    expect(embed.description).toContain('todavía no la ha publicado en español');
    expect(embed.url).toContain('/en-us/');
    expect(embed.description!.length).toBeLessThan(4096);
  });
});

describe('PatchWatcher', () => {
  let store: Store;
  const announce = vi.fn();
  const announceUpdate = vi.fn();
  const announceTiers = vi.fn();
  const list = vi.fn();
  const watcher = (version: string, ...updates: string[]) =>
    new PatchWatcher(store, async () => patch(version, ...updates), { patch: announce, update: announceUpdate, tiers: announceTiers }, { list });
  const listWith = (tiers: Tiers) => ({ patch: '19.2b', names: [], comps: Object.entries(tiers).map(([name, tier]) => ({ name, tier })) });
  const configure = (lastPatch: string | null) => {
    store.setPatchChannel('g', 'c');
    if (lastPatch) store.setLastPatch('g', lastPatch, 'm1');
  };

  beforeEach(() => {
    store = new Store(':memory:');
    announce.mockReset().mockResolvedValue('m2');
    announceUpdate.mockReset().mockResolvedValue(true);
    announceTiers.mockReset().mockResolvedValue(true);
    list.mockReset().mockResolvedValue(listWith({ Una: 'S' }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('anuncia un parche nuevo una sola vez', async () => {
    configure('19.2');
    await watcher('19.2').check();
    expect(announce).not.toHaveBeenCalled();
    await watcher('19.3').check();
    await watcher('19.3').check();
    expect(announce).toHaveBeenCalledOnce();
    expect(announce).toHaveBeenCalledWith('c', 'es', patch('19.3'), true);
  });

  it('no anuncia nada si la web retrocede a un parche anterior', async () => {
    configure('19.2');
    await watcher('19.1').check();
    expect(announce).not.toHaveBeenCalled();
    expect(store.guild('g').lastPatch).toBe('19.2');
  });

  it('reintenta si no se pudo escribir en el canal', async () => {
    configure('19.2');
    announce.mockRejectedValueOnce(new Error('sin permiso'));
    await watcher('19.3').check();
    await watcher('19.3').check();
    expect(announce).toHaveBeenCalledTimes(2);
    expect(store.guild('g').lastPatch).toBe('19.3');
  });

  it('toma el parche actual como punto de partida si no lo conocía', async () => {
    configure(null);
    await watcher('19.2').check();
    expect(announce).not.toHaveBeenCalled();
    expect(store.guild('g').lastPatch).toBe('19.2');
  });

  it('anuncia cada actualización una vez, en orden y en el mensaje de su parche', async () => {
    configure('19.2');
    await watcher('19.2', 'a').check();
    await watcher('19.2', 'a', 'b').check();
    expect(announce).not.toHaveBeenCalled();
    expect(announceUpdate.mock.calls.map((call) => [call[1], call[4].id])).toEqual([['m1', 'a'], ['m1', 'b']]);
  });

  it('cuelga las actualizaciones de un parche nuevo de su propio mensaje', async () => {
    configure('19.2');
    await watcher('19.3', 'a').check();
    expect(announceUpdate).toHaveBeenCalledOnce();
    expect(announceUpdate.mock.calls[0]![1]).toBe('m2');
  });

  it('publica otra vez el parche si han borrado su mensaje', async () => {
    configure('19.2');
    announceUpdate.mockResolvedValueOnce(false);
    await watcher('19.2', 'a').check();
    expect(announce).toHaveBeenCalledWith('c', 'es', patch('19.2', 'a'), false);
    expect(announceUpdate.mock.calls.map((call) => call[1])).toEqual(['m1', 'm2']);
    expect(store.guild('g').patchMessageId).toBe('m2');
  });

  it('si falta un permiso reintenta el hilo sin repetir el parche', async () => {
    configure('19.2');
    announceUpdate.mockRejectedValueOnce(new Error('sin permiso'));
    await watcher('19.2', 'a').check();
    await watcher('19.2', 'a').check();
    expect(announce).not.toHaveBeenCalled();
    expect(announceUpdate).toHaveBeenCalledTimes(2);
  });

  it('no anuncia dos veces lo mismo con dos comprobaciones a la vez', async () => {
    configure('19.2');
    const same = watcher('19.2', 'a');
    await Promise.all([same.check(), same.check()]);
    expect(announceUpdate).toHaveBeenCalledOnce();
  });

  it('avisa una vez de los cambios de S y A, tomando la primera lista como punto de partida', async () => {
    configure('19.2');
    list.mockResolvedValue(listWith({ Sube: 'A', Baja: 'S', Sale: 'A', Igual: 'S' }));
    await watcher('19.2').check();
    expect(announceTiers).not.toHaveBeenCalled();
    list.mockResolvedValue(listWith({ Sube: 'S', Baja: 'A', Igual: 'S', Nueva: 'S', Otra: 'A' }));
    await watcher('19.2').check();
    await watcher('19.2').check();
    const changes = { upToS: ['Sube'], downToA: ['Baja'], newInS: ['Nueva'], newInA: ['Otra'], out: ['Sale'] };
    expect(announceTiers).toHaveBeenCalledExactlyOnceWith('c', 'm1', 'es', patch('19.2'), changes, '19.2b');
  });

  it('si no puede avisar de los cambios de tier, lo reintenta; si falla la lista, los parches siguen', async () => {
    configure('19.2');
    await watcher('19.2').check();
    list.mockResolvedValue(listWith({ Una: 'A' }));
    announceTiers.mockRejectedValueOnce(new Error('sin permiso')).mockResolvedValueOnce(false);
    await watcher('19.2').check();
    await watcher('19.2').check();
    // La segunda vez habían borrado el mensaje del parche.
    expect(announceTiers.mock.calls.map((call) => call[1])).toEqual(['m1', 'm1', 'm2']);
    expect(store.announcedTiers('g')).toEqual({ Una: 'A' });
    list.mockRejectedValue(new Error('caída'));
    await watcher('19.3').check();
    expect(store.guild('g').lastPatch).toBe('19.3');
    // Otro canal empieza de cero.
    store.setPatchChannel('g', 'otro');
    expect(store.announcedTiers('g')).toBeNull();
  });
});

it('la tarjeta de los cambios de tier cabe aunque cambie la lista entera', () => {
  const names = (prefix: string) => Array.from({ length: 60 }, (_, i) => `${prefix} Swiftstrikers Choreographers ${i}`);
  const { description, title } = tiersEmbed(translator('es'), { newInS: ['K/DA'], newInA: names('A'), out: names('B') }, '19.3').data;
  expect(title).toBe('Cambios en las composiciones S y A');
  expect(description).toMatch(/^\*\*Entran en S\*\*\n- K\/DA\n\n\*\*Entran en A\*\*/);
  expect(description).toContain('Parche 19.3, según [TFTactics]');
  expect(description!.length).toBeLessThanOrEqual(4096);
});

it('actualiza una base de datos creada antes de los hilos', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'teafortwo-')), 'vieja.db');
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE guilds (guild_id TEXT PRIMARY KEY, locale TEXT NOT NULL DEFAULT 'es', prefix TEXT NOT NULL DEFAULT '.', patch_channel_id TEXT, last_patch TEXT);
    INSERT INTO guilds (guild_id, patch_channel_id, last_patch) VALUES ('g', 'c', '19.2')`);
  old.close();
  const store = new Store(path);
  expect(store.guild('g')).toMatchObject({ patchChannelId: 'c', lastPatch: '19.2', patchMessageId: null });
  store.close();
});

it('repetir la consulta del parche no vuelve a leer la web hasta pasado un minuto', async () => {
  let time = 0;
  const fetch = vi.fn(async (locale: string) => locale);
  const reused = reuseForAMinute(fetch, () => time);
  expect(await Promise.all([reused('es'), reused('es'), reused('en')])).toEqual(['es', 'es', 'en']);
  time = 59_000;
  await reused('es');
  expect(fetch).toHaveBeenCalledTimes(2);
  time = 60_000;
  await reused('es');
  expect(fetch).toHaveBeenCalledTimes(3);
});
