import type { MessageKey } from '../i18n/index.js';
import { type Comp, isSlowRoll } from './comps.js';

/**
 * Condiciones de `/reto`. Para añadir una: una línea aquí y su texto en `src/i18n/es.json`, con la clave "challenge.<id>".
 * El id se guarda al cumplirla, así que no conviene cambiarlo.
 *
 * Todas tienen que verse en cómo acaba la partida, que es lo que da la API de Riot: puesto, nivel, oro, última ronda, daño,
 * eliminaciones, rasgos y tablero final. Así se podrán comprobar solas cuando se puedan vincular cuentas. No valen las de
 * rerolls, aumentos, carruseles o lo que se hizo a mitad de partida.
 */
interface Challenge {
  /** Si pega con esa composición; sin esto, vale para todas. */
  fits?: (comp: Comp) => boolean;
}

const slow = (comp: Comp) => Boolean(comp.style && isSlowRoll(comp.style));
/** El campeón de {champion}: el primero con objetos recomendados. */
const star = (comp: Comp) => comp.builds?.[0]?.champion;

export const CHALLENGES = {
  threeStars: { fits: slow },
  lowLevel: { fits: slow },
  highLevel: { fits: (comp) => !slow(comp) },
  noThreeStars: { fits: (comp) => !slow(comp) },
  naked: { fits: (comp) => Boolean(star(comp)) },
  twoItems: {},
  sharedItems: {},
  sameItem: {},
  savings: {},
  broke: {},
  intruder: {},
  twins: {},
  oneStar: {},
  hunter: {},
  damage: {},
  survivor: {},
} satisfies Record<string, Challenge>;

export type ChallengeId = keyof typeof CHALLENGES;

/** Una condición al azar que pegue con la composición, con la clave de su texto y lo que hay que poner en él. */
export function pickChallenge(comp: Comp, random = Math.random): { id: ChallengeId; key: MessageKey; champion: string } {
  const fitting = (Object.entries(CHALLENGES) as [ChallengeId, Challenge][]).filter(([, { fits }]) => !fits || fits(comp));
  const [id] = fitting[Math.floor(random() * fitting.length)]!;
  return { id, key: `challenge.${id}`, champion: star(comp) ?? '' };
}
