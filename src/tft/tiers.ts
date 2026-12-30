import type { CompList, Tier } from './comps.js';

/** En qué tier estaba cada composición la última vez que se anunció. */
export type Tiers = Record<string, Tier>;

/** Un grupo de composiciones que han cambiado de la misma forma. */
export type TierMove = 'upToS' | 'downToA' | 'newInS' | 'newInA' | 'out';
export type TierChanges = Partial<Record<TierMove, string[]>>;

export function readTiers({ comps }: Pick<CompList, 'comps'>): Tiers {
  return Object.fromEntries(comps.map(({ name, tier }) => [name, tier]));
}

/** Lo que ha cambiado, o null si está todo igual. */
export function compareTiers(before: Tiers, after: Tiers): TierChanges | null {
  const changes: TierChanges = {};
  const add = (move: TierMove, name: string) => (changes[move] ??= []).push(name);
  for (const [name, tier] of Object.entries(after)) {
    const last = before[name];
    if (last === tier) continue;
    if (last) add(tier === 'S' ? 'upToS' : 'downToA', name);
    else add(tier === 'S' ? 'newInS' : 'newInA', name);
  }
  for (const name of Object.keys(before)) if (!after[name]) add('out', name);
  return Object.keys(changes).length > 0 ? changes : null;
}
