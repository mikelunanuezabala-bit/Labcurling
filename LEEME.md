# Lab Curling

App de análisis de curling por vídeo, hermana de Stats Curling. Tres secciones:

- **Biomecánica** (entrenamiento): la técnica de la salida (hack, deslizamiento y liberación). Deportistas, modelos, visor fotograma a fotograma, dibujos y ángulos, comparación, comentarios de voz y análisis con IA del cuerpo.
- **Piedra y barrido** (entrenamiento): la cámara siempre en el hack contrario. Distancia a la línea central en todo momento (la parábola), hog a hog, fuerza (velocidad), dónde se para, vueltas con una tira amarilla y, si hay barredores, el barrido.
- **Partido** (enlazado con Stats Curling): el tiro completo. Fuerza (hog a hog, back line a hog), frecuencia de barrido, escobas y barredores, y cada tiro vinculado a su tiro de Stats Curling.

Funciona en el navegador del móvil o del ordenador, sin cuentas y sin pagar nada. Todo se guarda en el propio dispositivo y ningún vídeo sale de él.

© 2026 Mikel Unanue. Todos los derechos reservados. Prohibido compartir esta aplicación, su enlace o sus documentos sin el consentimiento del autor.

## Acceso con cuenta

Igual que en Stats Curling: la primera vez se entra con Google o con correo y contraseña, o se pide acceso (nombre, club o federación y función, con el aviso de privacidad). La cuenta queda **pendiente** hasta que el administrador la aprueba.

- **Es la misma cuenta y la misma aprobación que en Stats Curling** (mismo proyecto de Firebase). Quien tiene aprobada cualquier zona de Stats Curling (Estadísticas, Plan Nacional o las dos) entra aquí directamente; no hay que aprobar Lab Curling por separado, y si ya ha entrado en una de las dos apps en ese móvil, en la otra no tiene que volver a escribir nada.
- Las solicitudes se aprueban, rechazan o desactivan en **Stats Curling → Usuarios (administrador)**. En Lab Curling, en **Ajustes → Cuenta**, el administrador tiene un botón que lleva allí.
- Solo viaja la cuenta: los vídeos, análisis y datos se quedan en el dispositivo.
- Después de la primera entrada aprobada, la app abre también sin internet.
- **Cerrar sesión** está en **Ajustes → Cuenta**.
- No hay que tocar nada en Firebase: la dirección de GitHub ya está autorizada porque es la misma que la de Stats Curling.

## Publicarla (una vez)

Todos los archivos van **sueltos en una sola carpeta**, sin subcarpetas: así se pueden subir también desde la tableta o el móvil.

1. En GitHub, **en la misma cuenta que Stats Curling** (así las dos apps comparten datos en el móvil), crea un repositorio, por ejemplo `Labcurling`, público (GitHub Pages gratis lo exige; el código se ve, tus vídeos no).
2. Descomprime el zip. En el repositorio: **Add file → Upload files**, selecciona **todos los archivos** de la carpeta (son 45) y pulsa **Commit changes**. Ningún archivo pasa de 25 MB.
3. **Settings → Pages → Branch: main / (root) → Save**. En 1–2 minutos estará en `https://TU-USUARIO.github.io/Labcurling/`.

Si ya tenías publicada la versión anterior en esa misma cuenta, tus deportistas, vídeos y análisis siguen ahí: los datos pertenecen a la cuenta, no al nombre del repositorio. Ábrela en el mismo navegador.

## Abrirla

- **Ordenador:** abre esa dirección en Chrome, Edge o Safari. (Con doble clic en `index.html` no funciona: necesita estar publicada.)
- **iPhone:** abre la dirección en **Safari** → botón Compartir → **Añadir a pantalla de inicio** → ábrela siempre desde el icono. Así funciona sin conexión y Safari no borra tus vídeos.
- **Android:** abre la dirección en **Chrome** → menú ⋮ → **Instalar app** (o Añadir a pantalla de inicio).

## Actualizarla

Sube los archivos nuevos encima de los viejos (Add file → Upload files, seleccionando todos) y pulsa Commit changes. La app descarga la versión nueva sola y avisa con «Actualizar». **Tus datos no se tocan.**

## Dónde colocar el móvil

| Sección | Cámara | Qué mide |
|---|---|---|
| Biomecánica | De lado, a la altura de la cadera | Ángulos de rodillas, tronco y brazo |
| Biomecánica | De frente o desde detrás del hack | Alineación de hombros, cadera, mano y cabeza |
| Piedra y barrido | **En el hack contrario, sobre la línea central**, mirando hacia quien lanza; mejor a 1,5–2 m de altura y protegida de las piedras. 4K, lente normal (1x), en horizontal y sin tocar el zoom | Distancia a la línea central, hog a hog, fuerza, dónde se para, vueltas y barrido |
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

En la ficha de un tiro, **Vincular con Stats Curling** muestra los tiros del partido abierto en Stats Curling; eliges el que corresponde y Lab Curling copia sus datos (end, piedra, equipo, jugador, tipo, rotación, puntuación). Desde ese momento Stats Curling ve la fuerza y el barrido de ese tiro: aparecen en su lista de tiros (🔬 Lab Curling: hog a hog, fuerza, barrido y distancia al botón) y en columnas nuevas al final de su Excel (de la V a la AB, solo si hay datos de Lab). Para que funcione, las dos apps tienen que estar en la misma cuenta de GitHub y abrirse en el mismo navegador del móvil.

Las dos apps forman un conjunto: en Stats Curling, la tarjeta **Lab Curling** del inicio abre esta app; en Lab Curling, el botón de gráfica de barras de arriba (y **Ajustes → Cuenta**) abre Stats Curling. Mismos colores, mismo estilo de icono y la misma cuenta.

## Piedra y barrido

La cámara va **siempre en el mismo sitio**: en el hack contrario, sobre la línea central, mirando hacia quien lanza. Como las medidas de la pista son oficiales, la app convierte cada punto del vídeo en metros de pista.

En Inicio, sección **Piedra y barrido** → **Nueva sesión**: nombre, lugar, calle, fecha, **color de la tira** y de dónde salen los vídeos: **elegir vídeos ya grabados** (uno o varios, todos sin mover la cámara) o **grabar en directo**.

**Color de la tira:** amarillo, verde, azul, rosa o naranja. Elige uno **distinto del color del asa** (si las asas son amarillas, usa cinta verde o rosa). Además, la app mira solo la cara del granito que da a la cámara y descuenta lo que no cambia con las vueltas, así que un asa del mismo color molesta poco. Se cambia en ⋮ → Datos de la sesión.

**Grabar en directo:** la app abre la cámara trasera a pantalla completa (4K a 30 fps por defecto; se puede elegir 1080p o 60 fps y, si el móvil lo permite, el zoom de la cámara). Si la sesión ya está calibrada, dibuja encima las casas y las hog de la calibración: mueve el móvil hasta que coincidan con las de la pista y la cámara queda exactamente igual que el primer día. Sin calibrar, enseña la línea central como guía. Pulsa el botón rojo antes de que suelten la piedra y otra vez cuando se pare: cada grabación entra en la sesión como un vídeo más. **Terminar** vuelve a la sesión. Mientras graba, la pantalla no se apaga; si sales de la app, para y guarda lo grabado. También está en el panel (**Grabar en directo**) y en ⋮.

**Aviso de formato:** si un vídeo está grabado en vertical o tiene bandas negras a los lados, la app lo avisa: se aprovecha menos imagen y la parte lejana de la pista se mide peor. Graba siempre en horizontal y a pantalla completa.

La sesión tiene **una sola calibración** para todos sus vídeos. Con **Vídeo de la sesión** cambias de vídeo; con **Añadir vídeos** sumas más lanzamientos a la misma sesión y calibración. Desde ⋮ puedes **Quitar** un vídeo. Si mueves la cámara, crea otra sesión (o calibra de nuevo).

1. **Calibrar pista** (una vez por sesión, en cualquiera de sus vídeos): tocas 6 puntos que se ven siempre desde el hack: los bordes izquierdo y derecho de la casa cercana sobre su línea de tee, el cruce de la línea central con las dos hog, y los bordes izquierdo y derecho de la casa lejana sobre su línea de tee. Mantén el dedo: sale una **lupa** con una cruz para ajustar el punto; al soltar, queda puesto. **Deshacer punto** quita el último. La app dibuja encima las casas (azul) y las hog (rojo): si coinciden con las de la pista, está bien.
2. **Nuevo lanzamiento:** ve al momento en que se suelta la piedra, pulsa **Nuevo lanzamiento** y elige:
   - **Sin barredores:** cuenta las vueltas con la **tira de color** ancha pegada en la banda de golpeo (el lateral de la piedra, no la running band de abajo).
   - **Con barredores:** las escobas tapan la tira, así que mide el barrido.
   Después mantén el dedo sobre el centro del granito (no el asa), ajusta con la lupa y suelta. El tamaño de la piedra lo pone la app. La sigue sola hasta que se para (2 segundos quieta), sale de la imagen o pasa la back line. Si el vídeo se acaba con la piedra quieta, también se da por parada ahí. **Terminar aquí** corta cuando quieras y guarda lo hecho.
3. **Zoom con dos dedos:** en cualquier vídeo de la app (también al calibrar o dibujar) pellizca para ampliar y mueve los dos dedos para desplazarte. Los botones **+** y **−** de la esquina hacen lo mismo, y el número (por ejemplo **2,5×**) o un doble toque vuelven a ver el vídeo entero. En el ordenador, rueda del ratón con Ctrl o el pellizco del panel táctil. Es muy útil para tocar los puntos de la calibración con precisión.
   **Zoom que sigue a la piedra:** con un lanzamiento elegido, el vídeo se amplía sobre la piedra cuando está lejos y va abriendo el plano al acercarse. Es un zoom sobre la grabación en 4K, así que las medidas no cambian. El vídeo que descargas sale igual.
4. **Ficha** (izquierda y derecha siempre como se ven en la cámara):
   - Al soltarla: distancia a la línea central y metros antes de la hog.
   - Hog a hog y fuerza media; fuerza y distancia a la central en cada hog.
   - Dónde se para (distancia al botón, dentro o fuera de la casa, lado), tiempo de la hog a la parada y **curva**, con el giro que corresponde a esa curva (se propone en Datos; cámbialo si no es el bueno).
   - Sin barredores: **vueltas de hog a hog**, **vueltas de la hog hasta que se para** y **velocidad de giro** (vueltas por segundo). Si la tira no se ve en algún tramo, la cifra es una estimación con el ritmo medido y lo indica.
   - Con barredores: para cada barredor, frecuencia media y máxima, número de barridos, segundos barriendo y en qué tramo de la pista; barridos en total; dónde va cada escoba respecto a la piedra (orientativo). **Barredores (IA)** mide la inclinación del tronco y el ángulo del palo.
   - Gráficas: la pista entera vista desde arriba con la misma orientación que la cámara (su casa abajo, quien lanza arriba) y la parábola ampliada al lado, la fuerza en el tiempo y la tira o el barrido, con las hog marcadas.
5. **Datos:** deportista que lanza (de los de Biomecánica), tipo de tiro, rotación y notas.
6. **Exportar:** **Vídeo** del lanzamiento (con zoom, trayectoria, líneas y datos en directo) y **Exportar tabla** (CSV para Excel).
7. **Corregir piedra:** si se pierde, ve a ese fotograma, pulsa **Corregir piedra**, tócala y la app sigue desde ahí.

Comprobado con vídeos de prueba de cámara en perspectiva real (1080p) y la verdad conocida:
- Distancia a la línea central: error de 1–3 cm.
- Hog a hog: error de menos de 0,1 s.
- Fuerza en las hog: error del 2 al 5 %.
- Punto donde se para: error de unos 2 cm.
- Vueltas hog a hog y hog a parada: error de menos de 0,05 (también con el asa del mismo color que la tira).
- Con barredores tapando la piedra: frecuencia de cada barredor exacta, hog a hog bien y barridos algo por debajo de los reales (cuando la piedra está muy lejos, las escobas casi no se distinguen).

Falta comprobarlo con vídeos reales. Con la piedra lejos la tira se ve con pocos píxeles: cuanto más ancha, mejor. Una tira en la piedra vale para entrenar; en competición no estará permitida.

Las sesiones de Piedra hechas con la versión anterior siguen abriéndose como antes (aparecen como «formato anterior»).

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

Iconos Lucide (ISC, `LICENSE-lucide.txt`), mp4-muxer (MIT, `LICENSE-mp4-muxer.txt`), MediaPipe Pose de Google (Apache 2.0, `LICENCIA-mediapipe.txt`; desactivado su envío de estadísticas).
