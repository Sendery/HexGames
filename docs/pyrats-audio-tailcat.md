# PyRats: transporte de audio por Tailcat

El transporte es opcional; HexGames y PyRats también funcionan en la red local. Para una mesa real, usa una red de confianza, HTTPS o un túnel cifrado. Nunca expongas directamente el trabajador de audio ni su token. Lee también [el conector de audio](pyrats-audio-connector.md).

## Binarios de referencia y alcance

Pi-Terax reutiliza [Tailcat v0.8.0](https://github.com/tailscale/tailcat/tree/v0.8.0) como sidecar. Se verificaron los binarios del build de Pi-Terax en Windows x64 y Linux x64; usa el binario de tu plataforma, procedente de una compilación verificada, y conserva la licencia BSD-3-Clause al redistribuir. La prueba `scripts/pyrats-audio-tailcat-live.py` usa identidades desechables y no abre una partida real. No copia ni requiere las claves de Terax.

El host solo deja pasar el emparejamiento existente de máster y la API de audio. No expone workspace, MCP, herramientas de máster ajenas al audio, puertos arbitrarios ni funciones de SSH o archivos. El cliente abre únicamente un puerto de loopback. HexGames sigue comprobando la autorización de máster incluso dentro del túnel. Un identificador Tailcat de host se comparte solo con el cliente autorizado; no debe guardarse en el repositorio ni en Drive.

## Arranque manual (Node 22+)

1. Crea una identidad Tailcat distinta para este host y para cada cliente. `tailcat genkey --key=<archivo privado del host>` y `tailcat genkey --client --key=<archivo privado del cliente>`. Usa rutas absolutas y permisos de archivos privados. Lleva al host solo la **clave pública** `nodekey:…` del cliente.
2. En la máquina que ejecuta HexGames, ejecuta `node scripts/pyrats-audio-tailcat.mjs host "<binario Tailcat>" 3000 "<clave privada host>" "nodekey:..."`. No admite una lista de acceso vacía. Muestra una dirección Tailcat para el cliente; el punto de entrada local queda en loopback.
3. En el equipo cliente, ejecuta `node scripts/pyrats-audio-tailcat.mjs forward "<binario Tailcat>" "<dirección Tailcat>" "<clave privada cliente>" 8300`. La URL local a emparejar es `http://127.0.0.1:8300`. El resto del juego puede usar su URL normal.
4. Si se rota una clave o se retira un cliente, reinicia el host con la lista de acceso actualizada. Al detener el proceso se cierra el túnel. El servidor de transcripción se lanza por separado y debe quedar solo en loopback.

Pruebas: `node --test scripts/pyrats-audio-tailcat.test.mjs`, y opcionalmente `python scripts/pyrats-audio-tailcat-live.py "<binario Tailcat>"`. La opción manual de escritorio no presupone que una APK gestione Tailcat de forma nativa.
