# TeaForTwo

Bot de Discord para Teamfight Tactics y música. Los comandos empiezan por punto.

## Preparación

1. Copia `.env.example` como `.env` y pon tu token en `DISCORD_TOKEN`.
2. En Discord Developers > TeaForTwo > Bot, activa **Message Content Intent**.

## Probarlo en local

Necesitas Node 22.13 o posterior.

```sh
npm ci
npm run dev
```

El bot se reinicia solo al guardar cambios en el código. Para pararlo, pulsa Ctrl+C.

## Producción con Docker

- Arrancar o actualizar: `docker compose up --build -d`
- Ver el registro: `docker compose logs -f bot`
- Parar: `docker compose down`

No tengas los dos modos en marcha a la vez con el mismo token: el bot respondería dos veces.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `.ayuda` | Muestra la lista de comandos |
| `.compo [S\|A] [estilo] [campeón o rasgo]` | Da una composición aleatoria de tier S o A, con el código para pegarla en el juego. Ejemplos: `.compo S`, `.compo annie`, `.compo reroll6`, `.compo pentakill`, `.compo S fast8 kayle` |
| `.compo-double [S\|A] [estilo] [campeón o rasgo]` | Da dos composiciones para Double Up, con el mismo estilo de juego (por ejemplo, las dos Fast 8) y sin campeones en común. Si no hay ninguna pareja así, mantiene el estilo y avisa de los campeones que comparten. El tier y el estilo valen para las dos; el campeón o rasgo, para una al menos |
| `.parche` | Muestra el último parche de TFT |
| `.canalparches #canal` | Avisa en ese canal cuando salga un parche, y en un hilo de sus actualizaciones intermedias (requiere Gestionar servidor) |
| `.canalparches no` | Deja de avisar |

El bot mira la web de Riot cada 15 minutos; se cambia con `PATCH_CHECK_MINUTES` en `.env`.

Las actualizaciones intermedias, como la 19.2b, salen de la sección "Mid-Patch Updates" que Riot añade a la página del parche. Riot suele publicarlas antes en inglés: si aún no están en español, se anuncian en inglés.

En el canal elegido, el bot necesita estos permisos: Ver canal, Enviar mensajes, Insertar enlaces, Leer el historial de mensajes, Crear hilos públicos y Enviar mensajes en hilos.

## Composiciones

Salen de la [lista de TFTactics](https://tftactics.gg/tierlist/team-comps). El bot la lee como mucho una vez al día, cuando alguien usa `.compo`, y la guarda. Si la lectura falla, usa la última guardada y reintenta pasada una hora. No incluye las que dependen de un aumento concreto. Al filtrar por rasgo solo salen las que lo tienen activo.

Los estilos son los de TFTactics. `reroll6` es su "Slow Roll (6)", y `reroll` sin número vale para cualquier nivel.

El código lo genera el bot en `src/tft/planner.ts` con el número de cada campeón. Esos números cambian con cada set: al salir uno nuevo hay que actualizar `SET` y `UNITS`. Mientras tanto, `.compo` funciona sin código.

## Datos

La configuración de cada servidor se guarda en una base de datos SQLite: en `data/teafortwo.db` en local y en el volumen `data` con Docker. Son independientes, así que hay que configurar el canal en cada una.

## Desarrollo

Antes de cada commit: `npm test` y `npm run typecheck`.

Los textos están en `src/i18n/es.json`. Para añadir un idioma, crea otro JSON con las mismas claves y regístralo en `src/i18n/index.ts`.

TeaForTwo no está respaldado por Riot Games.
