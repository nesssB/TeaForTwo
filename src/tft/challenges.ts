import type { MessageKey } from '../i18n/index.js';
import { type Comp, isSlowRoll } from './comps.js';

/**
 * Condiciones de `/reto`. Para añadir una: una línea aquí y su texto en `src/i18n/es.json`, con la clave "challenge.<id>".
 * El id se guarda al cumplirla, así que no conviene cambiarlo.
 */
interface Challenge {
  /** Si pega con esa composición; sin esto, vale para todas. */
  fits?: (comp: Comp) => boolean;
  /**
   * Si se ve en cómo acaba la partida, que es lo que da la API de Riot: puesto, nivel, oro y tablero final.
   * Esas se podrán comprobar solas cuando se puedan vincular cuentas; las demás, no.
   */
  board: boolean;
}

const slow = (comp: Comp) => Boolean(comp.style && isSlowRoll(comp.style));
/** El campeón de {champion}: el primero con objetos recomendados. */
const star = (comp: Comp) => comp.builds?.[0]?.champion;

export const CHALLENGES = {
  noRerolls: { board: false, fits: (comp) => !slow(comp) },
  loseStage2: { board: false },
  middleAugment: { board: false },
  cheapCarousel: { board: false },
  poor: { board: false, fits: slow },
  slam: { board: false },
  emptyBench: { board: false },
  frontRows: { board: false },
  polite: { board: false },
  threeStars: { board: true, fits: slow },
  lowLevel: { board: true, fits: slow },
  naked: { board: true, fits: (comp) => Boolean(star(comp)) },
  twoItems: { board: true },
  savings: { board: true },
  intruder: { board: true },
} satisfies Record<string, Challenge>;

export type ChallengeId = keyof typeof CHALLENGES;

/** Una condición al azar que pegue con la composición, con la clave de su texto y lo que hay que poner en él. */
export function pickChallenge(comp: Comp, random = Math.random): { id: ChallengeId; key: MessageKey; champion: string } {
  const fitting = (Object.entries(CHALLENGES) as [ChallengeId, Challenge][]).filter(([, { fits }]) => !fits || fits(comp));
  const [id] = fitting[Math.floor(random() * fitting.length)]!;
  return { id, key: `challenge.${id}`, champion: star(comp) ?? '' };
}
