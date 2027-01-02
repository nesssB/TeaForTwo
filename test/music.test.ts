import { EventEmitter } from 'node:events';
import type { Client } from 'discord.js';
import type { Player } from 'lavalink-client';
import { expect, it, vi } from 'vitest';
import { Store } from '../src/db/store.js';
import { Music } from '../src/music/music.js';

const song = (encoded: string) => ({ encoded, info: { title: encoded } });
type Song = ReturnType<typeof song>;
const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(song) as [Song, Song, Song, Song];

function setup(previous: Song[], current: Song, tracks: Song[]) {
  const lavalink = { host: '127.0.0.1', port: 1, password: 'x' };
  const music = new Music(new EventEmitter() as unknown as Client, new Store(':memory:'), lavalink, { ok: vi.fn(), fail: vi.fn() });
  const queue = { previous, current, tracks };
  const play = vi.fn(async ({ clientTrack }: { clientTrack: Song }) => void (queue.current = clientTrack));
  return { music, queue, play, player: { queue, play } as unknown as Player };
}

it('anterior va hacia atrás y deja lo que sonaba para después', async () => {
  const { music, queue, player } = setup([b, a], c, [d]);
  await music.previous(player);
  expect(queue).toEqual({ previous: [a], current: b, tracks: [c, d] });
  await music.previous(player);
  expect(queue).toEqual({ previous: [], current: a, tracks: [b, c, d] });
  expect(music.hasPrevious(player)).toBe(false);
});

it('anterior no se queda en la canción que se repite', async () => {
  const { music, queue, player } = setup([b, b, a], b, []);
  await music.previous(player);
  expect(queue).toEqual({ previous: [], current: a, tracks: [b] });
  expect(music.hasPrevious(setup([b, b], b, []).player)).toBe(false);
});

it('anterior no duplica la canción que esperaba al final al repetir la cola', async () => {
  const { music, queue, player } = setup([a], b, [c, a]);
  await music.previous(player);
  expect(queue).toEqual({ previous: [], current: a, tracks: [b, c] });
});

it('un efecto sustituye al anterior, y ninguno los quita', async () => {
  const filters = { data: { timescale: {} }, equalizerBands: [] as { band: number }[], applyPlayerFilters: vi.fn() };
  const { music } = setup([], a, []);
  const player = { guildId: 'g', filterManager: filters } as unknown as Player;
  await music.effect(player, 'nightcore');
  expect(filters).toMatchObject({ data: { timescale: { rate: 1.25 } }, equalizerBands: [] });
  await music.effect(player, 'bass');
  expect(filters.data.timescale).toEqual({ speed: 1, pitch: 1, rate: 1 });
  expect(filters.equalizerBands.map(({ band }) => band)).toEqual(Array.from({ length: 15 }, (_, band) => band));
  await music.effect(player, null);
  expect(filters.equalizerBands).toEqual([]);
  expect(filters.applyPlayerFilters).toHaveBeenCalledTimes(3);
});
