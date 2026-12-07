import { randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import type { SessionInfo, SessionPlayer } from '../types';

/**
 * Game session: one Game Master (GM) and any number of players.
 *
 * - The GM owns the workspace: creates and edits the map, events and timeline, and sets the turn.
 *   A request is GM when it comes from this machine (loopback) or carries the GM key
 *   (`X-GM-Key` header / `Authorization: Bearer <key>`). The key is printed at startup and can be
 *   fixed with the HEXMAP_GM_KEY environment variable.
 * - Players join with the room code and a name, and receive a player token. They only get the
 *   filtered player view (see services/playerView.ts), never the full workspace.
 * - A new room code disconnects every player (they must join again with the new code).
 */

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I

function generateRoomCode(): string {
  const bytes = randomBytes(6);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

interface PlayerRecord extends SessionPlayer {
  token: string;
  streams: number;
}

type SessionListener = (info: SessionInfo, event: { kicked?: string[] }) => void;

export class SessionStore {
  readonly gmKey: string = process.env.HEXMAP_GM_KEY?.trim() || randomBytes(12).toString('base64url');
  private roomCode = generateRoomCode();
  private players = new Map<string, PlayerRecord>(); // token -> player
  private listeners = new Set<SessionListener>();

  getInfo(): SessionInfo {
    return {
      roomCode: this.roomCode,
      players: [...this.players.values()].map(({ id, name, joinedAt, connected }) => ({
        id,
        name,
        joinedAt,
        connected,
      })),
    };
  }

  getRoomCode(): string {
    return this.roomCode;
  }

  isGmKey(candidate: string | undefined | null): boolean {
    if (!candidate) return false;
    const a = Buffer.from(candidate);
    const b = Buffer.from(this.gmKey);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  normalizeCode(code: string): string {
    return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  join(code: string, name: string): { token: string; player: SessionPlayer } {
    if (this.normalizeCode(code) !== this.roomCode) throw new Error('Unknown room code.');
    const cleanName = name.trim().slice(0, 40) || 'Player';
    const record: PlayerRecord = {
      id: randomUUID(),
      token: randomBytes(18).toString('base64url'),
      name: cleanName,
      joinedAt: new Date().toISOString(),
      connected: false,
      streams: 0,
    };
    this.players.set(record.token, record);
    this.emit({});
    return { token: record.token, player: { id: record.id, name: record.name, joinedAt: record.joinedAt, connected: false } };
  }

  getPlayer(token: string | undefined | null): SessionPlayer | null {
    if (!token) return null;
    return this.players.get(token) ?? null;
  }

  markStream(token: string, delta: 1 | -1) {
    const p = this.players.get(token);
    if (!p) return;
    p.streams = Math.max(0, p.streams + delta);
    const connected = p.streams > 0;
    if (connected !== p.connected) {
      p.connected = connected;
      this.emit({});
    }
  }

  removePlayer(playerId: string): boolean {
    for (const [token, p] of this.players) {
      if (p.id === playerId) {
        this.players.delete(token);
        this.emit({ kicked: [token] });
        return true;
      }
    }
    return false;
  }

  /** New room code; every current player is disconnected. */
  rotateRoomCode(): SessionInfo {
    const kicked = [...this.players.keys()];
    this.players.clear();
    this.roomCode = generateRoomCode();
    this.emit({ kicked });
    return this.getInfo();
  }

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: { kicked?: string[] }) {
    const info = this.getInfo();
    for (const l of this.listeners) l(info, event);
  }
}

export const sessionStore = new SessionStore();

/**
 * When the stdio MCP process is bridged to a running HTTP server, session tools
 * must act on that server's session (set by mcp/stdio.ts).
 */
export const sessionBridge: { baseUrl: string | null } = { baseUrl: null };
