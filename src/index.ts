import { Client, Events, GatewayIntentBits } from 'discord.js';
import { Cooldown } from './commands/cooldown.js';
import { Alerts, sendToOwner } from './alerts.js';
import { handleChallengeButton } from './commands/challenge.js';
import { handleCompButton } from './commands/compButton.js';
import { commandData, commands, handleCommand } from './commands/index.js';
import { completeListName } from './commands/lists.js';
import { handleMusicButton } from './commands/musicButtons.js';
import { loadConfig } from './config.js';
import { Store } from './db/store.js';
import { translator } from './i18n/index.js';
import { explainStartupError } from './startupError.js';
import { Music } from './music/music.js';
import { CompSource } from './tft/comps.js';
import { DiscordPublisher } from './tft/discordPublisher.js';
import { fetchGuide, keepForADay } from './tft/guide.js';
import { fetchMeta } from './tft/metatft.js';
import { fetchLatestPatch, reuseForAMinute } from './tft/patch.js';
import { PatchWatcher } from './tft/patchWatcher.js';
import { fetchComps } from './tft/tftactics.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const store = new Store(config.databasePath);
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
    // Nadie puede usar el bot para mencionar a otras personas.
    allowedMentions: { parse: [], repliedUser: false },
  });
  const alerts = new Alerts(async (embed) => {
    if (!client.isReady()) throw new Error('El bot no está conectado a Discord');
    await sendToOwner(client, embed);
  });
  const music = new Music(client, store, config.lavalink, alerts);
  const fetchPatch = reuseForAMinute(alerts.watch('patches', fetchLatestPatch));
  const cooldown = new Cooldown();
  const comps = {
    tftactics: new CompSource(store, alerts.watch('comps', fetchComps)),
    metatft: new CompSource(store, alerts.watch('metaComps', fetchMeta), Date.now, 'metatft'),
  };
  const watcher = new PatchWatcher(store, fetchPatch, new DiscordPublisher(client), comps.tftactics);

  client.on(Events.Error, (error) => console.error('Error de Discord:', error));
  const services = { store, fetchPatch, comps, guide: keepForADay(fetchGuide), music, cooldown, prefix: config.prefix, checkPatches: () => watcher.check() };
  client.on(Events.InteractionCreate, (interaction) => {
    handleCommand(interaction, services).catch((error) => console.error('Error al tratar un comando:', error));
    completeListName(interaction, { store, prefix: config.prefix }).catch((error) => console.error('Error al proponer listas:', error));
    handleCompButton(interaction, { store }).catch((error) => console.error('Error al tratar un botón:', error));
    handleChallengeButton(interaction, { store }).catch((error) => console.error('Error al tratar un botón:', error));
    handleMusicButton(interaction, { store, music }).catch((error) => console.error('Error al tratar un botón:', error));
  });
  client.once(Events.ClientReady, (ready) => {
    console.log(`Conectado como ${ready.user.tag}.`);
    // Sustituye la lista entera: los comandos que ya no existen desaparecen.
    ready.application.commands
      .set(commands.map((command) => commandData(command, config.prefix, translator('es'))))
      .catch((error) => console.error('No se pudieron registrar los comandos en Discord:', error));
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
