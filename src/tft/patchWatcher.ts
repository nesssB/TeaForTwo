import type { GuildSettings, Store } from '../db/store.js';
import { comparePatches, type Patch } from './patch.js';
import type { PatchUpdate } from './patchUpdates.js';

export type FetchPatch = (locale: string) => Promise<Patch>;

export interface Publisher {
  /** Publica el parche y devuelve el id del mensaje. */
  patch(channelId: string, locale: string, patch: Patch, isNew: boolean): Promise<string>;
  /** Publica una actualización en el hilo de ese mensaje. Devuelve false si el mensaje o el hilo ya no existen. */
  update(channelId: string, messageId: string, locale: string, patch: Patch, update: PatchUpdate): Promise<boolean>;
}

/** Mira cada cierto tiempo si hay parches o actualizaciones intermedias y los anuncia una sola vez en cada servidor. */
export class PatchWatcher {
  private timer: NodeJS.Timeout | undefined;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: Store,
    private readonly fetchPatch: FetchPatch,
    private readonly publisher: Publisher,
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
    for (const guild of this.store.guildsWithPatchChannel()) {
      const patch = patches.get(guild.locale);
      if (!patch || !guild.patchChannelId) continue;
      try {
        await this.announcePatch(guild, guild.patchChannelId, patch);
        await this.announceUpdates(guild, guild.patchChannelId, patch);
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
    let { lastPatch, patchMessageId: messageId } = this.store.guild(guildId);
    if (lastPatch !== patch.version) return;
    for (const update of patch.updates) {
      const key = `${patch.version}:${update.id}`;
      if (this.store.wasUpdateAnnounced(guildId, key)) continue;
      const done = messageId && (await this.publisher.update(channelId, messageId, locale, patch, update));
      if (!done) {
        // No hay mensaje del que colgar el hilo, o lo han borrado: se publica otra vez.
        messageId = await this.publisher.patch(channelId, locale, patch, false);
        this.store.setLastPatch(guildId, patch.version, messageId);
        if (!(await this.publisher.update(channelId, messageId, locale, patch, update))) {
          throw new Error('El mensaje del parche ha desaparecido');
        }
      }
      this.store.markUpdateAnnounced(guildId, key);
    }
  }
}
