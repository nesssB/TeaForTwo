import { compEmbed } from '../ui.js';
import { type Command, UsageError, UserError } from './types.js';

export const compCommand: Command = {
  name: 'compo',
  aliases: ['comp'],
  help: 'help.compo',
  usage: 'usage.compo',
  async run({ message, args, comps, t }) {
    const tier = args.toUpperCase();
    if (tier !== '' && tier !== 'S' && tier !== 'A') throw new UsageError();
    const comp = await comps.pick(tier || undefined).catch((error) => {
      console.error('No hay composiciones:', error);
      throw new UserError('comp.failed');
    });
    if (!comp) throw new UserError('comp.none');
    await message.reply({ embeds: [compEmbed(t, comp)] });
  },
};
