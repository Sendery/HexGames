"""PyRats bounded, consent-scoped audio worker. Python 3.10+, no pip dependencies."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
import hashlib
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import threading
import time

from speech import Cancelled, LocalClassifier, WhisperPipeline, partition

MIN_PCM = 8000
MAX_PCM = 384000
MAX_SEQ = 65535
MAX_SESSIONS = 8
MAX_PENDING = 4
MAX_JOBS = 12
HISTORY_CHUNKS = 64
IDLE_SECONDS = 1800

ID_PATTERN = r"[A-Za-z0-9_-]{32}"
SESSION_ROUTE = re.compile(r"/api/session/(" + ID_PATTERN + r")\Z")
CHUNK_ROUTE = re.compile(r"/api/session/(" + ID_PATTERN + r")/chunks/(0|[1-9][0-9]{0,4})\Z")


class RequestError(Exception):
    def __init__(self, status, code):
        super().__init__(code)
        self.status, self.code = status, code


@dataclass
class Entry:
    seq: int
    digest: bytes
    pcm: bytes | None = None
    status: str = "queued"
    quick: str | None = None
    refined: str | None = None
    classification: str | None = None
    quickGameText: str | None = None
    gameText: str | None = None
    unrelatedText: str | None = None
    unknownText: str | None = None
    segments: list | None = None
    error: str | None = None

    def public(self):
        return {k: v for k, v in vars(self).items() if k not in {"digest", "pcm"} and (k != "error" or v is not None)}


@dataclass
class Session:
    touched: float
    next_seq: int = 0
    cancel: threading.Event = field(default_factory=threading.Event)
    chunks: dict[int, Entry] = field(default_factory=dict)


class Jobs:
    def __init__(self, worker, *, threads=1, clock=time.monotonic):
        self.worker, self.clock = worker, clock
        self.pool = ThreadPoolExecutor(max_workers=threads, thread_name_prefix="pyrats")
        self.slots = threading.BoundedSemaphore(MAX_JOBS)
        self.lock = threading.RLock()
        self.sessions: dict[str, Session] = {}

    def _remove(self, sid):
        session = self.sessions.pop(sid, None)
        if session:
            session.cancel.set()
            for entry in session.chunks.values():
                entry.pcm = entry.quick = entry.refined = None
                entry.quickGameText = entry.gameText = entry.unrelatedText = entry.unknownText = None
                entry.segments = None
            session.chunks.clear()
        return session is not None

    def expire(self):
        with self.lock:
            now = self.clock()
            for sid in [sid for sid, session in self.sessions.items() if now - session.touched >= IDLE_SECONDS]:
                self._remove(sid)

    def start(self):
        with self.lock:
            self.expire()
            if len(self.sessions) >= MAX_SESSIONS:
                raise RequestError(429, "too_many_sessions")
            sid = secrets.token_urlsafe(24)
            self.sessions[sid] = Session(self.clock())
            return sid

    def _get(self, sid):
        self.expire()
        session = self.sessions.get(sid)
        if session is None:
            raise RequestError(404, "session_not_found")
        session.touched = self.clock()
        return session

    def poll(self, sid, seq):
        with self.lock:
            session = self._get(sid)
            entry = session.chunks.get(seq)
            if entry is None:
                raise RequestError(404, "chunk_not_found")
            return entry.public()

    def submit(self, sid, seq, pcm):
        digest = hashlib.sha256(pcm).digest()
        with self.lock:
            session = self._get(sid)
            found = session.chunks.get(seq)
            if found:
                if hmac.compare_digest(found.digest, digest):
                    return 200, found.public()
                raise RequestError(409, "chunk_conflict")
            if seq != session.next_seq:
                raise RequestError(409, "unexpected_sequence")
            pending = sum(e.status in {"queued", "quick"} for e in session.chunks.values())
            if pending >= MAX_PENDING or not self.slots.acquire(blocking=False):
                raise RequestError(429, "queue_full")
            entry = Entry(seq, digest, pcm)
            session.chunks[seq] = entry
            session.next_seq += 1
            if len(session.chunks) > HISTORY_CHUNKS + MAX_PENDING:
                for old in list(session.chunks):
                    if len(session.chunks) <= HISTORY_CHUNKS + MAX_PENDING:
                        break
                    if session.chunks[old].status in {"done", "error"}:
                        del session.chunks[old]
            try:
                self.pool.submit(self._run, sid, session, entry)
            except RuntimeError as err:
                self.slots.release()
                session.next_seq -= 1
                session.chunks.pop(seq, None)
                raise RequestError(503, "worker_stopping") from err
            return 202, entry.public()

    def _run(self, sid, session, entry):
        def set_quick(text):
            game = partition(text)["gameText"]
            with self.lock:
                if self.sessions.get(sid) is session and not session.cancel.is_set():
                    entry.status, entry.quick, entry.quickGameText = "quick", text, game
        try:
            with self.lock:
                if session.cancel.is_set():
                    return
                pcm, entry.pcm = entry.pcm, None
            if pcm is None:
                return
            result = self.worker(pcm, set_quick, session.cancel)
            with self.lock:
                if self.sessions.get(sid) is session and not session.cancel.is_set():
                    entry.status = "done"
                    for attr in ("refined", "classification", "gameText", "unrelatedText", "unknownText", "segments"):
                        setattr(entry, attr, result.get(attr))
                    # Once settled only the latest window of completed results is retained.
                    done = [i for i, chunk in session.chunks.items() if chunk.status in {"done", "error"}]
                    for old in done[:-HISTORY_CHUNKS]:
                        del session.chunks[old]
        except Cancelled:
            pass
        except Exception:
            # Neither subprocess diagnostics nor raw transcript ever go into service logs.
            with self.lock:
                if self.sessions.get(sid) is session and not session.cancel.is_set():
                    entry.status, entry.error = "error", "local_transcription_failed"
        finally:
            self.slots.release()

    def remove(self, sid):
        with self.lock:
            self._remove(sid)  # Idempotent; avoid disclosing whether a guessed ID existed.

    def close(self):
        with self.lock:
            for sid in list(self.sessions):
                self._remove(sid)
        self.pool.shutdown(wait=True)


class LocalServer(ThreadingHTTPServer):
    daemon_threads = True
    block_on_close = False

    def __init__(self, address, jobs, secret):
        super().__init__(address, AudioHandler)
        self.jobs, self.secret = jobs, secret
        self.connections = threading.BoundedSemaphore(20)

    def get_request(self):
        request, source = super().get_request()
        request.settimeout(8)
        return request, source

    def process_request(self, request, address):
        if not self.connections.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except Exception:
            self.connections.release()
            raise

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.connections.release()

    def service_actions(self):
        self.jobs.expire()

    def handle_error(self, request, client_address):
        return  # Keep connection details, addresses and data out of worker logs.


class AudioHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    server_version = "PyRatsLocal"
    sys_version = ""

    def log_message(self, fmt, *args):
        return

    def _json(self, status, packet):
        blob = json.dumps(packet, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(blob)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.send_header("X-Content-Type-Options", "nosniff")
        if status == 429:
            self.send_header("Retry-After", "1")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(blob)

    def _auth(self):
        header = self.headers.get("Authorization", "")
        expected = b"Bearer " + self.server.secret
        got = header.encode("latin-1", errors="ignore")
        if len(got) > 1024 or not hmac.compare_digest(got, expected):
            raise RequestError(401, "unauthorized")

    def _read(self, mime, low, high):
        if self.headers.get("Transfer-Encoding") is not None:
            raise RequestError(400, "content_length_required")
        value = self.headers.get_all("Content-Length", [])
        if len(value) != 1 or re.fullmatch(r"[0-9]{1,9}", value[0]) is None:
            raise RequestError(411, "content_length_required")
        size = int(value[0])
        if size > high:
            raise RequestError(413, "payload_too_large")
        if size < low:
            raise RequestError(400, "payload_too_small")
        if self.headers.get_content_type() != mime:
            raise RequestError(415, "unsupported_media_type")
        if mime == "application/octet-stream" and size % 2:
            raise RequestError(400, "pcm_requires_sample_pairs")
        data = self.rfile.read(size)
        if len(data) != size:
            raise RequestError(400, "incomplete_body")
        return data

    def _do(self):
        if self.path == "/health" and self.command in {"GET", "HEAD"}:
            return 200, {"ok": True}
        self._auth()
        jobs = self.server.jobs
        if self.path == "/api/session" and self.command == "POST":
            raw = self._read("application/json", 2, 1024)
            try:
                body = json.loads(raw)
            except (UnicodeError, ValueError):
                raise RequestError(400, "invalid_json") from None
            if not isinstance(body, dict) or set(body) != {"room", "consented"}:
                raise RequestError(400, "invalid_session")
            if body["consented"] is not True:
                raise RequestError(403, "consent_required")
            room = body["room"]
            if not isinstance(room, str) or not 1 <= len(room.strip()) <= 120 or len(room) > 120 or not room.isprintable():
                raise RequestError(400, "invalid_room")
            # Room label is not needed once consent and authentication are confirmed.
            return 201, {"id": jobs.start()}
        match = SESSION_ROUTE.fullmatch(self.path)
        if match and self.command == "DELETE":
            jobs.remove(match.group(1))
            return 200, {"ok": True}
        match = CHUNK_ROUTE.fullmatch(self.path)
        if match and self.command in {"GET", "POST"}:
            sid, seq = match.group(1), int(match.group(2))
            if seq > MAX_SEQ:
                raise RequestError(400, "invalid_sequence")
            if self.command == "GET":
                return 200, jobs.poll(sid, seq)
            return jobs.submit(sid, seq, self._read("application/octet-stream", MIN_PCM, MAX_PCM))
        raise RequestError(404, "route_not_found")

    def _route(self):
        self.close_connection = True
        try:
            try:
                status, packet = self._do()
            except RequestError as err:
                status, packet = err.status, {"error": err.code}
            self._json(status, packet)
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            return

    do_GET = do_HEAD = do_POST = do_DELETE = do_OPTIONS = _route


def defaults():
    home = Path.home()
    return (home / ".cache/visionclaw-speech-bench/whispercpp/ggml-tiny-q5_1.bin",
            home / "whisper.cpp/models/ggml-model.bin")


def parse_args(argv=None):
    quick, refined = defaults()
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--port", type=int, default=int(os.environ.get("PYRATS_AUDIO_PORT", "8069")))
    p.add_argument("--whisper", default=os.environ.get("PYRATS_AUDIO_WHISPER", shutil.which("whisper-cli") or
                                                      str(Path.home()/".local/bin/whisper-cli")))
    p.add_argument("--ffmpeg", default=os.environ.get("PYRATS_AUDIO_FFMPEG", shutil.which("ffmpeg") or "ffmpeg"))
    p.add_argument("--quick-model", default=os.environ.get("PYRATS_AUDIO_QUICK_MODEL", str(quick)))
    p.add_argument("--refined-model", default=os.environ.get("PYRATS_AUDIO_REFINED_MODEL",
                   str(refined) if refined.is_file() else ""))
    p.add_argument("--vad-model", default=os.environ.get("PYRATS_AUDIO_VAD_MODEL"),
                   help="Optional installed whisper.cpp Silero VAD GGML model; off by default.")
    p.add_argument("--cpu", action="store_true")
    p.add_argument("--threads", type=int, choices=range(1,17), default=4, metavar="1..16")
    p.add_argument("--jobs", type=int, choices=(1, 2), default=1)
    p.add_argument("--temp-dir", default=os.environ.get("PYRATS_AUDIO_TMP"))
    p.add_argument("--llm-url", default=os.environ.get("PYRATS_AUDIO_LLM_URL"))
    p.add_argument("--llm-model", default=os.environ.get("PYRATS_AUDIO_LLM_MODEL", ""))
    p.add_argument("--llm-style", choices=("openai", "ollama"), default=os.environ.get("PYRATS_AUDIO_LLM_STYLE", "openai"))
    args = p.parse_args(argv)
    token = os.environ.get("PYRATS_AUDIO_TOKEN") or os.environ.get("PYRATS_AUDIO_WORKER_TOKEN", "")
    if re.fullmatch(r"[A-Za-z0-9_-]{24,256}", token) is None:
        p.error("Set PYRATS_AUDIO_TOKEN to a private 24+ character URL-safe random string.")
    if not 1 <= args.port <= 65535:
        p.error("Port must be 1..65535.")
    if not shutil.which(args.whisper) or not shutil.which(args.ffmpeg):
        p.error("Whisper.cpp and FFmpeg are required.")
    if not Path(args.quick_model).expanduser().is_file():
        p.error("Set --quick-model to an installed multilingual GGML Whisper model.")
    if args.refined_model and not Path(args.refined_model).expanduser().is_file():
        p.error("The configured refinement model does not exist.")
    if args.vad_model and not Path(args.vad_model).expanduser().is_file():
        p.error("The configured VAD model does not exist.")
    args.vad_model = str(Path(args.vad_model).expanduser()) if args.vad_model else None
    args.whisper = shutil.which(args.whisper)
    args.ffmpeg = shutil.which(args.ffmpeg)
    args.quick_model = str(Path(args.quick_model).expanduser())
    args.refined_model = str(Path(args.refined_model).expanduser()) if args.refined_model else ""
    return args, token.encode("ascii")


def main():
    args, token = parse_args()
    classifier = LocalClassifier(args.llm_url, args.llm_model, args.llm_style) if args.llm_url else None
    pipeline = WhisperPipeline(args.whisper, args.ffmpeg, args.quick_model,
                               args.refined_model, classifier, cpu=args.cpu,
                               threads=args.threads, temp=args.temp_dir, vad_model=args.vad_model)
    jobs = Jobs(pipeline, threads=args.jobs)
    try:
        with LocalServer(("127.0.0.1", args.port), jobs, token) as server:
            print(f"PyRats local audio worker ready on loopback:{args.port}.", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        jobs.close()


if __name__ == "__main__":
    main()
