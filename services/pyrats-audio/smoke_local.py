"""Opt-in real check: synthetic Spanish speech, no human audio or remote speech provider."""
from __future__ import annotations

import argparse as ap
import array
import http.client
import json
import math
import subprocess
import wave
from pathlib import Path
import random
import secrets
import sys
import threading
import time

from service import Jobs, LocalServer, parse_args
from speech import LocalClassifier, RATE, WhisperPipeline


def api(port, secret, method, path, body=None, typ=None):
    client = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
    try:
        headers = {"Authorization": "Bearer " + secret}
        if typ:
            headers["Content-Type"] = typ
        client.request(method, path, body, headers)
        res = client.getresponse()
        return res.status, json.loads(res.read())
    finally:
        client.close()


class TracedClassifier(LocalClassifier):
    def __init__(self, *args):
        super().__init__(*args)
        self.calls = []

    def __call__(self, segments):
        start = time.monotonic()
        result = super().__call__(segments)
        self.calls.append({"input": segments, "labels": result,
                           "milliseconds": round((time.monotonic()-start)*1000)})
        return result


def pcm_from_piper(model, phrase, noise=True):
    from piper import PiperVoice  # Test fixture generator only; service has no dependency.
    voice = PiperVoice.load(model)
    raw = bytearray()
    for chunk in voice.synthesize(phrase):
        if chunk.sample_rate != RATE:
            raise RuntimeError("The fixture model must generate 16 kHz audio.")
        raw.extend(chunk.audio_int16_bytes)
    result = array.array("h")
    result.frombytes(raw)
    if sys.byteorder != "little":
        result.byteswap()
    if noise:
        rng = random.Random(127)
        for i in range(len(result)):
            result[i] = max(-32768, min(32767, round(result[i]*.78) + rng.randrange(-160, 161)))
    if sys.byteorder != "little":
        result.byteswap()
    return result.tobytes() + b"\x00\x00"*(RATE//4)


def main():
    parser = ap.ArgumentParser(description=__doc__)
    parser.add_argument("--piper-model", type=Path, required=True)
    parser.add_argument("--require-llm", action="store_true")
    parser.add_argument("--save-fixtures", type=Path)
    args, engine_args = parser.parse_known_args()
    settings, _ = parse_args(engine_args)
    local = TracedClassifier(settings.llm_url, settings.llm_model, settings.llm_style) if settings.llm_url else None
    pipeline = WhisperPipeline(settings.whisper, settings.ffmpeg, settings.quick_model, settings.refined_model,
                               local, cpu=settings.cpu, threads=settings.threads, temp=settings.temp_dir, vad_model=settings.vad_model)
    samples = [
        ("ruido y charla mixta", pcm_from_piper(args.piper_model,
             "Bigotes abre el cofre. Mañana tengo que comprar leche.")),
        ("solo juego", pcm_from_piper(args.piper_model, "Al lado del pozo, Bigotes encuentra un mapa.")),
        ("silencio", b"\x00\x00"*RATE),
    ]
    if args.save_fixtures:
        for i, (_, pcm) in enumerate(samples):
            path = args.save_fixtures / ("qa-synth-" + ["mixed","game","silence"][i] + ".wav")
            with wave.open(str(path), "wb") as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(RATE)
                w.writeframes(pcm)
    rng = random.Random(4236)
    noise = array.array("h", (rng.randrange(-180,181) for _ in range(RATE * 2)))
    noise_clean = subprocess.run([settings.ffmpeg, "-nostdin", "-v", "error", "-f", "s16le", "-ar",
                                  str(RATE),"-ac","1","-i","pipe:0","-af",
                                  "highpass=f=85,lowpass=f=7300,afftdn=nr=9:nf=-43:tn=1",
                                  "-f","s16le","pipe:1"], input=noise.tobytes(), capture_output=True,
                                  check=True, timeout=8)
    filtered = array.array("h")
    filtered.frombytes(noise_clean.stdout)
    rms = lambda a: math.sqrt(sum(x*x for x in a)/len(a))
    noise_measure = round(20*math.log10(rms(filtered[RATE//2:])/rms(noise[RATE//2:])),2)
    token = secrets.token_urlsafe(27)
    jobs = Jobs(pipeline)
    with LocalServer(("127.0.0.1", 0), jobs, token.encode()) as httpd:
        th = threading.Thread(target=httpd.serve_forever, daemon=True)
        th.start()
        p = httpd.server_address[1]
        status, opened = api(p, token, "POST", "/api/session", b'{"room":"qa-sintetico","consented":true}', "application/json")
        assert status == 201
        base = "/api/session/" + opened["id"]
        try:
            rows = []
            for seq, (name, pcm) in enumerate(samples):
                path = f"{base}/chunks/{seq}"
                start = time.monotonic()
                accepted, _ = api(p, token, "POST", path, pcm, "application/octet-stream")
                assert accepted == 202
                quick_ms = None
                while time.monotonic()-start < 65:
                    status, item = api(p, token, "GET", path)
                    assert status == 200
                    if item["quick"] is not None and quick_ms is None:
                        quick_ms = round((time.monotonic()-start)*1000)
                    if item["status"] in {"done", "error"}:
                        break
                    time.sleep(.025)
                assert item["status"] == "done", {"name": name, "status":item["status"], "error":item.get("error")}
                if name == "silencio":
                    assert item["quick"] == item["refined"] == "" and item["classification"] == "unknown"
                else:
                    assert item["quick"] and item["refined"] and quick_ms is not None
                rows.append({"test":name, "seconds":round(len(pcm)/RATE/2, 3), "quickMs":quick_ms,
                             "doneMs":round((time.monotonic()-start)*1000), "result":item})
            if args.require_llm:
                assert local and local.calls and any(r["labels"] is not None for r in local.calls)
            print(json.dumps({"noiseOnlyDbChange":noise_measure,"samples":rows,"classifier":local.calls if local else []}, ensure_ascii=False, indent=2))
        finally:
            api(p, token, "DELETE", base)
            httpd.shutdown()
            th.join(1)
            jobs.close()


if __name__ == "__main__":
    main()
