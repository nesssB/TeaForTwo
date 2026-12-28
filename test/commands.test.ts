import { ChannelType, DiscordjsErrorCodes, type Message } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Cooldown } from '../src/commands/cooldown.js';
import { parseFilter } from '../src/commands/comp.js';
import { handleMessage, parseCommand } from '../src/commands/index.js';
import { loadConfig } from '../src/config.js';
import { Store } from '../src/db/store.js';
import { translator } from '../src/i18n/index.js';
import type { Music } from '../src/music/music.js';
import { explainStartupError } from '../src/startupError.js';
import { CompSource } from '../src/tft/comps.js';
import type { Patch } from '../src/tft/patch.js';

const patch: Patch = { version: '19.2', url: 'https://example.com/19-2', description: 'Notas', image: null, updates: [] };
let store: Store;
const fetchPatch = vi.fn();
const checkPatches = vi.fn();
const fetchComps = vi.fn();
const enqueue = vi.fn();
const skip = vi.fn();
const destroy = vi.fn();
const shuffle = vi.fn();
const moveCard = vi.fn();
const remove = vi.fn();
const controls = { pause: vi.fn(), resume: vi.fn(), setVolume: vi.fn() };
let paused: boolean;
let waiting: { info: { title: string; duration: number } }[];
/** Canal de voz en el que ya está el bot; null si no hay música. */
let playingIn: string | null;
let lavalinkReady: boolean;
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
  room = 500;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

async function run(content: string, { bot = false, guild = true, admin = true, canWrite = true, voice = '', canSpeak = true, channelId = '42', cooldown = new Cooldown() } = {}) {
  const reply = vi.fn().mockResolvedValue(undefined);
  const send = vi.fn().mockResolvedValue({ id: 'm' });
  const channel = { id: '42', type: ChannelType.GuildText, isTextBased: () => true, isThread: () => false, permissionsFor: () => ({ has: () => canWrite }), send };
  const voiceChannel = voice ? { id: voice, client: { user: {} }, permissionsFor: () => ({ has: () => canSpeak }) } : null;
  const music = {
    ready: lavalinkReady,
    enqueue,
    shuffle,
    moveCard,
    remove,
    room: () => room,
    player: () => (playingIn ? { voiceChannelId: playingIn, queue: { current: { info: { title: 'Actual', duration: 5_000 } }, tracks: waiting }, paused, ...controls, skip, destroy } : undefined),
  } as unknown as Music;
  const message = {
    content,
    reply,
    author: { bot, id: 'u' },
    guildId: 'g',
    channelId,
    inGuild: () => guild,
    member: { permissions: { has: () => admin }, voice: { channel: voiceChannel } },
    client: { user: {} },
    guild: { channels: { cache: new Map([['42', channel]]) } },
  } as unknown as Message;
  await handleMessage(message, { store, fetchPatch, checkPatches, comps: new CompSource(store, fetchComps), music, cooldown });
  return { reply, send, text: JSON.stringify(reply.mock.calls) };
}

describe('parseCommand', () => {
  it('reconoce nombre, alias, mayúsculas y argumentos', () => {
    expect(parseCommand('.ayuda', '.')?.command.name).toBe('ayuda');
    expect(parseCommand('.HELP  hola  mundo ', '.')).toMatchObject({ command: { name: 'ayuda' }, args: 'hola  mundo' });
  });

  it.each(['ayuda', '...', '.', '.5', '. ayuda', '.ayudame', '.compo-', '.compo-triple', '.constructor'])('ignora "%s"', (content) => {
    expect(parseCommand(content, '.')).toBeNull();
  });
});

it('separa el tier y el campeón en cualquier orden', () => {
  expect(parseFilter('')).toEqual({});
  expect(parseFilter('s')).toEqual({ tier: 'S' });
  expect(parseFilter('Miss  Fortune')).toEqual({ search: 'Miss Fortune' });
  expect(parseFilter('A miss fortune')).toEqual({ tier: 'A', search: 'miss fortune' });
  expect(parseFilter('item:filo infinito')).toEqual({ item: 'filo infinito' });
  expect(parseFilter('S fast 8 Item: filo infinito')).toEqual({ tier: 'S', style: 'fast 8', item: 'filo infinito' });
  expect(parseFilter('annie item:filo infinito reroll6 a')).toEqual({ tier: 'A', style: 'reroll 6', search: 'annie', item: 'filo infinito' });
  expect(parseFilter('miss fortune a')).toEqual({ tier: 'A', search: 'miss fortune' });
});

it.each([
  ['reroll6', { style: 'reroll 6' }],
  ['reroll 6', { style: 'reroll 6' }],
  ['Slow Roll (6)', { style: 'Slow Roll 6' }],
  ['fast9', { style: 'fast 9' }],
  ['S fast-8 kayle', { tier: 'S', style: 'fast 8', search: 'kayle' }],
  ['true damage reroll a', { tier: 'A', style: 'reroll', search: 'true damage' }],
  ['reroll6 s', { tier: 'S', style: 'reroll 6' }],
  ['freestyle', { search: 'freestyle' }],
  ['8-bit', { search: '8-bit' }],
])('entiende el estilo en "%s"', (args, filter) => {
  expect(parseFilter(args)).toEqual(filter);
});

describe('comandos', () => {
  it('.ayuda lista los comandos con su uso', async () => {
    const { text } = await run('.ayuda');
    expect(text).toContain('`.ayuda` Muestra esta ayuda');
    expect(text).toContain('`.canalparches <#canal|no>`');
  });

  it('no responde a otros bots ni a mensajes privados', async () => {
    expect((await run('.ayuda', { bot: true })).reply).not.toHaveBeenCalled();
    expect((await run('.ayuda', { guild: false })).reply).not.toHaveBeenCalled();
  });

  it('.parche enseña el parche, o avisa si la web falla', async () => {
    expect((await run('.parche')).text).toContain('Parche 19.2 de TFT');
    fetchPatch.mockRejectedValue(new Error('caída'));
    expect((await run('.parche')).text).toContain('No he podido leer la web de Riot');
  });

  it('.compo da una composición del tier pedido con su código', async () => {
    fetchComps.mockResolvedValue({
      patch: '19.2b',
      comps: [
        { name: 'Una S', tier: 'S', style: 'Fast 8', champions: ['Annie'], traits: ['Beach Pop'], builds: [{ champion: 'Annie', items: ['Blue Buff', 'Red Buff', 'Red Buff'] }] },
        { name: 'Una A', tier: 'A', style: null, champions: ['Ashe'], traits: [] },
      ],
      names: ['Annie', 'Ashe', 'Beach Pop'],
      translations: { es: { items: { redbuff: 'Mejora roja' }, traits: {} } },
    });
    const { text } = await run('.compo s');
    expect(text).toContain('Una S (tier S)');
    expect(text).toContain('**Annie**: Blue Buff, Mejora roja ×2');
    expect(text).toContain('023f0000000000000000000000000000TFTSet19');
    expect((await run('.compo A')).text).toContain('Una A (tier A)');
    expect((await run('.compo ashe')).text).toContain('Una A (tier A)');
    expect((await run('.compo beach pop')).text).toContain('Una S (tier S)');
    expect((await run('.compo item:mejora roja')).text).toContain('Una S (tier S)');
    expect((await run('.compo mejora roja')).text).toContain('pon item: delante, así: item:mejora roja');
    expect((await run('.compo item:patata')).text).toContain('ningún objeto que se llame patata');
    expect((await run('.compo ashe item:mejora roja')).text).toContain('con ashe + mejora roja');
    expect((await run('.compo item:')).text).toContain('Se usa así');
    expect((await run('.compo S ashe')).text).toContain('no hay ninguna composición con ashe y esos filtros');
    expect((await run('.compo fast8')).text).toContain('Una S (tier S)');
    expect((await run('.compo fast9')).text).toContain('no hay composiciones fast 9. Estilos disponibles: Fast 8.');
    expect((await run('.compo A fast8')).text).toContain('con esos filtros');
    expect((await run('.compo nadie')).text).toContain('No conozco ningún campeón ni rasgo');
  });

  it('.compo-double da dos composiciones con sus códigos', async () => {
    const comps = ['Annie', 'Ashe'].map((name) => ({ name: `La de ${name}`, tier: 'A', style: 'Fast 8', champions: [name], traits: [] }));
    fetchComps.mockResolvedValue({ patch: '19.2b', comps, names: ['Annie', 'Ashe'] });
    const { reply, text } = await run('.compo-double');
    expect(reply.mock.calls[0]![0].embeds).toHaveLength(2);
    expect(text).toContain('Dos composiciones Fast 8 para Double Up, sin campeones en común');
    expect(text).toContain('Jugador 1');
    expect(text).toContain('02' + '3f0' + '0'.repeat(27) + 'TFTSet19');
    expect(text).toContain('02' + '3f2' + '0'.repeat(27) + 'TFTSet19');
    expect((await run('.compo-double S')).text).toContain('no hay ninguna composición con esos filtros');
  });

  it('.compo-double explica que no hay pareja con el mismo estilo', async () => {
    const comps = ['Annie', 'Ashe'].map((name) => ({ name, tier: 'A', style: `Para ${name}`, champions: [name], traits: [] }));
    fetchComps.mockResolvedValue({ patch: '19.2b', comps, names: ['Annie', 'Ashe'] });
    expect((await run('.compo-double annie')).text).toContain('ninguna tiene pareja con el mismo estilo');
  });

  it('.compo avisa si no hay ninguna lista', async () => {
    fetchComps.mockRejectedValue(new Error('caída'));
    expect((await run('.compo')).text).toContain('No he podido leer las composiciones');
  });

  it('.canalparches guarda el canal, enseña el parche actual y se puede quitar', async () => {
    const { send, text } = await run('.canalparches <#42>');
    expect(text).toContain('avisaré en <#42>');
    expect(send).toHaveBeenCalledOnce();
    expect(store.guild('g')).toMatchObject({ patchChannelId: '42', lastPatch: '19.2', patchMessageId: 'm' });
    expect(checkPatches).toHaveBeenCalledOnce();
    await run('.canalparches no');
    expect(store.guild('g').patchChannelId).toBeNull();
  });

  it('.canalparches rechaza a quien no administra, los canales sin permiso y el uso incorrecto', async () => {
    expect((await run('.canalparches <#42>', { admin: false })).text).toContain('Necesitas ser admin');
    expect((await run('.canalparches <#42>', { canWrite: false })).text).toContain('No puedo escribir');
    expect((await run('.canalparches <#99>')).text).toContain('No puedo escribir');
    expect((await run('.canalparches')).text).toContain('Se usa así');
    expect(store.guild('g').patchChannelId).toBeNull();
  });
});

it('usa español si el idioma no existe', () => {
  expect(translator('xx')('help.ayuda')).toBe('Muestra esta ayuda');
});

it('lee la configuración', () => {
  expect(() => loadConfig({})).toThrow('DISCORD_TOKEN');
  expect(loadConfig({ DISCORD_TOKEN: 'x' })).toMatchObject({ patchCheckMinutes: 15, prefix: '.' });
  expect(loadConfig({ DISCORD_TOKEN: 'x', PREFIX: 'dev.' }).prefix).toBe('dev.');
  expect(loadConfig({ DISCORD_TOKEN: 'x', PATCH_CHECK_MINUTES: '1' }).patchCheckMinutes).toBe(5);
});

it('el bot de pruebas y el estable no responden a los mismos comandos', () => {
  expect(parseCommand('dev.play algo', 'dev.')).toMatchObject({ command: { name: 'play' }, args: 'algo' });
  expect(parseCommand('Dev.play algo', 'dev.')).toMatchObject({ command: { name: 'play' }, args: 'algo' });
  expect(parseCommand('.play algo', 'dev.')).toBeNull();
  expect(parseCommand('dev.play algo', '.')).toBeNull();
  expect(new Store(':memory:', 'dev.').guild('1').prefix).toBe('dev.');
});

it('explica los fallos de arranque habituales', () => {
  expect(explainStartupError(new Error('Used disallowed intents'))).toContain('Message Content Intent');
  const invalid = Object.assign(new Error('An invalid token was provided.'), { code: DiscordjsErrorCodes.TokenInvalid });
  expect(explainStartupError(invalid)).toContain('DISCORD_TOKEN');
});

it('entre dos comandos de una persona pasan dos segundos, y solo se avisa una vez', async () => {
  vi.useFakeTimers();
  try {
    const cooldown = new Cooldown();
    expect((await run('.ayuda', { cooldown })).text).toContain('.compo');
    expect((await run('hola', { cooldown })).reply).not.toHaveBeenCalled();
    expect((await run('.ayuda', { cooldown })).text).toContain('Espera un par de segundos');
    expect((await run('.ayuda', { cooldown })).reply).not.toHaveBeenCalled();
    expect(cooldown.use('otra persona')).toBe('ok');
    vi.advanceTimersByTime(2_000);
    expect((await run('.ayuda', { cooldown })).text).toContain('.compo');
  } finally {
    vi.useRealTimers();
  }
});

describe('música', () => {
  it('.play no busca nada si la cola está llena', async () => {
    room = 0;
    expect((await run('.play x', { voice: 'v' })).text).toContain('caben 500 canciones');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('.play busca y encola en el canal de voz de quien escribe', async () => {
    const { text } = await run('.play mi canción', { voice: 'v' });
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ id: 'v' }), '42', 'mi canción', 'u', false);
    expect(text).toContain('Añadida: **Canción**');
  });

  it('.play acepta un enlace entre < > y dice cuántas canciones trae una lista', async () => {
    enqueue.mockResolvedValue({ loadType: 'playlist', playlist: { name: 'Lista' }, tracks: [{}, {}, {}] });
    const { text } = await run('.p <https://youtu.be/abc>', { voice: 'v' });
    expect(enqueue.mock.calls[0]![2]).toBe('https://youtu.be/abc');
    expect(text).toContain('Añadidas 3 canciones de **Lista**');
  });

  it('.play explica por qué no puede sonar', async () => {
    expect((await run('.play x')).text).toContain('Entra primero');
    expect((await run('.play x', { voice: 'v', canSpeak: false })).text).toContain('Conectar y Hablar');
    playingIn = 'otro';
    expect((await run('.play x', { voice: 'v' })).text).toContain('mi mismo canal');
    playingIn = null;
    lavalinkReady = false;
    expect((await run('.play x', { voice: 'v' })).text).toContain('servidor de música');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('.radio pide además seguir con canciones parecidas', async () => {
    const { text } = await run('.radio mi canción', { voice: 'v' });
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ id: 'v' }), '42', 'mi canción', 'u', true);
    expect(text).toContain('Añadida: **Canción**. Cuando acabe la cola, seguiré con canciones parecidas.');
    expect((await run('.radio', { voice: 'v' })).text).toContain('Se usa así');
  });

  it('.play avisa si no encuentra nada o si falla la carga', async () => {
    enqueue.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('bloqueado'));
    expect((await run('.play x', { voice: 'v' })).text).toContain('No he encontrado nada');
    expect((await run('.play x', { voice: 'v' })).text).toContain('No he podido cargar');
  });

  it('.salta y .stop solo funcionan con música y desde el mismo canal', async () => {
    expect((await run('.salta', { voice: 'v' })).text).toContain('No está sonando nada');
    expect((await run('.stop', { voice: 'v' })).text).toContain('No está sonando nada');
    playingIn = 'v';
    await run('.salta', { voice: 'otro' });
    await run('.stop', { voice: 'otro' });
    expect(skip).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
    await run('.salta', { voice: 'v' });
    await run('.para', { voice: 'v' });
    expect(skip).toHaveBeenCalledWith(0, false);
    expect(destroy).toHaveBeenCalledOnce();
  });
});

it('.pausa y .sigue no repiten lo que ya está hecho', async () => {
  playingIn = 'v';
  await run('.sigue', { voice: 'v' });
  expect(controls.resume).not.toHaveBeenCalled();
  expect((await run('.pausa', { voice: 'v' })).text).toContain('En pausa.');
  paused = true;
  await run('.pausa', { voice: 'v' });
  expect(controls.pause).toHaveBeenCalledOnce();
  expect((await run('.sigue', { voice: 'v' })).text).toContain('Sigue la música.');
  expect(controls.resume).toHaveBeenCalledOnce();
});

it('.cola enseña diez canciones y cuántas faltan, aunque no estés en el canal de voz', async () => {
  expect((await run('.cola')).text).toContain('No está sonando nada');
  playingIn = 'v';
  expect((await run('.cola')).text).toContain('Actual · 0:05\\n\\n1. Canción 1 · 1:01\\n2. Canción 2 · 1:01"');
  waiting = Array.from({ length: 13 }, (_, i) => ({ info: { title: `C${i + 1}`, duration: 0 } }));
  const { text } = await run('.cola');
  expect(text).toContain('10. C10 · 0:00\\n… y 3 más');
  expect(text).not.toContain('C11');
  waiting = [];
  expect((await run('.cola')).text).toContain('No hay más canciones');
});

it('.volumen cambia el volumen y lo recuerda', async () => {
  expect((await run('.volumen')).text).toContain('Volumen: 60 %');
  expect((await run('.volumen 30', { voice: 'v' })).text).toContain('No está sonando nada');
  playingIn = 'v';
  for (const wrong of ['101', '-5', 'alto', '1.5']) expect((await run(`.volumen ${wrong}`, { voice: 'v' })).text).toContain('Se usa así');
  expect(controls.setVolume).not.toHaveBeenCalled();
  expect((await run('.volumen 30', { voice: 'v' })).text).toContain('Volumen: 30 %');
  expect(controls.setVolume).toHaveBeenCalledExactlyOnceWith(30);
  expect(store.guild('g').volume).toBe(30);
});

it('.quita saca de la cola la canción con ese número', async () => {
  playingIn = 'v';
  remove.mockReset().mockResolvedValueOnce({ info: { title: 'Fuera' } }).mockResolvedValueOnce(null);
  expect((await run('.quita 2', { voice: 'v' })).text).toContain('Quitada de la cola: **Fuera**');
  expect(remove).toHaveBeenCalledExactlyOnceWith(expect.anything(), 2);
  expect((await run('.quita 99', { voice: 'v' })).text).toContain('con `.cola`');
  for (const wrong of ['', 'x', '-1', '1.5']) expect((await run(`.quita ${wrong}`, { voice: 'v' })).text).toContain('Se usa así: `.quita <número>`');
  expect((await run('.quita 1', { voice: 'otro' })).text).toContain('mi mismo canal');
  expect(remove).toHaveBeenCalledTimes(2);
});

it('.mezcla baraja solo desde el mismo canal de voz', async () => {
  playingIn = 'v';
  shuffle.mockReset().mockResolvedValue(2);
  expect((await run('.mezcla', { voice: 'otro' })).text).toContain('mi mismo canal');
  expect(shuffle).not.toHaveBeenCalled();
  expect((await run('.shuffle', { voice: 'v' })).text).toContain('He mezclado las 2 canciones');
});

describe('.canalmusica', () => {
  it('limita la música a ese canal, y solo la música', async () => {
    moveCard.mockReset();
    expect((await run('.canalmusica <#42>', { channelId: '7' })).text).toContain('solo funciona en <#42>');
    expect(moveCard).toHaveBeenCalledExactlyOnceWith('g', '42');
    for (const command of ['.play x', '.radio x', '.salta', '.mezcla', '.pausa', '.sigue', '.cola', '.quita 1', '.volumen', '.stop']) {
      expect((await run(command, { voice: 'v', channelId: '7' })).text).toContain('tienes que ir a <#42>');
    }
    expect(enqueue).not.toHaveBeenCalled();
    expect((await run('.play x', { voice: 'v' })).text).toContain('Añadida');
    expect((await run('.parche', { channelId: '7' })).text).toContain('19.2');

    // Se puede quitar desde cualquier canal.
    await run('.canalmusica no', { channelId: '7' });
    expect((await run('.play x', { voice: 'v', channelId: '7' })).text).toContain('Añadida');
  });

  it('rechaza a quien no administra, los canales sin permiso y el uso incorrecto', async () => {
    expect((await run('.canalmusica <#42>', { admin: false })).text).toContain('Necesitas ser admin');
    expect((await run('.canalmusica <#42>', { canWrite: false })).text).toContain('No puedo usar ese canal');
    expect((await run('.canalmusica <#99>')).text).toContain('No puedo usar ese canal');
    expect((await run('.canalmusica')).text).toContain('Se usa así');
    expect(store.guild('g').musicChannelId).toBeNull();
  });
});

it('.ayuda cabe en los límites de Discord', async () => {
  const { reply } = await run('.ayuda');
  const fields = reply.mock.calls[0]![0].embeds[0].data.fields as { value: string }[];
  expect(fields).toHaveLength(3);
  for (const { value } of fields) expect(value.length).toBeLessThanOrEqual(1024);
});
