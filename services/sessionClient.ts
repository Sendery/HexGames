/**
 * Browser side of game sessions: remembers how this device is connected
 * (Game Master key or player token) and adds the right credentials to requests.
 */

const GM_KEY_STORAGE = 'hex-map-creator-gm-key';
const PLAYER_STORAGE = 'hex-map-creator-player';

export interface PlayerCredentials {
  token: string;
  name: string;
  roomCode: string;
}

const read = (storage: Storage, key: string) => {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
};
const write = (storage: Storage, key: string, value: string | null) => {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // Storage unavailable
  }
};

export const getGmKey = () => read(sessionStorage, GM_KEY_STORAGE);
export const setGmKey = (key: string | null) => write(sessionStorage, GM_KEY_STORAGE, key);

/** Player seat survives reloads of this tab. */
export const getPlayerCredentials = (): PlayerCredentials | null => {
  const raw = read(sessionStorage, PLAYER_STORAGE);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PlayerCredentials;
  } catch {
    return null;
  }
};
export const setPlayerCredentials = (c: PlayerCredentials | null) =>
  write(sessionStorage, PLAYER_STORAGE, c ? JSON.stringify(c) : null);

/** fetch() with the Game Master key (needed when the GM is not on the server machine). */
export function gmFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const key = getGmKey();
  if (!key) return fetch(input, init);
  const headers = new Headers(init.headers);
  headers.set('X-GM-Key', key);
  return fetch(input, { ...init, headers });
}

/** URL with the GM key as query parameter (EventSource cannot send headers). */
export function gmUrl(path: string): string {
  const key = getGmKey();
  if (!key) return path;
  return `${path}${path.includes('?') ? '&' : '?'}gmKey=${encodeURIComponent(key)}`;
}

export async function whoAmI(): Promise<'gm' | 'none'> {
  try {
    const res = await gmFetch('/api/session/whoami');
    const body = (await res.json()) as { role: 'gm' | 'none' };
    if (body.role === 'gm') return 'gm';
    // A stored key may still be valid even if whoami ran before it was set
    return 'none';
  } catch {
    return 'none';
  }
}

export async function becomeGm(key: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/session/gm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key }),
  });
  const body = (await res.json()) as { ok: boolean; error?: string };
  if (body.ok) setGmKey(key);
  return body;
}

export async function joinRoom(code: string, name: string): Promise<{ ok: true; credentials: PlayerCredentials } | { ok: false; error: string }> {
  const res = await fetch('/api/table/join', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, name }),
  });
  const body = (await res.json()) as { ok: boolean; token?: string; roomCode?: string; error?: string; player?: { name: string } };
  if (!body.ok || !body.token) return { ok: false, error: body.error ?? 'Unknown room code.' };
  const credentials = { token: body.token, name: body.player?.name ?? name, roomCode: body.roomCode ?? code };
  setPlayerCredentials(credentials);
  return { ok: true, credentials };
}
