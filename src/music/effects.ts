import type { Player } from 'lavalink-client';

export type Effect = 'nightcore' | 'bass' | 'slow';

/** Cuánto sube cada una de las 15 bandas, desde 25 Hz. Las demás bajan un poco para que los graves no distorsionen. */
const BASS = [0.18, 0.14, 0.09, 0.03, ...Array<number>(11).fill(-0.04)];

/** `rate` cambia la velocidad y el tono a la vez. */
const EFFECTS: Record<Effect, { rate?: number; bands?: number[] }> = {
  nightcore: { rate: 1.25 },
  bass: { bands: BASS },
  slow: { rate: 0.8 },
};

/** Sustituye el efecto que hubiera; con null, la música suena tal cual. Sigue puesto en las canciones siguientes. */
export async function applyEffect({ filterManager }: Player, effect: Effect | null): Promise<void> {
  const { rate = 1, bands = [] } = effect ? EFFECTS[effect] : {};
  filterManager.data.timescale = { speed: 1, pitch: 1, rate };
  filterManager.equalizerBands = bands.map((gain, band) => ({ band, gain }));
  await filterManager.applyPlayerFilters();
}
