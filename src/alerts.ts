import { type Client, EmbedBuilder, Team } from 'discord.js';
import { type MessageKey, translator } from './i18n/index.js';
import { COLORS } from './ui.js';

/**
 * Cuántos fallos seguidos hacen falta para avisar: uno suelto suele arreglarse solo.
 * Los parches se miran cada 15 minutos; las composiciones, cada hora si fallan; Lavalink, cada 10 segundos.
 */
const LIMITS = { youtube: 3, lavalink: 30, comps: 2, metaComps: 2, patches: 4 };
/** Lo que se espera para volver a avisar de lo mismo, por si va y viene. */
const QUIET_MS = 12 * 60 * 60_000;

export type AlertSource = keyof typeof LIMITS;
type State = { failures: number; alerted: boolean; sentAt: number };

const TEXTS: Record<AlertSource, { name: MessageKey; fix: MessageKey }> = {
  youtube: { name: 'alert.youtube', fix: 'alert.youtubeFix' },
  lavalink: { name: 'alert.lavalink', fix: 'alert.lavalinkFix' },
  comps: { name: 'alert.comps', fix: 'alert.compsFix' },
  metaComps: { name: 'alert.metaComps', fix: 'alert.metaCompsFix' },
  patches: { name: 'alert.patches', fix: 'alert.patchesFix' },
};

/** Avisa una vez cuando algo de lo que depende el bot deja de funcionar, y otra cuando vuelve. */
export class Alerts {
  private readonly states = new Map<AlertSource, State>();
  private readonly t = translator('es');

  constructor(
    private readonly send: (embed: EmbedBuilder) => Promise<unknown>,
    private readonly now = Date.now,
  ) {}

  async fail(source: AlertSource, error: unknown): Promise<void> {
    const state = this.state(source);
    state.failures++;
    if (state.failures < LIMITS[source] || state.alerted || this.now() - state.sentAt < QUIET_MS) return;
    const { name, fix } = TEXTS[source];
    // Antes de enviarlo, para que otro fallo mientras tanto no mande dos.
    state.alerted = true;
    const embed = new EmbedBuilder()
      .setColor(COLORS.accent)
      .setTitle(this.t('alert.broken', { name: this.t(name) }))
      .setDescription(this.t(fix))
      .addFields({ name: this.t('alert.error'), value: `\`\`\`\n${describe(error)}\n\`\`\`` });
    try {
      await this.send(embed);
      state.sentAt = this.now();
    } catch (failure) {
      // Se intentará otra vez con el siguiente fallo.
      state.alerted = false;
      console.error('No se pudo avisar por privado a quien administra el bot:', failure);
    }
  }

  async ok(source: AlertSource): Promise<void> {
    const state = this.state(source);
    const { alerted } = state;
    state.failures = 0;
    state.alerted = false;
    if (!alerted) return;
    const embed = new EmbedBuilder().setColor(COLORS.primary).setTitle(this.t('alert.fixed', { name: this.t(TEXTS[source].name) }));
    await this.send(embed).catch((failure) => console.error('No se pudo avisar por privado a quien administra el bot:', failure));
  }

  /** La misma función, contando sus fallos y aciertos. */
  watch<A extends unknown[], R>(source: AlertSource, run: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
    return async (...args) => {
      try {
        const result = await run(...args);
        void this.ok(source);
        return result;
      } catch (error) {
        void this.fail(source, error);
        throw error;
      }
    };
  }

  private state(source: AlertSource): State {
    const state = this.states.get(source) ?? { failures: 0, alerted: false, sentAt: -Infinity };
    this.states.set(source, state);
    return state;
  }
}

/** El mensaje del error y el de su causa, que en los fallos de red es la que dice algo. */
function describe(error: unknown): string {
  const { message, cause, code } = Object(error) as { message?: string; cause?: unknown; code?: string };
  const reason = typeof cause === 'string' ? cause : (Object(cause) as Error).message;
  const text = [message || code || String(error), reason].filter(Boolean).join('\n').slice(0, 5_000);
  // Sin las líneas "at ...", que solo dicen por dónde pasó en el código.
  return text.replace(/^[ \t]*at .*\n?/gm, '').replaceAll('`', "'").trim().slice(0, 500);
}

/** Escribe por privado a quien creó la aplicación en Discord. */
export async function sendToOwner(client: Client<true>, embed: EmbedBuilder): Promise<void> {
  const { owner } = await client.application.fetch();
  const id = owner instanceof Team ? owner.ownerId : owner?.id;
  if (!id) throw new Error('Discord no dice de quién es la aplicación');
  await client.users.send(id, { embeds: [embed] });
}
