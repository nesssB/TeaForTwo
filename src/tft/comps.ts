import type { Store } from '../db/store.js';
import { matchNames } from './names.js';
import { teamCode } from './planner.js';

export type Tier = 'S' | 'A';

export interface Comp {
  name: string;
  tier: Tier;
  /** Cómo se juega: "Fast 8", "Slow Roll (6)"... */
  style: string | null;
  champions: string[];
  /** Rasgos activos: con campeones suficientes para el primer nivel. */
  traits: string[];
}

export interface CompList {
  /** Parche que indica la web, por ejemplo "19.2b". */
  patch: string;
  comps: Comp[];
  /** Todos los campeones y rasgos del set, también los que no salen en ninguna composición. */
  names: string[];
}

/** Condiciones que debe cumplir la composición. Las que faltan no filtran. */
export interface CompFilter {
  tier?: Tier;
  /** Nombre de un campeón o de un rasgo. */
  search?: string;
}

export type PickedComp = Comp & { patch: string; code: string | null };

const DAY = 24 * 60 * 60_000;
const RETRY = 60 * 60_000;

/** Composiciones S y A. Lee la web una vez al día como mucho y, si falla, usa la última lista guardada. */
export class CompSource {
  private nextTry = 0;
  private pending: Promise<void> | undefined;

  constructor(
    private readonly store: Store,
    private readonly fetchComps: () => Promise<CompList>,
    private readonly now = Date.now,
  ) {}

  /** Una composición al azar, o null si ninguna cumple el filtro. */
  async pick({ tier, search }: CompFilter = {}, random = Math.random): Promise<PickedComp | null> {
    const { patch, comps, names } = await this.list();
    const wanted = search && matchNames(search, names);
    const all = comps
      .filter((comp) => !tier || comp.tier === tier)
      .filter((comp) => !wanted || [...comp.champions, ...comp.traits].some((name) => wanted.includes(name)))
      .map((comp) => ({ ...comp, patch, code: teamCode(comp.champions, Number.parseInt(patch, 10)) }));
    // Mejor una que se pueda pegar, si la hay.
    const ready = all.filter((comp) => comp.code);
    const pool = ready.length > 0 ? ready : all;
    return pool[Math.floor(random() * pool.length)] ?? null;
  }

  /** Si lo escrito es un campeón o un rasgo del set. */
  async knows(search: string): Promise<boolean> {
    return matchNames(search, (await this.list()).names).length > 0;
  }

  private async list(): Promise<CompList> {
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
    const list = this.store.compList();
    // Las listas guardadas antes de poder filtrar no tienen nombres ni rasgos: hay que leerlas otra vez.
    return list?.value.names ? list : null;
  }

  private async refresh(): Promise<void> {
    try {
      this.store.saveCompList(await this.fetchComps(), this.now());
    } catch (error) {
      this.nextTry = this.now() + RETRY;
      console.error('No se pudieron leer las composiciones; se reintentará en una hora:', error);
    }
  }
}
