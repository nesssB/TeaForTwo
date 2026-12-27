import { DiscordjsErrorCodes, type Message } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { handleMessage, parseCommand } from '../src/commands/index.js';
import { loadConfig } from '../src/config.js';
import { translator } from '../src/i18n/index.js';
import { explainStartupError } from '../src/startupError.js';

function fakeMessage(content: string, { bot = false, guild = true } = {}) {
  const reply = vi.fn().mockResolvedValue(undefined);
  return { reply, message: { content, author: { bot }, inGuild: () => guild, reply } as unknown as Message };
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

describe('handleMessage', () => {
  it('responde a .ayuda con la lista de comandos', async () => {
    const { message, reply } = fakeMessage('.ayuda');
    await handleMessage(message);
    expect(JSON.stringify(reply.mock.calls[0])).toContain('`.ayuda` Muestra esta ayuda');
  });

  it('no responde a otros bots ni a mensajes privados', async () => {
    for (const options of [{ bot: true }, { guild: false }]) {
      const { message, reply } = fakeMessage('.ayuda', options);
      await handleMessage(message);
      expect(reply).not.toHaveBeenCalled();
    }
  });
});

it('usa español si el idioma no existe', () => {
  expect(translator('xx')('help.ayuda')).toBe('Muestra esta ayuda');
});

it('avisa si falta el token', () => {
  expect(() => loadConfig({})).toThrow('DISCORD_TOKEN');
});

it('explica los fallos de arranque habituales', () => {
  expect(explainStartupError(new Error('Used disallowed intents'))).toContain('Message Content Intent');
  const invalid = Object.assign(new Error('An invalid token was provided.'), { code: DiscordjsErrorCodes.TokenInvalid });
  expect(explainStartupError(invalid)).toContain('DISCORD_TOKEN');
});
