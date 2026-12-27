const WAIT_MS = 2_000;

/** Pausa obligada entre los comandos de una misma persona, para que nadie sature el bot. */
export class Cooldown {
  /** Quién tiene que esperar y si ya se le ha avisado. */
  private readonly waiting = new Map<string, boolean>();

  /** "warn" solo sale una vez por espera: contestar a cada intento también saturaría el canal. */
  use(userId: string): 'ok' | 'warn' | 'ignore' {
    const warned = this.waiting.get(userId);
    this.waiting.set(userId, warned !== undefined);
    if (warned !== undefined) return warned ? 'ignore' : 'warn';
    setTimeout(() => this.waiting.delete(userId), WAIT_MS).unref();
    return 'ok';
  }
}
