import type { GuildMember, SlashCommandBuilder, VoiceBasedChannel } from 'discord.js';
import type { Player, RepeatMode, SearchResult } from 'lavalink-client';
import type { Effect } from '../music/effects.js';
import { type EnqueueMode, MAX_QUEUE, Music } from '../music/music.js';
import { formatDuration, joinNames, queueEmbed, shortTitle } from '../ui.js';
import type { Translate } from '../i18n/index.js';
import { channelOptions, TEXT_CHANNELS, usableChannel } from './channel.js';
import { type Command, type Context, UserError } from './types.js';

/** Con más, cada uno sonaría muy de vez en cuando y no cabrían en la tarjeta. */
const MAX_ARTISTS = 8;

const REPEAT_REPLIES = { track: 'music.repeatTrackOn', queue: 'music.repeatQueueOn', off: 'music.repeatOff' } as const;

/** Canal de voz de quien usa el comando; si el bot ya está en uno, tiene que ser el mismo. */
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

/** El canal de voz donde añadir canciones, comprobando antes que se pueda. */
export function readyChannel({ interaction: { guildId, member }, music }: Context): VoiceBasedChannel {
  const channel = voiceChannel(music, guildId, member);
  if (!music.ready) throw new UserError('music.offline');
  if (!Music.canJoin(channel)) throw new UserError('music.noPermission');
  if (music.room(guildId) === 0) throw new UserError('music.queueFull', { max: String(MAX_QUEUE) });
  return channel;
}

/** Busca lo escrito y lo añade a la cola. */
async function enqueue(context: Context, option: 'cancion' | 'artista' = 'cancion', mode?: EnqueueMode) {
  const { interaction: { channelId, options, user }, music } = context;
  const channel = readyChannel(context);
  // Discord deja poner <enlace> para que no salga la vista previa.
  const query = options.getString(option, true).trim().replace(/^<(https?:\/\/\S+)>$/, '$1');
  const result = await music.enqueue(channel, channelId, query, user.id, mode).catch((error) => {
    console.error('No se pudo cargar la canción:', error);
    throw new UserError('music.loadFailed');
  });
  if (!result) throw new UserError(mode === 'artist' ? 'music.artistUnknown' : 'music.notFound');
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

function artistOption(builder: SlashCommandBuilder, t: Translate) {
  return builder.addStringOption((option) => option.setName('artista').setDescription(t('option.artist')).setMaxLength(100).setRequired(true));
}

function songOption(builder: SlashCommandBuilder, t: Translate) {
  return builder.addStringOption((option) => option.setName('cancion').setDescription(t('option.song')).setMaxLength(500).setRequired(true));
}

/** "1:30" y "90" son 90 000 ms; null si no es un momento. */
function readTime(text: string): number | null {
  if (!/^\d{1,5}(:[0-5]?\d){0,2}$/.test(text)) return null;
  return text.split(':').reduce((total, part) => total * 60 + Number(part), 0) * 1000;
}

export const musicCommands: Command[] = [
  {
    name: 'play',
    group: 'music',
    help: 'help.play',
    options: songOption,
    slow: true,
    async run(context) {
      const result = await enqueue(context);
      const title = resultTitle(result);
      const { reply, t } = context;
      await reply(
        result.loadType === 'playlist' ? t('music.queuedMany', { count: result.tracks.length, title }) : t('music.queued', { title }),
      );
    },
  },
  {
    name: 'siguiente',
    group: 'music',
    help: 'help.siguiente',
    options: songOption,
    slow: true,
    async run(context) {
      const { interaction, music, reply, t } = context;
      const player = music.player(interaction.guildId);
      // Sin nada puesto, suena ya.
      const waits = Boolean(player?.queue.current);
      const result = await enqueue(context, 'cancion', 'next');
      const key = !waits ? 'music.queued' : player!.repeatMode === 'track' ? 'music.queuedNextRepeating' : 'music.queuedNext';
      await reply(t(key, { title: shortTitle(result.tracks[0]?.info.title ?? '?') }));
    },
  },
  {
    name: 'radio',
    group: 'music',
    help: 'help.radio',
    options: songOption,
    slow: true,
    async run(context) {
      const result = await enqueue(context, 'cancion', 'similar');
      await context.reply(context.t('music.radioStart', { title: resultTitle(result) }));
    },
  },
  {
    name: 'radio-artista',
    group: 'music',
    help: 'help.radio-artista',
    options: artistOption,
    slow: true,
    async run(context) {
      const result = await enqueue(context, 'artista', 'artist');
      await context.reply(context.t('music.radioArtistStart', { artist: shortTitle(result.artist ?? '?'), title: resultTitle(result) }));
    },
  },
  {
    name: 'radio-añadir',
    group: 'music',
    help: 'help.radio-añadir',
    options: artistOption,
    slow: true,
    async run({ interaction, music, prefix, reply, settings, t }) {
      const player = activePlayer(music, interaction.guildId, interaction.member);
      const artists = music.radioArtists(player);
      if (!artists) throw new UserError('music.noArtistRadio', { radio: `/${prefix}radio-artista` });
      if (artists.length >= MAX_ARTISTS) throw new UserError('music.artistsFull', { max: String(MAX_ARTISTS) });
      const result = await music.addArtist(player, interaction.options.getString('artista', true).trim()).catch((error) => {
        console.error('No se pudo buscar al artista:', error);
        throw new UserError('music.loadFailed');
      });
      if (!result) throw new UserError('music.artistUnknown');
      const artist = shortTitle(result.name);
      if (!result.added) throw new UserError('music.artistRepeated', { artist });
      await reply(t('music.artistAdded', { artist, artists: joinNames([...artists, result.name].map(shortTitle), settings.locale) }));
    },
  },
  {
    name: 'salta',
    group: 'music',
    help: 'help.salta',
    async run({ interaction, reply, music, t }) {
      // false: con una sola canción en la cola, saltar equivale a terminar.
      await activePlayer(music, interaction.guildId, interaction.member).skip(0, false);
      await reply(t('music.skipped'));
    },
  },
  {
    name: 'adelanta',
    group: 'music',
    help: 'help.adelanta',
    options: (builder, t) =>
      builder.addStringOption((option) => option.setName('momento').setDescription(t('option.moment')).setMaxLength(10).setRequired(true)),
    async run({ interaction, reply, music, t }) {
      const player = activePlayer(music, interaction.guildId, interaction.member);
      const { duration = 0, isSeekable, isStream, title = '?' } = player.queue.current!.info;
      if (!isSeekable || isStream) throw new UserError('music.notSeekable');
      const moment = readTime(interaction.options.getString('momento', true).trim());
      if (moment === null) throw new UserError('music.momentUnknown');
      if (moment >= duration) throw new UserError('music.momentLate', { duration: formatDuration(duration) });
      await player.seek(moment);
      await reply(t('music.seeked', { title: shortTitle(title), moment: formatDuration(moment) }));
    },
  },
  {
    name: 'pausa',
    group: 'music',
    help: 'help.pausa',
    async run({ interaction, reply, music, t }) {
      const player = activePlayer(music, interaction.guildId, interaction.member);
      if (!player.paused) await player.pause();
      await reply(t('music.pausedNow'));
    },
  },
  {
    name: 'sigue',
    group: 'music',
    help: 'help.sigue',
    async run({ interaction, reply, music, t }) {
      const player = activePlayer(music, interaction.guildId, interaction.member);
      if (player.paused) await player.resume();
      await reply(t('music.resumed'));
    },
  },
  {
    name: 'cola',
    group: 'music',
    help: 'help.cola',
    async run({ interaction, reply, music, t }) {
      const player = music.player(interaction.guildId);
      if (!player?.queue.current) throw new UserError('music.nothing');
      const { current, tracks } = player.queue;
      await reply({ embeds: [queueEmbed(t, current.info, tracks.map((track) => track.info), player.repeatMode)] });
    },
  },
  {
    name: 'quita',
    group: 'music',
    help: 'help.quita',
    options: (builder, t) =>
      builder.addIntegerOption((option) => option.setName('numero').setDescription(t('option.position')).setMinValue(1).setRequired(true)),
    async run({ interaction, reply, music, prefix, t }) {
      const player = activePlayer(music, interaction.guildId, interaction.member);
      const removed = await music.remove(player, interaction.options.getInteger('numero', true));
      if (!removed) throw new UserError('music.removeUnknown', { queue: `/${prefix}cola` });
      await reply(t('music.removed', { title: shortTitle(removed.info.title ?? '?') }));
    },
  },
  {
    name: 'volumen',
    group: 'music',
    help: 'help.volumen',
    options: (builder, t) =>
      builder.addIntegerOption((option) => option.setName('nivel').setDescription(t('option.volume')).setMinValue(0).setMaxValue(100)),
    async run({ interaction, reply, music, settings, store, t }) {
      const volume = interaction.options.getInteger('nivel');
      if (volume === null) {
        await reply(t('music.volume', { volume: settings.volume }));
        return;
      }
      await activePlayer(music, interaction.guildId, interaction.member).setVolume(volume);
      store.setVolume(interaction.guildId, volume);
      await reply(t('music.volume', { volume }));
    },
  },
  {
    name: 'mezcla',
    group: 'music',
    help: 'help.mezcla',
    async run({ interaction, reply, music, t }) {
      const count = await shuffleQueue(music, activePlayer(music, interaction.guildId, interaction.member));
      await reply(t('music.shuffled', { count }));
    },
  },
  {
    name: 'repite',
    group: 'music',
    help: 'help.repite',
    options: (builder, t) =>
      builder.addStringOption((option) =>
        option
          .setName('modo')
          .setDescription(t('option.repeat'))
          .setRequired(true)
          .addChoices(
            { name: t('option.repeatTrack'), value: 'track' },
            { name: t('option.repeatQueue'), value: 'queue' },
            { name: t('option.repeatOff'), value: 'off' },
          ),
      ),
    async run({ interaction, reply, music, t }) {
      const player = activePlayer(music, interaction.guildId, interaction.member);
      const mode = interaction.options.getString('modo', true) as RepeatMode;
      await music.repeat(player, mode);
      await reply(t(REPEAT_REPLIES[mode], { title: shortTitle(player.queue.current?.info.title ?? '?') }));
    },
  },
  {
    name: 'efecto',
    group: 'music',
    help: 'help.efecto',
    options: (builder, t) =>
      builder.addStringOption((option) =>
        option
          .setName('efecto')
          .setDescription(t('option.effect'))
          .setRequired(true)
          .addChoices(
            ...(['nightcore', 'bass', 'slow'] satisfies Effect[]).map((value) => ({ name: t(`effect.${value}`), value })),
            { name: t('option.effectOff'), value: 'off' },
          ),
      ),
    async run({ interaction, reply, music, t }) {
      const player = activePlayer(music, interaction.guildId, interaction.member);
      const value = interaction.options.getString('efecto', true) as Effect | 'off';
      await music.effect(player, value === 'off' ? null : value);
      await reply(value === 'off' ? t('effect.off') : t('effect.on', { effect: t(`effect.${value}`) }));
    },
  },
  {
    name: 'stop',
    group: 'music',
    help: 'help.stop',
    async run({ interaction, reply, music, t }) {
      const player = music.player(interaction.guildId);
      if (!player) throw new UserError('music.nothing');
      voiceChannel(music, interaction.guildId, interaction.member);
      await player.destroy();
      await reply(t('music.stopped'));
    },
  },
  {
    name: 'canalmusica',
    help: 'help.canalmusica',
    options: channelOptions(TEXT_CHANNELS, 'option.musicPick', 'option.musicClear'),
    admin: true,
    async run({ interaction, reply, settings, store, music, t }) {
      const { guildId, options } = interaction;
      if (options.getSubcommand() === 'quitar') {
        store.setMusicChannel(guildId, null);
        const { commandChannelId } = settings;
        if (commandChannelId) music.moveCard(guildId, commandChannelId);
        await reply(commandChannelId ? t('music.channelShared', { channel: `<#${commandChannelId}>` }) : t('music.channelOff'));
        return;
      }
      const channel = usableChannel(interaction);
      store.setMusicChannel(guildId, channel.id);
      music.moveCard(guildId, channel.id);
      await reply(t('music.channelSet', { channel: `<#${channel.id}>` }));
    },
  },
];
