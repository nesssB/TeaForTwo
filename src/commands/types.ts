import type { ChatInputCommandInteraction, InteractionReplyOptions, SlashCommandBuilder } from 'discord.js';
import type { GuildSettings, Store } from '../db/store.js';
import type { MessageKey, Translate } from '../i18n/index.js';
import type { Music } from '../music/music.js';
import type { Cooldown } from './cooldown.js';
import type { CompSource, SourceName } from '../tft/comps.js';
import type { Guide } from '../tft/guide.js';
import type { FetchPatch } from '../tft/patchWatcher.js';

export interface Services {
  store: Store;
  fetchPatch: FetchPatch;
  /** Las composiciones de cada web. */
  comps: Record<SourceName, CompSource>;
  /** Datos de campeones y objetos en ese idioma. */
  guide: (locale: string) => Promise<Guide>;
  music: Music;
  cooldown: Cooldown;
  /** Lo que va delante del nombre de cada comando: "" en el bot estable, "dev-" en el de pruebas. */
  prefix: string;
  /** Mira ya si hay algo que anunciar, sin esperar a la siguiente comprobación. */
  checkPatches: () => Promise<void>;
}

export interface Context extends Services {
  interaction: ChatInputCommandInteraction<'cached'>;
  settings: GuildSettings;
  t: Translate;
  /** Contesta a la vista de todos. */
  reply(content: string | (Pick<InteractionReplyOptions, 'content' | 'embeds' | 'components' | 'files'> & { attachments?: [] })): Promise<unknown>;
}

export interface Command {
  name: string;
  /** Discord admite 100 caracteres como mucho. */
  help: MessageKey;
  options?(builder: SlashCommandBuilder, t: Translate): unknown;
  /** Los de música salen aparte en la ayuda y solo funcionan en su canal, si se ha elegido uno. */
  group?: 'music';
  /** Solo para quien tenga el permiso Gestionar servidor. */
  admin?: boolean;
  /** Consulta alguna web: Discord solo espera tres segundos, así que antes sale "pensando...". */
  slow?: boolean;
  run(context: Context): Promise<unknown>;
}

/** Error que solo ve quien usó el comando. */
export class UserError extends Error {
  constructor(
    readonly key: MessageKey,
    readonly values?: Record<string, string>,
  ) {
    super(key);
  }
}
