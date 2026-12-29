import { EmbedBuilder, type Interaction, PermissionFlagsBits, type SlashCommandSubcommandBuilder } from 'discord.js';
import type { SongList } from '../db/store.js';
import type { Translate } from '../i18n/index.js';
import { matchNames } from '../tft/names.js';
import { COLORS, plainText, shortTitle } from '../ui.js';
import { MAX_QUEUE } from '../music/music.js';
import { activePlayer, readyChannel } from './music.js';
import { type Command, type Context, type Services, UserError } from './types.js';

const NAME = 'lista';
/** Las que Discord puede proponer al escribir el nombre. */
const MAX_LISTS = 25;

function nameOption(sub: SlashCommandSubcommandBuilder, t: Translate) {
  return sub.addStringOption((option) =>
    option.setName('nombre').setDescription(t('option.listName')).setMaxLength(50).setRequired(true).setAutocomplete(true),
  );
}

function readName({ interaction }: Context): string {
  return interaction.options.getString('nombre', true).replace(/\s+/g, ' ').trim();
}

function savedList(context: Context): SongList {
  const { interaction, prefix, store } = context;
  const name = readName(context);
  const list = store.songList(interaction.guildId, name);
  if (!list) throw new UserError('list.unknown', { name: plainText(name), show: `/${prefix}${NAME} ver` });
  return list;
}

function checkOwner({ interaction }: Context, { name, userId }: SongList): void {
  if (userId === interaction.user.id || interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) return;
  throw new UserError('list.notYours', { name: plainText(name) });
}

async function save(context: Context): Promise<void> {
  const { interaction, music, reply, store, t } = context;
  const { guildId, member, user } = interaction;
  const songs = music.songs(activePlayer(music, guildId, member));
  const name = readName(context);
  const before = store.songList(guildId, name);
  if (before) checkOwner(context, before);
  else if (store.songLists(guildId).length >= MAX_LISTS) throw new UserError('list.full', { max: String(MAX_LISTS) });
  // Si la actualiza quien gestiona el servidor, sigue siendo de quien la guardó.
  store.saveSongList(guildId, { name, userId: before?.userId ?? user.id, songs });
  await reply(t(before ? 'list.replaced' : 'list.saved', { name: plainText(name), count: songs.length }));
}

/** Suma la canción que suena al final de la lista. */
async function append(context: Context): Promise<void> {
  const { interaction, music, reply, store, t } = context;
  const player = activePlayer(music, interaction.guildId, interaction.member);
  const list = savedList(context);
  checkOwner(context, list);
  const [song] = music.songs(player);
  const names = { name: plainText(list.name), title: shortTitle(player.queue.current?.info.title ?? '?') };
  if (!song || list.songs.includes(song)) throw new UserError('list.repeated', names);
  if (list.songs.length >= MAX_QUEUE) throw new UserError('list.songsFull', { ...names, max: String(MAX_QUEUE) });
  store.saveSongList(interaction.guildId, { ...list, songs: [...list.songs, song] });
  await reply(t('list.appended', { ...names, count: list.songs.length + 1 }));
}

async function play(context: Context): Promise<void> {
  const { interaction, music, reply, t } = context;
  const { name, songs } = savedList(context);
  const channel = readyChannel(context);
  const count = await music.enqueueSongs(channel, interaction.channelId, songs, interaction.user.id).catch((error) => {
    console.error('No se pudo poner la lista:', error);
    throw new UserError('list.failed');
  });
  await reply(t(count < songs.length ? 'list.addedSome' : 'list.added', { name: plainText(name), count, total: songs.length }));
}

async function show({ interaction, prefix, reply, store, t }: Context): Promise<void> {
  const lists = store.songLists(interaction.guildId);
  if (lists.length === 0) throw new UserError('list.none', { save: `/${prefix}${NAME} guardar` });
  const lines = lists.map(({ name, songs, userId }) => t('list.line', { name: plainText(name), count: songs.length, owner: `<@${userId}>` }));
  await reply({ embeds: [new EmbedBuilder().setColor(COLORS.primary).setTitle(t('list.title')).setDescription(lines.join('\n'))] });
}

async function remove(context: Context): Promise<void> {
  const { interaction, reply, store, t } = context;
  const list = savedList(context);
  checkOwner(context, list);
  store.deleteSongList(interaction.guildId, list.name);
  await reply(t('list.deleted', { name: plainText(list.name) }));
}

const actions: Record<string, (context: Context) => Promise<void>> = { guardar: save, añadir: append, poner: play, ver: show, borrar: remove };

export const listCommand: Command = {
  name: NAME,
  group: 'music',
  help: 'help.lista',
  slow: true,
  options: (builder, t) =>
    builder
      .addSubcommand((sub) => nameOption(sub.setName('guardar').setDescription(t('option.listSave')), t))
      .addSubcommand((sub) => nameOption(sub.setName('añadir').setDescription(t('option.listAppend')), t))
      .addSubcommand((sub) => nameOption(sub.setName('poner').setDescription(t('option.listPlay')), t))
      .addSubcommand((sub) => sub.setName('ver').setDescription(t('option.listShow')))
      .addSubcommand((sub) => nameOption(sub.setName('borrar').setDescription(t('option.listDelete')), t)),
  run: (context) => actions[context.interaction.options.getSubcommand()]!(context),
};

/** Mientras se escribe el nombre, propone las listas que encajan. */
export async function completeListName(interaction: Interaction, { prefix, store }: Pick<Services, 'prefix' | 'store'>): Promise<void> {
  if (!interaction.isAutocomplete() || !interaction.inCachedGuild() || interaction.commandName !== prefix + NAME) return;
  const names = store.songLists(interaction.guildId).map(({ name }) => name);
  const written = interaction.options.getFocused();
  const found = written.trim() ? matchNames(written, names) : names;
  await interaction.respond(found.slice(0, MAX_LISTS).map((name) => ({ name, value: name })));
}
