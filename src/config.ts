export interface Config {
  token: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const token = env.DISCORD_TOKEN?.trim();
  if (!token) throw new Error('Falta DISCORD_TOKEN en el archivo .env');
  return { token };
}
