import type { SlashCommandBuilder } from 'discord.js';
import type { MessageKey, Translate } from '../i18n/index.js';
import { findEntries, type Guide } from '../tft/guide.js';
import { championEmbed, itemEmbed, joinNames, plainText } from '../ui.js';
import { type Command, type Context, UserError } from './types.js';

/** Cuántos nombres se proponen si lo escrito encaja con varios. */
const MAX_NAMES = 10;

function nameOption(help: MessageKey) {
  return (builder: SlashCommandBuilder, t: Translate) =>
    builder.addStringOption((option) => option.setName('nombre').setDescription(t(help)).setMaxLength(50).setRequired(true));
}

async function readGuide({ guide, settings }: Context): Promise<Guide> {
  return guide(settings.locale).catch((error) => {
    console.error('No se pudieron leer los datos del juego:', error);
    throw new UserError('guide.failed');
  });
}

/** Lo que encaja con lo escrito; si son varios, dice cuáles. */
function choose<T extends { name: string; english: string }>({ interaction, settings }: Context, unknown: MessageKey, find: (text: string) => T[]): T {
  const text = interaction.options.getString('nombre', true);
  const found = find(text);
  if (found.length === 0) throw new UserError(unknown, { name: plainText(text) });
  if (found.length > 1) {
    const names = found.slice(0, MAX_NAMES).map(({ name }) => plainText(name));
    throw new UserError('guide.several', { names: joinNames(names, settings.locale) });
  }
  return found[0]!;
}

export const guideCommands: Command[] = [
  {
    name: 'campeon',
    help: 'help.campeon',
    options: nameOption('option.champion'),
    slow: true,
    async run(context) {
      const { champions } = await readGuide(context);
      const champion = choose(context, 'guide.unknownChampion', (text) => findEntries(text, champions));
      await context.reply({ embeds: [championEmbed(context.t, context.settings.locale, champion)] });
    },
  },
  {
    name: 'objeto',
    help: 'help.objeto',
    options: nameOption('option.itemName'),
    slow: true,
    async run(context) {
      const { items } = await readGuide(context);
      const item = choose(context, 'comp.unknownItem', (text) => {
        const found = findEntries(text, items);
        // "guantelete" es el normal antes que el radiante, que no se fabrica.
        const common = found.filter(({ recipe, makes }) => recipe.length > 0 || makes.length > 0);
        return common.length > 0 ? common : found;
      });
      await context.reply({ embeds: [itemEmbed(context.t, item)] });
    },
  },
];
