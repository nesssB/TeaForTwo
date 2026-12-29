import { nameKey } from './names.js';
import { getPage, RIOT_LOCALES } from './patch.js';

const DATA_DRAGON = 'https://ddragon.leagueoflegends.com';
const FILES = { items: 'tft-item', traits: 'tft-trait' };

/** Van separados porque hay nombres que son un rasgo y un objeto, como "Ionic Spark". */
export type NameKind = keyof typeof FILES;

/** De cada idioma, los nombres oficiales según `nameKey` de su nombre en inglés. */
export type Translations = Record<string, Record<NameKind, Record<string, string>>>;

type RiotNames = Record<string, { name?: string }>;

/** Los nombres en inglés según su id de Riot. */
export type EnglishNames = Record<NameKind | 'champions', RiotNames>;

/** Une los nombres de los dos idiomas por su id de Riot. */
export function pairNames(english: RiotNames, local: RiotNames): Record<string, string> {
  const pairs: Record<string, string> = {};
  for (const [id, { name: from }] of Object.entries(english)) {
    const to = local[id]?.name;
    if (from && to) pairs[nameKey(from)] = to;
  }
  return pairs;
}

export function translateName(translations: Translations | undefined, locale: string, kind: NameKind, name: string): string {
  return translations?.[locale]?.[kind]?.[nameKey(name)] ?? name;
}

async function readFile(version: string, locale: string, name: string): Promise<RiotNames> {
  const file = await getPage(`${DATA_DRAGON}/cdn/${version}/data/${locale}/${name}.json`);
  return (JSON.parse(file) as { data: RiotNames }).data;
}

async function readNames(version: string, locale: string): Promise<Record<NameKind, RiotNames>> {
  const [items, traits] = await Promise.all([FILES.items, FILES.traits].map((name) => readFile(version, locale, name)));
  return { items: items!, traits: traits! };
}

async function latestVersion(): Promise<string> {
  const [version] = JSON.parse(await getPage(`${DATA_DRAGON}/api/versions.json`)) as string[];
  if (!version) throw new Error('Data Dragon no indica ninguna versión');
  return version;
}

export async function fetchEnglishNames(): Promise<EnglishNames> {
  const version = await latestVersion();
  const [names, champions] = await Promise.all([readNames(version, 'en_US'), readFile(version, 'en_US', 'tft-champion')]);
  return { ...names, champions };
}

/** Lee de Data Dragon, los datos públicos de Riot, los nombres en los idiomas del bot. */
export async function fetchTranslations(): Promise<Translations> {
  const version = await latestVersion();
  const english = await readNames(version, 'en_US');
  const entries = Object.entries(RIOT_LOCALES).filter(([locale]) => locale !== 'en').map(async ([locale, riotLocale]) => {
    const [language, country = ''] = riotLocale.split('-');
    const local = await readNames(version, `${language}_${country.toUpperCase()}`);
    return [locale, { items: pairNames(english.items, local.items), traits: pairNames(english.traits, local.traits) }] as const;
  });
  return Object.fromEntries(await Promise.all(entries));
}
