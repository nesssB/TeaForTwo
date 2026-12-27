import type { Message } from 'discord.js';
import { translator } from '../i18n/index.js';
import { helpCommand } from './help.js';
import type { Command } from './types.js';

const PREFIX = '.';
const LOCALE = 'es';

export const commands: Command[] = [helpCommand];

/** Separa ".play algo" en comando y argumentos. "...", ".5" o un comando desconocido devuelven null. */
export function parseCommand(content: string, prefix: string): { command: Command; args: string } | null {
  if (!content.startsWith(prefix)) return null;
  const match = /^([a-z]+)(?:\s+([\s\S]*))?$/i.exec(content.slice(prefix.length));
  const name = match?.[1]?.toLowerCase();
  const command = name && commands.find((candidate) => candidate.name === name || candidate.aliases?.includes(name));
  return command ? { command, args: (match?.[2] ?? '').trim() } : null;
}

export async function handleMessage(message: Message): Promise<void> {
  if (message.author.bot || !message.inGuild()) return;
  const parsed = parseCommand(message.content, PREFIX);
  if (!parsed) return;
  const t = translator(LOCALE);
  try {
    await parsed.command.run({ message, args: parsed.args, prefix: PREFIX, t });
  } catch (error) {
    console.error(`Error en ${parsed.command.name}:`, error);
    await message.reply(t('error.unexpected')).catch((failure) => console.error('No se pudo responder:', failure));
  }
}
