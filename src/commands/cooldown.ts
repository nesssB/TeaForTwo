const WAIT_MS = 2_000;

/** Pausa obligada entre los comandos de una misma persona, para que nadie sature el bot. */
export class Cooldown {
  private readonly waiting = new Set<string>();

  /** false si todavía tiene que esperar. */
  use(userId: string): boolean {
    if (this.waiting.has(userId)) return false;
    this.waiting.add(userId);
    setTimeout(() => this.waiting.delete(userId), WAIT_MS).unref();
    return true;
  }
}
