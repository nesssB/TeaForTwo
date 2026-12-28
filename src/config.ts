export interface Config {
  token: string;
  /** Lo que va delante del nombre de cada comando: "" o, por ejemplo, "dev-". */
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
    prefix: commandPrefix(env.PREFIX),
    databasePath: 'data/teafortwo.db',
    patchCheckMinutes: Number.isFinite(minutes) ? Math.max(5, minutes) : 15,
    // compose.yaml usa estos mismos valores.
    lavalink: { host: env.LAVALINK_HOST || '127.0.0.1', port: 2333, password: env.LAVALINK_PASSWORD || 'teafortwo' },
  };
}

/** "dev" y "dev." dan "dev-", porque Discord no admite puntos en los nombres. Sin letras ni números, nada. */
function commandPrefix(value = ''): string {
  const name = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return name && `${name}-`;
}
