import { EmbedBuilder } from 'discord.js';
import { COLORS } from '../ui.js';
import { commands, usageOf } from './index.js';
import type { Command } from './types.js';

/** Texto que admite Discord en cada campo de una tarjeta. */
const MAX_FIELD = 1024;

/** Las líneas en un campo o, si no caben, en varios seguidos; solo el primero lleva título. */
function fields(name: string, lines: string[]) {
  const values: string[] = [];
  for (const line of lines) {
    const longer = values.length > 0 ? `${values.at(-1)}\n${line}` : line;
    if (values.length > 0 && longer.length <= MAX_FIELD) values[values.length - 1] = longer;
    else values.push(line);
  }
  // Discord no admite títulos vacíos: el segundo lleva un espacio invisible.
  return values.map((value, i) => ({ name: i === 0 ? name : '\u200b', value }));
}

export const helpCommand: Command = {
  name: 'ayuda',
  help: 'help.ayuda',
  async run({ prefix, reply, t }) {
    const section = (name: string, wanted: 'general' | 'music' | 'admin') =>
      fields(
        name,
        commands
          .filter((command) => (command.admin ? 'admin' : (command.group ?? 'general')) === wanted)
          .map((command) => `\`${usageOf(command, prefix, t)}\` ${t(command.help)}`),
      );
    const embed = new EmbedBuilder()
      .setColor(COLORS.primary)
      .setTitle(t('help.title'))
      .addFields(...section(t('help.general'), 'general'), ...section(t('help.music'), 'music'), ...section(t('help.admin'), 'admin'))
      .setFooter({ text: t('help.legal') });
    await reply({ embeds: [embed] });
  },
};
