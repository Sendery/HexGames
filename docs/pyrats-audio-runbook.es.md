# Probar audio de mesa en K11

## Equipo y permisos

- K11 en Windows/WSL hospeda el procesamiento. La Jetson no es requisito.
- Mantén el audio únicamente en loopback o en un transporte privado. Para un móvil que no esté en la misma red de confianza, usa un túnel cifrado. No abras puertos del trabajador, llama.cpp o una sala de ensayo hacia Internet.
- La casilla de consentimiento deja constancia de la decisión de quien maneja la app; no reemplaza pedir permiso a todos antes de grabar. Para QA usa solo la muestra sintética.
- `PYRATS_AUDIO_TOKEN` de Python y `PYRATS_AUDIO_WORKER_TOKEN` de HexGames deben contener el **mismo secreto aleatorio**. No se pega en PyRats ni se escribe en el repositorio. La app usa una clave temporal y distinta de máster.

## Arranque manual

En WSL, inicia llama.cpp en loopback con un Qwen en GGUF verificado. Ejemplo con el peso que se usó para QA en K11:

```bash
~/Workspaces/llama.cpp/build/bin/llama-server -m "$HOME/.cache/pyrats-audio-qa/qwen.gguf" \
  --alias pyrats-local-qa --host 127.0.0.1 --port 18889 -c 2048 -ngl 99 --parallel 1
```

En otra terminal WSL, desde `HexGames/services/pyrats-audio`, con el secreto ya cargado en el entorno:

```bash
python3 service.py --port 8069 \
  --whisper "$HOME/whisper.cpp/build-cuda/bin/whisper-cli" \
  --refined-model "$HOME/whisper.cpp/models/ggml-model.bin" \
  --llm-url http://127.0.0.1:18889 --llm-model pyrats-local-qa
```

Para VAD experimental, añade `--vad-model "$HOME/.cache/pyrats-audio/vad/ggml-silero-v6.2.0.bin"`. Puede mejorar dónde se separan intervenciones, pero no redujo claramente la latencia.

Arranca HexGames con `PYRATS_AUDIO_WORKER_URL=http://127.0.0.1:8069` y la credencial `PYRATS_AUDIO_WORKER_TOKEN`. En K11 se comprobó que Windows resuelve el loopback del worker de WSL. En la app: Historia → aventura → Modo máster → revisión → Grabar transcripción de la mesa. Usa la URL del HexGames autorizado y el código temporal de «Dirigir partida de PyRats → Generar código de partida» en HexGames; para escritorio con Tailcat, ver [el túnel](pyrats-audio-tailcat.md). Al finalizar, detén el micrófono, revisa el resultado y guarda solo las intervenciones relevantes que quieras en el diario.

## Pruebas separadas

- `node --import tsx --test mcp/audioTools.test.ts`: credenciales y permisos, cancelación, previa filtrada, HTTP y stdio. El trabajador es una simulación.
- `node --test scripts/pyrats-audio-tailcat.test.mjs`: rutas permitidas en el túnel. El test `pyrats-audio-tailcat-live.py` verifica el transporte cifrado real con identidades efímeras.
- `node --import tsx --test scripts/pyrats-audio-real.test.ts`: requiere worker real, variables anteriores y `PYRATS_AUDIO_MIXED_SAMPLE` con el WAV sintético 16 kHz. Crea y destruye una sala aislada, no toca una partida activa.
- `PyRats/godot/test_master_audio_real.gd` ejercita el panel Godot sin abrir hardware de audio. Los ensayos no sustituyen verificar la APK y el micrófono en un móvil real.
