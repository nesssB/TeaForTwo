import type { SlashCommandBuilder } from 'discord.js';
import type { Translate } from '../i18n/index.js';
import type { CompFilter, CompSource } from '../tft/comps.js';
import { compEmbed, plainText } from '../ui.js';
import { type Command, type Context, UserError } from './types.js';

function filterOptions(builder: SlashCommandBuilder, t: Translate) {
  return builder
    .addStringOption((option) =>
      option.setName('tier').setDescription(t('option.tier')).addChoices({ name: 'S', value: 'S' }, { name: 'A', value: 'A' }),
    )
    .addStringOption((option) => option.setName('estilo').setDescription(t('option.style')).setMaxLength(50))
    .addStringOption((option) => option.setName('buscar').setDescription(t('option.search')).setMaxLength(50))
    .addStringOption((option) => option.setName('objeto').setDescription(t('option.item')).setMaxLength(50));
}

function readFilter({ options }: Context['interaction']): CompFilter {
  const text = (name: string) => options.getString(name)?.trim() || undefined;
  return { tier: text('tier') as CompFilter['tier'], style: text('estilo'), search: text('buscar'), item: text('objeto') };
}

/** Busca con los filtros elegidos y, si no sale nada, explica por qué. */
async function find<T>({ interaction, comps }: Context, pick: (source: CompSource, filter: CompFilter) => Promise<T | null>): Promise<T> {
  const filter = readFilter(interaction);
  const found = await pick(comps, filter).catch((error) => {
    console.error('No hay composiciones:', error);
    throw new UserError('comp.failed');
  });
  if (found) return found;
  if (filter.style && !(await comps.knowsStyle(filter.style))) {
    throw new UserError('comp.noStyle', { style: plainText(filter.style), styles: (await comps.styles()).join(', ') });
  }
  const search = plainText(filter.search ?? '');
  const item = plainText(filter.item ?? '');
  if (filter.search && !(await comps.knows(filter.search))) {
    throw new UserError((await comps.knowsItem(filter.search)) ? 'comp.useItem' : 'comp.unknown', { search });
  }
  if (filter.item && !(await comps.knowsItem(filter.item))) throw new UserError('comp.unknownItem', { item });
  // Hay composiciones, pero ninguna tiene con quién emparejarse.
  if (await comps.pick(filter)) throw new UserError('comp.noPair');
  const wanted = [search, item].filter(Boolean).join(' + ');
  throw new UserError(wanted ? 'comp.noneWith' : 'comp.none', { search: wanted });
}

export const compCommands: Command[] = [
  {
    name: 'compo',
    help: 'help.compo',
    options: filterOptions,
    slow: true,
    async run(context) {
      const comp = await find(context, (source, filter) => source.pick(filter));
      await context.reply({ embeds: [compEmbed(context.t, context.settings.locale, comp)] });
    },
  },
  {
    name: 'compo-double',
    help: 'help.compo-double',
    options: filterOptions,
    slow: true,
    async run(context) {
      const { reply, settings, t } = context;
      const { first, second, shared } = await find(context, (source, filter) => source.pickPair(filter));
      const style = first.style ?? '';
      await reply({
        content: shared.length > 0 ? t('comp.pairShared', { style, champions: shared.join(', ') }) : t('comp.pair', { style }),
        embeds: [first, second].map((comp, i) => compEmbed(t, settings.locale, comp).setAuthor({ name: t('comp.player', { number: i + 1 }) })),
      });
    },
  },
];
