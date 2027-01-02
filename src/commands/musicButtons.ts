import { type Interaction, MessageFlags } from 'discord.js';
import { translator } from '../i18n/index.js';
import { MUSIC_BUTTONS } from '../ui.js';
import { activePlayer, shuffleQueue } from './music.js';
import { type Services, UserError } from './types.js';

/** Cada pulsación en Repetir pasa al siguiente: la canción, la cola y nada. */
const NEXT_REPEAT = { off: 'track', track: 'queue', queue: 'off' } as const;

/** Botones de la tarjeta "Suena ahora". Siguen las mismas reglas que los comandos. */
export async function handleMusicButton(interaction: Interaction, { store, music }: Pick<Services, 'store' | 'music'>): Promise<void> {
  if (!interaction.isButton() || !interaction.inCachedGuild()) return;
  const { customId, guildId, member, message } = interaction;
  if (!Object.values(MUSIC_BUTTONS).includes(customId)) return;
  const t = translator(store.guild(guildId).locale);
  try {
    if (!music.cards.isCurrent(guildId, message.id)) {
      // Tarjeta de otra canción o de antes de reiniciar el bot.
      await interaction.update({ components: [] });
      return;
    }
    const player = activePlayer(music, guildId, member);
    if (customId === MUSIC_BUTTONS.previous && !music.hasPrevious(player)) throw new UserError('music.noPrevious');
    if (customId === MUSIC_BUTTONS.skip || customId === MUSIC_BUTTONS.previous) {
      // Se retira antes de cambiar para que dos pulsaciones seguidas no pasen dos canciones.
      music.cards.take(guildId);
      await interaction.update({ components: [] });
      await (customId === MUSIC_BUTTONS.skip ? player.skip(0, false) : music.previous(player));
    } else if (customId === MUSIC_BUTTONS.stop) {
      music.cards.take(guildId);
      await interaction.update({ components: [] });
      await player.destroy();
      // A la vista de todos, como al usar el comando.
      await interaction.followUp(t('music.stopped'));
    } else if (customId === MUSIC_BUTTONS.shuffle) {
      const count = await shuffleQueue(music, player);
      await interaction.reply({ content: t('music.shuffled', { count }), flags: MessageFlags.Ephemeral });
    } else if (customId === MUSIC_BUTTONS.repeat) {
      await interaction.deferUpdate();
      await music.repeat(player, NEXT_REPEAT[player.repeatMode]);
    } else {
      await interaction.deferUpdate();
      await (player.paused ? player.resume() : player.pause());
    }
  } catch (error) {
    if (!(error instanceof UserError)) console.error('Error en un botón de música:', error);
    const content = error instanceof UserError ? t(error.key, error.values) : t('error.unexpected');
    const reply = { content, flags: MessageFlags.Ephemeral } as const;
    await (interaction.deferred || interaction.replied ? interaction.followUp(reply) : interaction.reply(reply)).catch((failure) =>
      console.error('No se pudo responder:', failure),
    );
  }
}
