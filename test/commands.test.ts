import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ApplicationCommandOptionType, ChannelType, Collection, DiscordjsErrorCodes, embedLength, type Interaction } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Cooldown } from '../src/commands/cooldown.js';
import { commandData, commands, handleCommand } from '../src/commands/index.js';
import { completeListName } from '../src/commands/lists.js';
import { loadConfig } from '../src/config.js';
import { Store } from '../src/db/store.js';
import { translator } from '../src/i18n/index.js';
import type { Music } from '../src/music/music.js';
import { explainStartupError } from '../src/startupError.js';
import { CompSource } from '../src/tft/comps.js';
import type { Patch } from '../src/tft/patch.js';

// Sin esperar a que se paren los dados.
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }));

const patch: Patch = { version: '19.2', url: 'https://example.com/19-2', description: 'Notas', image: null, updates: [] };
let store: Store;
const fetchPatch = vi.fn();
const checkPatches = vi.fn();
const fetchComps = vi.fn();
const fetchMeta = vi.fn();
const guide = vi.fn();
const enqueue = vi.fn();
const skip = vi.fn();
const destroy = vi.fn();
const shuffle = vi.fn();
const moveCard = vi.fn();
const remove = vi.fn();
const repeat = vi.fn();
const addArtist = vi.fn();
const enqueueSongs = vi.fn();
const effect = vi.fn();
let artists: string[] | null;
const controls = { pause: vi.fn(), resume: vi.fn(), setVolume: vi.fn(), seek: vi.fn() };
let paused: boolean;
let waiting: { info: { title: string; duration: number } }[];
/** Canal de voz en el que ya está el bot; null si no hay música. */
let playingIn: string | null;
let lavalinkReady: boolean;
let seekable: boolean;
let songs: string[];
let room: number;

beforeEach(() => {
  store = new Store(':memory:');
  fetchPatch.mockReset().mockResolvedValue(patch);
  checkPatches.mockReset().mockResolvedValue(undefined);
  enqueue.mockReset().mockResolvedValue({ loadType: 'search', tracks: [{ info: { title: 'Canción' } }] });
  skip.mockReset();
  destroy.mockReset();
  for (const control of Object.values(controls)) control.mockReset();
  paused = false;
  waiting = [1, 2].map((n) => ({ info: { title: `Canción ${n}`, duration: 61_000 } }));
  playingIn = null;
  lavalinkReady = true;
  seekable = true;
  songs = ['a', 'b', 'c'];
  room = 500;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

type Values = Record<string, string | number>;

/** Usa un comando con esas opciones: run('/canalmusica elegir', { canal: '42' }). */
async function run(
  command: string,
  values: Values = {},
  { guild = true, user = 'u', admin = true, canWrite = true, voice = '', people = ['Ana'], canSpeak = true, channelId = '42', cooldown = new Cooldown(), prefix = '' } = {},
) {
  const [commandName, subcommand] = command.slice(1).split(' ');
  const send = vi.fn().mockResolvedValue({ id: 'm' });
  const voiceChannel = voice ? { id: voice, client: { user: {} }, members: new Collection(people.map((name) => [name, { displayName: name, user: { bot: name === 'Bot' } }])), permissionsFor: () => ({ has: () => canSpeak }) } : null;
  const music = {
    ready: lavalinkReady,
    enqueue,
    shuffle,
    moveCard,
    remove,
    repeat,
    addArtist,
    enqueueSongs,
    songs: () => songs,
    effect,
    radioArtists: () => artists,
    room: () => room,
    player: () => (playingIn ? { voiceChannelId: playingIn, queue: { current: { info: { title: 'Actual', duration: 200_000, isSeekable: seekable } }, tracks: waiting }, paused, repeatMode: 'track', ...controls, skip, destroy } : undefined),
  } as unknown as Music;
  const interaction = {
    commandName,
    guildId: 'g',
    channelId,
    user: { id: user },
    client: { user: {} },
    member: { displayName: 'Ana', voice: { channel: voiceChannel } },
    memberPermissions: { has: () => admin },
    isChatInputCommand: () => true,
    isButton: () => false,
    inCachedGuild: () => guild,
    options: {
      getSubcommand: () => subcommand,
      getString: (name: string) => values[name] ?? null,
      getInteger: (name: string) => values[name] ?? null,
      getChannel: (name: string) => ({ id: values[name], permissionsFor: () => ({ has: () => canWrite }), send }),
    },
    deferred: false,
    replied: false,
    deferReply: vi.fn(async () => void (interaction.deferred = true)),
    deleteReply: vi.fn(async () => {}),
    reply: vi.fn(async (_content: unknown) => void (interaction.replied = true)),
    editReply: vi.fn(async (_content: unknown) => void (interaction.replied = true)),
    followUp: vi.fn(async (_content: unknown) => {}),
  };
  await handleCommand(interaction as unknown as Interaction, {
    store, fetchPatch, checkPatches, guide, music, cooldown, prefix,
    comps: { tftactics: new CompSource(store, fetchComps), metatft: new CompSource(store, fetchMeta, Date.now, 'metatft') },
  });
  const answers = [interaction.reply, interaction.editReply, interaction.followUp].flatMap((call) => call.mock.calls.map(([content]) => content));
  const [answer] = answers.filter((content) => !(content as { files?: unknown })?.files) as { flags?: number; embeds?: { data: { fields: { value: string }[] } }[] }[];
  return { interaction, answer, send, text: JSON.stringify(answers), hidden: answer?.flags === 64, count: answers.length };
}

describe('registro en Discord', () => {
  const t = translator('es');

  it('todos los comandos cumplen los límites de Discord', () => {
    // commandData valida nombres, descripciones y opciones.
    const all = commands.map((command) => commandData(command, 'dev-', t));
    expect(new Set(all.map(({ name }) => name)).size).toBe(all.length);
    expect(all.length).toBeLessThanOrEqual(100);
  });

  it('los de administración solo le salen a quien gestiona el servidor', () => {
    const limited = commands.filter((command) => commandData(command, '', t).default_member_permissions).map(({ name }) => name);
    expect(limited).toEqual(['canalparches', 'canalmusica', 'canalcomandos']);
  });

  it('las opciones que se leen están registradas', () => {
    const options = commandData(commands.find(({ name }) => name === 'compo')!, '', t).options;
    expect(options?.map(({ name }) => name)).toEqual(['tier', 'estilo', 'buscar', 'objeto', 'evitar']);
    expect(options?.every(({ type }) => type === ApplicationCommandOptionType.String)).toBe(true);
  });
});

describe('comandos', () => {
  it('/ayuda lista los comandos con su uso', async () => {
    const { text } = await run('/ayuda');
    expect(text).toContain('`/ayuda` Muestra esta ayuda');
    expect(text).toContain('`/play <cancion>`');
    expect(text).toContain('`/volumen [nivel]`');
    expect(text).toContain('`/canalparches elegir|quitar`');
  });

  it('no responde en mensajes privados', async () => {
    expect((await run('/ayuda', {}, { guild: false })).count).toBe(0);
  });

  it('/parche enseña el parche, o avisa si la web falla', async () => {
    expect((await run('/parche')).text).toContain('Parche 19.2 de TFT');
    fetchPatch.mockRejectedValue(new Error('caída'));
    expect((await run('/parche')).text).toContain('No he podido leer la web de Riot');
  });

  it('/compo da una composición del tier pedido con su código', async () => {
    fetchComps.mockResolvedValue({
      patch: '19.2b',
      comps: [
        { name: 'Una S', tier: 'S', style: 'Fast 8', champions: ['Annie'], traits: ['Beach Pop'], builds: [{ champion: 'Annie', items: ['Blue Buff', 'Red Buff', 'Red Buff'] }] },
        { name: 'Una A', tier: 'A', style: null, champions: ['Ashe'], traits: [] },
      ],
      names: ['Annie', 'Ashe', 'Beach Pop'],
      translations: { es: { items: { redbuff: 'Mejora roja' }, traits: {} } },
    });
    const { text } = await run('/compo', { tier: 'S' });
    expect(text).toContain('Una S (tier S)');
    expect(text).toContain('**Annie**: Blue Buff, Mejora roja ×2');
    expect(text).toContain('023f0000000000000000000000000000TFTSet19');
    expect((await run('/compo', { tier: 'A' })).text).toContain('Una A (tier A)');
    expect((await run('/compo', { buscar: 'ashe' })).text).toContain('Una A (tier A)');
    expect((await run('/compo', { buscar: 'beach pop' })).text).toContain('Una S (tier S)');
    expect((await run('/compo', { objeto: 'mejora roja' })).text).toContain('Una S (tier S)');
    expect((await run('/compo', { buscar: 'mejora roja' })).text).toContain('usa la opción **objeto**');
    expect((await run('/compo', { objeto: 'patata' })).text).toContain('ningún objeto que se llame patata');
    expect((await run('/compo', { objeto: 'mejora roja', buscar: 'ashe' })).text).toContain('con ashe + mejora roja');
    expect((await run('/compo', { tier: 'S', buscar: 'ashe' })).text).toContain('no hay ninguna composición con ashe y esos filtros');
    expect((await run('/compo', { estilo: 'fast8' })).text).toContain('Una S (tier S)');
    expect((await run('/compo', { estilo: 'fast9' })).text).toContain('no hay composiciones fast9. Estilos disponibles: Fast 8.');
    expect((await run('/compo', { tier: 'A', estilo: 'fast8' })).text).toContain('con esos filtros');
    expect((await run('/compo', { buscar: 'nadie' })).text).toContain('No conozco ningún campeón ni rasgo');
  });

  it('/compo evitar da varias sin esos campeones ni rasgos', async () => {
    const comps = ['Annie', 'Ashe', 'Jax', 'Vi', 'Zac', 'Lulu'].map((name) => ({ name: `La de ${name}`, tier: 'A', style: name === 'Zac' ? 'Slow Roll (7)' : 'Fast 8', champions: [name], traits: name === 'Vi' ? ['Classical'] : [] }));
    fetchComps.mockResolvedValue({ patch: '19.2b', comps, names: ['Annie', 'Ashe', 'Jax', 'Vi', 'Zac', 'Lulu', 'Classical'], translations: { es: { items: {}, traits: { classical: 'Clásica' } } } });
    const { answer, text } = await run('/compo', { evitar: 'jax clásica' });
    expect(answer!.embeds).toHaveLength(3);
    expect(text).toContain('Evitando **Jax, Clásica**, te enseño 3 de 4:');
    expect(text).not.toMatch(/La de (Jax|Vi)/);
    const two = await run('/compo-double', { evitar: 'annie, ashe, jax, vi' });
    expect(two.text).toContain('La de Zac');
    expect(two.text).toContain('La de Lulu');
    expect((await run('/compo', { evitar: 'jax, patata' })).text).toContain('que se llame patata');
    const none = await run('/compo', { buscar: 'jax', evitar: 'jax' });
    expect(none.text).toContain('Prueba a poner menos cosas');
    expect(none.answer).not.toHaveProperty('embeds');
    expect((await run('/compo')).answer!.embeds).toHaveLength(1);
  });

  it('/compo-double da dos composiciones con sus códigos', async () => {
    const comps = ['Annie', 'Ashe'].map((name) => ({ name: `La de ${name}`, tier: 'A', style: name === 'Annie' ? 'Fast 8' : 'Slow Roll (6)', champions: [name], traits: [] }));
    fetchComps.mockResolvedValue({ patch: '19.2b', comps, names: ['Annie', 'Ashe'] });
    const { answer, text } = await run('/compo-double');
    expect(answer!.embeds).toHaveLength(2);
    expect(text).toContain('Una Fast 8 y una Slow Roll (6) para Double Up, sin campeones en común');
    expect(text).toContain('Jugador 1');
    expect(text).toContain('02' + '3f0' + '0'.repeat(27) + 'TFTSet19');
    expect(text).toContain('02' + '3f2' + '0'.repeat(27) + 'TFTSet19');
    expect((await run('/compo-double', { tier: 'S' })).text).toContain('no hay ninguna composición con esos filtros');
  });

  it('/compo-double explica que no hay pareja', async () => {
    const comps = ['Annie', 'Ashe'].map((name) => ({ name, tier: 'A', style: 'Fast 8', champions: [name], traits: [] }));
    fetchComps.mockResolvedValue({ patch: '19.2b', comps, names: ['Annie', 'Ashe'] });
    expect((await run('/compo-double', { buscar: 'annie' })).text).toContain('ninguna tiene pareja: hace falta una Slow Roll');
  });

  describe('/reparto', () => {
    const names = ['Annie', 'Ashe', 'Jax', 'Vi', 'Zac', 'Lulu', 'Vayne', 'Mel', 'Zoe'];
    const list = (count: number, extra = {}) => ({
      patch: '19.2b', names, comps: names.slice(0, count).map((name) => ({ name: `La de ${name}`, tier: 'A', style: 'Fast 8', champions: [name], traits: [], ...extra })),
    });
    const people = (count: number) => Array.from({ length: count }, (_, i) => `Persona ${i + 1}`);

    it('da una distinta a cada persona del canal, sin contar los bots', async () => {
      fetchComps.mockResolvedValue(list(5));
      const { answer, text } = await run('/reparto', {}, { voice: 'v', people: ['Ana', 'Bot', 'Luis', 'Eva'] });
      const embeds = answer!.embeds!.map(({ data }) => data as { title?: string; author?: { name: string } });
      expect(embeds.map(({ author }) => author!.name)).toEqual(['Ana', 'Luis', 'Eva']);
      expect(new Set(embeds.map(({ title }) => title)).size).toBe(3);
      expect(text).toContain('Reparto para 3, sin campeones repetidos');
      expect(text).toContain('Otro reparto');
    });

    it('explica por qué no puede repartir', async () => {
      fetchComps.mockResolvedValue(list(2));
      expect((await run('/reparto')).text).toContain('Entra primero en un canal de voz');
      expect((await run('/reparto', {}, { voice: 'v', people: ['Ana', 'Bot'] })).text).toContain('al menos dos personas');
      expect((await run('/reparto', {}, { voice: 'v', people: people(9) })).text).toContain('caben 8');
      expect((await run('/reparto', {}, { voice: 'v', people: people(3) })).text).toContain('solo hay 2 composiciones y sois 3');
      expect((await run('/reparto', { tier: 'S' }, { voice: 'v', people: people(2) })).text).toContain('con esos filtros');
    });

    it('con ocho personas cabe en un mensaje', async () => {
      const builds = Array.from({ length: 4 }, () => ({ champion: 'Annie', items: ['Un objeto con un nombre muy largo', 'Otro objeto con nombre largo', 'Y otro más todavía'] }));
      fetchComps.mockResolvedValue(list(9, { champions: names, builds, traits: names }));
      const { answer, text } = await run('/reparto', {}, { voice: 'v', people: people(8) });
      expect(answer!.embeds).toHaveLength(8);
      expect(answer!.embeds!.reduce((sum, { data }) => sum + embedLength(data as never), 0)).toBeLessThanOrEqual(6000);
      expect(text).toContain('Código');
      expect(text).toContain('coincidís en Annie');
    });
  });

  it('/top-compo da las tres de mejor puesto medio, citando MetaTFT', async () => {
    const comps = [4.3, 4.091, 4.5, 4.2].map((average) => ({ name: `La de ${average}`, tier: 'S', style: 'Fast 8', champions: ['Annie'], traits: [], average }));
    fetchMeta.mockResolvedValue({ patch: '19.2b', comps, names: ['Annie'] });
    const { answer, text } = await run('/top-compo');
    const embeds = answer!.embeds!.map(({ data }) => data as { title?: string; description?: string; author?: { name: string } });
    expect(embeds.map(({ title }) => title)).toEqual(['La de 4.091 (tier S)', 'La de 4.2 (tier S)', 'La de 4.3 (tier S)']);
    expect(embeds[0]).toMatchObject({ author: { name: 'N.º 1' }, description: expect.stringMatching(/Puesto medio: 4,09\nParche 19\.2b, según \[MetaTFT\]/) });
    expect(text).toContain('Las 3 composiciones');
    expect(text).toContain('023f0000000000000000000000000000TFTSet19');
  });

  it('/fuente cambia la web de cada persona sin tocar la de las demás', async () => {
    const list = (name: string) => ({ patch: '19.2b', comps: [{ name, tier: 'S', style: 'Fast 8', champions: ['Annie'], traits: [] }], names: ['Annie'] });
    fetchComps.mockResolvedValue(list('De TFTactics'));
    fetchMeta.mockResolvedValue(list('De MetaTFT'));
    expect((await run('/fuente')).text).toContain('salen de **TFTactics**');
    const { text, hidden } = await run('/fuente', { web: 'metatft' });
    expect(text).toContain('salen ahora de **MetaTFT**');
    expect(hidden).toBe(true);
    expect((await run('/fuente')).text).toContain('salen de **MetaTFT**');
    const mine = await run('/compo');
    expect(mine.text).toContain('De MetaTFT (tier S)');
    expect(mine.text).toContain('según [MetaTFT]');
    expect((await run('/compo', {}, { user: 'otra' })).text).toContain('De TFTactics (tier S)');
    await run('/fuente', { web: 'tftactics' });
    expect((await run('/compo')).text).toContain('De TFTactics (tier S)');
  });

  it('/top-compo avisa si no puede leer MetaTFT', async () => {
    fetchMeta.mockRejectedValue(new Error('caída'));
    const { text, hidden } = await run('/top-compo');
    expect(text).toContain('No he podido leer las composiciones');
    expect(hidden).toBe(true);
  });

  describe('fichas', () => {
    const entry = (name: string, english: string) => ({ name, english, icon: 'https://example.com/a.png', text: 'Hace algo.' });
    const champion = (name: string) => ({ ...entry(name, name), cost: 4, traits: ['Rock', 'Tirodiestro'], ability: 'Ritmo', hp: 850, mana: [0, 50], range: 5 });
    const item = (name: string, english: string, recipe: string[] = []) => ({ ...entry(name, english), stats: 'PH +35%', recipe, makes: [] });
    beforeEach(() => {
      guide.mockReset().mockResolvedValue({
        champions: [champion('Vayne'), champion('Akali K/DA'), champion('Akali True Damage')],
        items: [
          item('Guantelete enjoyado', 'Jeweled Gauntlet', ['Guantes', 'Vara']),
          item('Guantelete enjoyado radiante', 'Radiant Jeweled Gauntlet'),
          { ...item('Guantes', 'Sparring Gloves'), makes: [{ name: 'Guantelete enjoyado', other: 'Vara' }] },
        ],
      });
    });

    it('/campeon enseña la ficha, o pregunta cuál si hay varios', async () => {
      const { text } = await run('/campeon', { nombre: 'vayne' });
      for (const part of ['Vayne', '4 de oro', 'Rock y Tirodiestro', '0/50', 'Ritmo']) expect(text).toContain(part);
      const several = await run('/campeon', { nombre: 'akali' });
      expect(several.text).toContain('Akali K/DA y Akali True Damage');
      expect(several.hidden).toBe(true);
      expect((await run('/campeon', { nombre: 'patata' })).text).toContain('que se llame patata');
    });

    it('/objeto enseña la receta, y de un componente lo que se hace con él', async () => {
      expect((await run('/objeto', { nombre: 'guantelete' })).text).toContain('Guantes + Vara');
      expect((await run('/objeto', { nombre: 'radiante' })).text).toContain('No se fabrica');
      const component = (await run('/objeto', { nombre: 'sparring gloves' })).text;
      expect(component).toContain('**+ Vara**: Guantelete enjoyado');
      expect(component).not.toContain('Hace algo');
      expect((await run('/objeto', { nombre: 'patata' })).text).toContain('que se llame patata');
    });

    it('avisa si no puede leer los datos', async () => {
      guide.mockRejectedValue(new Error('caída'));
      expect((await run('/objeto', { nombre: 'vara' })).text).toContain('No he podido leer los datos del juego');
    });
  });

  it('/compo avisa si no hay ninguna lista', async () => {
    fetchComps.mockRejectedValue(new Error('caída'));
    expect((await run('/compo')).text).toContain('No he podido leer las composiciones');
  });

  it('/canalparches guarda el canal, enseña el parche actual y se puede quitar', async () => {
    const { send, text } = await run('/canalparches elegir', { canal: '42' });
    expect(text).toContain('avisaré en <#42>');
    expect(send).toHaveBeenCalledOnce();
    expect(store.guild('g')).toMatchObject({ patchChannelId: '42', lastPatch: '19.2', patchMessageId: 'm' });
    expect(checkPatches).toHaveBeenCalledOnce();
    await run('/canalparches quitar');
    expect(store.guild('g').patchChannelId).toBeNull();
  });

  it('/canalparches rechaza a quien no administra y los canales sin permiso', async () => {
    expect((await run('/canalparches elegir', { canal: '42' }, { admin: false })).text).toContain('Necesitas ser admin');
    expect((await run('/canalparches elegir', { canal: '42' }, { canWrite: false })).text).toContain('No puedo escribir');
    expect(store.guild('g').patchChannelId).toBeNull();
  });
});

it('usa español si el idioma no existe', () => {
  expect(translator('xx')('help.ayuda')).toBe('Muestra esta ayuda');
});

it('lee la configuración', () => {
  expect(() => loadConfig({})).toThrow('DISCORD_TOKEN');
  expect(loadConfig({ DISCORD_TOKEN: 'x' })).toMatchObject({ patchCheckMinutes: 15, prefix: '' });
  for (const PREFIX of ['dev.', 'dev', 'Dev-']) expect(loadConfig({ DISCORD_TOKEN: 'x', PREFIX }).prefix).toBe('dev-');
  expect(loadConfig({ DISCORD_TOKEN: 'x', PREFIX: '.' }).prefix).toBe('');
  expect(loadConfig({ DISCORD_TOKEN: 'x', PATCH_CHECK_MINUTES: '1' }).patchCheckMinutes).toBe(5);
});

it('el bot de pruebas y el estable no comparten nombres de comandos', async () => {
  expect((await run('/dev-ayuda', {}, { prefix: 'dev-' })).text).toContain('`/dev-play <cancion>`');
  expect((await run('/dev-quita', { numero: 9 }, { prefix: 'dev-', voice: 'v' })).text).toContain('No está sonando nada');
  expect((await run('/ayuda', {}, { prefix: 'dev-' })).count).toBe(0);
  expect((await run('/dev-ayuda')).count).toBe(0);
});

it('explica los fallos de arranque habituales', () => {
  const invalid = Object.assign(new Error('An invalid token was provided.'), { code: DiscordjsErrorCodes.TokenInvalid });
  expect(explainStartupError(invalid)).toContain('DISCORD_TOKEN');
});

it('entre dos comandos de una persona pasan dos segundos', async () => {
  vi.useFakeTimers();
  try {
    const cooldown = new Cooldown();
    expect((await run('/ayuda', {}, { cooldown })).hidden).toBe(false);
    expect(await run('/ayuda', {}, { cooldown })).toMatchObject({ hidden: true, text: expect.stringContaining('Espera un par de segundos') });
    expect(cooldown.use('otra persona')).toBe(true);
    vi.advanceTimersByTime(2_000);
    expect((await run('/ayuda', {}, { cooldown })).hidden).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it('los errores solo los ve quien usó el comando, también si ya salía "pensando..."', async () => {
  const quick = await run('/salta', {}, { voice: 'v' });
  expect(quick).toMatchObject({ hidden: true, count: 1 });
  const slow = await run('/play', { cancion: 'x' });
  expect(slow).toMatchObject({ hidden: true, count: 1 });
  expect(slow.interaction.deleteReply).toHaveBeenCalledOnce();
  expect(slow.interaction.followUp).toHaveBeenCalledOnce();
  expect((await run('/play', { cancion: 'x' }, { voice: 'v' })).hidden).toBe(false);
});

describe('música', () => {
  it('/play no busca nada si la cola está llena', async () => {
    room = 0;
    expect((await run('/play', { cancion: 'x' }, { voice: 'v' })).text).toContain('caben 500 canciones');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('/play busca y encola en el canal de voz de quien escribe', async () => {
    const { text } = await run('/play', { cancion: 'mi canción' }, { voice: 'v' });
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ id: 'v' }), '42', 'mi canción', 'u', undefined);
    expect(text).toContain('Añadida: **Canción**');
  });

  it('/play acepta un enlace entre < > y dice cuántas canciones trae una lista', async () => {
    enqueue.mockResolvedValue({ loadType: 'playlist', playlist: { name: 'Lista' }, tracks: [{}, {}, {}] });
    const { text } = await run('/play', { cancion: '<https://youtu.be/abc>' }, { voice: 'v' });
    expect(enqueue.mock.calls[0]![2]).toBe('https://youtu.be/abc');
    expect(text).toContain('Añadidas 3 canciones de **Lista**');
  });

  it('/play explica por qué no puede sonar', async () => {
    expect((await run('/play', { cancion: 'x' })).text).toContain('Entra primero');
    expect((await run('/play', { cancion: 'x' }, { voice: 'v', canSpeak: false })).text).toContain('Conectar y Hablar');
    playingIn = 'otro';
    expect((await run('/play', { cancion: 'x' }, { voice: 'v' })).text).toContain('mi mismo canal');
    playingIn = null;
    lavalinkReady = false;
    expect((await run('/play', { cancion: 'x' }, { voice: 'v' })).text).toContain('servidor de música');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('/siguiente cuela una canción y dice cuándo va a sonar', async () => {
    expect((await run('/siguiente', { cancion: 'mi canción' }, { voice: 'v' })).text).toContain('Añadida: **Canción**');
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ id: 'v' }), '42', 'mi canción', 'u', 'next');
    playingIn = 'v';
    // En estas pruebas se está repitiendo la canción que suena.
    expect((await run('/siguiente', { cancion: 'mi canción' }, { voice: 'v' })).text).toContain('sonará cuando dejes de repetirla');
  });

  it('/adelanta va a ese momento, y avisa si no puede', async () => {
    playingIn = 'v';
    const seek = async (momento: string) => (await run('/adelanta', { momento }, { voice: 'v' })).text;
    expect(await seek('1:30')).toContain('**Actual** sigue desde 1:30');
    await seek('90');
    await seek('0:01:30');
    expect(controls.seek.mock.calls).toEqual([[90_000], [90_000], [90_000]]);
    for (const wrong of ['1:75', 'uno', '-5', '1:2:3:4']) expect(await seek(wrong)).toContain('No entiendo ese momento');
    expect(await seek('3:20')).toContain('dura 3:20');
    seekable = false;
    expect(await seek('1:30')).toContain('directos');
    expect(controls.seek).toHaveBeenCalledTimes(3);
  });

  it('/radio pide además seguir con canciones parecidas', async () => {
    const { text } = await run('/radio', { cancion: 'mi canción' }, { voice: 'v' });
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ id: 'v' }), '42', 'mi canción', 'u', 'similar');
    expect(text).toContain('Añadida: **Canción**. Cuando acabe la cola, seguiré con canciones parecidas.');
  });

  it('/radio-artista dice de quién es la radio, o que no conoce al artista', async () => {
    enqueue.mockResolvedValueOnce({ loadType: 'search', tracks: [{ info: { title: 'Tema' } }], artist: 'Estopa' }).mockResolvedValueOnce(null);
    const { text } = await run('/radio-artista', { artista: 'estopa' }, { voice: 'v' });
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ id: 'v' }), '42', 'estopa', 'u', 'artist');
    expect(text).toContain('Radio de **Estopa**. Añadida: **Tema**');
    expect((await run('/radio-artista', { artista: 'x' }, { voice: 'v' })).text).toContain('No he encontrado canciones de ese artista');
  });

  it('/play avisa si no encuentra nada o si falla la carga', async () => {
    enqueue.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('bloqueado'));
    expect((await run('/play', { cancion: 'x' }, { voice: 'v' })).text).toContain('No he encontrado nada');
    expect((await run('/play', { cancion: 'x' }, { voice: 'v' })).text).toContain('No he podido cargar');
  });

  it('/salta y /stop solo funcionan con música y desde el mismo canal', async () => {
    expect((await run('/salta', {}, { voice: 'v' })).text).toContain('No está sonando nada');
    expect((await run('/stop', {}, { voice: 'v' })).text).toContain('No está sonando nada');
    playingIn = 'v';
    await run('/salta', {}, { voice: 'otro' });
    await run('/stop', {}, { voice: 'otro' });
    expect(skip).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
    await run('/salta', {}, { voice: 'v' });
    await run('/stop', {}, { voice: 'v' });
    expect(skip).toHaveBeenCalledWith(0, false);
    expect(destroy).toHaveBeenCalledOnce();
  });
});

it('/pausa y .sigue no repiten lo que ya está hecho', async () => {
  playingIn = 'v';
  await run('/sigue', {}, { voice: 'v' });
  expect(controls.resume).not.toHaveBeenCalled();
  expect((await run('/pausa', {}, { voice: 'v' })).text).toContain('En pausa.');
  paused = true;
  await run('/pausa', {}, { voice: 'v' });
  expect(controls.pause).toHaveBeenCalledOnce();
  expect((await run('/sigue', {}, { voice: 'v' })).text).toContain('Sigue la música.');
  expect(controls.resume).toHaveBeenCalledOnce();
});

it('/cola enseña diez canciones y cuántas faltan, aunque no estés en el canal de voz', async () => {
  expect((await run('/cola')).text).toContain('No está sonando nada');
  playingIn = 'v';
  expect((await run('/cola')).text).toContain('Actual · 3:20\\n\\n1. Canción 1 · 1:01\\n2. Canción 2 · 1:01"');
  waiting = Array.from({ length: 13 }, (_, i) => ({ info: { title: `C${i + 1}`, duration: 0 } }));
  const { text } = await run('/cola');
  expect(text).toContain('10. C10 · 0:00\\n… y 3 más');
  expect(text).not.toContain('C11');
  waiting = [];
  expect((await run('/cola')).text).toContain('No hay más canciones');
});

it('/volumen cambia el volumen y lo recuerda', async () => {
  expect((await run('/volumen')).text).toContain('Volumen: 60 %');
  expect((await run('/volumen', { nivel: 30 }, { voice: 'v' })).text).toContain('No está sonando nada');
  playingIn = 'v';
  expect(controls.setVolume).not.toHaveBeenCalled();
  expect((await run('/volumen', { nivel: 30 }, { voice: 'v' })).text).toContain('Volumen: 30 %');
  expect(controls.setVolume).toHaveBeenCalledExactlyOnceWith(30);
  expect(store.guild('g').volume).toBe(30);
});

it('/radio-añadir suma un artista a la radio, o dice por qué no', async () => {
  playingIn = 'v';
  const add = async (voice = 'v') => (await run('/radio-añadir', { artista: 'rosalia' }, { voice })).text;
  artists = null;
  expect(await add()).toContain('Empieza una con `/radio-artista`');
  artists = Array(8).fill('Uno');
  expect(await add()).toContain('ya tiene 8 artistas');
  expect(addArtist).not.toHaveBeenCalled();
  artists = ['Estopa', 'Bad Bunny'];
  addArtist.mockResolvedValueOnce({ name: 'ROSALÍA', added: true }).mockResolvedValueOnce({ name: 'Estopa', added: false }).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('caída'));
  expect(await add()).toContain('Añadido **ROSALÍA**. La radio va alternando entre Estopa, Bad Bunny y ROSALÍA');
  expect(await add()).toContain('**Estopa** ya está en la radio');
  expect(await add()).toContain('No he encontrado canciones de ese artista');
  expect(await add()).toContain('No he podido cargar');
  expect(await add('otro')).toContain('mi mismo canal');
});

it('/efecto pone el efecto o lo quita, y lo dice', async () => {
  playingIn = 'v';
  expect((await run('/efecto', { efecto: 'slow' }, { voice: 'v' })).text).toContain('Efecto puesto: **Cámara lenta**');
  expect((await run('/efecto', { efecto: 'off' }, { voice: 'v' })).text).toContain('Sin efectos');
  expect(effect.mock.calls.map((call) => call[1])).toEqual(['slow', null]);
});

it('/repite cambia el modo y lo dice', async () => {
  playingIn = 'v';
  for (const [modo, answer] of [['track', 'Repito **Actual**'], ['queue', 'Repito la cola'], ['off', 'Ya no repito nada']] as const) {
    expect((await run('/repite', { modo }, { voice: 'v' })).text).toContain(answer);
    expect(repeat).toHaveBeenLastCalledWith(expect.objectContaining({ voiceChannelId: 'v' }), modo);
  }
  expect((await run('/repite', { modo: 'track' }, { voice: 'otro' })).text).toContain('mi mismo canal');
  expect(repeat).toHaveBeenCalledTimes(3);
  expect(JSON.stringify((await run('/cola', {}, { voice: 'v' })).answer)).toContain('Cola · Repitiendo la canción');
});

it('/quita saca de la cola la canción con ese número', async () => {
  playingIn = 'v';
  remove.mockReset().mockResolvedValueOnce({ info: { title: 'Fuera' } }).mockResolvedValueOnce(null);
  expect((await run('/quita', { numero: 2 }, { voice: 'v' })).text).toContain('Quitada de la cola: **Fuera**');
  expect(remove).toHaveBeenCalledExactlyOnceWith(expect.anything(), 2);
  expect((await run('/quita', { numero: 99 }, { voice: 'v' })).text).toContain('con `/cola`');
  expect((await run('/quita', { numero: 1 }, { voice: 'otro' })).text).toContain('mi mismo canal');
  expect(remove).toHaveBeenCalledTimes(2);
});

it('/mezcla baraja solo desde el mismo canal de voz', async () => {
  playingIn = 'v';
  shuffle.mockReset().mockResolvedValue(2);
  expect((await run('/mezcla', {}, { voice: 'otro' })).text).toContain('mi mismo canal');
  expect(shuffle).not.toHaveBeenCalled();
  expect((await run('/mezcla', {}, { voice: 'v' })).text).toContain('He mezclado las 2 canciones');
});

describe('/canalcomandos', () => {
  it('limita todos los comandos a ese canal, menos los de administración', async () => {
    moveCard.mockReset();
    expect((await run('/canalcomandos elegir', { canal: '42' }, { channelId: '7' })).text).toContain('solo funcionan en <#42>, también los de música');
    expect(moveCard).toHaveBeenCalledExactlyOnceWith('g', '42');
    for (const command of commands.filter(({ admin }) => !admin)) {
      const { text, hidden, count } = await run(`/${command.name}`, {}, { voice: 'v', channelId: '7' });
      expect(text).toContain('Aquí no, los comandos van en <#42>');
      expect(hidden).toBe(true);
      expect(count).toBe(1);
    }
    expect((await run('/parche')).text).toContain('19.2');
    // Se puede quitar desde cualquier canal.
    expect((await run('/canalcomandos quitar', {}, { channelId: '7' })).text).toContain('todos los canales');
    expect((await run('/parche', {}, { channelId: '7' })).text).toContain('19.2');
  });

  it('la música sigue en su canal si lo tiene, y si se le quita va con los demás', async () => {
    await run('/canalmusica elegir', { canal: '5' });
    moveCard.mockReset();
    expect((await run('/canalcomandos elegir', { canal: '42' })).text).toContain('La música sigue en <#5>');
    expect(moveCard).not.toHaveBeenCalled();
    expect((await run('/play', { cancion: 'x' }, { voice: 'v' })).text).toContain('para la música tienes que ir a <#5>');
    expect((await run('/play', { cancion: 'x' }, { voice: 'v', channelId: '5' })).text).toContain('Añadida');
    expect((await run('/ayuda', {}, { channelId: '5' })).text).toContain('los comandos van en <#42>');
    expect((await run('/canalmusica quitar')).text).toContain('La música pasa a <#42>');
    expect(moveCard).toHaveBeenCalledExactlyOnceWith('g', '42');
    expect((await run('/play', { cancion: 'x' }, { voice: 'v' })).text).toContain('Añadida');
  });

  it('rechaza a quien no administra y los canales sin permiso', async () => {
    expect((await run('/canalcomandos elegir', { canal: '42' }, { admin: false })).text).toContain('Necesitas ser admin');
    expect((await run('/canalcomandos elegir', { canal: '42' }, { canWrite: false })).text).toContain('No puedo usar ese canal');
    expect(store.guild('g').commandChannelId).toBeNull();
  });

  it('añade el canal a una base de datos de la 0.1.0 sin perder lo que tiene', () => {
    const folder = mkdtempSync(join(tmpdir(), 'teafortwo-'));
    const path = join(folder, 'bot.db');
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE guilds (guild_id TEXT PRIMARY KEY, locale TEXT NOT NULL DEFAULT 'es', patch_channel_id TEXT, last_patch TEXT, patch_message_id TEXT, music_channel_id TEXT, volume INTEGER NOT NULL DEFAULT 60);
      INSERT INTO guilds (guild_id, patch_channel_id, music_channel_id, volume) VALUES ('g', '1', '2', 35)`);
    old.close();
    const updated = new Store(path);
    expect(updated.guild('g')).toMatchObject({ patchChannelId: '1', musicChannelId: '2', volume: 35, commandChannelId: null });
    updated.setCommandChannel('g', '3');
    updated.close();
    const again = new Store(path);
    expect(again.guild('g').commandChannelId).toBe('3');
    again.close();
    rmSync(folder, { recursive: true });
  });
});

describe('/canalmusica', () => {
  it('limita la música a ese canal, y solo la música', async () => {
    moveCard.mockReset();
    expect((await run('/canalmusica elegir', { canal: '42' }, { channelId: '7' })).text).toContain('solo funciona en <#42>');
    expect(moveCard).toHaveBeenCalledExactlyOnceWith('g', '42');
    const music = commands.filter(({ group }) => group === 'music');
    expect(music).toHaveLength(17);
    for (const command of music) {
      const { text, hidden } = await run(`/${command.name}`, {}, { voice: 'v', channelId: '7' });
      expect(text).toContain('tienes que ir a <#42>');
      expect(hidden).toBe(true);
    }
    expect(enqueue).not.toHaveBeenCalled();
    expect((await run('/play', { cancion: 'x' }, { voice: 'v' })).text).toContain('Añadida');
    expect((await run('/parche', {}, { channelId: '7' })).text).toContain('19.2');

    // Se puede quitar desde cualquier canal.
    await run('/canalmusica quitar', {}, { channelId: '7' });
    expect((await run('/play', { cancion: 'x' }, { voice: 'v', channelId: '7' })).text).toContain('Añadida');
  });

  it('rechaza a quien no administra y los canales sin permiso', async () => {
    expect((await run('/canalmusica elegir', { canal: '42' }, { admin: false })).text).toContain('Necesitas ser admin');
    expect((await run('/canalmusica elegir', { canal: '42' }, { canWrite: false })).text).toContain('No puedo usar ese canal');
    expect(store.guild('g').musicChannelId).toBeNull();
  });
});

describe('/lista', () => {
  beforeEach(() => {
    enqueueSongs.mockReset().mockImplementation(async (_channel, _text, songs: string[]) => songs.length);
    playingIn = 'v';
  });
  const save = (nombre: string, options = {}) => run('/lista guardar', { nombre }, { voice: 'v', admin: false, ...options });

  it('guarda la cola y la pone otro día, aunque el nombre no se escriba igual', async () => {
    expect((await run('/lista ver')).text).toContain('`/lista guardar`');
    expect((await save('  Días   de fiesta ')).text).toContain('Guardada la lista **Días de fiesta**. Canciones: 3.');
    playingIn = null;
    const { text } = await run('/lista poner', { nombre: 'dias de FIESTA' }, { voice: 'v', user: 'otra' });
    expect(enqueueSongs).toHaveBeenCalledWith(expect.objectContaining({ id: 'v' }), '42', ['a', 'b', 'c'], 'otra');
    expect(text).toContain('Añadida la lista **Días de fiesta**. Canciones: 3.');
    expect((await run('/lista ver')).text).toContain('**Días de fiesta** · canciones: 3 · de <@u>');
  });

  it('avisa si no suena nada, si no existe, si no cabe entera o si falla', async () => {
    playingIn = null;
    expect((await save('una')).text).toContain('No está sonando nada');
    playingIn = 'v';
    await save('una');
    expect(await run('/lista poner', { nombre: 'dos' }, { voice: 'v' })).toMatchObject({ hidden: true, text: expect.stringContaining('se llame dos') });
    expect((await run('/lista poner', { nombre: 'una' })).text).toContain('Entra primero');
    enqueueSongs.mockResolvedValueOnce(2);
    expect((await run('/lista poner', { nombre: 'una' }, { voice: 'v' })).text).toContain('Añadidas 2 de las 3');
    enqueueSongs.mockRejectedValueOnce(new Error('caído'));
    expect((await run('/lista poner', { nombre: 'una' }, { voice: 'v' })).text).toContain('No he podido poner esa lista');
  });

  it('solo la cambia o la borra quien la guardó, o quien gestiona el servidor', async () => {
    await save('🎉');
    expect((await save('🎉', { user: 'otra' })).text).toContain('es de otra persona');
    expect((await run('/lista borrar', { nombre: '🎉' }, { user: 'otra', admin: false })).text).toContain('es de otra persona');
    expect((await save('🎉', { user: 'jefa', admin: true })).text).toContain('Actualizada');
    expect(store.songList('g', '🎉')?.userId).toBe('u');
    expect(store.songList('otro servidor', '🎉')).toBeUndefined();
    expect((await run('/lista borrar', { nombre: '🎉' }, { admin: false })).text).toContain('Borrada');
    expect(store.songLists('g')).toEqual([]);
  });

  it('suma la canción que suena, sin repetirla ni pasarse', async () => {
    await save('una');
    const add = (options = {}) => run('/lista añadir', { nombre: 'una' }, { voice: 'v', admin: false, ...options });
    expect((await add()).text).toContain('ya está en la lista una');
    songs = ['d', 'e'];
    expect((await add({ user: 'otra' })).text).toContain('es de otra persona');
    expect((await add()).text).toContain('Sumada **Actual** a la lista **una**. Canciones: 4.');
    expect(store.songList('g', 'una')?.songs).toEqual(['a', 'b', 'c', 'd']);
    store.saveSongList('g', { name: 'una', userId: 'u', songs: Array(500).fill('x') });
    expect((await add()).text).toContain('ya tiene 500 canciones');
    expect((await run('/lista añadir', { nombre: 'nada' }, { voice: 'v' })).text).toContain('se llame nada');
  });

  it('caben 25, y al escribir propone las que encajan', async () => {
    for (let i = 1; i <= 25; i++) store.saveSongList('g', { name: `${'*'.repeat(47)} ${i}`, userId: 'u', songs: ['a'] });
    expect((await save('otra')).text).toContain('Ya hay 25 listas');
    // También caben en una tarjeta con los nombres más largos.
    expect((await run('/lista ver')).hidden).toBe(false);
    store.saveSongList('g', { name: 'Fiesta de Ana', userId: 'u', songs: ['a'] });
    const propose = async (written: string, commandName = 'dev-lista') => {
      const respond = vi.fn();
      const interaction = { isAutocomplete: () => true, inCachedGuild: () => true, guildId: 'g', commandName, options: { getFocused: () => written }, respond };
      await completeListName(interaction as unknown as Interaction, { store, prefix: 'dev-' });
      return respond.mock.lastCall?.[0];
    };
    expect(await propose('ana')).toEqual([{ name: 'Fiesta de Ana', value: 'Fiesta de Ana' }]);
    expect(await propose('')).toHaveLength(25);
    expect(await propose('ana', 'lista')).toBeUndefined();
  });
});

it('/ayuda cabe en los límites de Discord', async () => {
  const { answer, text } = await run('/dev-ayuda', {}, { prefix: 'dev-' });
  const { fields } = answer!.embeds![0]!.data;
  for (const { name } of commands) expect(text).toContain(`/dev-${name}`);
  for (const { value } of fields) expect(value.length).toBeLessThanOrEqual(1024);
});
