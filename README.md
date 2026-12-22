# Carta, estadísticas e historial

Ejecuta `node local-server.js` y abre **Mi carta.url** en la carpeta `chat-data` de este equipo. El enlace de autor permite revisar la carta sin registrar visitas ni aperturas. Pulsa **Ver estadísticas e historial** para abrir el panel. Se actualiza cada diez segundos mientras esté abierto y la pestaña esté visible.

**Invitacion local.url** es un acceso diferente. Al pulsar **Leer mi carta** y mostrarse el contenido, se envía un registro al servidor sin pedir una segunda confirmación. Solo el autor puede consultar el historial. Abrir la portada no cuenta. El registro no prueba quién abrió la carta ni si la leyó. Si la conexión falla, una apertura podría no llegar a guardarse.

Los accesos locales solo funcionan en este equipo. Cada acceso contiene una clave privada. Al entrar, el navegador la retira de la barra de direcciones. Para volver a entrar después de recargar, abre el acceso original. Nunca compartas el acceso de autor ni publiques la carpeta `chat-data`. El servidor local no publica estos archivos y la carpeta está excluida de Git y Vercel.

La portada local se carga desde `chat-data/carta.json`. El servidor genera las claves en `chat-data/acessos-carta.json` y guarda las aperturas en `chat-data/aperturas-carta.json`. Cada apertura tiene una fecha y una clave aleatoria propia que evita duplicarla si se repite el envío. El historial no incluye IP, modelo del teléfono ni datos de identidad.

## Versión en línea

En producción, `https://urpy.com.br/` muestra la portada sin contraseña. El manuscrito se carga cuando alguien pulsa **Leer mi carta**. Solo se registra la apertura cuando se muestra la carta al visitante. Entrar en la página, recargarla o volver a la pestaña no cuenta como apertura. Estas fechas no identifican personas ni demuestran que hayan leído el mensaje.

Para consultar el historial usa `https://urpy.com.br/acessos` con la clave de autor o abre **Acessos web.url** dentro de la carpeta privada `chat-data`. También puedes pegar el enlace de autor en el campo de la clave. Nunca compartas ese enlace. La vista de autor permite revisar la carta sin registrar aperturas.

La versión de Vercel publica una selección de archivos de interfaz con `node build-carta.mjs`. Las funciones de `api/carta` usan Vercel Blob privado para la imagen y una entrada por apertura. La variable de producción `CARTA_CONFIG` contiene la portada y las huellas SHA-256 de la imagen y de los dos accesos. Las claves originales se guardan localmente en `chat-data/accesos-web.json`. La publicación de la carta es independiente del mantenimiento del chat. El historial local y el de producción son independientes.

## Panel de actividad

**Por día** muestra las visitas y las aperturas por fecha de São Paulo. Cada carga visible de la portada por un visitante suma una visita, incluida una recarga. Volver a la misma pestaña no suma otra. Los días anteriores a la primera visita contabilizada aparecen con un guion en esa columna. **Historial** conserva las fechas y horas de las aperturas, de la más reciente a la más antigua.

**Audiencia** muestra porcentajes estimados de dispositivos, sistemas, navegadores e idiomas. Solo se participa al elegir **Estadísticas opcionales** y pulsar **Compartir estos datos**. Leer la carta no requiere participar. Los porcentajes se actualizan por grupos de diez participaciones. Las categorías con menos de tres respuestas por grupo se suman a «Otros». Los totales representan participaciones y pueden incluir varias de una misma persona.

La ruta `/api/carta/estadisticas` incrementa contadores en un documento privado de Vercel Blob o en `chat-data/estadisticas-carta.json` en local. La aplicación guarda las visitas por día y suma cada categoría opcional por separado, sin vincularla a una apertura, fecha, IP, modelo o identificador de visitante. La consulta requiere la clave de autor y solo devuelve los lotes completos de audiencia.

## Carta escrita a mano

Guarda la imagen en `chat-data/carta.png` o `chat-data/carta.jpg`. Si están las dos, se muestra el PNG. Pulsa **Leer mi carta** y usa **Ampliar** para ver los detalles. Para volver al texto, cambia el nombre de la foto. Evita guardar la foto en `assets`, ya que esa carpeta es pública.

La canción **Gracias Amor**, de Matecaña Orquesta, está en `assets/audio/matecana-gracias-amor.mp3`. La página intenta reproducirla al abrir el enlace personal. Si el navegador bloquea el sonido, toca **Leer mi carta** o el botón de reproducción.

## Chat e historial

La página de la carta no incluye enlaces al chat. La portada anterior sigue en `/fenix.html`.

Ejecuta `node local-server.js` y abre `http://localhost:5500/chat.html`. Para responder, abre `http://localhost:5500/responder.html`. Las dos páginas comparten la misma conversación. El navegador guarda por separado la identificación de quien responde.

El servidor local guarda el historial en `chat-data/` incluso después de reiniciarse. Esta carpeta queda fuera de Git. Guarda una copia de seguridad. Cualquier persona con el enlace puede acceder al chat. No hay autenticación de identidad ni cifrado de extremo a extremo.

Para acceder desde otro dispositivo en la misma red, ejecuta en PowerShell

```powershell
$env:HOST = '0.0.0.0'
node local-server.js
```

Abre `http://IP-DEL-EQUIPO:5500/chat.html` en el otro dispositivo. El equipo debe estar encendido y el puerto debe ser accesible desde la red. La dirección `localhost` solo funciona en el propio equipo.

## Mantenimiento

En `/responder.html`, pulsa **Activar mantenimiento** para mostrar el aviso en la portada y en el chat de los visitantes. Pulsa **Finalizar mantenimiento** para volver a abrirlos. Las páginas comprueban el estado cada dos segundos. El envío se pausa y se conservan el historial y los borradores. La página de respuesta sigue accesible y cualquier persona con su enlace puede cambiar el estado.

El estado se guarda en `chat-data/maintenance.json` en el servidor local y en la tabla `site_maintenance` en Sites. Para usarlo en el dominio publicado también hay que publicar la API y la migración de la base de datos.

## Alojamiento

El chat por Internet requiere HTTPS, una API y almacenamiento persistente. Un alojamiento exclusivamente estático no ejecuta la API.

En Vercel, las funciones `api/conversation.mjs`, `api/messages.mjs` y `api/maintenance.mjs` conectan la página con el servidor de Sites en `https://urpy-conversa.sprysheep1.chatgpt.site`. El historial permanece allí. El navegador usa el mismo dominio para las páginas y los mensajes, sin cambios de DNS.
