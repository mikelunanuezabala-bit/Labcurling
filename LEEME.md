# Lab Curling

App de análisis de curling por vídeo, hermana de Stats Curling. Tres secciones:

- **Biomecánica** (entrenamiento): la técnica de la salida (hack, deslizamiento y liberación). Deportistas, modelos, visor fotograma a fotograma, dibujos y ángulos, comparación, comentarios de voz y análisis con IA del cuerpo.
- **Piedra** (entrenamiento): el viaje de la piedra con cámara fija. Trayectoria vista desde arriba, fuerza (velocidad), back line a hog, hog a hog, dónde se para y vueltas con una tira de color.
- **Partido** (enlazado con Stats Curling): el tiro completo. Fuerza (hog a hog, back line a hog), frecuencia de barrido, escobas y barredores, y cada tiro vinculado a su tiro de Stats Curling.

Funciona en el navegador del móvil o del ordenador, sin cuentas y sin pagar nada. Todo se guarda en el propio dispositivo y ningún vídeo sale de él.

© 2026 Mikel Unanue. Todos los derechos reservados. Prohibido compartir esta aplicación, su enlace o sus documentos sin el consentimiento del autor.

## Publicarla (una vez)

1. En GitHub, **en la misma cuenta que Stats Curling** (así las dos apps comparten datos en el móvil), crea un repositorio nuevo, por ejemplo `LAB-CURLING`, público (GitHub Pages gratis lo exige; el código se ve, tus vídeos no).
2. **Add file → Upload files** y arrastra **todo lo que hay dentro** de esta carpeta: `index.html`, `sw.js`, `manifest.webmanifest`, `LEEME.md` y las carpetas `css`, `js`, `img` y `vendor` (con `vendor/mediapipe` y su subcarpeta `wasm`). `index.html` tiene que quedar en la raíz. Pulsa **Commit changes**. Ningún archivo pasa de 25 MB.
3. **Settings → Pages → Branch: main / (root) → Save**. En 1–2 minutos estará en `https://TU-USUARIO.github.io/LAB-CURLING/`.

Si ya tenías publicada la versión anterior en esa misma cuenta, tus deportistas, vídeos y análisis siguen ahí: los datos pertenecen a la cuenta, no al nombre del repositorio. Ábrela en el mismo navegador.

## Abrirla

- **Ordenador:** abre esa dirección en Chrome, Edge o Safari. (Con doble clic en `index.html` no funciona: necesita estar publicada.)
- **iPhone:** abre la dirección en **Safari** → botón Compartir → **Añadir a pantalla de inicio** → ábrela siempre desde el icono. Así funciona sin conexión y Safari no borra tus vídeos.
- **Android:** abre la dirección en **Chrome** → menú ⋮ → **Instalar app** (o Añadir a pantalla de inicio).

## Actualizarla

Sube los archivos nuevos encima de los viejos (Add file → Upload files, arrastrando todo) y pulsa Commit changes. La app descarga la versión nueva sola y avisa con «Actualizar». **Tus datos no se tocan.**

## Dónde colocar el móvil

| Sección | Cámara | Qué mide |
|---|---|---|
| Biomecánica | De lado, a la altura de la cadera | Ángulos de rodillas, tronco y brazo |
| Biomecánica | De frente o desde detrás del hack | Alineación de hombros, cadera, mano y cabeza |
| Piedra | Fija y en alto, **detrás de la casa del lanzador** (que se vean la back line y la hog) | Back line a hog, fuerza en el hog, trayectoria, vueltas |
| Piedra | Fija y en alto, **detrás de la casa de destino** | Fuerza al llegar, trayectoria, dónde se para |
| Partido | Fija en un soporte (mejor) o retransmisión | Hog a hog, back line a hog (si está calibrada en la casa del lanzador), barrido, escobas |

## Biomecánica: análisis con IA

En cada vídeo, debajo de los controles, está **Análisis con IA**:

1. Elige **Lateral** (grabado de lado, a la altura de la cadera) o **Frontal** (desde detrás del hack o de frente) y pulsa **Analizar con IA**. Un vídeo de 10 s tarda entre medio minuto y un par de minutos según el móvil.
2. La app dibuja el **esqueleto** sobre el vídeo y calcula sola, fotograma a fotograma:
   - **Lateral:** rodilla delantera, rodilla trasera, inclinación del tronco, codo del brazo de la piedra y altura de cadera.
   - **Frontal:** inclinación de hombros y de cadera, mano de la piedra respecto a la cadera y cabeza respecto a la cadera.
3. Toca una medida para ver su **gráfica en el tiempo**; toca la gráfica para ir a ese momento del vídeo.
4. **Puntos grises o valores con «?»** = la IA no está segura. Arréglalos con **Corregir puntos** (arrastras el punto a su sitio; se guarda solo para ese fotograma).
5. **Ángulo guiado:** para el hack y cualquier momento en que la IA falle. Eliges rodilla, cadera, codo o tronco y tocas los puntos en el orden que te pide; el ángulo queda guardado como un dibujo más.
6. **Seguir la piedra:** toca el centro de la piedra y, sin soltar, arrastra hasta su borde. La app la sigue sola por todo el vídeo y dibuja su trayectoria. Si se pierde, **Corregir piedra**: la arrastras a su sitio y la app vuelve a seguirla desde ese fotograma.
   - **Lateral:** velocidad de la piedra (m/s, medida con el propio diámetro de la piedra, unos 29 cm) y, con el esqueleto, distancia mano–piedra.
   - **Frontal:** desvío de la trayectoria respecto a la recta y, con el esqueleto, piedra respecto a la cadera. Si la cámara se mueve, el desvío incluye ese movimiento: mejor con el móvil quieto.
7. **Marcas H y L automáticas:** H cuando la piedra empieza a avanzar; L cuando la mano se separa de la piedra y ya no vuelve (necesita esqueleto y piedra). Revisa siempre las marcas: se pueden mover a mano desde el menú ⋮.
8. Al exportar con el esqueleto o la trayectoria visibles, el vídeo sale con ellos dibujados.

Todo se calcula **dentro del móvil**: el vídeo no se sube a ningún sitio. La primera vez descarga el motor de IA del cuerpo (unos 24 MB, mejor con wifi) y después funciona sin conexión. El seguimiento de la piedra no descarga nada. Todo entra en las copias de seguridad.

Al subir la versión 1.4 a GitHub, sube también la carpeta nueva `vendor/mediapipe` (con su subcarpeta `wasm`). Ningún archivo pasa de 25 MB, así que se puede subir desde la web.

## Partido

En Inicio, sección **Partido** → **Nuevo partido**: nombre, lugar, calle, fecha y si está grabado con **cámara fija** (móvil quieto en un soporte). Después eliges el vídeo.

1. **Cámara fija: calibrar la calle** (una vez por partido). Tocas en orden: borde izquierdo de la casa sobre la línea de tee, borde derecho, borde delantero de la casa sobre la línea central y el cruce de la línea central con la hog. La app dibuja encima la casa y la hog en azul y rojo: si coinciden, está bien calibrada.
2. **Nuevo tiro:** ve al momento en que se suelta la piedra, pulsa **Nuevo tiro**, toca el centro de la piedra y arrastra hasta su borde. La app la sigue sola hasta que se para (cámara fija), se pierde, sale de la imagen o cambia el plano. Con **Terminar aquí** cortas el análisis cuando quieras y se guarda lo hecho.
3. **Ficha del tiro:**
   - **Hog a hog** cuando se ven las dos líneas de hog (rojas o negras), con la velocidad media.
   - **Barrido** de cada barredor: ciclos por segundo (1 ciclo = ida y vuelta de la escoba), cuánto tiempo y el máximo, con su gráfica.
   - Con cámara fija calibrada: **velocidad en el hog**, velocidad en el tiempo, **dónde se para** (distancia al botón, dentro o fuera de la casa) y la **trayectoria vista desde arriba**.
   - **Datos del tiro** con desplegables, como en Stats Curling: end, piedra (1–8, con su posición), piedras rojas o amarillas, tipo de tiro, rotación y puntuación 0–4 (5 = tiro excepcional, cuenta como 4).
4. **Corregir piedra:** si la piedra se pierde o se va a otra cosa, colócala en ese fotograma y la app repite el seguimiento desde ahí sin tocar lo anterior.
5. **Retransmisiones:** **Buscar cambios de plano** marca en la barra del vídeo cada cambio de cámara, para ir de tiro en tiro.
6. **Exportar:** **Vídeo** del tiro (con la piedra, la trayectoria y los datos dibujados) y **Exportar tabla** (CSV que se abre con Excel, con todos los tiros).
7. **Escobas:** distancia aproximada de cada escoba a la piedra mientras barren. Con **Barredores (IA)** la app busca a los dos barredores y mide la inclinación del tronco y el ángulo del palo (orientativos: son ángulos en la imagen).
8. **Back line a hog:** con cámara fija calibrada en la casa del lanzador.

### Enlace con Stats Curling

En la ficha de un tiro, **Vincular con Stats Curling** muestra los tiros del partido abierto en Stats Curling; eliges el que corresponde y Lab Curling copia sus datos (end, piedra, equipo, jugador, tipo, rotación, puntuación). Desde ese momento Stats Curling ve la fuerza y el barrido de ese tiro: aparecen en su lista de tiros (🔬 Lab Curling) y en columnas nuevas de su Excel. Para que funcione, las dos apps tienen que estar en la misma cuenta de GitHub y abrirse en el mismo navegador del móvil. Hay que subir también la versión nueva de Stats Curling que va aparte.

## Piedra

En Inicio, sección **Piedra** → **Nueva sesión**: nombre, lugar, calle, fecha y, si quieres contar vueltas, el color de la **tira** pegada al granito (verde, naranja o rosa fluorescente; que no haya ese color en la pista ni en el asa).

1. **Calibrar la calle** tocando 4 puntos (como en Partido).
2. **Nuevo lanzamiento:** al empezar a moverse la piedra, tócala y arrastra hasta su borde.
3. **Ficha:** back line a hog, fuerza en el hog, fuerza máxima, fuerza en el tiempo, trayectoria vista desde arriba, dónde se para (cámara en la casa de destino) y **vueltas**: las completas que se ven, las vueltas por segundo y la estimación en todo el tramo y entre las líneas de hog.
4. **Datos:** deportista que lanza (de los de Biomecánica), tipo de tiro y rotación con los desplegables de Stats Curling.

Comprobado con vídeos de prueba con la verdad conocida: back line a hog con menos de 0,25 s de error, fuerza en el hog con menos del 10 % y las vueltas exactas. Una tira de color en la piedra vale para entrenar; en competición no estará permitida.

Precisión comprobada con un vídeo de prueba de cámara fija con la verdad conocida: velocidad en el hog con un error del 5 % y punto donde se para con unos 2 cm de error. Con vídeo real grabado a mano, el hog a hog salió 14,13 s frente a los 14,17 s medidos a mano fotograma a fotograma, y el barrido unos 4 ciclos/s, igual que contando las pasadas a mano. El análisis tarda más que el propio tiro (unas 3 o 4 veces su duración en el ordenador; en el móvil, según el modelo).

Para partidos largos, mejor importar solo el trozo que quieras analizar: el vídeo se guarda dentro de la app y un partido entero en 4K ocupa muchos GB.

## Dónde se guarda todo

Todo lo que haces (deportistas, vídeos, dibujos, marcas, notas, comentarios de voz, análisis con IA, seguimiento de la piedra, sesiones de piedra y partidos) se guarda al momento en el propio móvil, sin botón de guardar y sin internet. Si cierras la app grabando un comentario, al volver a ese vídeo te ofrece recuperarlo.

## Copias de seguridad

Si borras la app o cambias de móvil, solo recuperas lo que esté en una copia.

- **Ajustes → Copia completa (con vídeos):** un .zip con todo. Guárdalo en Archivos → iCloud Drive, Google Drive o el ordenador.
- **Menú ⋮ de un deportista → Copia de seguridad:** solo ese deportista.
- **Ajustes → Restaurar copia:** en el mismo móvil o en otro. No borra nada de lo que ya hay.
- La app avisa en Inicio si llevas 14 días sin hacer copia.

## Licencias de terceros

Iconos Lucide (ISC, `vendor/LICENSE-lucide.txt`), mp4-muxer (MIT, `vendor/LICENSE-mp4-muxer.txt`), MediaPipe Pose de Google (Apache 2.0, `vendor/mediapipe/LICENCIA.txt`; desactivado su envío de estadísticas).
