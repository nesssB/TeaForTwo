import { type GuildMember, PermissionFlagsBits, type VoiceBasedChannel } from 'discord.js';
import type { Player, SearchResult } from 'lavalink-client';
import { MAX_QUEUE, Music } from '../music/music.js';
import { queueEmbed, shortTitle } from '../ui.js';
import { channelArg, type Command, type Context, UsageError, UserError } from './types.js';

const NEEDED = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.ReadMessageHistory,
];

/** Canal de voz de quien escribe; si el bot ya está en uno, tiene que ser el mismo. */
function voiceChannel(music: Music, guildId: string, member: GuildMember | null): VoiceBasedChannel {
  const channel = member?.voice.channel;
  if (!channel) throw new UserError('music.joinVoice');
  const player = music.player(guildId);
  if (player?.voiceChannelId && player.voiceChannelId !== channel.id) throw new UserError('music.sameVoice');
  return channel;
}

export function activePlayer(music: Music, guildId: string, member: GuildMember | null): Player {
  const player = music.player(guildId);
  if (!player?.queue.current) throw new UserError('music.nothing');
  voiceChannel(music, guildId, member);
  return player;
}

/** Busca lo escrito y lo añade a la cola, comprobando antes que se pueda. */
async function enqueue({ message, args, music }: Context, radio = false): Promise<SearchResult> {
  if (!args) throw new UsageError();
  const channel = voiceChannel(music, message.guildId, message.member);
  if (!music.ready) throw new UserError('music.offline');
  if (!Music.canJoin(channel)) throw new UserError('music.noPermission');
  if (music.room(message.guildId) === 0) throw new UserError('music.queueFull', { max: String(MAX_QUEUE) });
  // Discord deja poner <enlace> para que no salga la vista previa.
  const query = args.replace(/^<(https?:\/\/\S+)>$/, '$1');
  const result = await music.enqueue(channel, message.channelId, query, message.author.id, radio).catch((error) => {
    console.error('No se pudo cargar la canción:', error);
    throw new UserError('music.loadFailed');
  });
  if (!result) throw new UserError('music.notFound');
  return result;
}

function resultTitle(result: SearchResult): string {
  return shortTitle((result.loadType === 'playlist' ? result.playlist?.name : result.tracks[0]?.info.title) ?? '?');
}

/** Baraja la cola y devuelve cuántas canciones hay en ella. */
export async function shuffleQueue(music: Music, player: Player): Promise<number> {
  if (player.queue.tracks.length < 2) throw new UserError('music.shuffleFew');
  return music.shuffle(player);
}

export const musicCommands: Command[] = [
  {
    name: 'play',
    aliases: ['p'],
    group: 'music',
    help: 'help.play',
    usage: 'usage.play',
    async run(context) {
      const result = await enqueue(context);
      const title = resultTitle(result);
      const { message, t } = context;
      await message.reply(
        result.loadType === 'playlist' ? t('music.queuedMany', { count: result.tracks.length, title }) : t('music.queued', { title }),
      );
    },
  },
  {
    name: 'radio',
    group: 'music',
    help: 'help.radio',
    usage: 'usage.play',
    async run(context) {
      const result = await enqueue(context, true);
      await context.message.reply(context.t('music.radioStart', { title: resultTitle(result) }));
    },
  },
  {
    name: 'salta',
    aliases: ['skip'],
    group: 'music',
    help: 'help.salta',
    async run({ message, music, t }) {
      // false: con una sola canción en la cola, saltar equivale a terminar.
      await activePlayer(music, message.guildId, message.member).skip(0, false);
      await message.reply(t('music.skipped'));
    },
  },
  {
    name: 'pausa',
    aliases: ['pause'],
    group: 'music',
    help: 'help.pausa',
    async run({ message, music, t }) {
      const player = activePlayer(music, message.guildId, message.member);
      if (!player.paused) await player.pause();
      await message.reply(t('music.pausedNow'));
    },
  },
  {
    name: 'sigue',
    aliases: ['resume'],
    group: 'music',
    help: 'help.sigue',
    async run({ message, music, t }) {
      const player = activePlayer(music, message.guildId, message.member);
      if (player.paused) await player.resume();
      await message.reply(t('music.resumed'));
    },
  },
  {
    name: 'cola',
    aliases: ['queue'],
    group: 'music',
    help: 'help.cola',
    async run({ message, music, t }) {
      const queue = music.player(message.guildId)?.queue;
      if (!queue?.current) throw new UserError('music.nothing');
      await message.reply({ embeds: [queueEmbed(t, queue.current.info, queue.tracks.map((track) => track.info))] });
    },
  },
  {
    name: 'quita',
    aliases: ['remove'],
    group: 'music',
    help: 'help.quita',
    usage: 'usage.quita',
    async run({ message, args, music, settings, t }) {
      if (!/^\d{1,4}$/.test(args)) throw new UsageError();
      const player = activePlayer(music, message.guildId, message.member);
      const removed = await music.remove(player, Number(args));
      if (!removed) throw new UserError('music.removeUnknown', { queue: `${settings.prefix}cola` });
      await message.reply(t('music.removed', { title: shortTitle(removed.info.title ?? '?') }));
    },
  },
  {
    name: 'volumen',
    aliases: ['volume'],
    group: 'music',
    help: 'help.volumen',
    usage: 'usage.volumen',
    async run({ message, args, music, settings, store, t }) {
      if (!args) {
        await message.reply(t('music.volume', { volume: settings.volume }));
        return;
      }
      const match = /^(\d{1,3})\s*%?$/.exec(args);
      const volume = Number(match?.[1]);
      if (!match || volume > 100) throw new UsageError();
      await activePlayer(music, message.guildId, message.member).setVolume(volume);
      store.setVolume(message.guildId, volume);
      await message.reply(t('music.volume', { volume }));
    },
  },
  {
    name: 'mezcla',
    aliases: ['shuffle'],
    group: 'music',
    help: 'help.mezcla',
    async run({ message, music, t }) {
      const count = await shuffleQueue(music, activePlayer(music, message.guildId, message.member));
      await message.reply(t('music.shuffled', { count }));
    },
  },
  {
    name: 'stop',
    aliases: ['para'],
    group: 'music',
    help: 'help.stop',
    async run({ message, music, t }) {
      const player = music.player(message.guildId);
      if (!player) throw new UserError('music.nothing');
      voiceChannel(music, message.guildId, message.member);
      await player.destroy();
      await message.reply(t('music.stopped'));
    },
  },
  {
    name: 'canalmusica',
    help: 'help.canalmusica',
    usage: 'usage.canalmusica',
    admin: true,
    async run({ message, args, store, music, t }) {
      if (args.toLowerCase() === 'no') {
        store.setMusicChannel(message.guildId, null);
        await message.reply(t('music.channelOff'));
        return;
      }
      const channel = message.guild.channels.cache.get(channelArg(args));
      // También vale el chat de un canal de voz.
      const usable = channel?.isTextBased() && !channel.isThread();
      if (!usable || !channel.permissionsFor(message.client.user)?.has(NEEDED)) throw new UserError('music.channelBad');
      store.setMusicChannel(message.guildId, channel.id);
      music.moveCard(message.guildId, channel.id);
      await message.reply(t('music.channelSet', { channel: `<#${channel.id}>` }));
    },
  },
];
