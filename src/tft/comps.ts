import type { Store } from '../db/store.js';
import { matchNames, nameKey } from './names.js';
import { teamCode } from './planner.js';
import { type NameKind, type Translations, translateName } from './riotNames.js';

export type Tier = 'S' | 'A';

export interface Comp {
  name: string;
  tier: Tier;
  /** Cómo se juega: "Fast 8", "Slow Roll (6)"... */
  style: string | null;
  champions: string[];
  /** Rasgos activos: con campeones suficientes para el primer nivel. */
  traits: string[];
  /** Objetos recomendados para los carries y el tanque principal. No está en las listas guardadas por versiones anteriores. */
  builds?: Build[];
  /** Puesto medio en que acaba, del 1 al 8. Solo lo da MetaTFT. */
  average?: number;
}

export interface Build {
  champion: string;
  items: string[];
}

export interface CompList {
  /** Parche que indica la web, por ejemplo "19.2b". */
  patch: string;
  comps: Comp[];
  /** Todos los campeones y rasgos del set, también los que no salen en ninguna composición. */
  names: string[];
  /** Falta si no se pudo leer. */
  translations?: Translations;
  /** Versión de estos datos cuando se guardaron. */
  format?: number;
}

/** Condiciones que debe cumplir la composición. Las que faltan no filtran. */
export interface CompFilter {
  tier?: Tier;
  /** Estilo de juego: "reroll6", "fast 8", o solo "reroll" para cualquier nivel. */
  style?: string;
  /** Nombre de un campeón o de un rasgo. */
  search?: string;
  /** Nombre de un objeto recomendado para alguno de sus campeones. */
  item?: string;
  /** Campeones que no puede llevar y rasgos que no puede tener activos, como los da `readAvoid`. */
  avoid?: string[];
  /** Nombres de las composiciones ya enseñadas, de la más antigua a la última. Solo se repiten si no quedan otras. */
  seen?: string[];
}

/** "Slow Roll (6)", "reroll 6" y "reroll6" son la misma clave. */
function styleKey(style: string): string {
  return nameKey(style).replace(/^(slow|re)?roll/, 'reroll').replace('estandar', 'standard');
}

export function isSlowRoll(style: string): boolean {
  return styleKey(style).startsWith('reroll');
}

function hasStyle(comp: Comp, style: string): boolean {
  const key = comp.style && styleKey(comp.style);
  const wanted = styleKey(style);
  return Boolean(key && wanted) && (key === wanted || (!/\d/.test(wanted) && key!.startsWith(wanted)));
}

export type PickedComp = Comp & Pick<CompList, 'patch' | 'translations'> & { code: string | null; source: SourceName };

export interface CompPair {
  first: PickedComp;
  second: PickedComp;
  /** Campeones que están en las dos. */
  shared: string[];
  /** Cuántas parejas hay así. */
  total: number;
}

function namesOf(comp: Comp): string[] {
  return [...comp.champions, ...comp.traits];
}

function itemsOf(comp: Comp): string[] {
  return comp.builds?.flatMap((build) => build.items) ?? [];
}

/** Cuántos repartos se prueban al azar para quedarse con el mejor. Con ocho personas tarda pocos milisegundos. */
const DEALS = 300;

/** Las palabras que se prueban juntas al leer varios nombres seguidos; el más largo tiene cuatro. */
const MAX_WORDS = 5;

/** Los nombres en inglés que encajan con lo escrito en inglés o en cualquier idioma del bot. */
function findNames(search: string, kind: NameKind, names: string[], translations: Translations = {}): string[] {
  const written = (name: string) => [name, ...Object.keys(translations).map((locale) => translateName(translations, locale, kind, name))];
  const found = matchNames(search, names.flatMap(written));
  return names.filter((name) => written(name).some((text) => found.includes(text)));
}

/** De dónde sale una lista. */
export type SourceName = 'tftactics' | 'metatft';
/** La de quien no ha elegido ninguna. */
export const DEFAULT_SOURCE: SourceName = 'tftactics';

const DAY = 24 * 60 * 60_000;
const RETRY = 60 * 60_000;
/** Súbelo al cambiar lo que se guarda en la lista, para que se vuelva a leer. */
const FORMAT = 3;

/** Composiciones S y A. Lee la web una vez al día como mucho y, si falla, usa la última lista guardada. */
export class CompSource {
  private nextTry = 0;
  private pending: Promise<void> | undefined;

  constructor(
    private readonly store: Store,
    private readonly fetchComps: () => Promise<CompList>,
    private readonly now = Date.now,
    private readonly source: SourceName = DEFAULT_SOURCE,
  ) {}

  /** Una composición al azar, o null si ninguna cumple el filtro. */
  async pick(filter: CompFilter = {}, random = Math.random): Promise<PickedComp | null> {
    return (await this.pickSome(1, filter, random)).picked[0] ?? null;
  }

  /** Varias composiciones distintas al azar, y cuántas hay en total que cumplan el filtro. */
  async pickSome(count: number, filter: CompFilter = {}, random = Math.random): Promise<{ picked: PickedComp[]; total: number }> {
    const { matching } = await this.candidates(filter);
    const { seen = [] } = filter;
    const without = (names: string[]) => matching.filter(({ name }) => !names.includes(name));
    // Si ya han salido todas, al menos que no sean las últimas.
    const left = [without(seen), without(seen.slice(-count)), [...matching]].find((comps) => comps.length > 0) ?? [];
    const picked: PickedComp[] = [];
    while (picked.length < count && left.length > 0) picked.push(...left.splice(Math.floor(random() * left.length), 1));
    return { picked, total: matching.length };
  }

  /** Las que acaban en mejor puesto medio, de mejor a peor. Solo con una fuente que lo dé. */
  async best(count: number): Promise<PickedComp[]> {
    const list = await this.list();
    const ranked = list.comps.filter(({ average }) => average !== undefined).sort((a, b) => a.average! - b.average!);
    return ranked.slice(0, count).map((comp) => this.complete(comp, list));
  }

  /**
   * Dos composiciones al azar, una Slow Roll y otra que no ("Fast 8", "Fast 9"...), que no comparten campeones.
   * Si no hubiera ninguna pareja así, da una de las que menos comparten.
   * El tier y lo que se evita valen para las dos; el estilo y la búsqueda, para una al menos.
   */
  async pickPair({ style, ...filter }: CompFilter = {}, random = Math.random): Promise<CompPair | null> {
    const { all, matching } = await this.candidates(filter);
    let best: Omit<CompPair, 'total'>[] = [];
    let least = Infinity;
    for (const first of matching) {
      for (const second of all) {
        // Si las dos cumplen la búsqueda, la pareja saldría dos veces.
        const repeated = matching.includes(second) && all.indexOf(second) < all.indexOf(first);
        if (repeated || !first.style || !second.style || isSlowRoll(first.style) === isSlowRoll(second.style)) continue;
        if (style && !hasStyle(first, style) && !hasStyle(second, style)) continue;
        const shared = first.champions.filter((champion) => second.champions.includes(champion));
        if (shared.length < least) {
          least = shared.length;
          best = [];
        }
        if (shared.length === least) best.push({ first, second, shared });
      }
    }
    const { seen = [] } = filter;
    const known = (names: string[]) => best.map(({ first, second }) => [first, second].filter(({ name }) => names.includes(name)).length);
    // La que tenga menos ya enseñadas; si todas lo están, menos de la última pareja.
    let counts = known(seen);
    if (Math.min(...counts) === 2) counts = known(seen.slice(-2));
    const fresh = best.filter((_pair, i) => counts[i] === Math.min(...counts));
    const pair = fresh[Math.floor(random() * fresh.length)];
    return pair ? { ...pair, total: best.length } : null;
  }

  /**
   * Una composición distinta para cada persona, con los menos campeones repetidos que encuentre y, a igualdad, con
   * las menos ya enseñadas. Si no hay para todas, da las que haya. `shared` son los campeones que se repiten.
   */
  async pickDeal(people: number, filter: CompFilter = {}, random = Math.random): Promise<{ picked: PickedComp[]; shared: string[]; total: number }> {
    const { matching } = await this.candidates(filter);
    const { seen = [] } = filter;
    const any = <T>(list: T[]) => list[Math.floor(random() * list.length)]!;
    const deal = () => {
      const picked: PickedComp[] = [];
      const used = new Map<string, number>();
      while (picked.length < Math.min(people, matching.length)) {
        const left = matching.filter((comp) => !picked.includes(comp));
        const costs = left.map(({ champions }) => champions.reduce((sum, champion) => sum + (used.get(champion) ?? 0), 0));
        const least = Math.min(...costs);
        const comp = any(left.filter((_comp, i) => costs[i] === least));
        picked.push(comp);
        for (const champion of comp.champions) used.set(champion, (used.get(champion) ?? 0) + 1);
      }
      const shared = [...used].filter(([, times]) => times > 1);
      return {
        picked,
        shared: shared.map(([champion]) => champion),
        overlap: shared.reduce((sum, [, times]) => sum + times - 1, 0),
        repeated: picked.filter(({ name }) => seen.includes(name)).length,
      };
    };
    let best = deal();
    for (let i = 1; i < DEALS; i++) {
      const next = deal();
      if (next.overlap < best.overlap || (next.overlap === best.overlap && next.repeated < best.repeated)) best = next;
    }
    return { picked: best.picked, shared: best.shared, total: matching.length };
  }

  /**
   * Los campeones y rasgos de un texto como "miss fortune, jax pentakill", en inglés. Las comas no hacen falta.
   * `unknown` es lo primero que no se reconoce.
   */
  async readAvoid(text: string): Promise<{ names: string[]; unknown?: string }> {
    const { names, translations } = await this.list();
    const found = new Set<string>();
    for (const part of text.split(/[,;]|\s+y\s+/i)) {
      let words = part.split(/\s+/).filter((word) => nameKey(word));
      while (words.length > 0) {
        // Primero el nombre más largo, para que "miss fortune" no se lea como dos.
        let length = Math.min(words.length, MAX_WORDS);
        const read = () => findNames(words.slice(0, length).join(' '), 'traits', names, translations);
        let matches = read();
        while (matches.length === 0 && --length > 0) matches = read();
        if (matches.length === 0) return { names: [...found], unknown: words[0] };
        for (const name of matches) found.add(name);
        words = words.slice(length);
      }
    }
    return { names: [...found] };
  }

  async knowsStyle(style: string): Promise<boolean> {
    return (await this.list()).comps.some((comp) => hasStyle(comp, style));
  }

  /** Si lo escrito es un campeón o un rasgo del set. */
  async knows(search: string): Promise<boolean> {
    const { names, translations } = await this.list();
    return findNames(search, 'traits', names, translations).length > 0;
  }

  /** Si lo escrito es un objeto, aunque ninguna composición lo lleve. */
  async knowsItem(item: string): Promise<boolean> {
    const { comps, translations = {} } = await this.list();
    const official = Object.values(translations).flatMap((names) => Object.entries(names.items ?? {}).flat());
    return matchNames(item, [...official, ...comps.flatMap(itemsOf)]).length > 0;
  }

  /** Los estilos que tiene alguna composición ahora mismo. */
  async styles(): Promise<string[]> {
    const styles = (await this.list()).comps.flatMap((comp) => comp.style ?? []);
    return [...new Set(styles)].sort();
  }

  /** Las composiciones del tier y estilo pedidos, sin lo que se evita, y, de ellas, las que cumplen también lo demás. */
  private async candidates({ tier, style, search, item, avoid = [] }: CompFilter): Promise<{ all: PickedComp[]; matching: PickedComp[] }> {
    const list = await this.list();
    const { comps, names, translations } = list;
    const every = comps
      .filter((comp) => (!tier || comp.tier === tier) && (!style || hasStyle(comp, style)) && !namesOf(comp).some((name) => avoid.includes(name)))
      .map((comp) => this.complete(comp, list));
    const wanted = search && findNames(search, 'traits', names, translations);
    const items = item && findNames(item, 'items', comps.flatMap(itemsOf), translations);
    const matches = (comp: Comp) =>
      (!wanted || namesOf(comp).some((name) => wanted.includes(name))) &&
      (!items || itemsOf(comp).some((name) => items.includes(name)));
    // Mejor las que se puedan pegar, si las hay.
    const ready = every.filter((comp) => comp.code);
    const all = ready.some(matches) ? ready : every;
    return { all, matching: all.filter(matches) };
  }

  /** La composición con lo que hace falta para enseñarla. */
  private complete(comp: Comp, { patch, translations }: CompList): PickedComp {
    return { ...comp, patch, translations, source: this.source, code: teamCode(comp.champions, Number.parseInt(patch, 10)) };
  }

  /** La lista entera, con las S y A. */
  async list(): Promise<CompList> {
    const saved = this.saved();
    if ((!saved || this.now() - saved.savedAt >= DAY) && this.now() >= this.nextTry) {
      this.pending ??= this.refresh().finally(() => (this.pending = undefined));
      await this.pending;
    }
    const list = this.saved();
    if (!list) throw new Error('Todavía no hay ninguna lista de composiciones guardada');
    return list.value;
  }

  private saved() {
    const list = this.store.compList(this.source);
    // Las listas guardadas antes de poder filtrar no tienen nombres ni rasgos: hay que leerlas otra vez.
    if (!list?.value.names) return null;
    // Una lista incompleta sirve si la web falla, pero hay que intentar leerla ya.
    const complete = list.value.translations && list.value.format === FORMAT;
    return complete ? list : { ...list, savedAt: 0 };
  }

  private async refresh(): Promise<void> {
    try {
      const list = await this.fetchComps();
      if (!list.translations) {
        list.translations = this.saved()?.value.translations;
        this.nextTry = this.now() + RETRY;
      }
      this.store.saveCompList(this.source, { ...list, format: FORMAT }, this.now());
    } catch (error) {
      this.nextTry = this.now() + RETRY;
      console.error(`No se pudieron leer las composiciones de ${this.source}; se reintentará en una hora:`, error);
    }
  }
}
