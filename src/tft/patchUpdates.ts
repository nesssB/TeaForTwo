import { decodeEntities } from './patch.js';

/** Actualización intermedia de un parche. Riot la añade a la página del parche, no publica otra. */
export interface PatchUpdate {
  /** Mes y día ("12-18"): es igual en todos los idiomas. */
  id: string;
  date: { month: number; day: number } | null;
  order: number;
  /** Texto en el Markdown de Discord. */
  text: string;
  translated: boolean;
}

const SECTION = 'MID-PATCH UPDATES';
const MONTHS: string[][] = [
  ['january', 'enero'],
  ['february', 'febrero'],
  ['march', 'marzo'],
  ['april', 'abril'],
  ['may', 'mayo'],
  ['june', 'junio'],
  ['july', 'julio'],
  ['august', 'agosto'],
  ['september', 'septiembre'],
  ['october', 'octubre'],
  ['november', 'noviembre'],
  ['december', 'diciembre'],
];

interface Block {
  fragmentId?: string;
  characters?: { changes?: { title?: string; description?: { body?: string } }[] }[];
}

/** Lee "DECEMBER 18TH" o "18 DE DICIEMBRE". Si el título no empieza por una fecha devuelve null. */
export function parseDate(title: string): { month: number; day: number } | null {
  const match = /^(?:([a-z]+) (\d{1,2})(?:st|nd|rd|th)?\b|(\d{1,2}) de ([a-z]+))/i.exec(title.trim());
  const name = (match?.[1] ?? match?.[4])?.toLowerCase();
  const month = MONTHS.findIndex((names) => name && names.includes(name)) + 1;
  return month ? { month, day: Number(match?.[2] ?? match?.[3]) } : null;
}

export function htmlToMarkdown(html: string): string {
  let depth = 0;
  const text = html
    .replace(/\s+/g, ' ')
    .replace(/<(\/?)(\w+)[^>]*>/g, (_tag, slash: string, rawName: string) => {
      const name = rawName.toLowerCase();
      if (name === 'ul' || name === 'ol') {
        depth += slash ? -1 : 1;
        // Solo la lista exterior se separa del texto; las anidadas siguen a su punto.
        return depth === (slash ? 0 : 1) ? '\n' : '';
      }
      if (name === 'li') return slash ? '' : `\n${'  '.repeat(Math.max(0, depth - 1))}- `;
      if (/^h\d$/.test(name)) return slash ? '**\n' : '\n\n**';
      if (name === 'p') return '\n';
      return name === 'br' ? '\n' : '';
    });
  return decodeEntities(text)
    .replace(/\u00a0/g, ' ')
    .replace(/\*\*\s*\*\*/g, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Actualizaciones intermedias de la página de un parche. Si no hay ninguna, lista vacía. */
export function parseUpdates(html: string): PatchUpdate[] {
  const json = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!json) return [];
  const blocks: Block[] = JSON.parse(json).props?.pageProps?.page?.blades ?? [];
  const section = blocks.find((block) => block.fragmentId?.trim().toUpperCase() === SECTION);
  const changes = section?.characters?.flatMap((character) => character.changes ?? []) ?? [];

  const updates: PatchUpdate[] = [];
  for (const { title = '', description } of changes) {
    const body = htmlToMarkdown(description?.body ?? '');
    const date = parseDate(title);
    const current = updates.at(-1);
    if (date || !current) {
      const id = date ? [date.month, date.day].map((part) => String(part).padStart(2, '0')).join('-') : 'sin-fecha';
      const text = date ? body : `**${title}**\n${body}`;
      updates.push({ id, date, order: 0, text, translated: true });
    } else {
      // Un título sin fecha ("BUG FIXES") es un apartado de la actualización anterior.
      current.text += `\n\n**${title}**\n${body}`;
    }
  }
  // Riot pone primero la más reciente.
  return updates.reverse().map((update, order) => ({ ...update, order, text: update.text.trim() }));
}
