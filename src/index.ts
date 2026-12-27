import { Client, Events, GatewayIntentBits } from 'discord.js';
import { Cooldown } from './commands/cooldown.js';
import { handleMessage } from './commands/index.js';
import { handleMusicButton } from './commands/musicButtons.js';
import { loadConfig } from './config.js';
import { Store } from './db/store.js';
import { explainStartupError } from './startupError.js';
import { Music } from './music/music.js';
import { CompSource } from './tft/comps.js';
import { DiscordPublisher } from './tft/discordPublisher.js';
import { fetchLatestPatch, reuseForAMinute } from './tft/patch.js';
import { PatchWatcher } from './tft/patchWatcher.js';
import { fetchComps } from './tft/tftactics.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const store = new Store(config.databasePath, config.prefix);
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildVoiceStates],
    // Nadie puede usar el bot para mencionar a otras personas.
    allowedMentions: { parse: [], repliedUser: false },
  });
  const music = new Music(client, store, config.lavalink);
  const fetchPatch = reuseForAMinute(fetchLatestPatch);
  const cooldown = new Cooldown();
  const comps = new CompSource(store, fetchComps);
  const watcher = new PatchWatcher(store, fetchPatch, new DiscordPublisher(client));

  client.on(Events.Error, (error) => console.error('Error de Discord:', error));
  client.on(Events.MessageCreate, (message) => {
    handleMessage(message, { store, fetchPatch, comps, music, cooldown, checkPatches: () => watcher.check() }).catch((error) =>
      console.error('Error al tratar un mensaje:', error),
    );
  });
  client.on(Events.InteractionCreate, (interaction) => {
    handleMusicButton(interaction, { store, music }).catch((error) => console.error('Error al tratar un botón:', error));
  });
  client.once(Events.ClientReady, (ready) => {
    console.log(`Conectado como ${ready.user.tag}.`);
    watcher.start(config.patchCheckMinutes);
    music.init().catch((error) => console.error('No se pudo iniciar la música:', error));
  });

  const stop = () => {
    watcher.stop();
    void music.shutdown().then(() => client.destroy()).finally(() => {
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
