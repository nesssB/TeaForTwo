import type { GuildTextChannelType, SlashCommandBuilder } from 'discord.js';
import type { MessageKey, Translate } from '../i18n/index.js';

/** Subcomandos para elegir un canal o quitarlo: "elegir canal:#canal" y "quitar". */
export function channelOptions(types: readonly GuildTextChannelType[], pick: MessageKey, clear: MessageKey) {
  return (builder: SlashCommandBuilder, t: Translate) =>
    builder
      .addSubcommand((sub) =>
        sub
          .setName('elegir')
          .setDescription(t(pick))
          .addChannelOption((option) =>
            option.setName('canal').setDescription(t('option.channel')).addChannelTypes(...types).setRequired(true),
          ),
      )
      .addSubcommand((sub) => sub.setName('quitar').setDescription(t(clear)));
}
