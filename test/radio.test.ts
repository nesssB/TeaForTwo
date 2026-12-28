import type { Player, Track } from 'lavalink-client';
import { expect, it, vi } from 'vitest';
import { artistKeys, isFromRadio, type Radio, remember, similarTracks, songKey, spreadArtists } from '../src/music/radio.js';

const track = (identifier: string, info = {}) => ({ info: { identifier, sourceName: 'youtube', title: identifier, author: `De ${identifier}`, isStream: false, ...info } }) as unknown as Track;
const mix = 'https://www.youtube.com/watch?v=a&list=RDa';

function playerWith(results: Record<string, Track[]>) {
  const search = vi.fn(async ({ query }: { query: string }) => ({ tracks: results[query] ?? [] }));
  return { player: { search } as unknown as Player, search };
}

it('usa el mix de la canción sin ella, sin directos y sin lo que ya ha sonado', async () => {
  const { player, search } = playerWith({ [mix]: [track('a'), track('b'), track('c'), track('d', { isStream: true })] });
  expect((await similarTracks(player, track('a'), new Set(['b']))).map((t) => t.info.identifier)).toEqual(['c']);
  expect(search).toHaveBeenCalledExactlyOnceWith({ query: mix }, { id: 'radio' });
});

it('si la canción no es de YouTube, la busca allí', async () => {
  const { player } = playerWith({ 'Autora Tema': [track('a')], [mix]: [track('a'), track('b')] });
  const other = track('99', { sourceName: 'soundcloud', title: 'Tema', author: 'Autora' });
  expect((await similarTracks(player, other, new Set())).map((t) => t.info.identifier)).toEqual(['b']);
  expect(await similarTracks(playerWith({}).player, other, new Set())).toEqual([]);
});

it('si YouTube no hace mix de ese vídeo, usa otro de la misma canción', async () => {
  const search = vi.fn(async ({ query }: { query: string }) => {
    if (query === 'De x Tema (Official Video)') return { tracks: [track('x'), track('y'), track('a')] };
    if (query !== mix) throw new Error('sin mix');
    return { tracks: [track('a', { title: 'Tema (audio)' }), track('b')] };
  });
  const similar = await similarTracks({ search } as unknown as Player, track('x', { title: 'Tema (Official Video)' }), new Set());
  expect(similar.map((t) => t.info.identifier)).toEqual(['b']);
  expect(search).toHaveBeenCalledTimes(4);
});

it('reconoce la misma canción en otro vídeo', async () => {
  expect(songKey('【日本語字幕】Rick Astley - Never Gonna Give You Up')).toBe(songKey('Rick Astley - Never Gonna Give You Up (Official Video) [4K]'));
  expect(songKey('夜に駆ける')).not.toBe(songKey('群青'));
  expect(songKey('(G)I-DLE')).not.toBe('');
  expect(songKey('[Audio]')).toBe('audio');
  const { player } = playerWith({ [mix]: [track('b', { title: 'a (Lyrics)' }), track('c', { title: 'Otra' }), track('d', { title: 'Otra [Live]' })] });
  expect((await similarTracks(player, track('a'), new Set())).map((t) => t.info.identifier)).toEqual(['c']);
});

it('recuerda solo las últimas canciones y distingue las suyas', () => {
  const radio: Radio = { played: new Set(), loading: false };
  for (let i = 0; i <= 200; i++) remember(radio, track(String(i)));
  expect(radio.played.size).toBe(200);
  expect(radio.played.has('0')).toBe(false);
  expect(isFromRadio({ ...track('a'), requester: { id: 'radio' } })).toBe(true);
  expect(isFromRadio({ ...track('a'), requester: { id: '123' } })).toBe(false);
});

it.each([
  [{ title: 'Bad Bunny ft. Bomba Estéreo - Ojitos Lindos' }, ['badbunny', 'bombaestereo']],
  [{ title: 'J BALVIN x BAD BUNNY – LA CANCIÓN', author: 'Letras' }, ['jbalvin', 'badbunny']],
  [{ title: 'K/DA - POP/STARS (ft. Madison Beer)' }, ['kda']],
  [{ title: 'a-ha - Take On Me' }, ['aha']],
  [{ title: 'Tema', author: 'ChappellRoanVEVO' }, ['chappellroan']],
  [{ title: 'Tema', author: 'Estopa - Topic' }, ['estopa']],
])('sabe quién canta %o', (info, artists) => {
  expect(artistKeys(info)).toEqual(artists);
});

it('separa las canciones de un mismo artista y deja fuera las que no puede', () => {
  const by = (...titles: string[]) => titles.map((title) => track(title, { title }));
  const names = (tracks: Track[]) => tracks.map(({ info }) => info.title);
  const [seed] = by('A - 0');
  expect(names(spreadArtists(seed!, by('A - 1', 'A - 2', 'B - 1', 'C - 1', 'A, B - 3', 'D - 1')))).toEqual(['B - 1', 'C - 1', 'A - 1', 'D - 1']);
  expect(names(spreadArtists(seed!, by('A - 1', 'A - 2')))).toEqual(['A - 1', 'A - 2']);
});
