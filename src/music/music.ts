import { type Client, Events, type MessageCreateOptions, PermissionFlagsBits, type SendableChannels, type VoiceBasedChannel } from 'discord.js';
import { LavalinkManager, type Player, type SearchResult } from 'lavalink-client';
import type { Config } from '../config.js';
import type { Store } from '../db/store.js';
import { translator } from '../i18n/index.js';
import { musicButtons, shortTitle, trackEmbed } from '../ui.js';
import { NowPlayingCards } from './cards.js';

const LEAVE_AFTER_MS = 120_000;

/** Reproduce música con Lavalink. Sale del canal de voz si se queda solo o sin canciones. */
export class Music {
  readonly cards = new NowPlayingCards();
  private readonly manager: LavalinkManager;
  private readonly aloneTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly client: Client,
    private readonly store: Store,
    { host, port, password }: Config['lavalink'],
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
    this.manager.nodeManager.on('connect', () => console.log('Lavalink conectado.'));
    this.manager.nodeManager.on('error', (_node, error) => console.error('Lavalink no responde:', error.message));
    this.manager.on('playerDestroy', (player) => {
      this.clearAloneTimer(player.guildId);
      this.cards.retire(player.guildId);
    });
    this.manager.on('queueEnd', (player) => this.cards.retire(player.guildId));
    this.manager.on('playerPaused', (player) => this.refreshCard(player));
    this.manager.on('playerResumed', (player) => this.refreshCard(player));
    this.manager.on('trackStart', (player) => this.showCard(player));
    this.manager.on('trackError', (player, track, payload) => {
      console.error('Error al reproducir:', payload.exception);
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

  static canJoin(channel: VoiceBasedChannel): boolean {
    const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak];
    return channel.permissionsFor(channel.client.user)?.has(needed) ?? false;
  }

  /** Busca y encola. Devuelve el resultado, o null si no había nada. */
  async enqueue(voice: VoiceBasedChannel, textChannelId: string, query: string, userId: string): Promise<SearchResult | null> {
    const player =
      this.player(voice.guild.id) ??
      this.manager.createPlayer({
        guildId: voice.guild.id,
        voiceChannelId: voice.id,
        textChannelId,
        selfDeaf: true,
        volume: this.store.guild(voice.guild.id).volume,
      });
    const idle = () => !player.queue.current && player.queue.tracks.length === 0;
    try {
      const result = (await player.search({ query }, { id: userId })) as SearchResult;
      if (result.loadType === 'error') throw new Error(result.exception?.message ?? 'Lavalink no pudo cargar la canción');
      if (result.tracks.length === 0) {
        if (idle()) await player.destroy();
        return null;
      }
      if (!player.connected) await player.connect();
      await player.queue.add(result.loadType === 'playlist' ? result.tracks : result.tracks[0]!);
      // paused: false, porque la pausa sobrevive a una canción que falla.
      if (!player.queue.current) await player.play({ paused: false });
      // La canción que viene después puede ser nueva.
      else this.refreshCard(player);
      return result;
    } catch (error) {
      if (idle()) await player.destroy().catch(console.error);
      throw error;
    }
  }

  /** Baraja las canciones que esperan, sin tocar la que suena. Devuelve cuántas hay. */
  async shuffle(player: Player): Promise<number> {
    const count = await player.queue.shuffle();
    this.refreshCard(player);
    return count;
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

  private card(player: Player) {
    const current = player.queue.current;
    if (!current) return null;
    const { paused } = player;
    const t = translator(this.store.guild(player.guildId).locale);
    const { tracks } = player.queue;
    const next = tracks[0]?.info.title;
    return { embeds: [trackEmbed(t, current.info, { next, paused })], components: [musicButtons(t, { paused, canShuffle: tracks.length > 1 })] };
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
