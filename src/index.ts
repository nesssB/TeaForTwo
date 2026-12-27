import { Client, Events, GatewayIntentBits } from 'discord.js';
import { handleMessage } from './commands/index.js';
import { loadConfig } from './config.js';
import { explainStartupError } from './startupError.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
    // Nadie puede usar el bot para mencionar a otras personas.
    allowedMentions: { parse: [], repliedUser: false },
  });

  client.on(Events.Error, (error) => console.error('Error de Discord:', error));
  client.on(Events.MessageCreate, (message) => void handleMessage(message));
  client.once(Events.ClientReady, (ready) => console.log(`Conectado como ${ready.user.tag}.`));

  const stop = () => void client.destroy().finally(() => process.exit(0));
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  await client.login(config.token);
}

main().catch((error) => {
  console.error(explainStartupError(error));
  process.exit(1);
});
