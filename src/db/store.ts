import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { type CompList, DEFAULT_SOURCE, type SourceName } from '../tft/comps.js';
import type { Tiers } from '../tft/tiers.js';

export interface GuildSettings {
  guildId: string;
  locale: string;
  patchChannelId: string | null;
  /** Último parche anunciado, o el vigente al configurar el canal. */
  lastPatch: string | null;
  /** Mensaje de ese parche, del que cuelga el hilo de actualizaciones. */
  patchMessageId: string | null;
  /** Único canal donde funcionan los comandos; null si vale cualquiera. */
  commandChannelId: string | null;
  /** Canal propio de la música; si es null, va con los demás comandos. */
  musicChannelId: string | null;
  /** Volumen de la música, de 0 a 100. */
  volume: number;
}

/** Una cola guardada con un nombre, que puede poner cualquiera del servidor. */
export interface SongList {
  name: string;
  /** Quien la guardó. */
  userId: string;
  /** Las canciones, como las codifica Lavalink. */
  songs: string[];
}

/** "Fiesta" y "fiésta" son la misma lista. No vale nameKey, que deja vacíos los nombres sin letras, como "🎉". */
function listKey(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Configuración de cada servidor. Está en base de datos para que la futura web pueda cambiarla. */
export class Store {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS guilds (
        guild_id TEXT PRIMARY KEY,
        locale TEXT NOT NULL DEFAULT 'es',
        patch_channel_id TEXT,
        last_patch TEXT,
        patch_message_id TEXT,
        music_channel_id TEXT,
        command_channel_id TEXT,
        volume INTEGER NOT NULL DEFAULT 60
      );
      CREATE TABLE IF NOT EXISTS announced_updates (
        guild_id TEXT NOT NULL,
        update_key TEXT NOT NULL,
        PRIMARY KEY (guild_id, update_key)
      );
      CREATE TABLE IF NOT EXISTS announced_tiers (
        guild_id TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS comp_lists (
        source TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        saved_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS users (
        user_id TEXT PRIMARY KEY,
        comp_source TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS challenges_done (
        message_id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        challenge TEXT NOT NULL,
        done_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS song_lists (
        guild_id TEXT NOT NULL,
        key TEXT NOT NULL,
        name TEXT NOT NULL,
        user_id TEXT NOT NULL,
        songs TEXT NOT NULL,
        PRIMARY KEY (guild_id, key)
      )
    `);
    // Columnas que les faltan a las bases de datos de versiones anteriores.
    const columns = this.db.prepare('PRAGMA table_info(guilds)').all();
    const added = { patch_message_id: 'TEXT', music_channel_id: 'TEXT', command_channel_id: 'TEXT', volume: 'INTEGER NOT NULL DEFAULT 60' };
    for (const [name, type] of Object.entries(added)) {
      if (!columns.some((column) => column.name === name)) this.db.exec(`ALTER TABLE guilds ADD COLUMN ${name} ${type}`);
    }
    // Hasta la 0.2.0 solo había una lista, la de TFTactics.
    if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'comp_list'").get()) {
      this.db.exec(`
        INSERT OR IGNORE INTO comp_lists (source, value, saved_at) SELECT 'tftactics', value, saved_at FROM comp_list;
        DROP TABLE comp_list
      `);
    }
  }

  /** Ajustes del servidor; la primera vez los crea con los valores por defecto. */
  guild(guildId: string): GuildSettings {
    this.db.prepare('INSERT OR IGNORE INTO guilds (guild_id) VALUES (?)').run(guildId);
    const row = this.db.prepare('SELECT * FROM guilds WHERE guild_id = ?').get(guildId)!;
    return {
      guildId,
      locale: String(row.locale),
      patchChannelId: row.patch_channel_id as string | null,
      lastPatch: row.last_patch as string | null,
      patchMessageId: row.patch_message_id as string | null,
      commandChannelId: row.command_channel_id as string | null,
      musicChannelId: row.music_channel_id as string | null,
      volume: Number(row.volume),
    };
  }

  guildsWithPatchChannel(): GuildSettings[] {
    const rows = this.db.prepare('SELECT guild_id FROM guilds WHERE patch_channel_id IS NOT NULL').all();
    return rows.map((row) => this.guild(String(row.guild_id)));
  }

  /** Cambia el canal y olvida lo anunciado en el anterior. */
  setPatchChannel(guildId: string, channelId: string | null): void {
    this.guild(guildId);
    this.db
      .prepare('UPDATE guilds SET patch_channel_id = ?, last_patch = NULL, patch_message_id = NULL WHERE guild_id = ?')
      .run(channelId, guildId);
    this.db.prepare('DELETE FROM announced_updates WHERE guild_id = ?').run(guildId);
    this.db.prepare('DELETE FROM announced_tiers WHERE guild_id = ?').run(guildId);
  }

  setLastPatch(guildId: string, patch: string, messageId: string | null): void {
    this.db
      .prepare('UPDATE guilds SET last_patch = ?, patch_message_id = ? WHERE guild_id = ?')
      .run(patch, messageId, guildId);
  }

  setCommandChannel(guildId: string, channelId: string | null): void {
    this.guild(guildId);
    this.db.prepare('UPDATE guilds SET command_channel_id = ? WHERE guild_id = ?').run(channelId, guildId);
  }

  setMusicChannel(guildId: string, channelId: string | null): void {
    this.guild(guildId);
    this.db.prepare('UPDATE guilds SET music_channel_id = ? WHERE guild_id = ?').run(channelId, guildId);
  }

  setVolume(guildId: string, volume: number): void {
    this.guild(guildId);
    this.db.prepare('UPDATE guilds SET volume = ? WHERE guild_id = ?').run(volume, guildId);
  }

  /** De qué web quiere esa persona las composiciones. */
  compSource(userId: string): SourceName {
    const row = this.db.prepare('SELECT comp_source FROM users WHERE user_id = ?').get(userId);
    return (row?.comp_source as SourceName | undefined) ?? DEFAULT_SOURCE;
  }

  setCompSource(userId: string, source: SourceName): void {
    this.db.prepare('INSERT OR REPLACE INTO users (user_id, comp_source) VALUES (?, ?)').run(userId, source);
  }

  /** Apunta el reto de ese mensaje, una sola vez aunque se pulse dos, y devuelve cuántos lleva esa persona en el servidor. */
  completeChallenge(messageId: string, guildId: string, userId: string, challenge: string): number {
    this.db
      .prepare('INSERT OR IGNORE INTO challenges_done (message_id, guild_id, user_id, challenge, done_at) VALUES (?, ?, ?, ?, ?)')
      .run(messageId, guildId, userId, challenge, Date.now());
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM challenges_done WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
    return Number(row!.count);
  }

  /** Quienes más retos han cumplido en el servidor. A igualdad, va antes quien llegó antes a ese número. */
  topChallengers(guildId: string, count: number): { userId: string; done: number }[] {
    const rows = this.db
      .prepare('SELECT user_id, COUNT(*) AS done FROM challenges_done WHERE guild_id = ? GROUP BY user_id ORDER BY done DESC, MAX(done_at) LIMIT ?')
      .all(guildId, count);
    return rows.map((row) => ({ userId: String(row.user_id), done: Number(row.done) }));
  }

  isChallengeDone(messageId: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM challenges_done WHERE message_id = ?').get(messageId));
  }

  /** Las listas de canciones del servidor, por orden alfabético. */
  songLists(guildId: string): SongList[] {
    const rows = this.db.prepare('SELECT name, user_id, songs FROM song_lists WHERE guild_id = ? ORDER BY key').all(guildId);
    return rows.map((row) => ({ name: String(row.name), userId: String(row.user_id), songs: JSON.parse(String(row.songs)) as string[] }));
  }

  songList(guildId: string, name: string): SongList | undefined {
    return this.songLists(guildId).find((list) => listKey(list.name) === listKey(name));
  }

  /** Si ya hay una con ese nombre, la sustituye. */
  saveSongList(guildId: string, { name, userId, songs }: SongList): void {
    this.db
      .prepare('INSERT OR REPLACE INTO song_lists (guild_id, key, name, user_id, songs) VALUES (?, ?, ?, ?, ?)')
      .run(guildId, listKey(name), name, userId, JSON.stringify(songs));
  }

  deleteSongList(guildId: string, name: string): void {
    this.db.prepare('DELETE FROM song_lists WHERE guild_id = ? AND key = ?').run(guildId, listKey(name));
  }

  wasUpdateAnnounced(guildId: string, key: string): boolean {
    return Boolean(
      this.db.prepare('SELECT 1 FROM announced_updates WHERE guild_id = ? AND update_key = ?').get(guildId, key),
    );
  }

  markUpdateAnnounced(guildId: string, key: string): void {
    this.db.prepare('INSERT OR IGNORE INTO announced_updates (guild_id, update_key) VALUES (?, ?)').run(guildId, key);
  }

  /** Los tiers que conoce el canal de parches; null si aún no se han mirado. */
  announcedTiers(guildId: string): Tiers | null {
    const row = this.db.prepare('SELECT value FROM announced_tiers WHERE guild_id = ?').get(guildId);
    return row ? (JSON.parse(String(row.value)) as Tiers) : null;
  }

  setAnnouncedTiers(guildId: string, tiers: Tiers): void {
    this.db.prepare('INSERT OR REPLACE INTO announced_tiers (guild_id, value) VALUES (?, ?)').run(guildId, JSON.stringify(tiers));
  }

  /** Última lista de composiciones leída de esa web, común a todos los servidores. */
  compList(source: SourceName): { value: CompList; savedAt: number } | null {
    const row = this.db.prepare('SELECT value, saved_at FROM comp_lists WHERE source = ?').get(source);
    return row ? { value: JSON.parse(String(row.value)) as CompList, savedAt: Number(row.saved_at) } : null;
  }

  saveCompList(source: SourceName, value: CompList, savedAt: number): void {
    this.db
      .prepare('INSERT OR REPLACE INTO comp_lists (source, value, saved_at) VALUES (?, ?, ?)')
      .run(source, JSON.stringify(value), savedAt);
  }

  close(): void {
    this.db.close();
  }
}
