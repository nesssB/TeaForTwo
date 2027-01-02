# TeaForTwo

Bot de Discord para Teamfight Tactics y música. Los comandos salen al escribir `/`; los del bot de pruebas empiezan por `/dev-`.

## Dos bots: estable y pruebas

| | Estable | Pruebas |
| --- | --- | --- |
| Aplicación de Discord | TeaForTwo | TeaForTwo Dev |
| Se arranca con | Docker | `npm run dev` |
| Token y ajustes | `.env` | `.env.dev` |
| Comandos | `/play` | `/dev-play` |
| Base de datos | volumen `data` de Docker | `data/teafortwo.db` |
| Código | el de la última vez que se construyó | el de la carpeta, al momento |

Pueden estar a la vez en el mismo servidor y comparten Lavalink, el servidor de música. Cada uno tiene su configuración, así que los canales se eligen por separado: `/canalcomandos` y `/dev-canalcomandos`, por ejemplo.

## Preparación

Necesitas Docker Desktop abierto y, para las pruebas, Node 22.13 o posterior. Con cada aplicación, en [Discord Developers](https://discord.com/developers/applications):

1. Copia `.env.example` como `.env` (estable) o `.env.dev` (pruebas) y pon su token en `DISCORD_TOKEN`. En `.env.dev`, quita también la `#` de `PREFIX=dev`.
2. Invita al bot con este enlace, cambiando `ID` por su Application ID: `https://discord.com/oauth2/authorize?client_id=ID&scope=bot&permissions=309240876032`

## Pruebas

```sh
npm ci
docker compose up -d lavalink
npm run dev
```

`docker compose up -d lavalink` arranca solo el servidor de música; no hace falta si el estable ya está en marcha. Sin él funciona todo menos la música.

El bot se reinicia solo al guardar cambios en el código. Para pararlo, pulsa Ctrl+C.

## Estable con Docker

- Arrancar o actualizar con el código de la carpeta: `docker compose up --build -d`
- Ver el registro: `docker compose logs -f bot` (o `lavalink`, para la música)
- Parar solo el bot: `docker compose stop bot`; volver a arrancarlo: `docker compose start bot`
- Parar todo, también la música de pruebas: `docker compose down`. La configuración se conserva; no añadas `-v`, que la borra.

El estable sigue con su versión aunque cambies el código o de rama, hasta que lo actualices. Para pasarle lo que ya has probado en `development`, con el commit hecho:

```sh
git switch main
git merge development
docker compose up --build -d
git switch development
```

Vuelve solo al abrir Docker Desktop, salvo que lo hayas parado tú.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `/ayuda` | Muestra la lista de comandos |
| `/compo` | Da una composición aleatoria de tier S o A, con el código para pegarla en el juego |
| `/compo-double` | Da dos composiciones para Double Up, una Slow Roll y otra que no (Fast 8, Fast 9 o Standard), sin campeones en común. Si no hay ninguna pareja así, da una de las que menos comparten y avisa de los campeones que comparten |
| `/reparto` | Da una composición distinta a cada persona de tu canal de voz, de dos a ocho, repitiendo los menos campeones posibles. Admite `tier` y `evitar` |
| `/reto` | Te da una composición con una condición para complicarte la partida, un botón para marcar que la has cumplido y otro para quedarse con el reto de otra persona |
| `/reto-top` | Muestra las diez personas que más retos han cumplido en el servidor. Quienes empatan comparten puesto |
| `/top-compo` | Muestra las tres composiciones con mejor puesto medio en clasificatoria, con su código |
| `/fuente [web]` | Elige si tus composiciones salen de TFTactics o de MetaTFT; sin elegir, dice cuál tienes. Solo te afecta a ti |
| `/campeon <nombre>` | Ficha de un campeón: coste, rasgos, habilidad, vida, maná y alcance |
| `/objeto <nombre>` | Ficha de un objeto: qué hace y su receta. De un componente, lo que se fabrica con él |
| `/play <cancion>` | Pone una canción o una lista en tu canal de voz. Vale el nombre o el enlace |
| `/siguiente <cancion>` | Cuela una canción para que suene justo después de la que está puesta. Si el enlace es de una lista, solo cuela una |
| `/radio <cancion>` | Pone la canción y, al acabarse la cola, sigue con parecidas hasta que alguien use `/stop` o se vacíe el canal de voz |
| `/radio-artista <artista>` | Como `/radio`, pero solo con canciones de ese artista o en las que participa. Cuando han sonado todas las que encuentra, vuelve a empezar |
| `/radio-añadir <artista>` | Suma otro artista a la radio de artista que está puesta, hasta ocho. Las canciones van alternando entre todos |
| `/salta` | Pasa a la siguiente canción |
| `/adelanta <momento>` | Va a ese momento de la canción que suena, como `1:30` o `90` (segundos). También vale para volver atrás. En los directos no se puede |
| `/pausa` y `/sigue` | Pausan la música y la reanudan |
| `/cola` | Muestra la canción que suena y las diez siguientes |
| `/volumen [nivel]` | Cambia el volumen, de 0 a 100, que se recuerda para la próxima vez; sin número, dice cuál es |
| `/quita <numero>` | Quita de la cola la canción que tiene ese número en `/cola` |
| `/mezcla` | Cambia al azar el orden de las canciones que esperan; la que suena sigue igual |
| `/repite <modo>` | Repite la canción que suena o toda la cola, o deja de repetir. Al repetir la cola, cada canción que acaba vuelve al final |
| `/efecto <efecto>` | Pone nightcore (más rápido y agudo), más graves o cámara lenta (más lento y grave), de uno en uno, o lo quita. Sigue en las canciones siguientes hasta que se quite o el bot salga del canal. En un directo, nightcore se corta: va más rápido que la emisión |
| `/lista guardar <nombre>` | Guarda con ese nombre la canción que suena y las que esperan. Si la lista ya es tuya, la actualiza |
| `/lista añadir <nombre>` | Suma la canción que suena al final de esa lista, si no estaba ya. Solo quien la guardó o quien tenga Gestionar servidor |
| `/lista poner <nombre>` | Añade a la cola las canciones de esa lista. Puede ponerla cualquiera |
| `/lista ver` | Muestra las listas del servidor, cuántas canciones tienen y de quién son |
| `/lista borrar <nombre>` | Borra una lista. Solo quien la guardó o quien tenga Gestionar servidor |
| `/stop` | Quita la música y sale del canal de voz |
| `/parche` | Muestra el último parche de TFT |
| `/canalparches elegir` | Avisa en ese canal cuando salga un parche, y en un hilo de sus actualizaciones intermedias y de los cambios en las composiciones S y A (requiere Gestionar servidor) |
| `/canalparches quitar` | Deja de avisar |
| `/canalcomandos elegir` | Los comandos solo funcionan en ese canal de texto; los de música también, si no tienen el suyo (requiere Gestionar servidor) |
| `/canalcomandos quitar` | Los comandos funcionan en todos los canales, como al principio |
| `/canalmusica elegir` | La música solo funciona en ese canal de texto (requiere Gestionar servidor) |
| `/canalmusica quitar` | La música deja de tener un canal propio y va con los demás comandos |

`/compo` y `/compo-double` tienen estas opciones, que se pueden combinar: `tier` (S o A), `estilo` (`fast 8`, `reroll6`), `buscar` (un campeón o un rasgo), `objeto` y `evitar` (campeones o rasgos que no quieres, como `jax, pentakill, gu feng`). Con `evitar`, `/compo` enseña hasta tres para elegir. El botón "Otra" da más con las mismas opciones, sin repetir las ya enseñadas mientras queden otras. Puede pulsarlo cualquiera; deja de valer al reiniciar el bot. Antes de cada composición se tiran dos dados durante unos tres segundos, con un resultado distinto cada vez (hay un GIF por resultado en `assets/dados`). En `/compo-double`, el tier y `evitar` valen para las dos composiciones; lo demás, para una al menos.

Los errores y avisos solo los ve quien usó el comando. Los comandos se registran solos al arrancar el bot; si no salen al escribir `/`, reinicia Discord.

El bot mira la web de Riot cada 15 minutos; se cambia con `PATCH_CHECK_MINUTES` en `.env` o `.env.dev`.

Las actualizaciones intermedias, como la 19.2b, salen de la sección "Mid-Patch Updates" que Riot añade a la página del parche. Riot suele publicarlas antes en inglés: si aún no están en español, se anuncian en inglés.

En ese mismo hilo avisa cuando una composición entra o sale de S o A en TFTactics, o cambia entre las dos. Compara la lista una vez al día como mucho, así que puede tardar un día. La primera vez no avisa: solo guarda la lista para comparar con ella.

En el canal elegido, el bot necesita estos permisos: Ver canal, Enviar mensajes, Insertar enlaces, Leer el historial de mensajes, Crear hilos públicos y Enviar mensajes en hilos.

## Composiciones

Salen de la [lista de TFTactics](https://tftactics.gg/tierlist/team-comps) o, para quien la elija con `/fuente`, de [MetaTFT](https://www.metatft.com/comps). El botón "Otra" sigue con la web de quien usó el comando. El bot lee cada una como mucho una vez al día, cuando alguien la usa, y la guarda; con canal de parches, la de TFTactics la lee todos los días. Si la lectura falla, usa la última guardada y reintenta pasada una hora. Muestra los objetos que la web recomienda para los campeones principales, con sus nombres oficiales en español. No incluye las composiciones que dependen de un aumento concreto. Al filtrar por rasgo solo salen las que lo tienen activo; al filtrar por objeto, las que se lo recomiendan a alguien. `evitar` quita las que llevan ese campeón o tienen activo ese rasgo, pero no sabe qué composición gana a cuál. Es para elegir antes de jugar: Riot no permite herramientas que aconsejen según lo que pasa en la partida. De los dos vale el nombre en español o en inglés, o una parte.

`/top-compo` sale siempre de MetaTFT, que cuenta en qué puesto acaba cada composición en las partidas clasificatorias del parche, de todos los rangos. MetaTFT no da tiers: el bot pone S hasta un puesto medio de 4,25 y A hasta 4,5, que es la media de una partida. Si con una composición hay pocas partidas para fiarse de los objetos de un campeón, enseña los que más se usan con él en otras. Los datos son de MetaTFT, que no ofrece una forma oficial de leerlos, así que puede cambiar sin avisar.

Las dos webs están en inglés. Los nombres de objetos y rasgos en español son los oficiales de Riot, leídos de [Data Dragon](https://developer.riotgames.com/docs/tft) a la vez que la lista; si falta alguno, sale en inglés.

Los estilos son los de TFTactics, también para las de MetaTFT. `reroll6` es su "Slow Roll (6)", y `reroll` sin número vale para cualquier nivel.

El código lo genera el bot en `src/tft/planner.ts` con el número de cada campeón. Esos números cambian con cada set: al salir uno nuevo hay que actualizar `SET` y `UNITS`. Mientras tanto, `/compo` funciona sin código.

`/reparto` prueba 300 repartos al azar y se queda con el que menos campeones repite. Usa la web de quien pone el comando, y el botón "Otro reparto" reparte otra vez entre las mismas personas. Si las tarjetas no cupieran en un mensaje, saldrían sin objetos ni rasgos.

`/reto` elige una condición que pegue con la composición. Se fía de lo que marca cada persona y lleva la cuenta de cuántos ha cumplido; solo puede marcarlo de quien es, que sale en el botón. Con "Me lo quedo", otra persona se queda con el reto sin permiso de la primera, que puede recuperarlo igual mientras no esté cumplido. Todas se ven en cómo acaba la partida. Para añadir una condición, pon una línea en `src/tft/challenges.ts` y su texto en `src/i18n/es.json`.

## Fichas

Los datos de `/campeon` y `/objeto` salen de [CommunityDragon](https://www.communitydragon.org), un proyecto de fans que publica los archivos del juego, porque los de Riot no traen costes, habilidades ni recetas. El bot los lee como mucho una vez al día, cuando alguien usa uno de los dos comandos, y no los guarda: al reiniciarse los vuelve a leer. El nombre vale en español o en inglés, o una parte. Los valores que CommunityDragon no conoce salen como `?`.

## Música

La pone [Lavalink](https://lavalink.dev), que va en Docker junto a `yt-cipher`, un servicio que necesita para YouTube. En el canal de voz, el bot necesita Ver canal, Conectar y Hablar. Sale solo a los dos minutos de quedarse sin canciones o sin gente.

La tarjeta "Suena ahora" dice qué canción viene después y tiene botones para volver a la canción anterior, pausar, seguir, saltar, mezclar, repetir y parar, que hace lo mismo que `/stop`. Cada pulsación en Repetir cambia entre la canción, la cola y nada. Anterior recuerda las últimas 25 canciones y deja la que sonaba para después; cuando no hay ninguna a la que volver, sale apagado. Solo puede usarlos quien esté en el mismo canal de voz.

Las listas de `/lista` son del servidor, hasta 25, con 500 canciones como mucho cada una. Al guardar no entran las que ya han sonado. Al escribir el nombre salen las que hay para elegir.

La radio usa los mixes de YouTube, no repite las últimas 200 canciones y separa las del mismo artista. Lo que se pide con `/play` suena antes que sus recomendaciones. Mientras se repite la cola, la radio no busca canciones nuevas, y poner una radio quita la repetición.

Con `/canalcomandos` eliges el único canal donde valen los comandos. Los que configuran canales funcionan en cualquiera, para que no te quedes sin poder cambiarlo.

Con `/canalmusica` eliges el único canal de texto donde valen los comandos de música; en los demás, el bot dice cuál es y solo lo ve quien usó el comando. Puede ser el chat de un canal de voz. Si ya hay música sonando, la tarjeta pasa al canal nuevo. Ahí el bot necesita Ver canal, Enviar mensajes, Insertar enlaces y Leer el historial de mensajes.

YouTube no ofrece una forma oficial de hacer esto y a veces cambia algo que lo rompe. Si deja de sonar:

1. Actualiza `yt-cipher`: `docker compose pull yt-cipher` y `docker compose up -d lavalink yt-cipher`.
2. Si sigue igual, cambia la versión del plugin en `lavalink/application.yml` por una más nueva de [youtube-source](https://github.com/lavalink-devs/youtube-source) y ejecuta `docker compose restart lavalink`.

La versión del plugin es de desarrollo porque con la última publicada (1.18.2) YouTube no suena.

## Avisos de fallos

Si algo deja de funcionar, el bot escribe por privado a quien creó la aplicación en Discord Developers, y otra vez cuando se arregla. Avisa cuando:

- fallan tres canciones de YouTube seguidas,
- Lavalink lleva unos cinco minutos sin responder,
- falla cuatro veces seguidas la lectura de los parches, o dos la de TFTactics o la de MetaTFT, que solo se leen cuando alguien usa sus comandos.

De lo mismo avisa como mucho cada 12 horas. Para recibirlo hay que compartir un servidor con el bot y permitir los mensajes privados de sus miembros.

## Seguridad

- **Bot privado.** En Discord Developers, con cada aplicación: en Installation pon Install Link en None y guarda; después, en Bot, desactiva Public Bot. Así solo tú puedes añadirlo a un servidor.
- **Permisos.** Bastan los del enlace de invitación. El bot no necesita ser administrador.
- **Token.** Solo está en `.env` y `.env.dev`, que no van ni a Git ni a la imagen de Docker. Si se filtra, pulsa Reset Token en Bot y pon el nuevo.
- **Red.** Lavalink solo es accesible desde este PC. Usa bibliotecas con fallos conocidos, así que no cambies `127.0.0.1` en `compose.yaml` ni abras su puerto en el router. `/play` no admite archivos del PC ni direcciones de la red de casa; no actives las fuentes `http` y `local`.
- **Límites.** Cada persona espera dos segundos entre comandos y puede haber hasta 500 canciones pedidas en la cola; de una lista más larga entran las que quepan.
- **Contenedores.** Van sin permisos de administrador y sus registros ocupan 30 MB cada uno como mucho.
- **Actualizaciones.** De vez en cuando, `npm audit` y `docker compose build --pull bot` seguido de `docker compose up -d`.

## Datos

La configuración de cada servidor se guarda en una base de datos SQLite: en `data/teafortwo.db` en local y en el volumen `data` con Docker. Son independientes, así que hay que configurar los canales en cada una.

Guarda ids de servidores, canales y mensajes de parches, el volumen y la última lista de composiciones de cada web. De las personas solo guarda el id de quien usa `/fuente` y la web que ha elegido, los retos que ha cumplido cada una y las listas de canciones que ha guardado, con su nombre; no guarda nada más de lo que escriben.

## Desarrollo

Antes de cada commit: `npm test` y `npm run typecheck`.

Los textos están en `src/i18n/es.json`. Para añadir un idioma, crea otro JSON con las mismas claves y regístralo en `src/i18n/index.ts` y en `RIOT_LOCALES`, en `src/tft/patch.ts`.

TeaForTwo no está respaldado por Riot Games.
