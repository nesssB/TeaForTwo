import type { Message } from 'discord.js';
import type { MessageKey, Translate } from '../i18n/index.js';

export interface Context {
  message: Message<true>;
  /** Texto que sigue al comando, sin espacios sobrantes. */
  args: string;
  prefix: string;
  t: Translate;
}

export interface Command {
  name: string;
  aliases?: string[];
  help: MessageKey;
  run(context: Context): Promise<unknown>;
}
