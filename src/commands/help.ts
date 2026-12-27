import { EmbedBuilder } from 'discord.js';
import { COLORS } from '../ui.js';
import { commands, usageOf } from './index.js';
import type { Command } from './types.js';

export const helpCommand: Command = {
  name: 'ayuda',
  aliases: ['help'],
  help: 'help.ayuda',
  async run({ message, settings, t }) {
    const list = (admin: boolean) =>
      commands
        .filter((command) => Boolean(command.admin) === admin)
        .map((command) => `\`${usageOf(command, settings.prefix, t)}\` ${t(command.help)}`)
        .join('\n');
    const embed = new EmbedBuilder()
      .setColor(COLORS.primary)
      .setTitle(t('help.title'))
      .addFields({ name: t('help.general'), value: list(false) }, { name: t('help.admin'), value: list(true) })
      .setFooter({ text: t('help.legal') });
    await message.reply({ embeds: [embed] });
  },
};
