import { escapeMarkdown } from 'discord.js';
import type { CompFilter } from '../tft/comps.js';
import { compEmbed } from '../ui.js';
import { type Command, UserError } from './types.js';

/** El tier va al principio o al final; lo demás es un campeón o un rasgo: "S annie", "true damage a". */
export function parseFilter(args: string): CompFilter {
  const words = args.split(/\s+/).filter(Boolean);
  const isTier = (word: string | undefined) => /^[sa]$/i.test(word ?? '');
  let tier: string | undefined;
  if (isTier(words[0])) tier = words.shift();
  else if (isTier(words.at(-1))) tier = words.pop();
  return { tier: tier?.toUpperCase() as CompFilter['tier'], search: words.join(' ') || undefined };
}

export const compCommand: Command = {
  name: 'compo',
  aliases: ['comp'],
  help: 'help.compo',
  usage: 'usage.compo',
  async run({ message, args, comps, t }) {
    const filter = parseFilter(args);
    const comp = await comps.pick(filter).catch((error) => {
      console.error('No hay composiciones:', error);
      throw new UserError('comp.failed');
    });
    if (!comp) {
      if (!filter.search) throw new UserError('comp.none');
      const search = escapeMarkdown(filter.search.slice(0, 50));
      throw new UserError((await comps.knows(filter.search)) ? 'comp.noneWith' : 'comp.unknown', { search });
    }
    await message.reply({ embeds: [compEmbed(t, comp)] });
  },
};
