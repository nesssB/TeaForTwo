import type { Player, Track } from 'lavalink-client';
import { describe, expect, it, vi } from 'vitest';
import { artistKeys, artistTracks, artistsTracks, findArtist, isFromRadio, isSongBy, type Radio, remember, similarTracks, songKey, spreadArtists } from '../src/music/radio.js';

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

describe('radio de un artista', () => {
  const song = (title: string, info = {}) => track(title, { title, author: 'Canal', duration: 200_000, ...info });
  const estopa = { name: 'Estopa', key: 'estopa' };

  it('reconoce al artista escrito, también sin tildes o con erratas', () => {
    expect(findArtist('rosalia', [song('ROSALÍA - Malamente'), song('Bad Bunny - A'), song('Bad Bunny - B')])).toEqual({ name: 'ROSALÍA', key: 'rosalia' });
    expect(findArtist('chapell roan', ['A', 'B', 'C'].map((n) => song(`Chappell Roan - ${n}`)))?.name).toBe('Chappell Roan');
    expect(findArtist('nadie', [song('Uno - A'), song('Dos - B')])).toBeNull();
    expect(findArtist('nadie', [])).toBeNull();
  });

  it('la misma canción con otros invitados cuenta como una', () => {
    const titles = ['ROSALÍA - Berghain (Official Video)', 'ROSALÍA, Björk - Berghain', 'ROSALÍA - Berghain ft. Björk | LUX'];
    expect(new Set(titles.map((title) => songKey(title, false)))).toEqual(new Set(['berghain']));
    expect(songKey('Bad Bunny ft. Otro - Tema')).not.toBe(songKey('Bad Bunny ft. Otro - Distinto'));
  });

  it('solo vale lo que es una canción suya', () => {
    const ok = ['Estopa - Vino Tinto', 'Estopa y Vicentico - Tu Calorro', 'Rosario, Estopa - Tema'];
    const bad = ['Morad - Estopa', 'Estopa - Vino Tinto (Karaoke)', 'Estopa Mix 2026', 'Lo mejor de Estopa'];
    expect([...ok, ...bad].filter((title) => isSongBy(estopa, song(title)))).toEqual(ok);
    for (const info of [{ isStream: true }, { duration: 30_000 }, { duration: 3_600_000 }]) expect(isSongBy(estopa, song('Estopa - A', info))).toBe(false);
  });

  it('junta búsquedas y mixes sin repetir, y vuelve a empezar cuando han sonado todas', async () => {
    const search = vi.fn(async ({ query }: { query: string }) => {
      if (query === 'Estopa letra lyrics') throw new Error('falla una');
      return { tracks: query.includes('list=RD') ? [song('Estopa - C'), song('Otro - D')] : [song('Estopa - A'), song('Estopa - A (Letra)'), song('Estopa - B | En directo')] };
    });
    const player = { search } as unknown as Player;
    const names = async (played: Set<string>) => (await artistTracks(player, { ...estopa, played })).map(({ info }) => info.title).sort();
    expect(await names(new Set())).toEqual(['Estopa - A', 'Estopa - B | En directo', 'Estopa - C']);
    expect(await names(new Set(['a']))).toEqual(['Estopa - B | En directo', 'Estopa - C']);
    const played = new Set(['a', 'b', 'c']);
    const again = (await artistTracks(player, { ...estopa, played })).map(({ info }) => info.title);
    expect(again).toHaveLength(3);
    // La que acaba de sonar va la última.
    expect(again.at(-1)).toBe('Estopa - C');
    expect(played.size).toBe(0);
  });

  it('no vuelve a buscar hasta que han sonado todas', async () => {
    const search = vi.fn(async () => ({ tracks: [song('Estopa - A'), song('Estopa - B')] }));
    const player = { search } as unknown as Player;
    const artist = { ...estopa, played: new Set(['a']) };
    await artistTracks(player, artist);
    const searches = search.mock.calls.length;
    expect((await artistTracks(player, artist)).map(({ info }) => info.title)).toEqual(['Estopa - B']);
    expect(search).toHaveBeenCalledTimes(searches);
    artist.played.add('b');
    expect(await artistTracks(player, artist)).toHaveLength(2);
    expect(search.mock.calls.length).toBeGreaterThan(searches);
  });

  it('un título enorme no bloquea el bot', () => {
    const start = performance.now();
    for (const title of [' '.repeat(50_000) + 'x', '('.repeat(50_000), '[a'.repeat(50_000)]) {
      songKey(title);
      isSongBy(estopa, song(title, { author: title }));
    }
    expect(performance.now() - start).toBeLessThan(200);
  });

  it('con varios artistas van por turnos, sin repetir colaboraciones ni acabar con uno solo', async () => {
    const songs: Record<string, string[]> = {
      Estopa: Array.from({ length: 12 }, (_, i) => `Estopa - E${i}`),
      Rosalía: [...Array.from({ length: 6 }, (_, i) => `Rosalía - R${i}`), 'Rosalía, Estopa - Juntos'],
    };
    songs.Estopa!.push('Rosalía, Estopa - Juntos');
    const search = vi.fn(async ({ query }: { query: string }) => ({ tracks: (songs[query] ?? []).map((title) => song(title)) }));
    const player = { search } as unknown as Player;
    const artists = [{ ...estopa, played: new Set<string>() }, { name: 'Rosalía', key: 'rosalia', played: new Set(['r0']) }];
    const tracks = (await artistsTracks(player, artists, song('Estopa - Antes'))).map(({ info }) => info.title);
    expect(tracks[0]).toMatch(/^Rosalía/);
    expect(new Set(tracks).size).toBe(tracks.length);
    expect(tracks).not.toContain('Rosalía - R0');
    const count = (name: string) => tracks.filter((title) => title.startsWith(name)).length;
    expect(Math.abs(count('Estopa') - count('Rosalía'))).toBeLessThanOrEqual(1);
  });

  it('cada artista recuerda lo suyo', () => {
    const artists = [{ ...estopa, played: new Set<string>() }, { name: 'Rosalía', key: 'rosalia', played: new Set<string>() }];
    const radio = { played: new Set<string>(), loading: false, artists };
    remember(radio, song('Estopa - Uno'));
    remember(radio, song('Rosalía, Estopa - Juntos'));
    expect(artists.map(({ played }) => [...played])).toEqual([['uno', 'juntos'], ['juntos']]);
  });
});
