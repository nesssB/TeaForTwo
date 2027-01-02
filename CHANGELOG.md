# Cambios

Historial de versiones de Tea For Two, con la más reciente arriba.

## TO-DO

### Para la 0.4.0

- [ ] `/letra`: la letra de la canción que suena.
- [ ] Las canciones y artistas más escuchados del mes en el servidor.

### Para la 0.5.0

- [ ] Página web para gestionar el bot.

### Más adelante

- [ ] `/quiz`: preguntas de TFT con botones y clasificación del servidor.
- [ ] Vincular la cuenta de Riot, verificada con el icono, para comprobar los retos automáticamente.

## [Sin publicar]

### ⬡ Composiciones

- `/reto` tiene un botón para quedarse con el reto de otra persona, y el de cumplirlo dice de quién es.
- `/reto-top` muestra quién ha cumplido más retos en el servidor.
- El hilo del parche avisa cuando una composición entra o sale de S o A en TFTactics, o cambia entre las dos.
- Los dados ya no sacan siempre doble seis: cada tirada da un resultado al azar. 🎲

### ⬡ Música

- La tarjeta de la canción tiene un botón para volver a la anterior. ⏮️
- `/efecto` pone la música en nightcore, con más graves o a cámara lenta.

## [0.3.0] - 2026-12-29

Composiciones también de MetaTFT, retos, fichas de campeones y objetos, y listas de canciones del servidor. ✨

### ⬡ Composiciones

- `/top-compo` da las tres composiciones con mejor puesto medio en clasificatoria, según MetaTFT.
- `/fuente` elige si tus composiciones salen de TFTactics o de MetaTFT. Cada persona tiene la suya.
- `/reparto` da una composición distinta a cada persona de tu canal de voz, repitiendo los menos campeones posibles.
- `/reto` da una composición con una condición que se ve al acabar la partida, y un botón para marcar que la has cumplido. Lleva la cuenta de cada persona. 🏆

### ⬡ Fichas

- `/campeon` enseña el coste, los rasgos y la habilidad de un campeón.
- `/objeto` enseña qué hace un objeto y su receta o, si es un componente, lo que se fabrica con él.

### ⬡ Música

- `/siguiente` cuela una canción para que suene justo después de la que está puesta.
- `/lista` guarda la cola con un nombre para ponerla otro día. Las listas son del servidor: cualquiera puede ponerlas. Con `/lista añadir` se suma la canción que suena.
- `/adelanta` va a un momento de la canción que suena, como `1:30`.

### ⬡ Mantenimiento

- El aviso por privado también llega si falla MetaTFT.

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
