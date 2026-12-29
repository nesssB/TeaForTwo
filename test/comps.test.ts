import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/db/store.js';
import { type CompList, CompSource } from '../src/tft/comps.js';
import { matchNames } from '../src/tft/names.js';
import { teamCode } from '../src/tft/planner.js';
import { pairNames, translateName } from '../src/tft/riotNames.js';
import { parseComps, parseTraits, type Trait } from '../src/tft/tftactics.js';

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

it('traduce por el id de Riot y deja en inglés lo que falte', () => {
  const english = { DA_A: { name: "Nashor's Tooth" }, DA_B: { name: 'Nuevo' } };
  const spanish = { DA_A: { name: 'Diente de Nashor' } };
  const es = { items: pairNames(english, spanish), traits: {} };
  expect(translateName({ es }, 'es', 'items', "Nashor's Tooth")).toBe('Diente de Nashor');
  expect(translateName({ es }, 'es', 'items', 'Nuevo')).toBe('Nuevo');
  expect(translateName(undefined, 'es', 'items', 'Rock')).toBe('Rock');
});

it('busca campeones sin exigir signos ni el nombre entero', () => {
  const champions = ["Kai'Sa", 'Vi', 'Viego', 'Akali K/DA', 'Akali True Damage', 'Baron Nashor', 'Dr. Mundo'];
  expect(matchNames('kaisa', champions)).toEqual(["Kai'Sa"]);
  expect(matchNames('vi', champions)).toEqual(['Vi']);
  expect(matchNames('akali', champions)).toEqual(['Akali K/DA', 'Akali True Damage']);
  expect(matchNames('barón', champions)).toEqual(['Baron Nashor']);
  expect(matchNames('mundo', champions)).toEqual(['Dr. Mundo']);
  expect(matchNames('nashor', [...champions, "Nashor's Tooth"])).toEqual(['Baron Nashor', "Nashor's Tooth"]);
  expect(matchNames('ash', ['Ashe', "Nashor's Tooth"])).toEqual(['Ashe']);
  expect(matchNames('8-bit', ['8-Bit'])).toEqual(['8-Bit']);
  expect(matchNames('?', champions)).toEqual([]);
});

describe('lectura de TFTactics', () => {
  const comp = (rank: string, name: string, champions: string[], extra = '') =>
    `<div class="team-portrait"><div class="team-name"><div class="team-rank tone">${rank}</div><div class="team-name-elipsis">${name}<div class="team-name-extra"><div class="team-playstyle">Fast 8</div>${extra}</div></div></div>${champions.map((c) => `<div class="team-character-name">${c}</div>`).join('')}</div>`;
  const patch = '<div class="update-patch">Patch 19.2b</div>';

  const traits: Trait[] = [
    { name: 'K/DA', needed: 2, champions: ['Annie', "Kai'Sa", 'Ahri'] },
    { name: 'Pentakill', needed: 3, champions: ['Annie', "Kai'Sa", 'Kayle'] },
  ];

  it('lee los objetos de quien los lleva', () => {
    const item = (name: string) => `<div class="character-wrapper" name="${name}" type="Combined"><img alt="${name}"></div>`;
    const html = patch + comp('S', 'Una', ['Annie']).replace('<div class="team-character-name">', `${item('Sterak&#x27;s Gage')}${item('Red Buff')}$&`);
    const [read] = parseComps(html.replace('Annie</div>', 'Annie</div><div class="team-character-name">Kaisa</div>'), traits).comps;
    expect(read).toMatchObject({ champions: ['Annie', "Kai'Sa"], builds: [{ champion: 'Annie', items: ["Sterak's Gage", 'Red Buff'] }] });
  });

  it('lee los rasgos con el mínimo para activarlos', () => {
    const wrapper = (name: string) => `<div class="character-wrapper"><img alt="${name}" class="character-icon"></div>`;
    const row = `<div class="rt-tr-group" role="rowgroup">${wrapper('KDA')}<div class="table-bonus-count">3</div><div class="table-bonus-count">5</div>${wrapper('Ahri')}${wrapper('Kaisa')}</div>`;
    const mobile = `<div class="rt-tr-group" role="rowgroup">${wrapper('KDA')}<div class="table-bonus-count">3</div></div>`;
    expect(parseTraits(row + mobile)).toEqual([{ name: 'K/DA', needed: 3, champions: ['Ahri', "Kai'Sa"] }]);
    expect(() => parseTraits('<p>otra cosa</p>')).toThrow();
    expect(() => parseTraits(mobile)).toThrow();
  });

  it('lee las S y A y descarta las demás y las que dependen de un aumento', () => {
    const augment = '<div class="team-playstyle augment">Augment</div>';
    const html = patch + comp('S', 'R&amp;B', ['Annie', 'Kaisa']) + comp('A', 'Otra', ['Ashe']) + comp('B', 'Mala', ['Zac']) + comp('A', 'Con aumento', ['Vi'], augment);
    expect(parseComps(html, traits)).toEqual({
      patch: '19.2b',
      comps: [
        { name: 'R&B', tier: 'S', style: 'Fast 8', champions: ['Annie', "Kai'Sa"], traits: ['K/DA'], builds: [] },
        { name: 'Otra', tier: 'A', style: 'Fast 8', champions: ['Ashe'], traits: [], builds: [] },
      ],
      names: ['K/DA', 'Annie', "Kai'Sa", 'Ahri', 'Pentakill', 'Kayle'],
    });
  });

  it('falla si la página ya no es como se espera', () => {
    expect(() => parseComps(patch, traits)).toThrow();
    expect(() => parseComps(comp('S', 'X', ['Annie']), traits)).toThrow();
    expect(() => parseComps(patch + comp('S', 'X', []), traits)).toThrow();
  });
});

describe('CompSource', () => {
  const list = (name: string, champion = 'Annie'): CompList => ({
    patch: '19.2b',
    comps: [{ name, tier: 'S', style: null, champions: [champion], traits: [], builds: [] }],
    names: ['Annie', "Kai'Sa"],
    translations: {},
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

  it('renueva ya una lista guardada por una versión anterior, pero la usa si la web falla', async () => {
    store.saveCompList('tftactics', list('antigua'), time);
    fetchComps.mockRejectedValueOnce(new Error('caída'));
    const comps = source();
    expect((await comps.pick())?.name).toBe('antigua');
    time += HOUR;
    expect((await comps.pick())?.name).toBe('primera');
  });

  it('busca los rasgos por su nombre en español o en inglés', async () => {
    const [first] = list('una').comps;
    const translations = { es: { items: {}, traits: { bodyguard: 'Guardaespaldas' } } };
    fetchComps.mockResolvedValue({ patch: '19.2', comps: [{ ...first!, traits: ['Bodyguard'] }], names: ['Annie', 'Bodyguard'], translations });
    const comps = source();
    for (const search of ['guardaesp', 'Bodyguard', 'annie']) expect((await comps.pick({ search }))?.name).toBe('una');
    expect(await comps.knows('Guardaespaldas')).toBe(true);
  });

  it('busca por objeto y no lo confunde con un rasgo del mismo nombre', async () => {
    const translations = { es: { items: { ionicspark: 'Chispa iónica', bluebuff: 'Mejora azul' }, traits: { ionicspark: 'Ionic Spark' } } };
    const base = { tier: 'A' as const, style: null, traits: [] };
    const comps = [
      { ...base, name: 'con objeto', champions: ['Annie'], builds: [{ champion: 'Annie', items: ['Ionic Spark'] }] },
      { ...base, name: 'con rasgo', champions: ["Kai'Sa"], traits: ['Rock'], builds: [] },
    ];
    fetchComps.mockResolvedValue({ patch: '19.2', comps, names: ['Annie', "Kai'Sa", 'Rock'], translations });
    const found = source();
    for (const item of ['chispa', 'iónica', 'ionic spark']) expect((await found.pick({ item }))?.name).toBe('con objeto');
    expect((await found.pick({ item: 'chispa', search: 'annie' }))?.name).toBe('con objeto');
    expect(await found.pick({ item: 'chispa', search: 'rock' })).toBeNull();
    expect(await found.pick({ search: 'chispa' })).toBeNull();
    // Existe, pero ninguna composición lo lleva.
    expect(await found.pick({ item: 'mejora azul' })).toBeNull();
    expect(await found.knowsItem('mejora azul')).toBe(true);
    expect(await found.knowsItem('mejora verde')).toBe(false);
  });

  it('si fallan las traducciones conserva las anteriores, o reintenta en una hora si no había', async () => {
    const { translations, ...untranslated } = list('sin traducir');
    fetchComps.mockResolvedValue(untranslated);
    const comps = source();
    await comps.pick();
    await comps.pick();
    expect(fetchComps).toHaveBeenCalledTimes(1);
    time += HOUR;
    const es = { items: {}, traits: { rock: 'Rock' } };
    fetchComps.mockResolvedValue({ ...list('traducida'), translations: { es } });
    expect((await comps.pick())?.translations).toEqual({ es });
    time += 25 * HOUR;
    fetchComps.mockResolvedValue({ ...untranslated });
    expect(await comps.pick()).toMatchObject({ name: 'sin traducir', translations: { es } });
  });

  it('pickDeal busca el reparto que menos campeones repite y, si puede, con composiciones nuevas', async () => {
    const comp = (name: string, ...champions: string[]) => ({ name, tier: 'A' as const, style: null, champions, traits: [] });
    fetchComps.mockResolvedValue({ patch: '19.2', names: [], comps: [comp('a', 'Annie', 'Ashe'), comp('b', 'Ashe', 'Jax'), comp('c', 'Jax', 'Vi'), comp('d', 'Annie', 'Ashe')] });
    const comps = source();
    const deal = async (people: number, seen: string[] = []) => {
      const { picked, shared } = await comps.pickDeal(people, { seen });
      return { names: picked.map(({ name }) => name).sort().join(''), shared: shared.sort() };
    };
    for (let i = 0; i < 10; i++) {
      expect(['ac', 'cd']).toContain((await deal(2)).names);
      expect(await deal(2, ['a', 'c'])).toEqual({ names: 'cd', shared: [] });
    }
    expect(await deal(4)).toEqual({ names: 'abcd', shared: ['Annie', 'Ashe', 'Jax'] });
    expect((await comps.pickDeal(9)).picked).toHaveLength(4);
  });

  it('filtra por rasgo activo y distingue lo que no existe', async () => {
    const [first] = list('una').comps;
    fetchComps.mockResolvedValue({ patch: '19.2', comps: [{ ...first!, traits: ['Pentakill'] }], names: ['Annie', 'Pentakill', 'Rock'] });
    const comps = source();
    expect((await comps.pick({ search: 'penta' }))?.name).toBe('una');
    expect(await comps.pick({ search: 'rock' })).toBeNull();
    expect(await comps.knows('rock')).toBe(true);
    expect(await comps.knows('polka')).toBe(false);
  });

  describe('parejas', () => {
    const comp = (name: string, tier: 'S' | 'A', ...champions: string[]) => ({ name, tier, style: 'Fast 8', champions, traits: [] });
    const slow = (name: string, tier: 'S' | 'A', ...champions: string[]) => ({ ...comp(name, tier, ...champions), style: 'Slow Roll (6)' });
    const names = ['Annie', 'Ashe', 'Zac', 'Vi', 'Lulu'];
    const pairs = async (comps: CompList['comps'], filter = {}) => {
      store = new Store(':memory:');
      fetchComps.mockResolvedValue({ patch: '19.2', comps, names });
      const found = new Set<string>();
      for (let i = 0; i < 20; i++) {
        const pair = await source().pickPair(filter, () => i / 20);
        if (pair) found.add([pair.first.name, pair.second.name].sort().join('+') + pair.shared.join());
      }
      return [...found].sort();
    };

    it('nunca comparten campeones si se puede evitar', async () => {
      const comps = [comp('a', 'S', 'Annie', 'Ashe'), slow('b', 'A', 'Ashe', 'Zac'), slow('c', 'A', 'Vi'), comp('d', 'A', 'Annie', 'Lulu'), slow('e', 'S', 'Annie')];
      expect(await pairs(comps)).toEqual(['a+c', 'b+d', 'c+d']);
      expect(await pairs(comps, { search: 'zac' })).toEqual(['b+d']);
      expect(await pairs(comps, { tier: 'S' })).toEqual(['a+eAnnie']);
    });

    it('siempre son una Slow Roll y otra que no, aunque compartan algún campeón', async () => {
      const comps = [comp('a', 'S', 'Annie'), { ...comp('b', 'S', 'Annie', 'Vi'), style: 'Standard' }, slow('c', 'S', 'Annie', 'Vi', 'Zac'), { ...slow('d', 'A', 'Annie', 'Ashe'), style: 'Slow Roll (7)' }];
      expect(await pairs(comps)).toEqual(['a+cAnnie', 'a+dAnnie', 'b+dAnnie']);
      // El estilo vale para una de las dos.
      expect(await pairs(comps, { style: 'fast 8' })).toEqual(['a+cAnnie', 'a+dAnnie']);
      expect(await pairs(comps, { style: 'reroll7' })).toEqual(['a+dAnnie', 'b+dAnnie']);
      expect(await pairs(comps, { style: 'fast 8', search: 'zac' })).toEqual(['a+cAnnie']);
      expect(await pairs(comps.slice(0, 2))).toEqual([]);
      expect(await pairs(comps.map((one) => ({ ...one, style: null })))).toEqual([]);
    });

    it('da la que menos comparte si no hay otra, y nada si solo hay una', async () => {
      const comps = [comp('a', 'S', 'Annie', 'Ashe', 'Zac'), comp('b', 'S', 'Annie', 'Ashe', 'Vi'), slow('c', 'S', 'Zac', 'Vi', 'Lulu')];
      expect(await pairs(comps)).toEqual(['a+cZac', 'b+cVi']);
      expect(await pairs(comps.slice(0, 1))).toEqual([]);
    });
  });

  it('vuelve a leer una lista guardada antes de que hubiera filtros', async () => {
    store.saveCompList('tftactics', { patch: '19.2b', comps: [] } as unknown as CompList, time);
    expect((await source().pick())?.name).toBe('primera');
  });

  it('filtra por estilo, con o sin nivel', async () => {
    const styled = (name: string, style: string | null) => ({ ...list(name).comps[0]!, style });
    const comps = [styled('r6', 'Slow Roll (6)'), styled('r7', 'Slow Roll (7)'), styled('f8', 'Fast 8'), styled('nada', null)];
    fetchComps.mockResolvedValue({ patch: '19.2', comps, names: [] });
    const all = source();
    const last = async (style: string) => (await all.pick({ style }, () => 0.99))?.name;
    expect(await last('reroll 6')).toBe('r6');
    expect(await last('Slow Roll 6')).toBe('r6');
    expect(await last('reroll')).toBe('r7');
    expect(await last('fast 8')).toBe('f8');
    expect(await last('fast 9')).toBeUndefined();
    expect(await all.knowsStyle('fast 9')).toBe(false);
    expect(await all.styles()).toEqual(['Fast 8', 'Slow Roll (6)', 'Slow Roll (7)']);
  });

  it('filtra por campeón', async () => {
    fetchComps.mockResolvedValue({ ...list(''), comps: [...list('una', 'Annie').comps, ...list('otra', "Kai'Sa").comps] });
    expect((await source().pick({ search: 'kaisa' }, () => 0))?.name).toBe('otra');
    expect(await source().pick({ search: 'kaisa', tier: 'A' })).toBeNull();
    expect(await source().pick({ search: '???' })).toBeNull();
  });

  it('no repite las ya enseñadas mientras queden otras, y después no da las últimas', async () => {
    const comps = ['a', 'b', 'c', 'd'].map((name) => ({ ...list(name).comps[0]!, style: name < 'c' ? 'Fast 8' : 'Slow Roll (6)', champions: [name] }));
    fetchComps.mockResolvedValue({ ...list(''), comps });
    const names = async (count: number, seen: string[]) => (await source().pickSome(count, { seen }, () => 0)).picked.map(({ name }) => name);
    expect(await names(1, ['a', 'c', 'd'])).toEqual(['b']);
    expect(await names(2, ['a'])).toEqual(['b', 'c']);
    expect(await names(1, ['b', 'c', 'd', 'a'])).toEqual(['b']);
    expect(await names(4, ['a', 'b', 'c', 'd'])).toEqual(['a', 'b', 'c', 'd']);
    const pair = async (seen: string[], random = 0) => { const { first, second, total } = (await source().pickPair({ seen }, () => random))!; return `${first.name}${second.name}${total}`; };
    expect(await pair([])).toBe('ac4');
    expect(await pair(['a', 'c'])).toBe('bd4');
    expect(await pair(['b', 'd', 'a', 'c'])).toBe('bd4');
  });

  it('lee lo que se evita con o sin comas', async () => {
    const translations = { es: { items: {}, traits: { classical: 'Clásica' } } };
    fetchComps.mockResolvedValue({ ...list('una'), names: ['Jax', 'Miss Fortune', 'Gu Feng', 'Akali K/DA', 'Akali True Damage', 'Classical'], translations });
    const comps = source();
    const read = async (text: string) => { const { names, unknown } = await comps.readAvoid(text); return unknown ?? names; };
    expect(await read('jax miss fortune gufeng')).toEqual(['Jax', 'Miss Fortune', 'Gu Feng']);
    expect(await read('gu feng, clásica y JAX')).toEqual(['Gu Feng', 'Classical', 'Jax']);
    expect(await read('akali')).toEqual(['Akali K/DA', 'Akali True Damage']);
    expect(await read('jax patata')).toBe('patata');
    expect(await read('jax '.repeat(25))).toEqual(['Jax']);
    expect(await read(' , ')).toEqual([]);
  });

  it('filtra por tier y prefiere las que tienen código', async () => {
    const comps: CompList['comps'] = [
      { name: 'sin', tier: 'A', style: null, champions: ['Nadie'], traits: [] },
      { name: 'con', tier: 'A', style: null, champions: ['Annie'], traits: [] },
    ];
    fetchComps.mockResolvedValue({ patch: '19.2', comps, names: [] });
    expect((await source().pick({ tier: 'A' }, () => 0))?.name).toBe('con');
    expect(await source().pick({ tier: 'S' })).toBeNull();
  });
});
