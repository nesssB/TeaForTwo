import type { Player, SearchResult, Track, UnresolvedTrack } from 'lavalink-client';

/** Marca, en `requester`, las canciones que pone la radio y no una persona. */
const RADIO = { id: 'radio' };
const REMEMBERED = 200;
/** Con cuántos vídeos más de la misma canción se prueba. */
const OTHER_VIDEOS = 5;
/** Cuántas canciones de otros artistas van, como poco, entre dos del mismo. */
const ARTIST_GAP = 2;

export interface Radio {
  /** `songKey` de lo que ya ha sonado, para no repetir. */
  played: Set<string>;
  loading: boolean;
  /** Si están, la radio solo pone canciones suyas, y cada uno lleva la cuenta de las que han sonado. */
  artists?: RadioArtist[];
}

export interface RadioArtist extends Artist {
  played: Set<string>;
  /** Sus canciones por `songKey`. Solo se buscan otra vez cuando han sonado todas, para no saturar YouTube. */
  songs?: Map<string, Track>;
}

export interface Artist {
  name: string;
  /** `plainKey` del nombre. */
  key: string;
}

export function isFromRadio(track: Track | UnresolvedTrack): boolean {
  return (track.requester as { id?: string } | undefined)?.id === RADIO.id;
}

/** Hasta dónde se mira un título: los de YouTube no pasan de 100 y uno enorme, hecho a propósito, bloquearía el bot. */
const MAX_TITLE = 300;

/** Separa "Artista - Canción". */
const SEPARATOR = /\s+[-–—]\s+/;

const plainKey = (text: string) => text.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** La misma clave para los distintos vídeos de una canción: quita "(Official Video)", "[4K]", "| Vevo", "Letra" y los signos. `withArtist` a false deja solo la canción. */
export function songKey(title = '', withArtist = true): string {
  const short = title.slice(0, MAX_TITLE);
  const clean = short
    .replace(/\([^)]*\)|\[[^\]]*\]|【[^】]*】/g, '')
    .replace(/\s\|.*$/, '')
    .replace(/\b(?:(?:official|lyrics?|music) )*(?:video ?clip|video|lyrics?|letra|audio|visualizer)(?: oficial)?\s*$/i, '');
  const [artist = '', ...rest] = clean.split(SEPARATOR);
  const song = rest.join(' ').replace(/\s(?:ft|feat)\b.*$/i, '');
  return (song && plainKey(withArtist ? artist + song : song)) || plainKey(clean) || plainKey(short);
}

/**
 * Quién canta. En YouTube suele estar en el título, "Artista, Otro - Canción", y el canal puede ser de letras o de
 * una discográfica; por eso solo se mira si el título no lo dice.
 */
function artistNames({ title = '', author = '' }: { title?: string; author?: string }): string[] {
  const [written, ...song] = title.slice(0, MAX_TITLE).split(SEPARATOR);
  const artists = song.length > 0 ? written! : author.slice(0, MAX_TITLE).replace(/\s*(?:vevo|- topic|\(?official\)?|\(?oficial\)?)\s*$/i, '');
  return artists.split(/,|&|\s(?:x|y|vs\.?)\s|[\s(](?:ft|feat|featuring)\b/i).map((name) => name.trim()).filter(plainKey);
}

export function artistKeys(info: { title?: string; author?: string }): string[] {
  return artistNames(info).map(plainKey);
}

/** Las mismas canciones, separando las de un mismo artista. Las que no se pueden separar se quedan fuera. */
export function spreadArtists<T extends Track | UnresolvedTrack>(after: Track | UnresolvedTrack, tracks: T[]): T[] {
  const left = [...tracks];
  const spread: T[] = [];
  const recent = [artistKeys(after.info)];
  while (left.length > 0) {
    const next = left.findIndex(({ info }) => !artistKeys(info).some((artist) => recent.flat().includes(artist)));
    if (next < 0) break;
    const [track] = left.splice(next, 1);
    spread.push(track!);
    recent.push(artistKeys(track!.info));
    if (recent.length > ARTIST_GAP) recent.shift();
  }
  // Si son todas del mismo artista, mejor eso que quedarse sin radio.
  return spread.length > 0 ? spread : tracks;
}

export function remember({ artists, played }: Radio, { info }: Track | UnresolvedTrack): void {
  const add = (songs: Set<string>, key: string) => {
    songs.add(key);
    const [oldest] = songs;
    if (oldest && songs.size > REMEMBERED) songs.delete(oldest);
  };
  if (!artists) return add(played, songKey(info.title));
  const singers = artistKeys(info);
  for (const artist of artists) if (singers.includes(artist.key)) add(artist.played, songKey(info.title, false));
}

/** Canciones parecidas que no hayan sonado: el mix que hace YouTube a partir de esta. */
export async function similarTracks(player: Player, seed: Track | UnresolvedTrack, played: Set<string>): Promise<Track[]> {
  const { info } = seed;
  const search = async (query: string) => ((await player.search({ query }, RADIO)) as SearchResult).tracks;
  const similarTo = async (id: string) => {
    // YouTube no hace mix de todos los vídeos; en ese caso Lavalink da un error.
    const mix = await search(`https://www.youtube.com/watch?v=${id}&list=RD${id}`).catch(() => []);
    const seen = new Set([...played, songKey(info.title)]);
    const fresh = mix.filter((track) => {
      const key = songKey(track.info.title);
      if (track.info.identifier === id || track.info.isStream || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return spreadArtists(seed, fresh);
  };

  const own = info.sourceName === 'youtube' ? info.identifier : undefined;
  const similar = own ? await similarTo(own) : [];
  if (similar.length > 0) return similar;
  // Si no hay mix, o la canción no es de YouTube, vale el de otro vídeo de la misma canción.
  const others = (await search(`${info.author ?? ''} ${info.title}`)).filter((track) => track.info.identifier !== own);
  for (const { info: other } of others.slice(0, OTHER_VIDEOS)) {
    const found = await similarTo(other.identifier);
    if (found.length > 0) return found;
  }
  return [];
}

/** Lo que sale al buscar a un artista y no es una canción suya. */
const NOT_A_SONG = /\b(?:karaoke|cover|instrumental|reacts?|reaction|nightcore|sped up|slowed|8d|playlist|mix|full album|medley|concert|concierto|interview|entrevista|teaser|trailer|making of|behind the scenes|tutorial)\b/i;
const ARTIST_SEARCHES = ['', ' official video', ' audio', ' letra lyrics'];
/** Con cuántas canciones del artista se mira además su mix, donde salen otras menos conocidas. */
const ARTIST_MIXES = 3;

export function isSongBy({ key }: Artist, { info }: Track | UnresolvedTrack): boolean {
  const { duration = 0, isStream, title = '' } = info;
  return !isStream && duration >= 60_000 && duration <= 600_000 && !NOT_A_SONG.test(title.slice(0, MAX_TITLE)) && artistKeys(info).includes(key);
}

/** De qué artista son los resultados de una búsqueda: el que se ha escrito o, si tiene erratas, el que más sale. */
export function findArtist(written: string, tracks: (Track | UnresolvedTrack)[]): Artist | null {
  const found = new Map<string, { name: string; count: number }>();
  for (const name of tracks.flatMap(({ info }) => artistNames(info))) {
    const key = plainKey(name);
    found.set(key, { name: found.get(key)?.name ?? name, count: (found.get(key)?.count ?? 0) + 1 });
  }
  const key = plainKey(written);
  const exact = found.get(key);
  if (exact) return { key, name: exact.name };
  const [most] = [...found].sort(([, a], [, b]) => b.count - a.count);
  return most && (most[1].count > 2 || tracks.length === 1) ? { key: most[0], name: most[1].name } : null;
}

/** Canciones de un artista que no hayan sonado, en orden aleatorio. Cuando ya han sonado todas, vuelve a empezar. */
export async function artistTracks(player: Player, artist: RadioArtist): Promise<Track[]> {
  const { played } = artist;
  const fresh = () => [...(artist.songs ?? [])].filter(([key]) => !played.has(key));
  if (fresh().length === 0) artist.songs = new Map([...(artist.songs ?? []), ...(await findSongs(player, artist))]);
  const songs = artist.songs!;
  if (fresh().length > 0) return shuffled(fresh()).map(([, track]) => track);
  // Al volver a empezar, la mitad que ha sonado hace menos va al final.
  const recent = new Set([...played].slice(-Math.floor(songs.size / 2)));
  played.clear();
  const again = shuffled([...songs]);
  return [...again.filter(([key]) => !recent.has(key)), ...again.filter(([key]) => recent.has(key))].map(([, track]) => track);
}

async function findSongs(player: Player, artist: Artist): Promise<Map<string, Track>> {
  const search = async (query: string) => {
    const result = (await player.search({ query }, RADIO).catch(() => null)) as SearchResult | null;
    return result?.tracks.filter((track) => isSongBy(artist, track)) ?? [];
  };
  const songs = new Map<string, Track>();
  const add = (tracks: Track[]) => {
    for (const track of tracks) {
      const key = songKey(track.info.title, false);
      if (!songs.has(key)) songs.set(key, track);
    }
  };
  add((await Promise.all(ARTIST_SEARCHES.map((extra) => search(artist.name + extra)))).flat());
  const seeds = shuffled([...songs.values()]).filter(({ info }) => info.sourceName === 'youtube').slice(0, ARTIST_MIXES);
  add((await Promise.all(seeds.map(({ info: { identifier: id } }) => search(`https://www.youtube.com/watch?v=${id}&list=RD${id}`)))).flat());
  return songs;
}

/** Con varios artistas, cuántas canciones de cada uno se ponen como poco antes de buscar más. */
const MIN_ROUNDS = 5;

/** Canciones de varios artistas, por turnos para que suenen por igual. Empieza por uno que no cante `last`. */
export async function artistsTracks(player: Player, artists: RadioArtist[], last: Track | UnresolvedTrack): Promise<Track[]> {
  const lists = await Promise.all(artists.map((artist) => artistTracks(player, artist)));
  if (lists.length === 1) return lists[0]!;
  const singing = artistKeys(last.info);
  const turns = artists
    .map(({ key }, i) => ({ list: lists[i]!, sounding: singing.includes(key) }))
    .filter(({ list }) => list.length > 0)
    .sort((a, b) => Number(a.sounding) - Number(b.sounding));
  // Hasta donde llega el que menos tiene: con el resto, al final solo sonaría uno.
  const rounds = Math.max(MIN_ROUNDS, Math.min(...turns.map(({ list }) => list.length)));
  const songs = new Map<string, Track>();
  for (let round = 0; round < rounds; round++) {
    for (const { list } of turns) {
      const track = list[round];
      // Una colaboración entre dos de ellos sale en las dos listas.
      if (track && !songs.has(songKey(track.info.title, false))) songs.set(songKey(track.info.title, false), track);
    }
  }
  return [...songs.values()];
}

function shuffled<T>(items: T[]): T[] {
  return items
    .map((item) => ({ item, order: Math.random() }))
    .sort((a, b) => a.order - b.order)
    .map(({ item }) => item);
}
