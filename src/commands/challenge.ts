import { type Interaction, MessageFlags } from 'discord.js';
import { translator } from '../i18n/index.js';
import { pickChallenge } from '../tft/challenges.js';
import { CHALLENGE_BUTTON, challengeButton, challengeEmbed, compEmbed } from '../ui.js';
import { failed } from './comp.js';
import { rollDice } from './dice.js';
import { type Command, type Services, UserError } from './types.js';

export const challengeCommand: Command = {
  name: 'reto',
  help: 'help.reto',
  slow: true,
  async run({ comps, interaction, reply, settings: { locale }, store, t }) {
    const { member, user } = interaction;
    const comp = await comps[store.compSource(user.id)].pick().catch(failed);
    if (!comp) throw new UserError('comp.none');
    const { id, key, champion } = pickChallenge(comp);
    await rollDice(t, reply);
    await reply({
      embeds: [challengeEmbed(t, member.displayName, t(key, { champion })), compEmbed(t, locale, comp)],
      components: [challengeButton(t, id, user.id)],
      // Quita el GIF.
      attachments: [],
    });
  },
};

/** El botón lleva en su id todo lo que hace falta, así que sigue valiendo aunque el bot se reinicie durante la partida. */
export async function handleChallengeButton(interaction: Interaction, { store }: Pick<Services, 'store'>): Promise<void> {
  if (!interaction.isButton() || !interaction.inCachedGuild() || !interaction.customId.startsWith(CHALLENGE_BUTTON)) return;
  const { customId, guildId, message, user } = interaction;
  const t = translator(store.guild(guildId).locale);
  const [challenge = '', owner = ''] = customId.slice(CHALLENGE_BUTTON.length).split(':');
  if (user.id !== owner) {
    await interaction.reply({ content: t('challenge.notYours', { owner: `<@${owner}>` }), flags: MessageFlags.Ephemeral });
    return;
  }
  const count = store.completeChallenge(message.id, guildId, user.id, challenge);
  await interaction.update({ content: t(count === 1 ? 'challenge.doneFirst' : 'challenge.done', { owner: `<@${owner}>`, count }), components: [] });
}
