import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { patchEmbed } from '../ui.js';
import { type Command, UsageError, UserError } from './types.js';

const NEEDED = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.CreatePublicThreads,
  PermissionFlagsBits.SendMessagesInThreads,
];

export const patchCommands: Command[] = [
  {
    name: 'parche',
    help: 'help.parche',
    async run({ message, settings, fetchPatch, t }) {
      const patch = await fetchPatch(settings.locale).catch((error) => {
        console.error('No se pudo consultar el parche de TFT:', error);
        throw new UserError('patch.failed');
      });
      await message.reply({ embeds: [patchEmbed(t, patch)] });
    },
  },
  {
    name: 'canalparches',
    help: 'help.canalparches',
    usage: 'usage.canalparches',
    admin: true,
    async run({ message, args, settings, store, fetchPatch, checkPatches, t }) {
      if (args.toLowerCase() === 'no') {
        store.setPatchChannel(message.guildId, null);
        await message.reply(t('patch.channelOff'));
        return;
      }
      const id = /^<#(\d+)>$/.exec(args)?.[1];
      if (!id) throw new UsageError();
      const channel = message.guild.channels.cache.get(id);
      const isText = channel?.type === ChannelType.GuildText || channel?.type === ChannelType.GuildAnnouncement;
      if (!isText || !channel.permissionsFor(message.client.user)?.has(NEEDED)) throw new UserError('patch.channelBad');

      const patch = await fetchPatch(settings.locale).catch((error) => {
        console.error('No se pudo consultar el parche de TFT:', error);
        return null;
      });
      // Enseña ya el parche actual, para comprobar que el canal funciona.
      const sent = patch && (await channel.send({ content: t('patch.welcome'), embeds: [patchEmbed(t, patch)] }));
      store.setPatchChannel(message.guildId, channel.id);
      if (patch && sent) store.setLastPatch(message.guildId, patch.version, sent.id);
      await message.reply(t('patch.channelSet', { channel: `<#${channel.id}>` }));
      // Abre el hilo si este parche ya tiene actualizaciones intermedias.
      await checkPatches();
    },
  },
];
