import type { Message, MessageCreateOptions, SendableChannels } from 'discord.js';

type CardContent = Pick<MessageCreateOptions, 'embeds' | 'components'>;

/** Tarjetas de "Suena ahora". Solo la última de cada servidor tiene botones. */
export class NowPlayingCards {
  private readonly cards = new Map<string, Message>();
  /** Los cambios de un servidor van en orden: una edición no puede adelantar al envío. */
  private readonly pending = new Map<string, Promise<void>>();

  /** `content` se calcula justo antes de escribir; null si ya no suena nada. */
  show(guildId: string, channel: SendableChannels, content: () => CardContent | null): void {
    this.enqueue(guildId, async () => {
      await this.strip(this.take(guildId));
      const card = content();
      if (card) this.cards.set(guildId, await channel.send(card));
    });
  }

  refresh(guildId: string, content: () => CardContent | null): void {
    this.enqueue(guildId, async () => {
      const card = content();
      if (card) await this.cards.get(guildId)?.edit(card);
    });
  }

  retire(guildId: string): void {
    this.enqueue(guildId, () => this.strip(this.take(guildId)));
  }

  has(guildId: string): boolean {
    return this.cards.has(guildId);
  }

  isCurrent(guildId: string, messageId: string): boolean {
    return this.cards.get(guildId)?.id === messageId;
  }

  /** Deja de usar la tarjeta y la devuelve, sin tocar sus botones. */
  take(guildId: string): Message | undefined {
    const card = this.cards.get(guildId);
    this.cards.delete(guildId);
    return card;
  }

  async flush(): Promise<void> {
    await Promise.all(this.pending.values());
  }

  private async strip(card: Message | undefined): Promise<void> {
    // Si alguien la ha borrado, no hay nada que quitar.
    await card?.edit({ components: [] }).catch(() => {});
  }

  private enqueue(guildId: string, task: () => Promise<void>): void {
    const next = (this.pending.get(guildId) ?? Promise.resolve())
      .then(task)
      .catch((error) => console.error('No se pudo actualizar la tarjeta de música:', error));
    this.pending.set(guildId, next);
  }
}
