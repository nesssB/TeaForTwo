import { parseUpdates, type PatchUpdate } from './patchUpdates.js';

export interface Patch {
  version: string;
  url: string;
  description: string | null;
  image: string | null;
  /** Actualizaciones intermedias (19.2b...), de la más antigua a la más reciente. */
  updates: PatchUpdate[];
}

const ORIGIN = 'https://teamfighttactics.leagueoflegends.com';
export const RIOT_LOCALES: Record<string, string> = { es: 'es-es', en: 'en-us' };

export function comparePatches(a: string, b: string): number {
  const [aSet = 0, aPatch = 0] = a.split('.').map(Number);
  const [bSet = 0, bPatch = 0] = b.split('.').map(Number);
  return aSet - bSet || aPatch - bPatch;
}

/** Busca en la página de novedades de Riot el enlace al parche más reciente. */
export function findLatestPatch(html: string, riotLocale: string): { version: string; url: string } | null {
  let latest: { version: string; url: string } | null = null;
  for (const [slug, set, patch] of html.matchAll(/teamfight-tactics-patch-(\d+)-(\d+)(?:-[a-z]+)*/g)) {
    const version = `${set}.${patch}`;
    if (!latest || comparePatches(version, latest.version) > 0) {
      latest = { version, url: `${ORIGIN}/${riotLocale}/news/game-updates/${slug}` };
    }
  }
  return latest;
}

export function decodeEntities(text: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (whole, hex, dec, name) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    if (dec) return String.fromCodePoint(Number(dec));
    return named[name.toLowerCase()] ?? whole;
  });
}

export function readMeta(html: string, property: string): string | null {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = new Map(
      [...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1]!.toLowerCase(), m[2] ?? m[3] ?? '']),
    );
    if ((attributes.get('property') ?? attributes.get('name')) === property) {
      return decodeEntities(attributes.get('content') ?? '').trim() || null;
    }
  }
  return null;
}

export async function getPage(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: { 'user-agent': 'TeaForTwo Discord bot' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`${url} respondió ${response.status}`);
  return response.text();
}

/** Último parche publicado por Riot en el idioma pedido. Lanza un error si la web no responde o cambia. */
export async function fetchLatestPatch(locale: string): Promise<Patch> {
  const riotLocale = RIOT_LOCALES[locale] ?? 'en-us';
  const latest = findLatestPatch(await getPage(`${ORIGIN}/${riotLocale}/news/game-updates/`), riotLocale);
  if (!latest) throw new Error('No se encontró ningún parche en la web de Riot');
  const article = await getPage(latest.url);
  // Riot publica antes las intermedias en inglés: esa página dice cuáles hay y la traducida, si llega, pone el texto.
  const updates = new Map<string, PatchUpdate>();
  if (riotLocale !== 'en-us') {
    const english = await getPage(latest.url.replace(`/${riotLocale}/`, '/en-us/')).catch((error) => {
      console.error('No se pudo leer el parche en inglés:', error);
      return '';
    });
    for (const update of parseUpdates(english)) updates.set(update.id, { ...update, translated: false });
  }
  for (const update of parseUpdates(article)) updates.set(update.id, update);
  return {
    ...latest,
    description: readMeta(article, 'og:description'),
    image: readMeta(article, 'og:image'),
    updates: [...updates.values()].sort((a, b) => a.order - b.order),
  };
}

/** Reutiliza cada respuesta durante un minuto, también los fallos, para que repetir `.parche` no sature la web de Riot. */
export function reuseForAMinute<T>(fetch: (locale: string) => Promise<T>, now = Date.now): (locale: string) => Promise<T> {
  const recent = new Map<string, { result: Promise<T>; at: number }>();
  return (locale) => {
    const last = recent.get(locale);
    if (last && now() - last.at < 60_000) return last.result;
    const result = fetch(locale);
    recent.set(locale, { result, at: now() });
    return result;
  };
}
