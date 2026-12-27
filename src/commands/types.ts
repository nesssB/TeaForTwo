import type { Message } from 'discord.js';
import type { GuildSettings, Store } from '../db/store.js';
import type { MessageKey, Translate } from '../i18n/index.js';
import type { Music } from '../music/music.js';
import type { CompSource } from '../tft/comps.js';
import type { FetchPatch } from '../tft/patchWatcher.js';

export interface Services {
  store: Store;
  fetchPatch: FetchPatch;
  comps: CompSource;
  music: Music;
  /** Mira ya si hay algo que anunciar, sin esperar a la siguiente comprobación. */
  checkPatches: () => Promise<void>;
}

export interface Context extends Services {
  message: Message<true>;
  /** Texto que sigue al comando, sin espacios sobrantes. */
  args: string;
  settings: GuildSettings;
  t: Translate;
}

export interface Command {
  name: string;
  aliases?: string[];
  help: MessageKey;
  usage?: MessageKey;
  /** Apartado de la ayuda; sin él, sale en el general. */
  group?: 'music';
  /** Solo para quien tenga el permiso Gestionar servidor. */
  admin?: boolean;
  run(context: Context): Promise<unknown>;
}

/** Error que se le enseña a quien escribió el comando. */
export class UserError extends Error {
  constructor(
    readonly key: MessageKey,
    readonly values?: Record<string, string>,
  ) {
    super(key);
  }
}

/** Los argumentos no encajan: se responde con la forma de usar el comando. */
export class UsageError extends Error {}
