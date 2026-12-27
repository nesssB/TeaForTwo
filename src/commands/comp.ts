import { escapeMarkdown } from 'discord.js';
import type { CompFilter, CompSource } from '../tft/comps.js';
import { compEmbed } from '../ui.js';
import { type Command, type Context, UsageError, UserError } from './types.js';

const STYLE = /(?:^|\s)((?:(?:slow|re)[\s-]*)?roll|fast|standard|est[aá]ndar)[\s-]*(?:\(?(\d{1,2})\)?)?(?=\s|$)/i;

/**
 * El estilo puede ir en cualquier sitio y el tier, al principio o al final. Lo que sigue a "item:" es un objeto y lo
 * demás, un campeón o un rasgo: "S annie", "true damage reroll6", "fast 8 a", "annie item:filo infinito".
 */
export function parseFilter(args: string): CompFilter {
  const [found, kind, level = ''] = STYLE.exec(args) ?? [];
  const words = (found ? args.replace(found, ' ') : args).split(/\s+/).filter(Boolean);
  const isTier = (word: string | undefined) => /^[sa]$/i.test(word ?? '');
  let tier: string | undefined;
  if (isTier(words[0])) tier = words.shift();
  else if (isTier(words.at(-1))) tier = words.pop();
  const [search, item] = words.join(' ').split(/\s*\bitem\s*:\s*/i);
  if (item === '') throw new UsageError();
  return {
    tier: tier?.toUpperCase() as CompFilter['tier'],
    style: kind && `${kind} ${level}`.trim(),
    search: search || undefined,
    item,
  };
}

/** Busca con el filtro escrito y, si no sale nada, explica por qué. */
async function find<T>({ args, comps }: Context, pick: (source: CompSource, filter: CompFilter) => Promise<T | null>): Promise<T> {
  const filter = parseFilter(args);
  const found = await pick(comps, filter).catch((error) => {
    console.error('No hay composiciones:', error);
    throw new UserError('comp.failed');
  });
  if (found) return found;
  if (filter.style && !(await comps.knowsStyle(filter.style))) {
    throw new UserError('comp.noStyle', { style: filter.style, styles: (await comps.styles()).join(', ') });
  }
  const search = escapeMarkdown((filter.search ?? '').slice(0, 50));
  const item = escapeMarkdown((filter.item ?? '').slice(0, 50));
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
    aliases: ['comp'],
    help: 'help.compo',
    usage: 'usage.compo',
    async run(context) {
      const comp = await find(context, (source, filter) => source.pick(filter));
      await context.message.reply({ embeds: [compEmbed(context.t, context.settings.locale, comp)] });
    },
  },
  {
    name: 'compo-double',
    aliases: ['compo-doble'],
    help: 'help.compo-double',
    usage: 'usage.compo',
    async run(context) {
      const { message, settings, t } = context;
      const { first, second, shared } = await find(context, (source, filter) => source.pickPair(filter));
      const style = first.style ?? '';
      await message.reply({
        content: shared.length > 0 ? t('comp.pairShared', { style, champions: shared.join(', ') }) : t('comp.pair', { style }),
        embeds: [first, second].map((comp, i) => compEmbed(t, settings.locale, comp).setAuthor({ name: t('comp.player', { number: i + 1 }) })),
      });
    },
  },
];
