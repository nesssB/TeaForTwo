export interface Config {
  token: string;
  databasePath: string;
  patchCheckMinutes: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const token = env.DISCORD_TOKEN?.trim();
  if (!token) throw new Error('Falta DISCORD_TOKEN en el archivo .env');
  const minutes = Number(env.PATCH_CHECK_MINUTES || 15);
  return {
    token,
    databasePath: 'data/teafortwo.db',
    patchCheckMinutes: Number.isFinite(minutes) ? Math.max(5, minutes) : 15,
  };
}
