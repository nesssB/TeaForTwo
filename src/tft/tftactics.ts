import type { Build, Comp, CompList } from './comps.js';
import { decodeEntities, getPage } from './patch.js';
import { fetchTranslations } from './riotNames.js';

export const COMPS_URL = 'https://tftactics.gg/tierlist/team-comps';
const TRAIT_URLS = ['https://tftactics.gg/db/origins/', 'https://tftactics.gg/db/classes/'];

/** La web escribe algunos nombres sin signos. */
const NAMES: Record<string, string> = {
  'Akali KDA': 'Akali K/DA',
  'Dr Mundo': 'Dr. Mundo',
  Kaisa: "Kai'Sa",
  KSante: "K'Sante",
  KDA: 'K/DA',
};

export interface Trait {
  name: string;
  /** Campeones que hacen falta para activarlo. */
  needed: number;
  champions: string[];
}

function readName(html: string): string {
  const name = decodeEntities(html).trim();
  return NAMES[name] ?? name;
}

/** Lee los rasgos de la página de orígenes o de la de clases. */
export function parseTraits(html: string): Trait[] {
  const traits: Trait[] = [];
  for (const row of html.split('<div class="rt-tr-group"').slice(1)) {
    const images = [...row.matchAll(/class="character-wrapper"><img alt="([^"]+)"/g)];
    const [name, ...champions] = images.map((match) => readName(match[1]!));
    const levels = [...row.matchAll(/class="table-bonus-count">(\d+)</g)].map((match) => Number(match[1]));
    // La página repite la tabla para móviles, sin los campeones.
    if (!name || champions.length === 0 || levels.length === 0) continue;
    traits.push({ name, needed: Math.min(...levels), champions });
  }
  if (traits.length === 0) throw new Error('No se reconoce la página de rasgos de TFTactics');
  return traits;
}

/** Los campeones de una composición. Los objetos de cada uno van justo antes de su nombre. */
function readTeam(block: string): { champions: string[]; builds: Build[] } {
  const champions: string[] = [];
  const builds: Build[] = [];
  let items: string[] = [];
  for (const [, item, name] of block.matchAll(/class="character-wrapper" name="([^"]+)"|class="team-character-name">([^<]+)</g)) {
    if (item) items.push(decodeEntities(item).trim());
    if (!name) continue;
    const champion = readName(name);
    champions.push(champion);
    if (items.length > 0) builds.push({ champion, items });
    items = [];
  }
  return { champions, builds };
}

/** Lee las composiciones S y A. Lanza un error si la página ha cambiado y no se reconoce. */
export function parseComps(html: string, traits: Trait[]): CompList {
  const patch = /class="update-patch">Patch (\d+\.\d+[a-z]?)</.exec(html)?.[1];
  const comps: Comp[] = [];
  for (const block of html.split(/<div class="team-portrait\b/).slice(1)) {
    const tier = /class="team-rank[^"]*">([^<]+)</.exec(block)?.[1];
    if (tier !== 'S' && tier !== 'A') continue;
    // Estas solo sirven si en la partida sale un aumento concreto.
    if (block.includes('team-playstyle augment')) continue;
    const name = /class="team-name-elipsis">([^<]+)</.exec(block)?.[1];
    const style = /class="team-playstyle">([^<]+)</.exec(block)?.[1];
    const { champions, builds } = readTeam(block);
    if (!name || champions.length === 0) throw new Error('No se reconoce una composición de TFTactics');
    comps.push({
      name: decodeEntities(name).trim(),
      tier,
      style: style ? decodeEntities(style).trim() : null,
      champions,
      traits: traits
        .filter((trait) => trait.champions.filter((champion) => champions.includes(champion)).length >= trait.needed)
        .map((trait) => trait.name),
      builds,
    });
  }
  if (!patch || comps.length === 0) throw new Error('No se reconoce la página de TFTactics');
  const names = traits.flatMap((trait) => [trait.name, ...trait.champions]);
  return { patch, comps, names: [...new Set(names)] };
}

export async function fetchComps(): Promise<CompList> {
  const [comps, ...traitPages] = await Promise.all([COMPS_URL, ...TRAIT_URLS].map(getPage));
  const list = parseComps(comps!, traitPages.flatMap(parseTraits));
  // Sin traducciones se muestran los nombres en inglés.
  const translations = await fetchTranslations().catch((error) => {
    console.error('No se pudieron leer los nombres oficiales de Riot:', error);
    return undefined;
  });
  return { ...list, translations };
}
