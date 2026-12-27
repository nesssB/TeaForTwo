import { type Message, PermissionFlagsBits } from 'discord.js';
import { type Translate, translator } from '../i18n/index.js';
import { compCommands } from './comp.js';
import { helpCommand } from './help.js';
import { musicCommands } from './music.js';
import { patchCommands } from './patch.js';
import { type Command, type Services, UsageError, UserError } from './types.js';

export const commands: Command[] = [helpCommand, ...compCommands, ...patchCommands, ...musicCommands];

/** Cómo se escribe un comando, por ejemplo ".canalparches <#canal|no>". */
export function usageOf(command: Command, prefix: string, t: Translate): string {
  return `${prefix}${command.name}${command.usage ? ` ${t(command.usage)}` : ''}`;
}

/** Separa ".play algo" en comando y argumentos. "...", ".5" o un comando desconocido devuelven null. */
export function parseCommand(content: string, prefix: string): { command: Command; args: string } | null {
  // El móvil pone mayúscula al empezar: "Dev.play".
  if (!content.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  const match = /^([a-z]+(?:-[a-z]+)*)(?:\s+([\s\S]*))?$/i.exec(content.slice(prefix.length));
  const name = match?.[1]?.toLowerCase();
  const command = name && commands.find((candidate) => candidate.name === name || candidate.aliases?.includes(name));
  return command ? { command, args: (match?.[2] ?? '').trim() } : null;
}

export async function handleMessage(message: Message, services: Services): Promise<void> {
  if (message.author.bot || !message.inGuild()) return;
  const settings = services.store.guild(message.guildId);
  const parsed = parseCommand(message.content, settings.prefix);
  if (!parsed) return;
  const { command, args } = parsed;
  const t = translator(settings.locale);
  const turn = services.cooldown.use(message.author.id);
  if (turn === 'ignore') return;
  try {
    if (turn === 'warn') throw new UserError('error.cooldown');
    if (command.admin && !message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
      throw new UserError('error.admin');
    }
    const { musicChannelId } = settings;
    if (command.group === 'music' && musicChannelId && musicChannelId !== message.channelId) {
      throw new UserError('music.wrongChannel', { channel: `<#${musicChannelId}>` });
    }
    await command.run({ ...services, message, args, settings, t });
  } catch (error) {
    let reply = t('error.unexpected');
    if (error instanceof UserError) reply = t(error.key, error.values);
    else if (error instanceof UsageError) reply = t('error.usage', { usage: usageOf(command, settings.prefix, t) });
    else console.error(`Error en ${command.name}:`, error);
    await message.reply(reply).catch((failure) => console.error('No se pudo responder:', failure));
  }
}
