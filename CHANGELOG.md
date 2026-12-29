# Cambios

Historial de versiones de Tea For Two, con la más reciente arriba.

## TO-DO

### Para la 0.3.0

- [ ] Composiciones: las tres mejores del momento, con `/top-compo`.
- [ ] Elegir de dónde salen tus composiciones, TFTactics o MetaTFT, con `/fuente`.

### Para la 0.5.0

- [ ] Página web para gestionar el bot.

## [Sin publicar]

### ⬡ Composiciones

- El bot ya sabe leer las composiciones de MetaTFT, con su puesto medio en partidas reales. Todavía no las usa ningún comando.

## [0.2.0] - 2026-12-28

Comandos de barra, más formas de sacar composiciones y una radio más completa. ✨

### ⬡ Comandos

- Los comandos pasan a ser de barra: `/play` en vez de `.play`. Los de punto y sus alias, como `.skip` o `.p`, dejan de funcionar.
- `/compo` y `/compo-double` tienen los filtros como opciones: `tier`, `estilo`, `buscar` y `objeto`.
- Los canales se ponen con `/canalparches elegir` y `/canalmusica elegir`, y se quitan con `quitar`.
- `/canalcomandos` elige el único canal donde funcionan los comandos. La música puede seguir teniendo el suyo.
- Los errores y avisos, como el de ir al canal de música, solo los ve quien usa el comando.
- El bot ya no necesita leer los mensajes del servidor.

### ⬡ Composiciones

- `/compo` y `/compo-double` tienen la opción `evitar`, para descartar campeones y rasgos. Con ella, `/compo` enseña hasta tres composiciones para elegir.
- Botón "Otra" en `/compo` y `/compo-double`: da más con los mismos filtros, sin repetir las ya enseñadas mientras queden otras.
- `/compo-double` junta una Slow Roll con otra que no lo sea, en vez de dos del mismo estilo.
- Animación de dados antes de cada composición. 🎲

### ⬡ Música

- `/quita` quita de la cola la canción con ese número en `/cola`.
- `/radio` es más variada: entre dos canciones del mismo artista pone al menos dos de otros.
- `/radio-artista` pone solo canciones de un artista, y `/radio-añadir` suma otros a esa radio para que vayan alternando.
- `/repite` y el botón Repetir de la tarjeta repiten la canción que suena o toda la cola.

### ⬡ Mantenimiento

- El bot avisa por privado a quien lo administra si falla YouTube, Lavalink, TFTactics o la web de parches, y también cuando se arregla.
- Los textos enormes ya no pueden frenar el bot, y la radio de artista hace menos búsquedas en YouTube.

## [0.1.0] - 2026-12-27

Primera versión de TeaForTwo, un bot de Discord para TFT y música. ✨

### ⬡ Parches

- Aviso automático de cada parche en el canal que elijas, con `.canalparches #canal`.
- Las actualizaciones intermedias se publican en un hilo dentro de su parche.
- `.parche` muestra el último parche.

### ⬡ Composiciones

- `.compo` da una composición aleatoria de tier S o A, con código para el creador de equipos y objetos recomendados.
- `.compo-double` da dos composiciones del mismo estilo para Double Up, sin campeones en común siempre que sea posible.
- Filtros por tier, estilo, campeón, rasgo y objeto, por ejemplo `.compo S fast8 item:guantelete`.
- Objetos y rasgos en español.

### ⬡ Música

- `.play` con nombre o enlace de YouTube, listas incluidas.
- `.radio canción` sigue con canciones parecidas.
- `.cola`, `.mezcla`, `.salta`, `.pausa`, `.sigue`, `.volumen` y `.stop`.
- Tarjeta con botones para controlar la música.
- Canal exclusivo para la música con `.canalmusica #canal`.

### ⬡ Seguridad y límites

- Espera de 2 segundos entre comandos y cola de hasta 500 canciones.
- Contenedores con permisos reducidos.

### Limitaciones conocidas

- La música de YouTube usa un plugin no oficial y puede fallar si YouTube cambia algo.
- El código de equipo es para el Set 19 y habrá que actualizarlo con el siguiente.

Composiciones de TFTactics. Proyecto de fans, sin relación con Riot Games.
