"""Optional live test: local Python and Node, pinned Tailcat executable, network for relay rendezvous.
Uses a disposable identity and a loopback fixture; no real room, transcript or audio."""
import json
import os
import pathlib
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

binary = str(pathlib.Path(sys.argv[1]).resolve(strict=True))
launcher = str(pathlib.Path(__file__).with_name('pyrats-audio-tailcat.mjs').resolve())
env = dict(os.environ)

class Upstream(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass
    def do_GET(self):
        if self.path != '/api/audio/status' or self.headers.get('X-Play-Key') != 'fixture':
            self.send_error(403)
            return
        payload = b'{"transport":"tailcat","available":true}'
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

def stop(proc):
    if proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)

with tempfile.TemporaryDirectory(prefix='pyrats-audio-tailcat-') as name, ThreadingHTTPServer(('127.0.0.1',0),Upstream) as mock:
    thread = threading.Thread(target=mock.serve_forever,daemon=True)
    thread.start()
    p = pathlib.Path(name)
    ck = str(p/'client.private.json')
    sk = str(p/'host.private.json')
    src = subprocess.run([binary,'genkey','--client','--key='+ck], capture_output=True,text=True,timeout=25,check=True)
    identity = re.search(r'nodekey:[a-f0-9]{64}',src.stdout+src.stderr)
    assert identity, 'Expected Tailcat client public key'
    subprocess.run([binary,'genkey','--key='+sk], stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=25,check=True)
    with (p/'host.log').open('w+') as output:
        host = subprocess.Popen(['node',launcher,'host',binary,str(mock.server_port),sk,identity.group()],stdout=output,stderr=subprocess.DEVNULL,env=env)
        forward = None
        try:
            address = None
            for _ in range(120):
                output.seek(0)
                for line in output:
                    try:
                        address = json.loads(line).get('listenAddr')
                    except (ValueError,AttributeError):
                        pass
                    if address:
                        break
                if address or host.poll() is not None:
                    break
                time.sleep(.25)
            assert address,'Tailcat did not announce address'
            with socket.socket() as sock:
                sock.bind(('127.0.0.1',0))
                local_port=sock.getsockname()[1]
            forward = subprocess.Popen(['node',launcher,'forward',binary,address,ck,str(local_port)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,env=env)
            target=f'http://127.0.0.1:{local_port}'
            for _ in range(16):
                try:
                    with urllib.request.urlopen(urllib.request.Request(target+'/api/audio/status',headers={'X-Play-Key':'fixture'}),timeout=2) as res:
                        assert json.loads(res.read())=={'transport':'tailcat','available':True}
                    break
                except (OSError,ValueError):
                    if forward.poll() is not None:
                        raise AssertionError('Tailcat forwarding did not stay up')
                    time.sleep(.35)
            else:
                raise AssertionError('No verified HTTPS-free loopback endpoint through the Tailcat encrypted tunnel')
            try:
                urllib.request.urlopen(target+'/api/workspace',timeout=3)
                raise AssertionError('Audio bridge must not serve workspace')
            except urllib.error.HTTPError as ex:
                assert ex.code==404
            print('PASS: Tailcat host/forward, allowlisted peer, audio endpoint and workspace denial.')
        finally:
            if forward:
                stop(forward)
            stop(host)
            mock.shutdown()
