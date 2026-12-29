import { type MessageKey, type Translate, translator } from '../i18n/index.js';
import { NAMES } from './metatft.js';
import { matchNames } from './names.js';
import { decodeEntities, getPage, RIOT_LOCALES } from './patch.js';
import { type EnglishNames, fetchEnglishNames } from './riotNames.js';

/** Proyecto de fans que publica los datos del juego; los de Riot no traen costes, habilidades ni recetas. */
export const GUIDE_URL = 'https://www.communitydragon.org';
const RAW = 'https://raw.communitydragon.org/latest';

interface Entry {
  name: string;
  /** Para poder buscarlo también en inglés. */
  english: string;
  icon: string;
  /** Lo que hace: la habilidad o el efecto del objeto. */
  text: string;
}

export interface GuideChampion extends Entry {
  cost: number;
  traits: string[];
  ability: string;
  hp: number;
  /** Con el que empieza y el que necesita para lanzar la habilidad. */
  mana: [number, number];
  range: number;
}

export interface GuideItem extends Entry {
  /** "PH +35 % · Prob. de crítico +35 %" */
  stats: string;
  /** Los dos componentes; vacía si no se fabrica. */
  recipe: string[];
  /** Si es un componente, lo que se hace con él y con qué otro. */
  makes: { name: string; other: string }[];
}

export interface Guide {
  champions: GuideChampion[];
  items: GuideItem[];
}

/** Solo lo que se usa del archivo de CommunityDragon. */
export interface GameData {
  setData: { champions: RawChampion[] }[];
  items: RawItem[];
}

interface RawChampion {
  apiName: string;
  name: string;
  cost: number;
  traits: string[];
  squareIcon: string;
  /** Los valores van por estrellas, y el primero es para cero. */
  ability: { name: string; desc: string | null; variables: { name: string; value: (number | null)[] }[] };
  stats: { hp: number; initialMana: number; mana: number; range: number };
}

interface RawItem {
  apiName: string;
  name: string;
  desc: string | null;
  statLine?: string | null;
  effects: Record<string, number | null>;
  composition: string[];
  icon: string;
}

const STATS: Record<string, MessageKey> = {
  scaleAP: 'stat.ap',
  scaleAD: 'stat.ad',
  scaleHealth: 'stat.health',
  scaleAS: 'stat.speed',
  scaleMR: 'stat.magicResist',
  scaleArmor: 'stat.armor',
  scaleManaRegen: 'stat.mana',
  scaleCrit: 'stat.crit',
  scaleSV: 'stat.vamp',
  scaleDA: 'stat.damage',
  scaleDR: 'stat.durability',
  goldCoins: 'stat.gold',
  star: 'stat.star',
};

/**
 * Pasa a texto las descripciones del juego: "@Damage*100@" es un valor, "%i:scaleAP%" un icono y el resto, HTML.
 * Si el valor cambia con las estrellas, sale como "190/285/450".
 */
function readText(raw: string, values: Map<string, (number | null | undefined)[]>, locale: string, t: Translate): string {
  const text = raw
    .replace(/@([^@*]+)(?:\*([\d.]+))?@/g, (_whole, name: string, times = '1') => {
      const shown = (values.get(name.toLowerCase()) ?? [null]).map((value) =>
        typeof value === 'number' ? (value * Number(times)).toLocaleString(locale, { maximumFractionDigits: 2, useGrouping: false }) : '?',
      );
      return [...new Set(shown)].length === 1 ? shown[0]! : shown.join('/');
    })
    // Dos seguidos, como los de daño de ataque y poder de habilidad: "DA + PH".
    .replace(/(%i:\w+%)(?=%i:)/g, '$1 + ')
    .replace(/%i:(\w+)%/g, (_whole, icon: string) => (STATS[icon] ? t(STATS[icon]) : ''))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    // Referencias a otros textos del juego, como "{Set19.Trait.Heavenscale.Tooltip}", que no vienen en los datos.
    .replace(/\{[\w.]+\}/g, '')
    // Alguno viene escrito dos veces, para enseñarlo de dos formas en el juego.
    .replace(/([\d.,/]+%? \([^)]*\))\1/g, '$1');
  return decodeEntities(text)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const image = (path: string) => `${RAW}/game/${path.toLowerCase()}`;

/** Se queda con lo que está en el set actual, que es lo que lista Riot. Lanza un error si los datos han cambiado. */
export function parseGuide(data: GameData, english: EnglishNames, locale: string): Guide {
  const t = translator(locale);
  const raw = new Map(data.setData.flatMap((set) => set.champions).filter(({ apiName }) => english.champions[apiName]).map((one) => [one.apiName, one]));
  const names = [...raw.values()].map(({ name }) => name);
  const champions = [...raw.values()].map(({ apiName, name, cost, traits, squareIcon, ability, stats }) => ({
    // Hay dos Akali, y en los datos se llaman igual.
    name: names.filter((other) => other === name).length > 1 ? (NAMES[apiName] ?? name) : name,
    english: NAMES[apiName] ?? english.champions[apiName]!.name ?? name,
    icon: image(squareIcon),
    text: readText(ability.desc ?? '', new Map(ability.variables.map((one) => [one.name.toLowerCase(), one.value.slice(1, 4)])), locale, t),
    cost,
    traits,
    ability: ability.name,
    hp: stats.hp,
    mana: [stats.initialMana, stats.mana] as [number, number],
    range: stats.range,
  }));

  const known = data.items.filter(({ apiName }) => english.items[apiName]);
  const nameOf = (id: string) => known.find(({ apiName }) => apiName === id)?.name ?? english.items[id]?.name ?? '?';
  const items = known.map(({ apiName, name, desc, statLine, effects, composition, icon }) => {
    const values = new Map(Object.entries(effects).map(([key, value]) => [key.toLowerCase(), [value]]));
    return {
      name,
      english: english.items[apiName]!.name ?? name,
      icon: image(icon),
      stats: (statLine ?? '').split(/(?=%i:)/).map((stat) => readText(stat, values, locale, t)).filter(Boolean).join(' · '),
      text: readText(desc ?? '', values, locale, t),
      recipe: composition.map(nameOf),
      makes: known
        .filter((other) => other.composition.includes(apiName))
        .map((other) => ({ name: other.name, other: nameOf(other.composition.find((id) => id !== apiName) ?? apiName) })),
    };
  });
  if (champions.length === 0 || items.length === 0) throw new Error('No se reconocen los datos de CommunityDragon');
  return { champions, items };
}

export async function fetchGuide(locale: string): Promise<Guide> {
  const file = (RIOT_LOCALES[locale] ?? 'en-us').replace('-', '_');
  const [data, english] = await Promise.all([getPage(`${RAW}/cdragon/tft/${file}.json`), fetchEnglishNames()]);
  return parseGuide(JSON.parse(data) as GameData, english, locale);
}

/** Los que encajan con lo escrito, en cualquiera de los dos idiomas. */
export function findEntries<T extends Entry>(text: string, entries: T[]): T[] {
  const found = matchNames(text, entries.flatMap(({ name, english }) => [name, english]));
  return entries.filter(({ name, english }) => found.includes(name) || found.includes(english));
}

const DAY = 24 * 60 * 60_000;
const RETRY = 60 * 60_000;

/** Lee los datos una vez al día como mucho. Si falla y ya los tenía, sigue con esos y reintenta en una hora. */
export function keepForADay<T>(fetch: (locale: string) => Promise<T>, now = Date.now): (locale: string) => Promise<T> {
  const kept = new Map<string, { value: Promise<T>; until: number }>();
  return async (locale) => {
    const last = kept.get(locale);
    if (last && now() < last.until) return last.value;
    const value = fetch(locale);
    kept.set(locale, { value, until: now() + DAY });
    try {
      return await value;
    } catch (error) {
      if (last) kept.set(locale, { value: last.value, until: now() + RETRY });
      else kept.delete(locale);
      if (!last) throw error;
      console.error('No se pudieron actualizar los datos del juego; se reintentará en una hora:', error);
      return last.value;
    }
  };
}
