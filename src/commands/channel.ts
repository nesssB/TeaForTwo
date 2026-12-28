import { ChannelType, type GuildTextChannelType, PermissionFlagsBits, type SlashCommandBuilder } from 'discord.js';
import type { GuildSettings } from '../db/store.js';
import type { MessageKey, Translate } from '../i18n/index.js';
import { type Command, type Context, UserError } from './types.js';

/** Donde se pueden usar comandos. También vale el chat de un canal de voz. */
export const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildStageVoice] as const;

const NEEDED = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.ReadMessageHistory,
];

/** El canal elegido, comprobando que el bot pueda escribir en él. */
export function usableChannel({ client, options }: Context['interaction']) {
  const channel = options.getChannel('canal', true, TEXT_CHANNELS);
  if (!channel.permissionsFor(client.user)?.has(NEEDED)) throw new UserError('error.channelBad');
  return channel;
}

/** Si hay un canal elegido para ese comando y no es este, dice cuál es. Los de administración valen en todos. */
export function checkChannel({ commandChannelId, musicChannelId }: GuildSettings, { admin, group }: Pick<Command, 'admin' | 'group'>, channelId: string | null): void {
  if (admin) return;
  const ownMusic = group === 'music' ? musicChannelId : null;
  const wanted = ownMusic ?? commandChannelId;
  if (wanted && wanted !== channelId) throw new UserError(ownMusic ? 'music.wrongChannel' : 'error.wrongChannel', { channel: `<#${wanted}>` });
}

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
