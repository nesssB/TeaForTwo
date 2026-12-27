import { Client, Events, GatewayIntentBits } from 'discord.js';
import { handleMessage } from './commands/index.js';
import { loadConfig } from './config.js';
import { Store } from './db/store.js';
import { explainStartupError } from './startupError.js';
import { CompSource } from './tft/comps.js';
import { DiscordPublisher } from './tft/discordPublisher.js';
import { fetchLatestPatch } from './tft/patch.js';
import { PatchWatcher } from './tft/patchWatcher.js';
import { fetchComps } from './tft/tftactics.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const store = new Store(config.databasePath);
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
    // Nadie puede usar el bot para mencionar a otras personas.
    allowedMentions: { parse: [], repliedUser: false },
  });
  const comps = new CompSource(store, fetchComps);
  const watcher = new PatchWatcher(store, fetchLatestPatch, new DiscordPublisher(client));

  client.on(Events.Error, (error) => console.error('Error de Discord:', error));
  client.on(Events.MessageCreate, (message) => {
    handleMessage(message, { store, fetchPatch: fetchLatestPatch, comps, checkPatches: () => watcher.check() }).catch((error) =>
      console.error('Error al tratar un mensaje:', error),
    );
  });
  client.once(Events.ClientReady, (ready) => {
    console.log(`Conectado como ${ready.user.tag}.`);
    watcher.start(config.patchCheckMinutes);
  });

  const stop = () => {
    watcher.stop();
    void client.destroy().finally(() => {
      store.close();
      process.exit(0);
    });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  await client.login(config.token);
}

main().catch((error) => {
  console.error(explainStartupError(error));
  process.exit(1);
});
