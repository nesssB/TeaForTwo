import { randomInt } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { AttachmentBuilder, EmbedBuilder } from 'discord.js';
import type { Translate } from '../i18n/index.js';
import { COLORS } from '../ui.js';

const NAME = 'dados.gif';
/** Los dados se paran a los dos segundos; lo demás es para que dé tiempo a cargar el GIF. */
const ROLL_MS = 2_800;

/** Tira dos dados: hay un GIF por resultado, con el número menor delante. */
export function randomRoll(): string {
  const dice = [randomInt(1, 7), randomInt(1, 7)].sort((a, b) => a - b);
  return fileURLToPath(new URL(`../../assets/dados/${dice.join('-')}.gif`, import.meta.url));
}

/**
 * Publica los dados con `show` y espera a que se paren. Devuelve lo que devuelva `show`, para poner después la
 * composición en ese mensaje, o null si no se pudo: la animación nunca deja a nadie sin respuesta.
 */
export async function rollDice<T>(t: Translate, show: (message: { embeds: EmbedBuilder[]; files: AttachmentBuilder[] }) => Promise<T>): Promise<T | null> {
  const embed = new EmbedBuilder().setColor(COLORS.primary).setTitle(t('comp.rolling')).setImage(`attachment://${NAME}`);
  try {
    const shown = await show({ embeds: [embed], files: [new AttachmentBuilder(randomRoll(), { name: NAME })] });
    await wait(ROLL_MS);
    return shown;
  } catch (error) {
    console.error('No se pudieron enseñar los dados:', error);
    return null;
  }
}
