import { EmbedBuilder, escapeMarkdown } from 'discord.js';
import type { Translate } from './i18n/index.js';
import type { Patch } from './tft/patch.js';
import type { PatchUpdate } from './tft/patchUpdates.js';

/** Colores de la estética Arcano. */
export const COLORS = { primary: 0x8e5be8, accent: 0xe3b94f };

export function patchEmbed(t: Translate, patch: Patch): EmbedBuilder {
  const link = `[${t('patch.read')}](${patch.url})`;
  const embed = new EmbedBuilder()
    .setColor(COLORS.primary)
    .setTitle(t('patch.title', { version: patch.version }))
    .setURL(patch.url)
    .setDescription(patch.description ? `${escapeMarkdown(patch.description.slice(0, 1000))}\n\n${link}` : link);
  if (patch.image?.startsWith('https://')) embed.setImage(patch.image);
  return embed;
}

export function updateEmbed(t: Translate, locale: string, patch: Patch, update: PatchUpdate): EmbedBuilder {
  const page = update.translated ? patch.url : patch.url.replace(/\.com\/[a-z-]+\//, '.com/en-us/');
  const url = `${page}#MID-PATCH%20UPDATES`;
  const date =
    update.date &&
    new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
      Date.UTC(2000, update.date.month - 1, update.date.day),
    );
  const parts = [shorten(update.text, 3500), `[${t('update.read')}](${url})`];
  if (!update.translated) parts.unshift(`*${t('update.english')}*`);
  return new EmbedBuilder()
    .setColor(COLORS.accent)
    .setTitle(date ? t('update.title', { date }) : t('update.titleUndated'))
    .setURL(url)
    .setDescription(parts.filter(Boolean).join('\n\n'));
}

/** Corta por el final de una línea para no dejar un cambio a medias. */
function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.lastIndexOf('\n', max);
  return `${text.slice(0, cut > 0 ? cut : max)}\n…`;
}
