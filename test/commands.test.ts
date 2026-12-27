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

  it.each(['ayuda', '...', '.', '.5', '. ayuda', '.ayudame', '.constructor'])('ignora "%s"', (content) => {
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
    expect((await run('.compo S ashe')).text).toContain('no hay ninguna composición así con ashe');
    expect((await run('.compo nadie')).text).toContain('No conozco ningún campeón ni rasgo');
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
