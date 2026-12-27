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

## Desarrollo

Antes de cada commit: `npm test` y `npm run typecheck`.

Los textos están en `src/i18n/es.json`. Para añadir un idioma, crea otro JSON con las mismas claves y regístralo en `src/i18n/index.ts`.

TeaForTwo no está respaldado por Riot Games.
