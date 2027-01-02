import { type Client, Events, type MessageCreateOptions, PermissionFlagsBits, type SendableChannels, type VoiceBasedChannel } from 'discord.js';
import { LavalinkManager, type Player, type RepeatMode, type SearchResult, type Track, type UnresolvedTrack } from 'lavalink-client';
import type { Alerts } from '../alerts.js';
import type { Config } from '../config.js';
import type { Store } from '../db/store.js';
import { translator } from '../i18n/index.js';
import { joinNames, musicButtons, repeatLabel, shortTitle, trackEmbed } from '../ui.js';
import { NowPlayingCards } from './cards.js';
import { applyEffect, type Effect } from './effects.js';
import { artistsTracks, findArtist, isFromRadio, isSongBy, type Radio, remember, similarTracks } from './radio.js';

const LEAVE_AFTER_MS = 120_000;
/** Canciones que puede pedir la gente; las de la radio no cuentan. */
export const MAX_QUEUE = 500;

/** Cómo se añade algo: justo después de la que suena, o empezando una radio. Sin nada, detrás de lo que ha pedido la gente. */
export type EnqueueMode = 'next' | 'similar' | 'artist';

function isFromYouTube(track: Track | UnresolvedTrack | null): boolean {
  return track?.info.sourceName === 'youtube';
}

/** Reproduce música con Lavalink. Sale del canal de voz si se queda solo o sin canciones. */
export class Music {
  readonly cards = new NowPlayingCards();
  private readonly manager: LavalinkManager;
  /** Reproductores que siguen con canciones parecidas al acabarse la cola. */
  private readonly radios = new WeakMap<Player, Radio>();
  private readonly effects = new WeakMap<Player, Effect>();
  /** Reproductores que repiten la cola y acaban de fallar: la canción que falla no vuelve a entrar. */
  private readonly failing = new WeakSet<Player>();
  /** Canciones que han fallado: no se vuelve a ellas. */
  private readonly broken = new WeakSet<object>();
  /** Última canción con tarjeta, para no publicar otra cada vez que se repite. */
  private readonly shown = new WeakMap<Player, Track | UnresolvedTrack>();
  private readonly aloneTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly client: Client,
    private readonly store: Store,
    { host, port, password }: Config['lavalink'],
    private readonly alerts: Pick<Alerts, 'ok' | 'fail'>,
  ) {
    this.manager = new LavalinkManager({
      nodes: [{ id: 'main', host, port, authorization: password, retryAmount: Infinity, retryDelay: 10_000 }],
      sendToShard: (guildId, payload) => client.guilds.cache.get(guildId)?.shard.send(payload),
      autoSkip: true,
      catchLifeCycleRejections: true,
      playerOptions: {
        defaultSearchPlatform: 'ytsearch',
        onDisconnect: { destroyPlayer: true },
        onEmptyQueue: { destroyAfterMs: LEAVE_AFTER_MS },
      },
    });

    client.on('raw', (packet) => void this.manager.sendRawData(packet).catch(console.error));
    client.on(Events.VoiceStateUpdate, (_before, after) => this.leaveIfAlone(after.guild.id));
    this.manager.nodeManager.on('connect', () => {
      console.log('Lavalink conectado.');
      void alerts.ok('lavalink');
    });
    this.manager.nodeManager.on('error', (_node, error) => {
      console.error('Lavalink no responde:', error.message);
      void alerts.fail('lavalink', error);
    });
    this.manager.on('playerDestroy', (player) => {
      this.clearAloneTimer(player.guildId);
      this.cards.retire(player.guildId);
    });
    // Al acabar la última canción solo llega queueEnd.
    const finished = (track: Track | UnresolvedTrack | null, payload: object) => {
      if ('reason' in payload && payload.reason === 'finished' && isFromYouTube(track)) void alerts.ok('youtube');
    };
    this.manager.on('queueEnd', (player, track, payload) => {
      finished(track, payload);
      this.failing.delete(player);
      player.repeatMode = 'off';
      this.cards.retire(player.guildId);
    });
    this.manager.on('trackEnd', (player, track, payload) => {
      finished(track, payload);
      if (this.failing.delete(player)) player.repeatMode = 'queue';
    });
    this.manager.on('playerPaused', (player) => this.refreshCard(player));
    this.manager.on('playerResumed', (player) => this.refreshCard(player));
    this.manager.on('trackStart', (player, track) => {
      if (!track || this.shown.get(player) !== track || !this.cards.has(player.guildId)) this.showCard(player);
      if (!track) return;
      this.shown.set(player, track);
      const radio = this.radios.get(player);
      if (radio) remember(radio, track);
      this.keepRadioGoing(player);
    });
    this.manager.on('trackStuck', (player, track, { thresholdMs }) => {
      this.dropFromRepeat(player);
      if (track) this.broken.add(track);
      if (isFromYouTube(track)) void alerts.fail('youtube', new Error(`La canción se ha quedado parada ${thresholdMs} ms`));
    });
    this.manager.on('trackError', (player, track, payload) => {
      this.dropFromRepeat(player);
      if (track) this.broken.add(track);
      console.error('Error al reproducir:', payload.exception);
      if (isFromYouTube(track)) void alerts.fail('youtube', payload.exception);
      const t = translator(this.store.guild(player.guildId).locale);
      this.say(player, { content: t('music.trackFailed', { title: shortTitle(track?.info.title ?? '?') }) });
    });
  }

  async init(): Promise<void> {
    await this.manager.init({ id: this.client.user!.id, username: this.client.user!.username });
  }

  get ready(): boolean {
    return this.manager.useable;
  }

  player(guildId: string): Player | undefined {
    return this.manager.getPlayer(guildId);
  }

  /** Cuántas canciones más se pueden pedir. */
  room(guildId: string): number {
    const waiting = this.player(guildId)?.queue.tracks.filter((track) => !isFromRadio(track)).length ?? 0;
    return Math.max(0, MAX_QUEUE - waiting);
  }

  static canJoin(channel: VoiceBasedChannel): boolean {
    const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak];
    return channel.permissionsFor(channel.client.user)?.has(needed) ?? false;
  }

  /**
   * Busca y encola lo que quepa. Devuelve el resultado, con solo las canciones encoladas, o null si no había nada.
   * 'next' cuela una sola canción, aunque el enlace sea de una lista.
   * Al acabarse la cola, 'similar' sigue con canciones parecidas y 'artist', solo con las del artista que se busca.
   */
  async enqueue(voice: VoiceBasedChannel, textChannelId: string, query: string, userId: string, mode?: EnqueueMode): Promise<(SearchResult & { artist?: string }) | null> {
    const player = this.playerFor(voice, textChannelId);
    try {
      const result = (await player.search({ query }, { id: userId })) as SearchResult;
      if (result.loadType === 'error') throw new Error(result.exception?.message ?? 'Lavalink no pudo cargar la canción');
      const artist = mode === 'artist' ? findArtist(query, result.tracks) : undefined;
      const found = artist ? result.tracks.filter((track) => isSongBy(artist, track)) : result.tracks;
      if (found.length === 0 || artist === null) {
        await this.destroyIfIdle(player);
        return null;
      }
      if (!player.connected) await player.connect();
      const { tracks } = player.queue;
      if (mode === 'similar' || mode === 'artist') {
        // Una radio nueva sustituye a las recomendaciones de la anterior.
        tracks.splice(0, tracks.length, ...tracks.filter((track) => !isFromRadio(track)));
        const before = this.radios.get(player);
        const known = before?.artists?.find(({ key }) => key === artist?.key);
        this.radios.set(player, {
          played: before?.played ?? new Set(),
          loading: false,
          artists: artist && [known ?? { ...artist, played: new Set() }],
        });
        // Si algo se repitiera, la radio no llegaría a sonar.
        this.failing.delete(player);
        player.repeatMode = 'off';
      }
      const added = found.slice(0, result.loadType === 'playlist' && !artist ? this.room(player.guildId) : 1);
      if (mode === 'next') added.splice(0, added.length, result.playlist?.selectedTrack ?? found[0]!);
      await this.add(player, added, mode === 'next');
      return { ...result, tracks: added, artist: artist?.name };
    } catch (error) {
      await this.destroyIfIdle(player).catch(console.error);
      // Un enlace puede fallar por sí mismo; una búsqueda, no.
      if (this.ready && !/^https?:/i.test(query)) void this.alerts.fail('youtube', error);
      throw error;
    }
  }

  /** Lo que suena y lo que espera, también lo de la radio, para guardarlo en una lista. */
  songs(player: Player): string[] {
    const { current, tracks } = player.queue;
    return [current, ...tracks].flatMap((track) => track?.encoded ?? []).slice(0, MAX_QUEUE);
  }

  /** Encola las canciones de una lista guardada que quepan. Devuelve cuántas. */
  async enqueueSongs(voice: VoiceBasedChannel, textChannelId: string, songs: string[], userId: string): Promise<number> {
    const player = this.playerFor(voice, textChannelId);
    try {
      const tracks = await player.node.decode.multipleTracks(songs.slice(0, this.room(player.guildId)), { id: userId });
      if (!player.connected) await player.connect();
      await this.add(player, tracks);
      return tracks.length;
    } catch (error) {
      await this.destroyIfIdle(player).catch(console.error);
      throw error;
    }
  }

  /** Los artistas de la radio que está puesta, o null si no es una radio de artistas. */
  radioArtists(player: Player): string[] | null {
    return this.radios.get(player)?.artists?.map(({ name }) => name) ?? null;
  }

  /**
   * Suma un artista a la radio, que desde ahora alterna entre todos. Devuelve su nombre y si es nuevo, o null si no
   * se conoce o la radio se ha quitado mientras se buscaba.
   */
  async addArtist(player: Player, written: string): Promise<{ name: string; added: boolean } | null> {
    const result = (await player.search({ query: written }, { id: 'radio' })) as SearchResult;
    if (result.loadType === 'error') throw new Error(result.exception?.message ?? 'Lavalink no pudo buscar al artista');
    const artist = findArtist(written, result.tracks);
    const before = this.radios.get(player);
    const { current } = player.queue;
    if (!artist || !before?.artists || !current) return null;
    const known = before.artists.find(({ key }) => key === artist.key);
    if (known) return { name: known.name, added: false };
    // Una radio nueva, para que se descarte lo que la anterior estuviera buscando.
    const radio: Radio = { ...before, loading: false, artists: [...before.artists, { ...artist, played: new Set() }] };
    this.radios.set(player, radio);
    this.failing.delete(player);
    player.repeatMode = 'off';
    await this.extendRadio(player, radio, current);
    return { name: artist.name, added: true };
  }

  /** Baraja las canciones que esperan, sin tocar la que suena. Devuelve cuántas hay. */
  async shuffle(player: Player): Promise<number> {
    const count = await player.queue.shuffle();
    this.refreshCard(player);
    return count;
  }

  /** Quita de la cola la canción de esa posición, desde 1, y la devuelve; null si no la hay. */
  async remove(player: Player, position: number): Promise<Track | UnresolvedTrack | null> {
    const track = player.queue.tracks[position - 1];
    if (!track) return null;
    await player.queue.splice(position - 1, 1);
    const radio = this.radios.get(player);
    // Que la radio no la vuelva a poner ni se quede sin canciones.
    if (radio) remember(radio, track);
    this.keepRadioGoing(player);
    this.refreshCard(player);
    return track;
  }

  /** Pone un efecto en lugar del que hubiera, o lo quita con null. */
  async effect(player: Player, effect: Effect | null): Promise<void> {
    await applyEffect(player, effect);
    if (effect) this.effects.set(player, effect);
    else this.effects.delete(player);
    this.refreshCard(player);
  }

  hasPrevious(player: Player): boolean {
    return this.previousIndex(player) >= 0;
  }

  /** Vuelve a la canción que sonó antes y deja la de ahora para después. */
  async previous(player: Player): Promise<void> {
    const { current, previous, tracks } = player.queue;
    const index = this.previousIndex(player);
    if (!current || index < 0) return;
    const track = previous[index]!;
    previous.splice(0, index + 1);
    // Si se repetía la cola, ya esperaba al final para volver a sonar.
    const waiting = tracks.lastIndexOf(track);
    if (waiting >= 0) tracks.splice(waiting, 1);
    tracks.unshift(current);
    await player.play({ clientTrack: track, paused: false });
  }

  /** Repite la canción que suena, toda la cola o nada. */
  async repeat(player: Player, mode: RepeatMode): Promise<void> {
    this.failing.delete(player);
    await player.setRepeatMode(mode);
    this.keepRadioGoing(player);
    this.refreshCard(player);
  }

  /** Si hay música sonando, lleva su tarjeta y sus avisos a otro canal de texto. */
  moveCard(guildId: string, textChannelId: string): void {
    const player = this.player(guildId);
    if (!player || player.textChannelId === textChannelId) return;
    player.textChannelId = textChannelId;
    this.showCard(player);
  }

  async shutdown(): Promise<void> {
    await Promise.allSettled([...this.manager.players.values()].map((player) => player.destroy()));
    await this.cards.flush();
  }

  private playerFor(voice: VoiceBasedChannel, textChannelId: string): Player {
    return (
      this.player(voice.guild.id) ??
      this.manager.createPlayer({
        guildId: voice.guild.id,
        voiceChannelId: voice.id,
        textChannelId,
        selfDeaf: true,
        volume: this.store.guild(voice.guild.id).volume,
      })
    );
  }

  /** Dónde está la canción anterior en el historial: al repetir una canción, la misma sale varias veces. */
  private previousIndex({ queue: { current, previous } }: Player): number {
    return previous.findIndex((track) => track.encoded !== current?.encoded && !this.broken.has(track));
  }

  private async destroyIfIdle(player: Player): Promise<void> {
    if (!player.queue.current && player.queue.tracks.length === 0) await player.destroy();
  }

  /** Añade canciones detrás de lo que ha pedido la gente, o `first`, y empieza si no sonaba nada. */
  private async add(player: Player, added: (Track | UnresolvedTrack)[], first = false): Promise<void> {
    // Lo que pide la gente va antes que lo que recomienda la radio.
    const firstFromRadio = player.queue.tracks.findIndex(isFromRadio);
    await player.queue.add(added, first ? 0 : firstFromRadio < 0 ? undefined : firstFromRadio);
    // paused: false, porque la pausa sobrevive a una canción que falla.
    if (!player.queue.current) await player.play({ paused: false });
    // La canción que viene después puede ser nueva.
    else this.refreshCard(player);
  }

  /** Mientras se repite la cola, una canción que falla no vuelve a entrar en ella: fallaría sin parar. */
  private dropFromRepeat(player: Player): void {
    if (player.repeatMode !== 'queue') return;
    this.failing.add(player);
    player.repeatMode = 'off';
  }

  /** Si la radio se queda sin canciones, busca más. Al repetir la cola no hacen falta. */
  private keepRadioGoing(player: Player): void {
    const radio = this.radios.get(player);
    const { current, tracks } = player.queue;
    if (radio && current && tracks.length === 0 && player.repeatMode !== 'queue') void this.extendRadio(player, radio, current);
  }

  private async extendRadio(player: Player, radio: Radio, track: Track | UnresolvedTrack): Promise<void> {
    if (radio.loading) return;
    radio.loading = true;
    const search = radio.artists ? artistsTracks(player, radio.artists, track) : similarTracks(player, track, radio.played);
    const similar = await search.catch((error) => {
      console.error('No se pudieron buscar canciones parecidas:', error);
      return [];
    });
    radio.loading = false;
    // Mientras buscaba pueden haber quitado la música o puesto otra radio, o a repetir la cola.
    if (this.player(player.guildId) !== player || this.radios.get(player) !== radio || player.repeatMode === 'queue') return;
    if (similar.length === 0) {
      this.radios.delete(player);
      this.say(player, { content: translator(this.store.guild(player.guildId).locale)('music.radioEnd') });
    } else {
      // Al sumar un artista aún esperan las de antes: ya van en la lista nueva.
      const { tracks } = player.queue;
      tracks.splice(0, tracks.length, ...tracks.filter((waiting) => !isFromRadio(waiting)));
      await player.queue.add(similar);
      // La canción anterior ya podía haber acabado.
      if (!player.queue.current) await player.play({ paused: false }).catch(console.error);
    }
    this.refreshCard(player);
  }

  private card(player: Player) {
    const current = player.queue.current;
    if (!current) return null;
    const { paused, repeatMode } = player;
    const { locale } = this.store.guild(player.guildId);
    const t = translator(locale);
    const { tracks } = player.queue;
    const next = repeatMode === 'track' ? current : (tracks[0] ?? (repeatMode === 'queue' ? current : undefined));
    const radio = this.radios.get(player);
    const effect = this.effects.get(player);
    const labels = [
      radio && (radio.artists ? t('music.radioOf', { artist: joinNames(radio.artists.map(({ name }) => name), locale) }) : t('music.radio')),
      repeatLabel(t, repeatMode),
      effect && t(`effect.${effect}`),
    ].filter((label) => label !== undefined);
    return {
      embeds: [trackEmbed(t, current.info, { next: next?.info.title, paused, labels })],
      components: musicButtons(t, { paused, hasPrevious: this.hasPrevious(player), canShuffle: tracks.length > 1, repeat: repeatMode }),
    };
  }

  private showCard(player: Player): void {
    const channel = this.textChannel(player);
    if (channel) this.cards.show(player.guildId, channel, () => this.card(player));
  }

  private refreshCard(player: Player): void {
    this.cards.refresh(player.guildId, () => this.card(player));
  }

  private textChannel(player: Player): SendableChannels | undefined {
    const channel = player.textChannelId ? this.client.channels.cache.get(player.textChannelId) : undefined;
    return channel?.isSendable() ? channel : undefined;
  }

  private say(player: Player, content: MessageCreateOptions): void {
    this.textChannel(player)?.send(content).catch((error) => console.error('No se pudo escribir en el canal:', error));
  }

  private leaveIfAlone(guildId: string): void {
    const player = this.player(guildId);
    const channel = player?.voiceChannelId ? this.client.channels.cache.get(player.voiceChannelId) : undefined;
    if (!player || !channel?.isVoiceBased() || channel.members.some((member) => !member.user.bot)) {
      this.clearAloneTimer(guildId);
    } else if (!this.aloneTimers.has(guildId)) {
      const timer = setTimeout(() => void this.player(guildId)?.destroy().catch(console.error), LEAVE_AFTER_MS);
      this.aloneTimers.set(guildId, timer);
    }
  }

  private clearAloneTimer(guildId: string): void {
    clearTimeout(this.aloneTimers.get(guildId));
    this.aloneTimers.delete(guildId);
  }
}
