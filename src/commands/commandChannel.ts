import { channelOptions, TEXT_CHANNELS, usableChannel } from './channel.js';
import type { Command } from './types.js';

export const commandChannelCommand: Command = {
  name: 'canalcomandos',
  help: 'help.canalcomandos',
  options: channelOptions(TEXT_CHANNELS, 'option.commandPick', 'option.commandClear'),
  admin: true,
  async run({ interaction, reply, settings, store, music, t }) {
    const { guildId, options } = interaction;
    if (options.getSubcommand() === 'quitar') {
      store.setCommandChannel(guildId, null);
      await reply(t('commands.channelOff'));
      return;
    }
    const channel = usableChannel(interaction);
    store.setCommandChannel(guildId, channel.id);
    const { musicChannelId } = settings;
    // Sin canal propio, la música va con los demás comandos.
    if (!musicChannelId) music.moveCard(guildId, channel.id);
    const values = { channel: `<#${channel.id}>`, music: `<#${musicChannelId}>` };
    await reply(t(musicChannelId ? 'commands.channelSetMusicApart' : 'commands.channelSet', values));
  },
};
