import type { Comp, CompList } from './comps.js';
import { decodeEntities, getPage } from './patch.js';

export const COMPS_URL = 'https://tftactics.gg/tierlist/team-comps';

/** La web escribe algunos nombres sin signos. */
const NAMES: Record<string, string> = {
  'Akali KDA': 'Akali K/DA',
  'Dr Mundo': 'Dr. Mundo',
  Kaisa: "Kai'Sa",
  KSante: "K'Sante",
};

/** Lee las composiciones S y A. Lanza un error si la página ha cambiado y no se reconoce. */
export function parseComps(html: string): CompList {
  const patch = /class="update-patch">Patch (\d+\.\d+[a-z]?)</.exec(html)?.[1];
  const comps: Comp[] = [];
  for (const block of html.split(/<div class="team-portrait\b/).slice(1)) {
    const tier = /class="team-rank[^"]*">([^<]+)</.exec(block)?.[1];
    if (tier !== 'S' && tier !== 'A') continue;
    // Estas solo sirven si en la partida sale un aumento concreto.
    if (block.includes('team-playstyle augment')) continue;
    const name = /class="team-name-elipsis">([^<]+)</.exec(block)?.[1];
    const style = /class="team-playstyle">([^<]+)</.exec(block)?.[1];
    const champions = [...block.matchAll(/class="team-character-name">([^<]+)</g)].map((match) => {
      const champion = decodeEntities(match[1]!).trim();
      return NAMES[champion] ?? champion;
    });
    if (!name || champions.length === 0) throw new Error('No se reconoce una composición de TFTactics');
    comps.push({ name: decodeEntities(name).trim(), tier, style: style ? decodeEntities(style).trim() : null, champions });
  }
  if (!patch || comps.length === 0) throw new Error('No se reconoce la página de TFTactics');
  return { patch, comps };
}

export async function fetchComps(): Promise<CompList> {
  return parseComps(await getPage(COMPS_URL));
}
