import { EmbedBuilder, type Interaction, MessageFlags } from 'discord.js';
import { translator } from '../i18n/index.js';
import { pickChallenge } from '../tft/challenges.js';
import { CHALLENGE_BUTTONS, challengeButtons, challengeEmbed, challengeTitle, COLORS, compEmbed } from '../ui.js';
import { failed } from './comp.js';
import { rollDice } from './dice.js';
import { type Command, type Services, UserError } from './types.js';

const TOP = 10;
const MEDALS = ['🥇', '🥈', '🥉'];

const challengeCommand: Command = {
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
      components: [challengeButtons(t, id, { id: user.id, name: member.displayName })],
      // Quita el GIF.
      attachments: [],
    });
  },
};

const topCommand: Command = {
  name: 'reto-top',
  help: 'help.reto-top',
  async run({ interaction, prefix, reply, store, t }) {
    const top = store.topChallengers(interaction.guildId, TOP);
    if (top.length === 0) throw new UserError('challenge.topNone', { challenge: `/${prefix}reto` });
    const lines = top.map(({ userId, done }) => {
      // Quienes empatan comparten puesto.
      const place = top.findIndex((other) => other.done === done);
      return t('challenge.topLine', { place: MEDALS[place] ?? `${place + 1}.`, user: `<@${userId}>`, count: done });
    });
    await reply({ embeds: [new EmbedBuilder().setColor(COLORS.accent).setTitle(t('challenge.topTitle')).setDescription(lines.join('\n'))] });
  },
};

export const challengeCommands: Command[] = [challengeCommand, topCommand];

/** Cada botón lleva en su id todo lo que hace falta, así que sigue valiendo aunque el bot se reinicie durante la partida. */
export async function handleChallengeButton(interaction: Interaction, { store }: Pick<Services, 'store'>): Promise<void> {
  if (!interaction.isButton() || !interaction.inCachedGuild()) return;
  const { customId, guildId, member, message, user } = interaction;
  const button = Object.values(CHALLENGE_BUTTONS).find((prefix) => customId.startsWith(prefix));
  if (!button) return;
  const t = translator(store.guild(guildId).locale);
  const [challenge = '', owner = ''] = customId.slice(button.length).split(':');
  const names = { owner: `<@${owner}>`, user: `<@${user.id}>` };
  const taking = button === CHALLENGE_BUTTONS.take;
  if (taking === (user.id === owner)) {
    await interaction.reply({ content: t(taking ? 'challenge.alreadyYours' : 'challenge.notYours', names), flags: MessageFlags.Ephemeral });
    return;
  }
  if (taking) {
    // Pueden haberlo cumplido justo antes.
    if (store.isChallengeDone(message.id)) {
      await interaction.reply({ content: t('challenge.tooLate'), flags: MessageFlags.Ephemeral });
      return;
    }
    const [first, ...rest] = message.embeds;
    await interaction.update({
      content: t('challenge.taken', names),
      embeds: first && [EmbedBuilder.from(first).setTitle(challengeTitle(t, member.displayName)), ...rest],
      components: [challengeButtons(t, challenge, { id: user.id, name: member.displayName })],
    });
    return;
  }
  const count = store.completeChallenge(message.id, guildId, user.id, challenge);
  await interaction.update({ content: t(count === 1 ? 'challenge.doneFirst' : 'challenge.done', { ...names, count }), components: [] });
}
