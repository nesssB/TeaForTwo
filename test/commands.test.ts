import { ChannelType, DiscordjsErrorCodes, type Message } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseFilter } from '../src/commands/comp.js';
import { handleMessage, parseCommand } from '../src/commands/index.js';
import { loadConfig } from '../src/config.js';
import { Store } from '../src/db/store.js';
import { translator } from '../src/i18n/index.js';
import { explainStartupError } from '../src/startupError.js';
import { CompSource } from '../src/tft/comps.js';
import type { Patch } from '../src/tft/patch.js';

const patch: Patch = { version: '19.2', url: 'https://example.com/19-2', description: 'Notas', image: null, updates: [] };
let store: Store;
const fetchPatch = vi.fn();
const checkPatches = vi.fn();
const fetchComps = vi.fn();

beforeEach(() => {
  store = new Store(':memory:');
  fetchPatch.mockReset().mockResolvedValue(patch);
  checkPatches.mockReset().mockResolvedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

async function run(content: string, { bot = false, guild = true, admin = true, canWrite = true } = {}) {
  const reply = vi.fn().mockResolvedValue(undefined);
  const send = vi.fn().mockResolvedValue({ id: 'm' });
  const channel = { id: '42', type: ChannelType.GuildText, permissionsFor: () => ({ has: () => canWrite }), send };
  const message = {
    content,
    reply,
    author: { bot },
    guildId: 'g',
    inGuild: () => guild,
    member: { permissions: { has: () => admin } },
    client: { user: {} },
    guild: { channels: { cache: new Map([['42', channel]]) } },
  } as unknown as Message;
  await handleMessage(message, { store, fetchPatch, checkPatches, comps: new CompSource(store, fetchComps) });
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
        { name: 'Una S', tier: 'S', style: 'Fast 8', champions: ['Annie'], traits: ['Beach Pop'] },
        { name: 'Una A', tier: 'A', style: null, champions: ['Ashe'], traits: [] },
      ],
      names: ['Annie', 'Ashe', 'Beach Pop'],
    });
    const { text } = await run('.compo s');
    expect(text).toContain('Una S (tier S)');
    expect(text).toContain('023f0000000000000000000000000000TFTSet19');
    expect((await run('.compo A')).text).toContain('Una A (tier A)');
    expect((await run('.compo ashe')).text).toContain('Una A (tier A)');
    expect((await run('.compo beach pop')).text).toContain('Una S (tier S)');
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
  expect(loadConfig({ DISCORD_TOKEN: 'x' }).patchCheckMinutes).toBe(15);
  expect(loadConfig({ DISCORD_TOKEN: 'x', PATCH_CHECK_MINUTES: '1' }).patchCheckMinutes).toBe(5);
});

it('explica los fallos de arranque habituales', () => {
  expect(explainStartupError(new Error('Used disallowed intents'))).toContain('Message Content Intent');
  const invalid = Object.assign(new Error('An invalid token was provided.'), { code: DiscordjsErrorCodes.TokenInvalid });
  expect(explainStartupError(invalid)).toContain('DISCORD_TOKEN');
});
