import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown } from 'discord.js';
import type { RepeatMode, TrackInfo } from 'lavalink-client';
import type { Translate } from './i18n/index.js';
import type { Build, PickedComp, SourceName } from './tft/comps.js';
import type { GuideChampion, GuideItem } from './tft/guide.js';
import { META_URL } from './tft/metatft.js';
import type { Patch } from './tft/patch.js';
import type { PatchUpdate } from './tft/patchUpdates.js';
import { type NameKind, translateName } from './tft/riotNames.js';
import { COMPS_URL } from './tft/tftactics.js';
import type { TierChanges, TierMove } from './tft/tiers.js';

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

/** En el orden en que salen. */
const TIER_MOVES: TierMove[] = ['newInS', 'upToS', 'newInA', 'downToA', 'out'];

export function tiersEmbed(t: Translate, changes: TierChanges, patch: string): EmbedBuilder {
  const groups = TIER_MOVES.filter((move) => changes[move]).map(
    (move) => `**${t(`tiers.${move}`)}**\n${changes[move]!.map((name) => `- ${escapeMarkdown(name)}`).join('\n')}`,
  );
  return new EmbedBuilder()
    .setColor(COLORS.accent)
    .setTitle(t('tiers.title'))
    .setURL(COMPS_URL)
    .setDescription(`${shorten(groups.join('\n\n'), 3500)}\n\n${t('comp.source', { patch })} [${SOURCES.tftactics.name}](${COMPS_URL})`);
}

/** Corta por el final de una línea para no dejar un cambio a medias. */
function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.lastIndexOf('\n', max);
  return `${text.slice(0, cut > 0 ? cut : max)}\n…`;
}

/** Para repetir texto ajeno. Sin esto, "[Regalo](https://...)" saldría como un enlace puesto por el bot. */
export function plainText(text: string): string {
  return escapeMarkdown(text).replace(/[[<]/g, '\\$&');
}

export function shortTitle(title: string): string {
  return plainText(title.length > 100 ? `${title.slice(0, 99)}…` : title);
}

/** "Estopa, Rosalía y Bad Bunny" */
export function joinNames(names: string[], locale: string): string {
  return new Intl.ListFormat(locale).format(names);
}

export function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  if (parts[0] === 0) parts.shift();
  return parts.map((part, i) => (i === 0 ? String(part) : String(part).padStart(2, '0'))).join(':');
}

export const MUSIC_BUTTONS = {
  previous: 'music:previous',
  toggle: 'music:toggle',
  skip: 'music:skip',
  shuffle: 'music:shuffle',
  repeat: 'music:repeat',
  stop: 'music:stop',
};

export function repeatLabel(t: Translate, mode: RepeatMode): string | undefined {
  if (mode === 'off') return undefined;
  return t(mode === 'track' ? 'music.repeatingTrack' : 'music.repeatingQueue');
}

/** En dos filas: Discord no deja más de cinco botones en cada una. */
export function musicButtons(
  t: Translate,
  { paused, hasPrevious, canShuffle, repeat }: { paused: boolean; hasPrevious: boolean; canShuffle: boolean; repeat: RepeatMode },
): ActionRowBuilder<ButtonBuilder>[] {
  const playback = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(MUSIC_BUTTONS.previous)
      .setEmoji('⏮️')
      .setLabel(t('music.previous'))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!hasPrevious),
    new ButtonBuilder()
      .setCustomId(MUSIC_BUTTONS.toggle)
      .setEmoji(paused ? '▶️' : '⏸️')
      .setLabel(t(paused ? 'music.resume' : 'music.pause'))
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(MUSIC_BUTTONS.skip).setEmoji('⏭️').setLabel(t('music.skip')).setStyle(ButtonStyle.Secondary),
  );
  const queue = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(MUSIC_BUTTONS.shuffle)
      .setEmoji('🔀')
      .setLabel(t('music.shuffle'))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!canShuffle),
    new ButtonBuilder()
      .setCustomId(MUSIC_BUTTONS.repeat)
      .setEmoji(repeat === 'track' ? '🔂' : '🔁')
      .setLabel(t('music.repeat'))
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(MUSIC_BUTTONS.stop).setEmoji('⏹️').setLabel(t('music.stop')).setStyle(ButtonStyle.Primary),
  );
  return [playback, queue];
}

const QUEUE_SHOWN = 10;

/** La canción que suena y las siguientes, hasta diez. */
export function queueEmbed(t: Translate, current: Partial<TrackInfo>, next: Partial<TrackInfo>[], repeat: RepeatMode): EmbedBuilder {
  const line = (track: Partial<TrackInfo>) => `${shortTitle(track.title ?? '?')} · ${trackLength(t, track)}`;
  const lines = next.slice(0, QUEUE_SHOWN).map((track, i) => `${i + 1}. ${line(track)}`);
  if (lines.length === 0) lines.push(t('music.nextNone'));
  if (next.length > QUEUE_SHOWN) lines.push(t('music.queueMore', { count: next.length - QUEUE_SHOWN }));
  return new EmbedBuilder()
    .setColor(COLORS.primary)
    .setTitle([t('music.queueTitle'), repeatLabel(t, repeat)].filter(Boolean).join(' · '))
    .setDescription(`**${t('music.nowPlaying')}:** ${line(current)}\n\n${lines.join('\n')}`);
}

function trackLength(t: Translate, track: Partial<TrackInfo>): string {
  return track.isStream ? t('music.live') : formatDuration(track.duration ?? 0);
}

export function trackEmbed(
  t: Translate,
  track: TrackInfo,
  { next, paused = false, labels = [] }: { next?: string; paused?: boolean; labels?: string[] } = {},
): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(COLORS.primary)
    .setAuthor({ name: [t(paused ? 'music.paused' : 'music.nowPlaying'), ...labels].join(' · ').slice(0, 256) })
    .setTitle(shortTitle(track.title))
    .addFields({ name: t('music.next'), value: next ? shortTitle(next) : t('music.nextNone') })
    .setFooter({ text: `${track.author} · ${trackLength(t, track)}`.slice(0, 2048) });
  if (track.uri?.startsWith('https://')) embed.setURL(track.uri);
  if (track.artworkUrl?.startsWith('https://')) embed.setThumbnail(track.artworkUrl);
  return embed;
}

/** Con lo que empieza el id del botón de las composiciones; después va el suyo. */
export const COMP_BUTTON = 'comp:again:';

export function againButton(label: string, id: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(COMP_BUTTON + id).setEmoji('🎲').setLabel(label).setStyle(ButtonStyle.Secondary),
  );
}

/** Lo que comparten las dos fichas. */
function guideEmbed(t: Translate, { name, icon }: { name: string; icon: string }, text: string, footer: string): EmbedBuilder {
  const embed = new EmbedBuilder().setColor(COLORS.primary).setTitle(plainText(name)).setThumbnail(icon).setFooter({ text: footer });
  if (text) embed.setDescription(shorten(text, 3500));
  return embed;
}

export function championEmbed(t: Translate, locale: string, champion: GuideChampion): EmbedBuilder {
  const [initial, needed] = champion.mana;
  return guideEmbed(t, champion, `**${escapeMarkdown(champion.ability)}**\n${escapeMarkdown(champion.text)}`, t('guide.championSource')).addFields(
    { name: t('guide.cost'), value: t('guide.gold', { cost: champion.cost }), inline: true },
    { name: t('guide.traits'), value: escapeMarkdown(joinNames(champion.traits, locale)) || '-', inline: true },
    { name: t('guide.range'), value: String(champion.range), inline: true },
    { name: t('guide.hp'), value: String(champion.hp), inline: true },
    { name: t('guide.mana'), value: needed > 0 ? `${initial}/${needed}` : t('guide.noMana'), inline: true },
  );
}

export function itemEmbed(t: Translate, { stats, text, recipe, makes, ...item }: GuideItem): EmbedBuilder {
  // El texto de los componentes solo repite lo que suman.
  const effect = stats && makes.length > 0 ? '' : escapeMarkdown(text);
  const about = [stats && `**${escapeMarkdown(stats)}**`, effect].filter(Boolean).join('\n');
  const embed = guideEmbed(t, item, about, t('guide.source'));
  if (makes.length > 0) {
    const lines = makes.map(({ name, other }) => `**+ ${escapeMarkdown(other)}**: ${escapeMarkdown(name)}`);
    return embed.addFields({ name: t('guide.makes'), value: shorten(lines.join('\n'), 1000) });
  }
  return embed.addFields({ name: t('guide.recipe'), value: recipe.length > 0 ? escapeMarkdown(recipe.join(' + ')) : t('guide.noRecipe') });
}

/** Las webs de las que salen las composiciones. */
export const SOURCES: Record<SourceName, { name: string; url: string }> = {
  tftactics: { name: 'TFTactics', url: COMPS_URL },
  metatft: { name: 'MetaTFT', url: META_URL },
};

export function challengeTitle(t: Translate, name: string): string {
  return t('challenge.title', { name: plainText(name) });
}

export function challengeEmbed(t: Translate, name: string, text: string): EmbedBuilder {
  return new EmbedBuilder().setColor(COLORS.accent).setTitle(challengeTitle(t, name)).setDescription(`**${text}**`);
}

/** Con lo que empieza el id de los botones de los retos; después van la condición y de quién es. */
export const CHALLENGE_BUTTONS = { done: 'challenge:done:', take: 'challenge:take:' };

/** Discord enseña los botones a todo el canal: el de cumplirlo dice de quién es. */
export function challengeButtons(t: Translate, challenge: string, { id: userId, name }: { id: string; name: string }): ActionRowBuilder<ButtonBuilder> {
  const id = `${challenge}:${userId}`;
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(CHALLENGE_BUTTONS.done + id).setEmoji('🏆').setLabel(t('challenge.button', { name })).setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(CHALLENGE_BUTTONS.take + id).setEmoji('🫳').setLabel(t('challenge.take')).setStyle(ButtonStyle.Secondary),
  );
}

/** "**Ahri**: Guantelete enjoyado, Diente de Nashor ×2" */
function buildLine({ champion, items }: Build, translate: (name: string) => string): string {
  const counted = [...new Set(items)].map((item) => {
    const count = items.filter((other) => other === item).length;
    return count > 1 ? `${translate(item)} ×${count}` : translate(item);
  });
  return `**${escapeMarkdown(champion)}**: ${escapeMarkdown(counted.join(', '))}`;
}

export function compEmbed(t: Translate, locale: string, comp: PickedComp): EmbedBuilder {
  const translate = (kind: NameKind) => (name: string) => translateName(comp.translations, locale, kind, name);
  const code = comp.code ? `\`\`\`\n${comp.code}\n\`\`\`${t('comp.how')}` : t('comp.noCode');
  const average = comp.average?.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const { name, url } = SOURCES[comp.source];
  const about = [
    comp.style && `**${escapeMarkdown(comp.style)}**`,
    average && t('comp.average', { average }),
    `${t('comp.source', { patch: comp.patch })} [${name}](${url})`,
  ];
  const embed = new EmbedBuilder()
    .setColor(comp.tier === 'S' ? COLORS.accent : COLORS.primary)
    .setTitle(t('comp.title', { name: escapeMarkdown(comp.name).slice(0, 200), tier: comp.tier }))
    .setDescription(about.filter(Boolean).join('\n'))
    .addFields({ name: t('comp.champions'), value: escapeMarkdown(comp.champions.join(', ')).slice(0, 1024) });
  if (comp.builds?.length) {
    embed.addFields({ name: t('comp.items'), value: comp.builds.map((build) => buildLine(build, translate('items'))).join('\n').slice(0, 1024) });
  }
  if (comp.traits.length > 0) {
    embed.addFields({ name: t('comp.traits'), value: escapeMarkdown(comp.traits.map(translate('traits')).join(', ')).slice(0, 1024) });
  }
  return embed.addFields({ name: t('comp.code'), value: code });
}
