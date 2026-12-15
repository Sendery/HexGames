"""Reproduce the local Silero A/B against smoke_local.py's synthetic fixture WAVs."""
from __future__ import annotations

import argparse
import array
import json
from pathlib import Path
import random
import statistics
import sys
import threading
import time
import wave

from service import parse_args
from speech import LocalClassifier, RATE, WhisperPipeline


def benchmark():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--repeats", type=int, default=2, choices=range(1,6))
    p.add_argument("--fixtures", type=Path, default=Path(__file__).parent)
    args, engine_args = p.parse_known_args()
    settings, _ = parse_args(engine_args)
    if not settings.vad_model:
        p.error("Supply --vad-model for the B path.")
    samples = {}
    for name in ("mixed", "game", "silence"):
        filename = args.fixtures / ("qa-synth-" + name + ".wav")
        with wave.open(str(filename), "rb") as wav:
            if wav.getframerate() != RATE or wav.getnchannels() != 1 or wav.getsampwidth() != 2:
                p.error("Fixtures must be 16 kHz, mono, PCM16.")
            samples[name] = wav.readframes(wav.getnframes())
    rng = random.Random(631)
    noise = array.array("h", (rng.randrange(-175, 176) for _ in range(RATE * 3)))
    if sys.byteorder != "little":
        noise.byteswap()
    samples["mixed-with-pauses"] = noise.tobytes() + samples["mixed"] + noise.tobytes()
    classifier = LocalClassifier(settings.llm_url, settings.llm_model, settings.llm_style) if settings.llm_url else None
    paths = {vad: WhisperPipeline(settings.whisper, settings.ffmpeg, settings.quick_model,
                  settings.refined_model, classifier, cpu=settings.cpu, threads=settings.threads,
                  temp=settings.temp_dir, vad_model=settings.vad_model if vad else None)
             for vad in (True, False)}
    rows = []
    for repetition in range(args.repeats):
        for name, pcm in samples.items():
            for enabled in ([False, True] if repetition % 2 == 0 else [True, False]):
                start = time.monotonic()
                stage = {}
                def quick(text):
                    stage["quickMs"] = round((time.monotonic() - start) * 1000)
                    stage["quick"] = text
                result = paths[enabled](pcm, quick, threading.Event())
                rows.append({"test": name, "vad": enabled, "audioSeconds": len(pcm)/RATE/2,
                             "finalMs": round((time.monotonic()-start)*1000), **stage, **result})
    medians = [{"test": name, "vad": enabled,
                "quickMsMedian": statistics.median(r["quickMs"] for r in rows if r["vad"] == enabled and r["test"] == name),
                "finalMsMedian": statistics.median(r["finalMs"] for r in rows if r["vad"] == enabled and r["test"] == name)}
               for name in samples for enabled in (False, True)]
    print(json.dumps({"samples": rows, "medians": medians}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    benchmark()
