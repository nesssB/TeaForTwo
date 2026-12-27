import { EmbedBuilder } from 'discord.js';
import { COLORS } from '../ui.js';
import { commands } from './index.js';
import type { Command } from './types.js';

export const helpCommand: Command = {
  name: 'ayuda',
  aliases: ['help'],
  help: 'help.ayuda',
  async run({ message, prefix, t }) {
    const lines = commands.map((command) => `\`${prefix}${command.name}\` ${t(command.help)}`);
    const embed = new EmbedBuilder()
      .setColor(COLORS.primary)
      .setTitle(t('help.title'))
      .addFields({ name: t('help.general'), value: lines.join('\n') })
      .setFooter({ text: t('help.legal') });
    await message.reply({ embeds: [embed] });
  },
};
