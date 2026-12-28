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
}

export function isFromRadio(track: Track | UnresolvedTrack): boolean {
  return (track.requester as { id?: string } | undefined)?.id === RADIO.id;
}

const plainKey = (text: string) => text.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** La misma clave para los distintos vídeos de una canción: quita "(Official Video)", "[4K]" y los signos. */
export function songKey(title = ''): string {
  return plainKey(title.replace(/\([^)]*\)|\[[^\]]*\]|【[^】]*】/g, '')) || plainKey(title);
}

/**
 * Quién canta. En YouTube suele estar en el título, "Artista, Otro - Canción", y el canal puede ser de letras o de
 * una discográfica; por eso solo se mira si el título no lo dice.
 */
export function artistKeys({ title = '', author = '' }: { title?: string; author?: string }): string[] {
  const [written, ...song] = title.split(/\s+[-–—]\s+/);
  const artists = song.length > 0 ? written! : author.replace(/\s*(?:vevo|- topic|\(?official\)?|\(?oficial\)?)\s*$/i, '');
  return artists.split(/,|&|\s(?:x|y|vs\.?)\s|[\s(](?:ft|feat|featuring)\b/i).map(plainKey).filter(Boolean);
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

export function remember(radio: Radio, { info }: Track | UnresolvedTrack): void {
  radio.played.add(songKey(info.title));
  const [oldest] = radio.played;
  if (oldest && radio.played.size > REMEMBERED) radio.played.delete(oldest);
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
