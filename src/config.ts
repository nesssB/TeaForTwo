export interface Config {
  token: string;
  /** Lo que va delante de cada comando. */
  prefix: string;
  databasePath: string;
  patchCheckMinutes: number;
  lavalink: { host: string; port: number; password: string };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const token = env.DISCORD_TOKEN?.trim();
  if (!token) throw new Error('Falta DISCORD_TOKEN en el archivo .env (o en .env.dev, si usas "npm run dev")');
  const minutes = Number(env.PATCH_CHECK_MINUTES || 15);
  return {
    token,
    prefix: env.PREFIX?.trim() || '.',
    databasePath: 'data/teafortwo.db',
    patchCheckMinutes: Number.isFinite(minutes) ? Math.max(5, minutes) : 15,
    // compose.yaml usa estos mismos valores.
    lavalink: { host: env.LAVALINK_HOST || '127.0.0.1', port: 2333, password: env.LAVALINK_PASSWORD || 'teafortwo' },
  };
}
