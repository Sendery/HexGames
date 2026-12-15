# PyRats: transcripción privada por bloques

Servicio Python 3.10+ para ejecutar en WSL junto a HexGames. Recibe PCM por HTTP local; no es una grabadora ni activa el micrófono. No persiste audio ni texto o credenciales de partida. Las copias temporales que necesita Whisper se crean en `/dev/shm` cuando está disponible (o en el directorio temporal del sistema), y se borran tras cada bloque. No se guarda ningún fragmento en el diario automáticamente.

## Arranque local

Requiere `ffmpeg` con `afftdn` y `whisper-cli` de whisper.cpp, más un modelo GGML multilingüe. En K11 el entorno ya tiene Tiny Q5 para la respuesta rápida y el modelo local español en `~/whisper.cpp/models/ggml-model.bin` para la segunda pasada. Los pesos nunca salen del equipo. No debe apuntarse un cliente directamente al worker desde el móvil: HexGames hace de intermediario de la sesión.

```bash
export PYRATS_AUDIO_TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(27))')"
# Usa el mismo valor, sin ponerlo en el repositorio, en
# PYRATS_AUDIO_WORKER_TOKEN de HexGames.
python3 service.py --port 8069 \
  --quick-model "$HOME/.cache/visionclaw-speech-bench/whispercpp/ggml-tiny-q5_1.bin" \
  --refined-model "$HOME/whisper.cpp/models/ggml-model.bin"
```

Por defecto solo liga `127.0.0.1`; usa una credencial Bearer aleatoria (24+ caracteres URL-safe) y conserva el secreto en memoria. `--cpu` fuerza CPU. `--threads` ajusta hilos por proceso (por defecto 4). `--jobs 2` permite dos inferencias en paralelo, si memoria/GPU lo permiten; por defecto es una. En WSL, no des habilitación externa al puerto. No requiere Pip ni descarga modelos automáticamente.

Para usar un LLM local, apunta a un servidor OpenAI compatible que admita salida JSON con esquema y esté ya arrancado. Con Qwen local probado:

```bash
python3 service.py --port 8069 \
   --llm-url http://127.0.0.1:18889 --llm-model pyrats-local-qa
```

Para Ollama local: `--llm-style ollama --llm-url http://127.0.0.1:11434 --llm-model NOMBRE-LOCAL`. No se aceptan destinos remotos, redirecciones ni credenciales en la URL; incluso con LLM, solo le llega el texto transcrito, no el audio. Si no está configurado, responde con clasificación conservadora por vocabulario. Si el LLM está indisponible, devuelve un esquema inválido o marca un fragmento ambiguo, no se lo convierte en un comando. Los fragmentos se conservan idénticos al texto refinado; el LLM solo aporta etiquetas de segmento. Ninguna regla de clasificación garantiza etiquetado perfecto.

## Contrato de la sesión

* `GET /health`: responde `{"ok":true}` sin autenticar; no expone configuración.
* `POST /api/session` JSON `{"room":"mesa","consented":true}` → 201 y `{"id":"…"}`. El valor `consented` es un booleano explícito de la interfaz, no un sustituto del consentimiento de las personas. No se almacena el nombre de la mesa.
* `POST /api/session/{id}/chunks/{seq}` con `Content-Type: application/octet-stream` y `Content-Length`: PCM exacto **mono, 16 kHz, int16 little-endian**. 8.000 a 384.000 bytes pares (0,25–12 s); recomendación inicial 4–5 s. Índice desde 0, por orden. 202 en alta, 200 al reenviar el mismo fragmento sin duplicarlo, 409 ante secuencia inesperada o contenido diferente, 429 por contrapresión (reintenta el mismo número). No se aceptan cuerpos HTTP chunked.
* `GET /api/session/{id}/chunks/{seq}`: `{status,seq,quick,refined,classification,quickGameText,gameText,unrelatedText,unknownText,segments,error?}`. Fases `queued`, `quick`, `done`, `error`. Las transcripciones son `null` hasta que estén disponibles. `classification` admite `game`, `unrelated`, `unknown`; en mezcla es `game` si hay parte de juego y **se debe consumir gameText, no refined completo**. `quickGameText` solo muestra fragmentos reconocibles como partida por reglas conservadoras; puede estar vacío aun cuando exista `quick`. No reenviar al móvil los campos de texto no filtrados ni fragmentos ajenos.
* `DELETE /api/session/{id}`: cancela trabajos en cola y activa cancelación de procesos locales; borra la sesión, resultados y resúmenes propios de este worker. Idempotente.
* Límite: ocho sesiones, cuatro trozos simultáneos por sesión, doce trabajos totales, ventana de 64 resultados terminados por sesión y caducidad tras 30 minutos de inactividad. Autorización Bearer en todas salvo `health`. No hay registro de audio o texto en logs de la aplicación.

## Verificación

`PYTHONDONTWRITEBYTECODE=1 python3 -m unittest -v test_service` ejecuta pruebas deterministas de autorización, consentimiento, longitud, orden, idempotencia, contrapresión, borrado/cancelación, caducidad, privacidad del fallback y el contrato local de clasificación.

`smoke_local.py` es una comprobación optativa que sintetiza frases ficticias con un Piper local (dependencia **solo** de prueba) y llama al HTTP real en el mismo equipo. Requiere un modelo Piper español a 16 kHz; `--save-fixtures .` guarda WAV ficticios ignorados por Git. En K11, ruido determinista en la muestra mixta de 3,354 s: resultado rápido en 1,642 s en frío, revisión española y clasificación Qwen en 6,685 s; la revisión separó «Bigotes, abre el cofre.» de «Mañana tengo que comprar leche.». La prueba cálida de juego (2,602 s) dio 0,678 s rápida y 2,264 s final. El modelo de texto tardó 159 y 96 ms en cada caso. Silencio sintético: 30 ms, sin texto, etiqueta `unknown`. La prueba de ruido aislado midió −2,97 dB RMS del filtro, **no** es una comparación general en mesas reales. No se han medido porcentajes de precisión ni latencias en Android real. No hay separación por locutor ni activación automática de ninguna acción del juego.


## Silero VAD opcional

`--vad-model RUTA` (o `PYRATS_AUDIO_VAD_MODEL`) activa el detector local en ambas pasadas de Whisper. No cambia la configuración de una instalación existente. Usa 250 ms para considerar una pausa y añade 140 ms alrededor de cada tramo de voz para reducir cortes de sílabas. No instala nada automáticamente, no detecta locutores y no reemplaza el filtro previo de ruido.

El archivo verificado es el [GGML oficial de whisper.cpp, Silero v6.2.0](https://huggingface.co/ggml-org/whisper-vad/blob/9ffd54a1e1ee413ddf265af9913beaf518d1639b/ggml-silero-v6.2.0.bin), revisión `9ffd54a1e1ee413ddf265af9913beaf518d1639b`, SHA-256 `2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987` (885.098 bytes). Disponible en la caché local de K11 en `~/.cache/pyrats-audio/vad/ggml-silero-v6.2.0.bin`, no en el repositorio.

Dos rondas A/B de esta muestra sintética ya almacenada en K11 (Whisper Tiny + español turbo + Qwen local), en orden alternado:

| Entrada | Rápida sin → con VAD | Final sin → con VAD | Diferencia observada |
|---|---:|---:|---|
| Mezcla de juego y charla, 3,354 s | 0,705 → 0,627 s | 2,259 → 2,131 s | Ambas frases y su clasificación se conservan. |
| Misma mezcla rodeada por 6 s de ruido, 9,354 s | 0,665 → 0,645 s | 2,149 → 2,187 s | Con VAD se conservó el límite entre frases; sin VAD el reconocedor tendió a unirlas con coma. |
| Solo juego, 2,602 s | 0,629 → 0,645 s | 2,097 → 2,087 s | Mismo resultado en ambas pasadas. |
| Silencio, 1 s | 0,033 → 0,034 s | 0,033 → 0,034 s | El filtro previo omite Whisper en ambos casos. |

Son medianas de dos observaciones por celda, no una prueba con personas, ni un p95 ni una afirmación de mejora general de latencia. Por separado se añadió una defensa al etiquetado: cuando el reconocedor une una intervención de partida y una tangente reconocible por coma, se segmenta el cambio de tema o se retiene como desconocido si no se puede separar. No se pierde el original del bloque para el diagnóstico local durante la sesión. En ningún caso el texto ejecuta acciones.

Para repetir con las muestras ficticias de `smoke_local.py --save-fixtures .`, ejecutar `python3 benchmark_vad.py --vad-model "$HOME/.cache/pyrats-audio/vad/ggml-silero-v6.2.0.bin"` y, si el servidor local de texto está arrancado, pasar también `--llm-url` y `--llm-model`.
