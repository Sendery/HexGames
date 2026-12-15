import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { MapData } from '../types';

export default function AdventureQr({ mapData, gmKey }: { mapData: MapData; gmKey: string | null }) {
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname);
  const [address, setAddress] = useState(local ? '' : window.location.origin);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [ticket, setTicket] = useState<{ url: string; png: string; expiresAt: number } | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!ticket) return;
    const timer = window.setTimeout(() => {
      setTicket(null);
      setNotice('El QR ha caducado. Puedes generar otro.');
    }, Math.max(0, ticket.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [ticket]);

  async function create() {
    setError('');
    setNotice('');
    setTicket(null);
    let origin: string;
    try {
      const parsed = new URL(address.trim());
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.pathname !== '/' ||
          parsed.search || parsed.hash || parsed.username || parsed.password ||
          ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) throw new Error();
      origin = parsed.origin;
    } catch {
      setError('Introduce la dirección de HexGames accesible desde el móvil, con http:// o https:// y el puerto si lo necesita.');
      return;
    }
    if (!gmKey) {
      setError('No se pudo identificar al máster. Comprueba tu conexión con la sala.');
      return;
    }
    setPending(true);
    try {
      const reply = await fetch('/api/adventure/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-GM-Key': gmKey },
        body: JSON.stringify({ map: mapData }),
      });
      if (reply.status === 413) throw new Error('El mapa es demasiado grande. Usa la exportación JSON manual.');
      const body = await reply.json() as { path?: string; expiresAt?: number; error?: string };
      if (!reply.ok) throw new Error(body.error ?? 'No se pudo preparar la descarga.');
      if (!body.path || !/^\/api\/adventure\/import\/[A-Za-z0-9_-]{32}$/.test(body.path) ||
          typeof body.expiresAt !== 'number') throw new Error('El servidor no devolvió un enlace válido.');
      const url = origin + body.path;
      const png = await QRCode.toDataURL(url, { width: 320, margin: 4, errorCorrectionLevel: 'M' });
      setTicket({url, png, expiresAt: body.expiresAt});
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo preparar la descarga.');
    } finally { setPending(false); }
  }

  return <section className="space-y-2 rounded-xl border border-amber-900/80 bg-slate-950/60 p-4 text-slate-200" aria-label="Exportar a PyRats">
    <h3 className="font-semibold text-amber-200">Pasar aventura a PyRats</h3>
    <p className="text-sm text-slate-300">Genera un QR que da acceso a la copia de máster durante 10 minutos. No lo compartas con los jugadores.</p>
    <label className="block text-sm" htmlFor="pyrats-address">Dirección de HexGames para el móvil</label>
    <input id="pyrats-address" type="url" autoComplete="off" spellCheck={false} value={address}
      onChange={event => { setAddress(event.target.value); setTicket(null); }}
      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2"
      placeholder="http://192.168.1.25:3000" />
    {local && <p className="text-xs text-slate-400">Usa la IP del ordenador en la misma red Wi-Fi; localhost no llega desde el teléfono. Usa HTTPS fuera de la red de confianza.</p>}
    <button type="button" onClick={create} disabled={!gmKey || pending}
      className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-slate-900 disabled:opacity-50">
      {pending ? 'Preparando…' : 'Generar QR para PyRats'}
    </button>
    {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    {notice && <p role="status" className="text-sm text-slate-300">{notice}</p>}
    {ticket && <div className="space-y-2">
      <img src={ticket.png} alt="Código QR de la aventura para PyRats" width="260" height="260" className="rounded" />
      <p className="text-sm">Escanéalo con la cámara del móvil. Copia el enlace de la página y pégalo en el modo máster de PyRats.</p>
      <input aria-label="Enlace temporal para PyRats" readOnly value={ticket.url}
        onFocus={event => event.currentTarget.select()}
        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm" />
    </div>}
  </section>;
}
