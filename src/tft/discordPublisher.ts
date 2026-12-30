import { type Client, DiscordAPIError, type EmbedBuilder, RESTJSONErrorCodes, type SendableChannels, ThreadAutoArchiveDuration } from 'discord.js';
import { translator } from '../i18n/index.js';
import { patchEmbed, tiersEmbed, updateEmbed } from '../ui.js';
import type { Patch } from './patch.js';
import type { PatchUpdate } from './patchUpdates.js';
import type { Publisher } from './patchWatcher.js';
import type { TierChanges } from './tiers.js';

/** Publica en Discord lo que encuentra el PatchWatcher. */
export class DiscordPublisher implements Publisher {
  constructor(private readonly client: Client) {}

  async patch(channelId: string, locale: string, patch: Patch, isNew: boolean): Promise<string> {
    const channel = await this.channel(channelId);
    const t = translator(locale);
    const message = await channel.send({ content: t(isNew ? 'patch.new' : 'patch.again'), embeds: [patchEmbed(t, patch)] });
    return message.id;
  }

  update(channelId: string, messageId: string, locale: string, patch: Patch, update: PatchUpdate): Promise<boolean> {
    return this.inThread(channelId, messageId, locale, patch, updateEmbed(translator(locale), locale, patch, update));
  }

  tiers(channelId: string, messageId: string, locale: string, patch: Patch, changes: TierChanges, listPatch: string): Promise<boolean> {
    return this.inThread(channelId, messageId, locale, patch, tiersEmbed(translator(locale), changes, listPatch));
  }

  private async inThread(channelId: string, messageId: string, locale: string, patch: Patch, embed: EmbedBuilder): Promise<boolean> {
    const channel = await this.channel(channelId);
    const t = translator(locale);
    try {
      const message = await channel.messages.fetch({ message: messageId, force: true });
      // El hilo de un mensaje tiene el mismo id que el mensaje.
      const thread = message.hasThread
        ? await this.client.channels.fetch(messageId)
        : await message.startThread({
            name: t('update.thread', { version: patch.version }),
            autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
          });
      if (!thread?.isSendable()) throw new Error(`No se puede escribir en el hilo ${messageId}`);
      await thread.send({ embeds: [embed] });
      return true;
    } catch (error) {
      const missing: unknown[] = [RESTJSONErrorCodes.UnknownMessage, RESTJSONErrorCodes.UnknownChannel];
      if (error instanceof DiscordAPIError && missing.includes(error.code)) return false;
      throw error;
    }
  }

  private async channel(channelId: string): Promise<SendableChannels> {
    const channel = await this.client.channels.fetch(channelId);
    if (!channel?.isSendable()) throw new Error(`No se puede escribir en el canal ${channelId}`);
    return channel;
  }
}
