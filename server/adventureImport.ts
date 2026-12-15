import { randomBytes } from 'node:crypto';
import type { Application, Request, Response } from 'express';

const TTL_MS = 10 * 60 * 1000;
const MAX_TICKETS = 12;
const MAX_BYTES = 48 * 1024 * 1024;
const MAX_EXPORT = 24 * 1024 * 1024;
const ticketPattern = /^[A-Za-z0-9_-]{32}$/;

type Ticket = { json: string; expiresAt: number; bytes: number };
const noStore = (res: Response) => res.set({
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
});

const landing = (token: string) => `<!doctype html><html lang="es"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>Importar en PyRats</title>
  <style>body{max-width:35rem;margin:3rem auto;padding:0 1.25rem;font:1rem/1.5 system-ui;background:#17242b;color:#f8ecd4}
  a{display:inline-block;margin:.5rem 0;padding:.65rem 1rem;border-radius:.5rem;background:#efc066;color:#222;text-decoration:none}
  </style><main><h1>Importar historia en PyRats</h1>
  <p>Copia la dirección de esta página. En PyRats, abre Historia, elige la aventura y entra en Modo máster. Pega el enlace de importación.</p>
  <p>Este enlace temporal contiene la copia de máster. No lo compartas con los jugadores.</p>
  <a href="/api/adventure/import/${token}?download=1">Descargar JSON en su lugar</a></main></html>`;

export function mountAdventureImports(
  app: Application,
  canExport: (req: Request) => boolean,
  prepareMap: (map: Record<string, unknown>) => Record<string, unknown>,
  now = Date.now,
) {
  const tickets = new Map<string, Ticket>();
  const prune = () => {
    for (const [key, ticket] of tickets) if (now() >= ticket.expiresAt) tickets.delete(key);
  };

  app.post('/api/adventure/import', (req, res) => {
    noStore(res);
    if (!canExport(req)) {
      res.status(403).json({ error: 'Solo el máster puede crear un QR de exportación.' });
      return;
    }
    const map = req.body?.map;
    if (!req.is('application/json') || !map || typeof map.image !== 'string' || !map.image ||
        !map.config || !Number.isFinite(map.config.imageWidth) || !Number.isFinite(map.config.imageHeight) ||
        !Array.isArray(map.hexes) || !Array.isArray(map.annotations) || !Array.isArray(map.regions)) {
      res.status(400).json({ error: 'No hay un mapa de aventura válido para exportar.' });
      return;
    }
    const json = JSON.stringify(prepareMap(map));
    const bytes = Buffer.byteLength(json);
    if (bytes > MAX_EXPORT) {
      res.status(413).json({ error: 'La aventura es demasiado grande para el QR. Exporta el JSON de forma manual.' });
      return;
    }
    prune();
    let occupied = [...tickets.values()].reduce((sum, item) => sum + item.bytes, 0);
    for (const [key, old] of tickets) {
      if (tickets.size < MAX_TICKETS && occupied + bytes <= MAX_BYTES) break;
      tickets.delete(key);
      occupied -= old.bytes;
    }
    const token = randomBytes(24).toString('base64url');
    const expiresAt = now() + TTL_MS;
    tickets.set(token, { json, bytes, expiresAt });
    res.status(201).json({ path: '/api/adventure/import/' + token, expiresAt });
  });

  app.get('/api/adventure/import/:token', (req, res) => {
    noStore(res);
    prune();
    const token = String(req.params.token);
    const ticket = ticketPattern.test(token) ? tickets.get(token) : undefined;
    if (!ticket) {
      res.status(404).send('Enlace caducado o no válido. Genera otro en HexGames.');
      return;
    }
    if (req.query.download === '1' || req.get('Accept')?.includes('application/json')) {
      if (req.query.download === '1') res.attachment('HexGames-aventura.json');
      res.type('application/json').send(ticket.json);
      return;
    }
    res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
    res.type('html').send(landing(token));
  });
}
