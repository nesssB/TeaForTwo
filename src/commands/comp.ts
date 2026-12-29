import { type EmbedBuilder, embedLength, MessageFlags, type SlashCommandBuilder } from 'discord.js';
import type { MessageKey, Translate } from '../i18n/index.js';
import type { CompFilter, CompSource, SourceName } from '../tft/comps.js';
import { translateName } from '../tft/riotNames.js';
import { compEmbed, joinNames, plainText, SOURCES } from '../ui.js';
import { withAgain } from './compButton.js';
import { rollDice } from './dice.js';
import { type Command, type Context, UserError } from './types.js';

/** Cuántas composiciones se enseñan al evitar algo, para elegir. */
const CHOICES = 3;
/** Las personas que caben en una partida. */
const MAX_PEOPLE = 8;
/** Texto que admite Discord entre todas las tarjetas de un mensaje. */
const MAX_EMBEDS_TEXT = 6000;

export interface CompAnswer {
  message: { content?: string; embeds: EmbedBuilder[] };
  /** Nombres de las composiciones que enseña. */
  shown: string[];
  /** Si hay otras con los mismos filtros. */
  more: boolean;
  /** Texto del botón para pedirlas. */
  label: string;
}

/** Busca con esos filtros y prepara la respuesta. Lo usan el comando y su botón. */
export type CompSearch = (tools: { comps: CompSource; locale: string; t: Translate }, filter: CompFilter) => Promise<CompAnswer>;

function tierOption(builder: SlashCommandBuilder, t: Translate) {
  return builder.addStringOption((option) =>
    option.setName('tier').setDescription(t('option.tier')).addChoices({ name: 'S', value: 'S' }, { name: 'A', value: 'A' }),
  );
}

function avoidOption(builder: SlashCommandBuilder, t: Translate) {
  return builder.addStringOption((option) => option.setName('evitar').setDescription(t('option.avoid')).setMaxLength(100));
}

function filterOptions(builder: SlashCommandBuilder, t: Translate) {
  tierOption(builder, t)
    .addStringOption((option) => option.setName('estilo').setDescription(t('option.style')).setMaxLength(50))
    .addStringOption((option) => option.setName('buscar').setDescription(t('option.search')).setMaxLength(50))
    .addStringOption((option) => option.setName('objeto').setDescription(t('option.item')).setMaxLength(50));
  return avoidOption(builder, t);
}

async function readFilter({ interaction }: Context, comps: CompSource): Promise<CompFilter> {
  const text = (name: string) => interaction.options.getString(name)?.trim() || undefined;
  const written = text('evitar');
  const avoid = written ? await comps.readAvoid(written).catch(failed) : undefined;
  if (avoid?.unknown) throw new UserError('comp.unknown', { search: plainText(avoid.unknown) });
  return { tier: text('tier') as CompFilter['tier'], style: text('estilo'), search: text('buscar'), item: text('objeto'), avoid: avoid?.names };
}

export function failed(error: unknown): never {
  console.error('No hay composiciones:', error);
  throw new UserError('comp.failed');
}

/** Busca con los filtros elegidos y, si no sale nada, explica por qué. */
async function find<T>(comps: CompSource, filter: CompFilter, pick: (filter: CompFilter) => Promise<T | null>): Promise<T> {
  const found = await pick(filter).catch(failed);
  if (found) return found;
  if (filter.style && !(await comps.knowsStyle(filter.style))) {
    throw new UserError('comp.noStyle', { style: plainText(filter.style), styles: (await comps.styles()).join(', ') });
  }
  const search = plainText(filter.search ?? '');
  const item = plainText(filter.item ?? '');
  if (filter.search && !(await comps.knows(filter.search))) {
    throw new UserError((await comps.knowsItem(filter.search)) ? 'comp.useItem' : 'comp.unknown', { search });
  }
  if (filter.item && !(await comps.knowsItem(filter.item))) throw new UserError('comp.unknownItem', { name: item });
  if (filter.avoid?.length && (await pick({ ...filter, avoid: undefined }))) throw new UserError('comp.noneAvoiding');
  // Hay composiciones, pero ninguna tiene con quién emparejarse.
  if (await comps.pick(filter)) throw new UserError('comp.noPair');
  const wanted = [search, item].filter(Boolean).join(' + ');
  throw new UserError(wanted ? 'comp.noneWith' : 'comp.none', { search: wanted });
}

/** Una composición al azar, o varias para elegir si se evita algo. */
const searchComps: CompSearch = async ({ comps, locale, t }, filter) => {
  const { picked, total } = await find(comps, filter, async (wanted) => {
    const some = await comps.pickSome(wanted.avoid ? CHOICES : 1, wanted);
    return some.total > 0 ? some : null;
  });
  const avoided = filter.avoid?.map((name) => translateName(picked[0]?.translations, locale, 'traits', name)).join(', ');
  return {
    message: {
      content: avoided && t('comp.avoiding', { avoided: plainText(avoided), total, count: picked.length }),
      embeds: picked.map((comp) => compEmbed(t, locale, comp)),
    },
    shown: picked.map(({ name }) => name),
    more: total > picked.length,
    label: t(filter.avoid ? 'comp.againMany' : 'comp.again'),
  };
};

const searchPair: CompSearch = async ({ comps, locale, t }, filter) => {
  const { first, second, shared, total } = await find(comps, filter, (wanted) => comps.pickPair(wanted));
  const styles = { first: first.style ?? '', second: second.style ?? '' };
  return {
    message: {
      content: shared.length > 0 ? t('comp.pairShared', { ...styles, champions: shared.join(', ') }) : t('comp.pair', styles),
      embeds: [first, second].map((comp, i) => compEmbed(t, locale, comp).setAuthor({ name: t('comp.player', { number: i + 1 }) })),
    },
    shown: [first.name, second.name],
    more: total > 1,
    label: t('comp.againPair'),
  };
};

/** Una composición para cada una de esas personas. "Otro" las reparte otra vez entre las mismas. */
function dealSearch(people: string[]): CompSearch {
  return async ({ comps, locale, t }, filter) => {
    const { picked, shared, total } = await find(comps, filter, async (wanted) => {
      const deal = await comps.pickDeal(people.length, wanted);
      return deal.total > 0 ? deal : null;
    });
    if (picked.length < people.length) throw new UserError('deal.few', { count: String(picked.length), people: String(people.length) });
    const embeds = picked.map((comp, i) => compEmbed(t, locale, comp).setAuthor({ name: people[i]!.slice(0, 256) }));
    // Discord no admite mensajes con más texto: con mucha gente se quedan sin rasgos ni objetos, que es lo más largo.
    if (embeds.reduce((sum, { data }) => sum + embedLength(data), 0) > MAX_EMBEDS_TEXT) {
      const long = [t('comp.items'), t('comp.traits')];
      for (const embed of embeds) embed.setFields(embed.data.fields!.filter(({ name }) => !long.includes(name)));
    }
    return {
      message: {
        content: shared.length > 0 ? t('deal.shared', { people: people.length, champions: joinNames(shared, locale) }) : t('deal.clean', { people: people.length }),
        embeds,
      },
      shown: picked.map(({ name }) => name),
      more: total > people.length,
      label: t('deal.again'),
    };
  };
}

function searchForVoice({ interaction }: Context): CompSearch {
  const channel = interaction.member.voice.channel;
  if (!channel) throw new UserError('music.joinVoice');
  const people = channel.members.filter(({ user }) => !user.bot).map(({ displayName }) => displayName);
  if (people.length < 2) throw new UserError('deal.alone');
  if (people.length > MAX_PEOPLE) throw new UserError('deal.many', { max: String(MAX_PEOPLE) });
  return dealSearch(people);
}

function dealOptions(builder: SlashCommandBuilder, t: Translate) {
  tierOption(builder, t);
  return avoidOption(builder, t);
}

/** La búsqueda puede depender de quién usa el comando y desde dónde. */
function compCommand(name: string, help: MessageKey, searchFor: (context: Context) => CompSearch, options = filterOptions): Command {
  return {
    name,
    help,
    options,
    slow: true,
    async run(context) {
      const { interaction, reply, settings, store, t } = context;
      const search = searchFor(context);
      const comps = context.comps[store.compSource(interaction.user.id)];
      const filter = await readFilter(context, comps);
      const answer = await search({ comps, locale: settings.locale, t }, filter);
      await rollDice(t, reply);
      // attachments: [] quita el GIF.
      await reply({ ...withAgain(answer, { comps, search, filter }), attachments: [] });
    },
  };
}

const TOP = 3;

const topCommand: Command = {
  name: 'top-compo',
  help: 'help.top-compo',
  slow: true,
  async run({ comps, reply, settings: { locale }, t }) {
    const best = await comps.metatft.best(TOP).catch(failed);
    await reply({
      content: t('comp.top', { count: best.length }),
      embeds: best.map((comp, i) => compEmbed(t, locale, comp).setAuthor({ name: t('comp.rank', { number: i + 1 }) })),
    });
  },
};

const sourceCommand: Command = {
  name: 'fuente',
  help: 'help.fuente',
  options: (builder, t) =>
    builder.addStringOption((option) =>
      option
        .setName('web')
        .setDescription(t('option.source'))
        .addChoices(Object.entries(SOURCES).map(([value, { name }]) => ({ name, value }))),
    ),
  async run({ interaction, store, t }) {
    const userId = interaction.user.id;
    const wanted = interaction.options.getString('web') as SourceName | null;
    if (wanted) store.setCompSource(userId, wanted);
    const { name } = SOURCES[store.compSource(userId)];
    // Es cosa de cada persona: no hace falta que lo vean las demás.
    await interaction.reply({ content: t(wanted ? 'comp.sourceSet' : 'comp.sourceNow', { source: name }), flags: MessageFlags.Ephemeral });
  },
};

export const compCommands: Command[] = [
  compCommand('compo', 'help.compo', () => searchComps),
  compCommand('compo-double', 'help.compo-double', () => searchPair),
  compCommand('reparto', 'help.reparto', searchForVoice, dealOptions),
  topCommand,
  sourceCommand,
];
