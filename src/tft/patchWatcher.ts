import type { GuildSettings, Store } from '../db/store.js';
import type { CompList } from './comps.js';
import { comparePatches, type Patch } from './patch.js';
import type { PatchUpdate } from './patchUpdates.js';
import { compareTiers, readTiers, type TierChanges } from './tiers.js';

export type FetchPatch = (locale: string) => Promise<Patch>;

export interface Publisher {
  /** Publica el parche y devuelve el id del mensaje. */
  patch(channelId: string, locale: string, patch: Patch, isNew: boolean): Promise<string>;
  /** Publica una actualización en el hilo de ese mensaje. Devuelve false si el mensaje o el hilo ya no existen. */
  update(channelId: string, messageId: string, locale: string, patch: Patch, update: PatchUpdate): Promise<boolean>;
  /** Lo mismo con los cambios de tier. `listPatch` es el parche que dice la lista, que puede ir por detrás. */
  tiers(channelId: string, messageId: string, locale: string, patch: Patch, changes: TierChanges, listPatch: string): Promise<boolean>;
}

/** Mira cada cierto tiempo si hay parches, actualizaciones intermedias o cambios en las composiciones S y A, y los anuncia una sola vez en cada servidor. */
export class PatchWatcher {
  private timer: NodeJS.Timeout | undefined;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: Store,
    private readonly fetchPatch: FetchPatch,
    private readonly publisher: Publisher,
    /** La lista de la que salen los tiers. */
    private readonly comps: { list(): Promise<CompList> },
  ) {}

  start(minutes: number): void {
    void this.check();
    this.timer = setInterval(() => void this.check(), minutes * 60_000);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  /** Las comprobaciones van en fila: dos a la vez podrían anunciar lo mismo dos veces. */
  check(): Promise<void> {
    this.queue = this.queue.then(() => this.run()).catch((error) => console.error('Error al mirar los parches:', error));
    return this.queue;
  }

  private async run(): Promise<void> {
    const patches = new Map<string, Patch>();
    for (const locale of new Set(this.store.guildsWithPatchChannel().map((guild) => guild.locale))) {
      try {
        patches.set(locale, await this.fetchPatch(locale));
      } catch (error) {
        console.error('No se pudo consultar el parche de TFT:', error);
      }
    }
    if (patches.size === 0) return;
    const list = await this.comps.list().catch((error) => {
      console.error('No se pudieron mirar los cambios de S y A:', error);
      return null;
    });
    for (const guild of this.store.guildsWithPatchChannel()) {
      const patch = patches.get(guild.locale);
      if (!patch || !guild.patchChannelId) continue;
      try {
        await this.announcePatch(guild, guild.patchChannelId, patch);
        await this.announceUpdates(guild, guild.patchChannelId, patch);
        if (list) await this.announceTiers(guild, guild.patchChannelId, patch, list);
      } catch (error) {
        console.error(`No se pudo anunciar en el servidor ${guild.guildId}; se reintentará:`, error);
      }
    }
  }

  private async announcePatch({ guildId, locale, lastPatch }: GuildSettings, channelId: string, patch: Patch): Promise<void> {
    if (lastPatch && comparePatches(patch.version, lastPatch) <= 0) return;
    // Sin parche previo (la web falló al configurar el canal), este es solo el punto de partida.
    const messageId = lastPatch ? await this.publisher.patch(channelId, locale, patch, true) : null;
    this.store.setLastPatch(guildId, patch.version, messageId);
  }

  private async announceUpdates({ guildId, locale }: GuildSettings, channelId: string, patch: Patch): Promise<void> {
    if (this.store.guild(guildId).lastPatch !== patch.version) return;
    for (const update of patch.updates) {
      const key = `${patch.version}:${update.id}`;
      if (this.store.wasUpdateAnnounced(guildId, key)) continue;
      await this.inThread(guildId, locale, channelId, patch, (messageId) => this.publisher.update(channelId, messageId, locale, patch, update));
      this.store.markUpdateAnnounced(guildId, key);
    }
  }

  private async announceTiers({ guildId, locale }: GuildSettings, channelId: string, patch: Patch, list: CompList): Promise<void> {
    if (this.store.guild(guildId).lastPatch !== patch.version) return;
    const tiers = readTiers(list);
    const before = this.store.announcedTiers(guildId);
    // La primera vez solo es el punto de partida.
    const changes = before && compareTiers(before, tiers);
    if (before && !changes) return;
    if (changes) {
      await this.inThread(guildId, locale, channelId, patch, (messageId) => this.publisher.tiers(channelId, messageId, locale, patch, changes, list.patch));
    }
    this.store.setAnnouncedTiers(guildId, tiers);
  }

  /** Publica algo en el hilo del parche. `send` recibe el mensaje del que cuelga y devuelve false si ya no existe. */
  private async inThread(guildId: string, locale: string, channelId: string, patch: Patch, send: (messageId: string) => Promise<boolean>): Promise<void> {
    const { patchMessageId } = this.store.guild(guildId);
    if (patchMessageId && (await send(patchMessageId))) return;
    // No hay mensaje del que colgar el hilo, o lo han borrado: se publica otra vez.
    const messageId = await this.publisher.patch(channelId, locale, patch, false);
    this.store.setLastPatch(guildId, patch.version, messageId);
    if (!(await send(messageId))) throw new Error('El mensaje del parche ha desaparecido');
  }
}
