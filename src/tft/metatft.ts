import type { Build, Comp, CompList, Tier } from './comps.js';
import { getPage } from './patch.js';
import { type EnglishNames, fetchEnglishNames, fetchTranslations } from './riotNames.js';

export const META_URL = 'https://www.metatft.com/comps';
const API = 'https://api-hc.metatft.com/tft-comps-api';
/** Partidas clasificatorias del parche actual, de todos los rangos. */
const STATS_URL = `${API}/comps_stats?queue=1100&patch=current`;
const DATA_URL = `${API}/comps_data?queue=1100`;

/**
 * Puesto medio hasta el que una composición es de cada tier. MetaTFT no los da: los calcula el bot.
 * Lo normal es un 4,5, la media de los ocho puestos, así que las A son las que quedan mejor que eso.
 */
const TIERS: [Tier, number][] = [['S', 4.25], ['A', 4.5]];
/** Con menos partidas, el puesto medio puede ser casualidad. */
const MIN_GAMES = 1000;
/** Lo mismo para los objetos de un campeón. */
const MIN_BUILD_GAMES = 100;

/** Solo lo que se usa de cada respuesta. */
interface Data {
  results: { data: { cluster_id: number; cluster_details: Record<string, Cluster> } };
}

interface Cluster {
  /** Ids de Riot separados por comas. Los rasgos acaban en su nivel: "DA_KDA19_2". */
  units_string: string;
  traits_string: string;
  name_string: string;
  /** "Fast 8", "Standard" o, si es Slow Roll, el nivel en el que se queda: "lvl 6". */
  levelling: string;
  builds: { unit: string; buildName: string[]; count: number }[];
}

interface Stats {
  cluster_id: number;
  resolved_patch: { patch: string; b_patch_version?: string | null };
  /** `places`: cuántas veces ha quedado en cada puesto, del 1 al 8, y el total. */
  results: { cluster: string; places: number[] }[];
}

/** Riot llama igual a las dos Akali y Nunu lleva a Willump: se usan los nombres de TFTactics, que son los del creador de equipos. */
export const NAMES: Record<string, string> = {
  DA_AkaliKDA19: 'Akali K/DA',
  DA_Akali_TrueDamage19: 'Akali True Damage',
  DA_Nunu19: 'Nunu',
};

function split(ids: string): string[] {
  return ids.split(',').map((id) => id.trim()).filter(Boolean);
}

function readPlaces(places: number[]): { games: number; average: number } {
  const first8 = places.slice(0, 8);
  const games = first8.reduce((sum, count) => sum + count, 0);
  return { games, average: first8.reduce((sum, count, i) => sum + count * (i + 1), 0) / games };
}

/** Junta las composiciones con sus resultados y se queda con las S y A, de mejor a peor. Lanza un error si algo no se reconoce. */
export function parseMeta(data: Data, stats: Stats, english: EnglishNames): CompList {
  // Los números de las composiciones cambian cada vez que MetaTFT las recalcula.
  if (data.results.data.cluster_id !== stats.cluster_id) throw new Error('Las composiciones y los resultados de MetaTFT son de cálculos distintos');
  const nameOf = (id: string, kinds: (keyof EnglishNames)[]) => {
    const name = NAMES[id] ?? kinds.map((kind) => english[kind][id]?.name).find(Boolean);
    if (!name) throw new Error(`No se reconoce "${id}" de MetaTFT`);
    return name;
  };
  const champion = (id: string) => nameOf(id, ['champions']);
  // Las "_HeroAugment" solo sirven si en la partida sale un aumento concreto.
  const clusters = Object.entries(data.results.data.cluster_details).filter(([, { name_string }]) => !name_string.includes('_HeroAugment'));
  // Algunas son de un objeto suelto o llevan uno que falta en los datos de Riot: no sirven de recomendación.
  const reliable = clusters
    .flatMap(([cluster, { builds }]) => builds.map((build) => ({ ...build, cluster })))
    .filter(({ count, buildName }) => count >= MIN_BUILD_GAMES && buildName.length === 3 && buildName.every((id) => english.items[id]?.name));
  // La más usada en otras composiciones. Sin emblemas, que dependen de los rasgos de cada una.
  const usual = (unit: string) =>
    reliable.filter((build) => build.unit === unit && !build.buildName.some((id) => id.endsWith('_Emblem'))).sort((a, b) => b.count - a.count)[0];

  const comps: Comp[] = [];
  for (const { cluster, places } of stats.results) {
    // También viene el total de partidas y las que no encajan en ninguna composición.
    const details = clusters.find(([id]) => id === cluster)?.[1];
    if (!details) continue;
    const { games, average } = readPlaces(places);
    const tier = TIERS.find(([, limit]) => average <= limit)?.[0];
    if (!tier || games < MIN_GAMES) continue;
    const builds: Build[] = details.builds.flatMap(({ unit }) => {
      const build = reliable.find((other) => other.cluster === cluster && other.unit === unit) ?? usual(unit);
      return build ? [{ champion: champion(unit), items: build.buildName.map((id) => nameOf(id, ['items'])) }] : [];
    });
    comps.push({
      name: split(details.name_string).map((id) => nameOf(id, ['champions', 'traits'])).join(' '),
      tier,
      style: details.levelling.replace(/^lvl (\d+)$/, 'Slow Roll ($1)'),
      champions: split(details.units_string).map(champion),
      traits: split(details.traits_string).map((id) => nameOf(id.replace(/_\d+$/, ''), ['traits'])),
      builds,
      average,
    });
  }
  const { patch, b_patch_version: update } = stats.resolved_patch;
  if (!/^\d+\.\d+$/.test(patch) || comps.length === 0) throw new Error('No se reconocen los datos de MetaTFT');
  const names = [...Object.keys(english.champions).map(champion), ...Object.keys(english.traits).map((id) => nameOf(id, ['traits']))];
  return { patch: `${patch}${update ?? ''}`, comps: comps.sort((a, b) => a.average! - b.average!), names: [...new Set(names)] };
}

export async function fetchMeta(): Promise<CompList> {
  const [data, stats, english] = await Promise.all([getPage(DATA_URL), getPage(STATS_URL), fetchEnglishNames()]);
  const list = parseMeta(JSON.parse(data) as Data, JSON.parse(stats) as Stats, english);
  // Sin traducciones se muestran los nombres en inglés.
  const translations = await fetchTranslations().catch((error) => {
    console.error('No se pudieron leer los nombres oficiales de Riot:', error);
    return undefined;
  });
  return { ...list, translations };
}
