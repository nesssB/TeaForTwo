import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { patchEmbed } from '../ui.js';
import { channelOptions } from './channel.js';
import { type Command, UserError } from './types.js';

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
    slow: true,
    async run({ reply, settings, fetchPatch, t }) {
      const patch = await fetchPatch(settings.locale).catch((error) => {
        console.error('No se pudo consultar el parche de TFT:', error);
        throw new UserError('patch.failed');
      });
      await reply({ embeds: [patchEmbed(t, patch)] });
    },
  },
  {
    name: 'canalparches',
    help: 'help.canalparches',
    options: channelOptions([ChannelType.GuildText, ChannelType.GuildAnnouncement], 'option.patchPick', 'option.patchClear'),
    admin: true,
    slow: true,
    async run({ interaction, reply, settings, store, fetchPatch, checkPatches, t }) {
      const { client, guildId, options } = interaction;
      if (options.getSubcommand() === 'quitar') {
        store.setPatchChannel(guildId, null);
        await reply(t('patch.channelOff'));
        return;
      }
      const channel = options.getChannel('canal', true, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
      if (!channel.permissionsFor(client.user)?.has(NEEDED)) throw new UserError('patch.channelBad');

      const patch = await fetchPatch(settings.locale).catch((error) => {
        console.error('No se pudo consultar el parche de TFT:', error);
        return null;
      });
      // Enseña ya el parche actual, para comprobar que el canal funciona.
      const sent = patch && (await channel.send({ content: t('patch.welcome'), embeds: [patchEmbed(t, patch)] }));
      store.setPatchChannel(guildId, channel.id);
      if (patch && sent) store.setLastPatch(guildId, patch.version, sent.id);
      await reply(t('patch.channelSet', { channel: `<#${channel.id}>` }));
      // Abre el hilo si este parche ya tiene actualizaciones intermedias.
      await checkPatches();
    },
  },
];
