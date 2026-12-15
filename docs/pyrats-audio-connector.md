# PyRats local audio connector

HexGames audio is off by default. Launch the local audio service separately and configure
`PYRATS_AUDIO_WORKER_URL` (e.g. `http://127.0.0.1:8788`, numeric loopback only) and
`PYRATS_AUDIO_WORKER_TOKEN` (the worker's bearer token). This token never goes to PyRats.
There is no fallback to a cloud transcription API.

Use the existing PyRats master pairing (`X-Play-Key`) against HexGames. Direct HTTP
Game Master calls require an explicit `X-GM-Key`; they do not get implicit loopback
authorization. Use a protected/trusted connection between phone and HexGames.

- `GET /api/audio/status`: `{enabled,available}`.
- `POST /api/audio/session` JSON `{consented:true}`: `{id}`. The app must have obtained
  explicit consent on the device; this endpoint cannot turn on a microphone.
- `POST /api/audio/session/{id}/chunks/{seq}` with `application/octet-stream`:
  16 kHz, mono, signed 16-bit little-endian PCM (8,000–384,000 even bytes).
  `seq` is an integer 0–65,535.
- `GET /api/audio/session/{id}/chunks/{seq}`: poll for
  `{status,seq,quick,refined,classification}`. Non-game or not-yet-classified text
  is not returned by the proxy.
- `DELETE /api/audio/session/{id}`: erase from the worker and stop permitting new chunks
  for that session once deletion succeeds. Room rotation revokes access and requests
  deletion. The proxy retains only in-memory routing metadata, never PCM or transcripts.

The HexGames Game Master MCP exposes `get_pyrats_audio_status` and
`delete_pyrats_audio_session({id})`. Neither can enable a microphone. No audio
operations are exposed through the player MCP or the projector observer connector.
