import { randomUUID } from 'node:crypto';
import { type Interaction, MessageFlags } from 'discord.js';
import { translator } from '../i18n/index.js';
import type { CompFilter, CompSource } from '../tft/comps.js';
import { againButton, COMP_BUTTON } from '../ui.js';
import { checkChannel } from './channel.js';
import type { CompAnswer, CompSearch } from './comp.js';
import { rollDice } from './dice.js';
import { type Services, UserError } from './types.js';

/** Lo que hace falta para sacar otra composición como la de un mensaje. */
interface Again {
  /** Las de la web de quien usó el comando, lo pulse quien lo pulse. */
  comps: CompSource;
  search: CompSearch;
  filter: CompFilter;
  /** Nombres de las composiciones ya enseñadas, de la más antigua a la última. */
  seen: string[];
  /** Ya se ha pulsado: dos pulsaciones seguidas no sacan dos. */
  used: boolean;
}

const REMEMBERED = 200;
/** Por id de botón. Se pierde al reiniciar el bot. */
const waiting = new Map<string, Again>();

/** El mensaje con su botón "Otra", si hay más composiciones que enseñar. */
export function withAgain({ message, shown, more, label }: CompAnswer, { seen = [], ...again }: Pick<Again, 'comps' | 'search' | 'filter'> & { seen?: string[] }) {
  if (!more) return message;
  const id = randomUUID();
  // Si ya se repite alguna, se empieza a contar otra vez desde las últimas.
  const before = shown.some((name) => seen.includes(name)) ? seen.slice(-shown.length) : seen;
  waiting.set(id, { ...again, seen: [...before, ...shown], used: false });
  const [oldest] = waiting.keys();
  if (oldest && waiting.size > REMEMBERED) waiting.delete(oldest);
  return { ...message, components: [againButton(label, id)] };
}

export async function handleCompButton(interaction: Interaction, { store }: Pick<Services, 'store'>): Promise<void> {
  if (!interaction.isButton() || !interaction.inCachedGuild() || !interaction.customId.startsWith(COMP_BUTTON)) return;
  const settings = store.guild(interaction.guildId);
  const { locale } = settings;
  const t = translator(locale);
  const again = waiting.get(interaction.customId.slice(COMP_BUTTON.length));
  try {
    // Puede ser de antes de elegir el canal.
    checkChannel(settings, {}, interaction.channelId);
    if (!again) {
      await interaction.update({ components: [] });
      throw new UserError('comp.againExpired');
    }
    const repeated = again.used;
    again.used = true;
    // Leer la web puede tardar más de los tres segundos que espera Discord.
    await interaction.deferUpdate();
    if (repeated) return;
    const { comps, filter, search, seen } = again;
    const answer = await search({ comps, locale, t }, { ...filter, seen });
    await interaction.editReply({ components: [] });
    const rolling = await rollDice(t, (dice) => interaction.followUp(dice));
    const next = withAgain(answer, { comps, search, filter, seen });
    // attachments: [] quita el GIF.
    await (rolling ? interaction.editReply({ ...next, message: rolling.id, attachments: [] }) : interaction.followUp(next));
  } catch (error) {
    if (again) again.used = false;
    if (!(error instanceof UserError)) console.error('Error en el botón de composiciones:', error);
    const content = error instanceof UserError ? t(error.key, error.values) : t('error.unexpected');
    const reply = { content, flags: MessageFlags.Ephemeral } as const;
    await (interaction.deferred || interaction.replied ? interaction.followUp(reply) : interaction.reply(reply)).catch((failure) =>
      console.error('No se pudo responder:', failure),
    );
  }
}
