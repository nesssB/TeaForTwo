import {
  ApplicationCommandOptionType,
  type ChatInputCommandInteraction,
  type Interaction,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
  SlashCommandBuilder,
} from 'discord.js';
import { type Translate, translator } from '../i18n/index.js';
import { challengeCommands } from './challenge.js';
import { checkChannel } from './channel.js';
import { commandChannelCommand } from './commandChannel.js';
import { compCommands } from './comp.js';
import { guideCommands } from './guide.js';
import { helpCommand } from './help.js';
import { listCommand } from './lists.js';
import { musicCommands } from './music.js';
import { patchCommands } from './patch.js';
import { type Command, type Services, UserError } from './types.js';

export const commands: Command[] = [helpCommand, ...compCommands, ...challengeCommands, ...guideCommands, ...patchCommands, ...musicCommands, listCommand, commandChannelCommand];

/** Lo que hay que registrar en Discord para que un comando salga al escribir "/". */
export function commandData(command: Command, prefix: string, t: Translate): RESTPostAPIChatInputApplicationCommandsJSONBody {
  const builder = new SlashCommandBuilder()
    .setName(prefix + command.name)
    .setDescription(t(command.help))
    .setContexts(InteractionContextType.Guild);
  if (command.admin) builder.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
  command.options?.(builder, t);
  return builder.toJSON();
}

/** Cómo se escribe un comando, por ejemplo "/canalparches elegir|quitar". */
export function usageOf(command: Command, prefix: string, t: Translate): string {
  const { name, options = [] } = commandData(command, prefix, t);
  const isSubcommand = options[0]?.type === ApplicationCommandOptionType.Subcommand;
  const parts = isSubcommand
    ? [options.map((option) => option.name).join('|')]
    : options.map((option) => ('required' in option && option.required ? `<${option.name}>` : `[${option.name}]`));
  return [`/${name}`, ...parts].join(' ');
}

export async function handleCommand(interaction: Interaction, services: Services): Promise<void> {
  if (!interaction.isChatInputCommand() || !interaction.inCachedGuild()) return;
  const command = commands.find(({ name }) => services.prefix + name === interaction.commandName);
  if (!command) return;
  const settings = services.store.guild(interaction.guildId);
  const t = translator(settings.locale);
  try {
    if (!services.cooldown.use(interaction.user.id)) throw new UserError('error.cooldown');
    if (command.admin && !interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) throw new UserError('error.admin');
    checkChannel(settings, command, interaction.channelId);
    if (command.slow) await interaction.deferReply();
    await command.run({
      ...services,
      interaction,
      settings,
      t,
      reply: (content) => (interaction.deferred ? interaction.editReply(content) : interaction.reply(content)),
    });
  } catch (error) {
    if (!(error instanceof UserError)) console.error(`Error en ${command.name}:`, error);
    const text = error instanceof UserError ? t(error.key, error.values) : t('error.unexpected');
    await replyPrivately(interaction, text).catch((failure) => console.error('No se pudo responder:', failure));
  }
}

/** Contesta de forma que solo lo vea quien usó el comando. */
async function replyPrivately(interaction: ChatInputCommandInteraction, content: string): Promise<void> {
  const reply = { content, flags: MessageFlags.Ephemeral } as const;
  if (!interaction.deferred && !interaction.replied) {
    await interaction.reply(reply);
    return;
  }
  // "Pensando..." lo ven todos y no se puede ocultar: se borra.
  if (!interaction.replied) await interaction.deleteReply().catch(() => {});
  await interaction.followUp(reply);
}
