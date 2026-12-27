import type { Player, SearchResult, Track, UnresolvedTrack } from 'lavalink-client';

/** Marca, en `requester`, las canciones que pone la radio y no una persona. */
const RADIO = { id: 'radio' };
const REMEMBERED = 200;
/** Con cuántos vídeos más de la misma canción se prueba. */
const OTHER_VIDEOS = 5;

export interface Radio {
  /** `songKey` de lo que ya ha sonado, para no repetir. */
  played: Set<string>;
  loading: boolean;
}

export function isFromRadio(track: Track | UnresolvedTrack): boolean {
  return (track.requester as { id?: string } | undefined)?.id === RADIO.id;
}

/** La misma clave para los distintos vídeos de una canción: quita "(Official Video)", "[4K]" y los signos. */
export function songKey(title = ''): string {
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return plain(title.replace(/\([^)]*\)|\[[^\]]*\]|【[^】]*】/g, '')) || plain(title);
}

export function remember(radio: Radio, { info }: Track | UnresolvedTrack): void {
  radio.played.add(songKey(info.title));
  const [oldest] = radio.played;
  if (oldest && radio.played.size > REMEMBERED) radio.played.delete(oldest);
}

/** Canciones parecidas que no hayan sonado: el mix que hace YouTube a partir de esta. */
export async function similarTracks(player: Player, { info }: Track | UnresolvedTrack, played: Set<string>): Promise<Track[]> {
  const search = async (query: string) => ((await player.search({ query }, RADIO)) as SearchResult).tracks;
  const similarTo = async (id: string) => {
    // YouTube no hace mix de todos los vídeos; en ese caso Lavalink da un error.
    const mix = await search(`https://www.youtube.com/watch?v=${id}&list=RD${id}`).catch(() => []);
    const seen = new Set([...played, songKey(info.title)]);
    return mix.filter((track) => {
      const key = songKey(track.info.title);
      if (track.info.identifier === id || track.info.isStream || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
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
