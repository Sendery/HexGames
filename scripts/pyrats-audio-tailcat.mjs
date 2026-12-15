import http from 'node:http';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';

const maxChunk = 384000;
const maxResponse = 64000;

export function audioRoute(method, url) {
  if (method === 'POST' && url === '/api/play/pair') return {max: 1024, pair: true};
  if (method === 'POST' && url === '/api/audio/session') return {max: 1024};
  if (method === 'GET' && url === '/api/audio/status') return {max: 0};
  if (method === 'DELETE' && /^\/api\/audio\/session\/[A-Za-z0-9_-]{1,100}$/.test(url)) return {max: 0};
  if (/^\/api\/audio\/session\/[A-Za-z0-9_-]{1,100}\/chunks\/(?:0|[1-9][0-9]{0,4})$/.test(url)) {
    if (method === 'GET') return {max: 0};
    if (method === 'POST') return {max: maxChunk};
  }
  return null;
}

function fail(res, status, error) {
  if (!res.headersSent && !res.destroyed) {
    res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Connection': 'close'});
    res.end(JSON.stringify({ok:false,error}));
  }
}
async function boundedResponse(response) {
  const size = Number(response.headers.get('content-length') ?? 0);
  if (size > maxResponse) { await response.body?.cancel(); throw Error('oversize'); }
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const items = [];
  let length = 0;
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) return Buffer.concat(items, length);
      length += item.value.byteLength;
      if (length > maxResponse) throw Error('oversize');
      items.push(item.value);
    }
  } finally { await reader.cancel().catch(() => {}); }
}
export function audioGate(hexPort) {
  if (!Number.isInteger(hexPort) || hexPort < 1 || hexPort > 65535) throw Error('Invalid internal HexGames port');
  const app = http.createServer({maxHeaderSize: 4096, requestTimeout: 12000, headersTimeout: 6000}, async (req, res) => {
    const route = audioRoute(req.method, req.url);
    if (!route) return fail(res,404,'Not an audio route.');
    const length = req.headers['content-length'];
    if (req.headers['transfer-encoding'] || (length !== undefined && (!/^[0-9]+$/.test(length) || Number(length) > route.max))) {
      return fail(res,413,'Audio request is too large or length is unspecified.');
    }
    const chunks = [];
    let actual = 0;
    try {
      for await (const chunk of req) {
        actual += chunk.byteLength;
        if (actual > route.max) return fail(res,413,'Audio request is too large.');
        chunks.push(chunk);
      }
      const headers = {};
      for (const name of [route.pair ? 'x-gm-key' : 'x-play-key', 'content-type']) {
        if (typeof req.headers[name] === 'string') headers[name] = req.headers[name];
      }
      const response = await fetch('http://127.0.0.1:'+hexPort+req.url, {
        method:req.method, headers, body:actual ? Buffer.concat(chunks,actual) : undefined,
        redirect:'error', signal:AbortSignal.timeout(7000)
      });
      const data = await boundedResponse(response);
      res.writeHead(response.status, {'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(data);
    } catch { fail(res,502,'HexGames audio is unavailable.'); }
  });
  app.maxConnections = 32;
  // A slow peer cannot occupy a slot indefinitely; the upstream call has its own deadline.
  app.setTimeout(12000);
  return app;
}

function loopbackListen(app) { return new Promise((resolve,reject) => {
  app.once('error',reject); app.listen(0,'127.0.0.1',() => resolve(app.address().port));
}); }
function port(s) {
  if (!/^\d{1,5}$/.test(s ?? '') || +s < 1 || +s > 65535) throw Error('Invalid port');
  return +s;
}
function localFile(file) {
  if (!(file && isAbsolute(file) && existsSync(file))) throw Error('Use an existing absolute local file path');
  return file;
}
function bridgeProcess(binary, args, gate) {
  const child = spawn(binary,args,{stdio:['ignore','inherit','inherit'],windowsHide:true});
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => child.kill());
  child.once('error', () => { console.error('Could not launch Tailcat'); process.exitCode = 1; gate?.close(); });
  child.once('exit', (code) => { process.exitCode = code ?? 0; gate?.close(); });
}
async function run([mode, binary, first, second, third]) {
  const exe = localFile(binary);
  if (mode === 'host') {
    const hex = port(first);
    const key = localFile(second);
    if (!/^nodekey:[a-f0-9]{64}(?:,nodekey:[a-f0-9]{64})*$/.test(third ?? '')) {
      throw Error('A Tailcat client public-key allowlist is mandatory');
    }
    const gate = audioGate(hex);
    const gatePort = await loopbackListen(gate);
    bridgeProcess(exe,['serve','--json','--key='+key,'--allow='+third,'80:'+gatePort],gate);
  } else if (mode === 'forward') {
    const address = first;
    const key = localFile(second);
    const localPort = port(third);
    if (!address || address.startsWith('-') || /\s/.test(address) || address.length > 4096) throw Error('Invalid Tailcat address');
    bridgeProcess(exe,['forward','--bind=127.0.0.1','--key='+key,address,localPort+':80']);
  } else throw Error('Use host or forward. See docs/pyrats-audio-tailcat.md.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
