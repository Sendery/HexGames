import React, { useCallback, useEffect, useState } from 'react';
import App from './App';
import PlayerApp from './components/PlayerApp';
import BoardScreen from './components/board/BoardScreen';
import { JoinScreen } from './components/session';
import { loadStoredLocale, setLocale, storeLocale, useLocale } from './i18n';
import {
  getGmKey,
  getPlayerCredentials,
  PlayerCredentials,
  setGmKey,
  setPlayerCredentials,
  whoAmI,
  becomeGm,
} from './services/sessionClient';

type Seat = { kind: 'loading' } | { kind: 'gm' } | { kind: 'player'; credentials: PlayerCredentials } | { kind: 'join' };

/**
 * Decides who is using this browser:
 * - `?screen=board` → only the board, full screen, for a projector (same rights as the Game Master app).
 * - `?room=CODE` (or a saved player seat in this tab) → player view.
 * - The machine running the server, or a valid Game Master key → Game Master app.
 * - Otherwise → join screen (room code, or Game Master key).
 */
const Root: React.FC = () => {
  const locale = useLocale();
  const roomParam = new URLSearchParams(window.location.search).get('room')?.toUpperCase() ?? '';
  const [seat, setSeat] = useState<Seat>({ kind: 'loading' });
  const [notice, setNotice] = useState<string | null>(null);
  const [localePref, setLocalePref] = useState(loadStoredLocale);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = getPlayerCredentials();
      if (saved && (!roomParam || saved.roomCode === roomParam)) {
        if (!cancelled) setSeat({ kind: 'player', credentials: saved });
        return;
      }
      if (roomParam) {
        if (!cancelled) setSeat({ kind: 'join' });
        return;
      }
      if ((await whoAmI()) === 'gm') {
        if (!cancelled) setSeat({ kind: 'gm' });
        return;
      }
      const key = getGmKey();
      if (key && (await becomeGm(key)).ok) {
        if (!cancelled) setSeat({ kind: 'gm' });
        return;
      }
      if (key) setGmKey(null);
      if (!cancelled) setSeat({ kind: 'join' });
    })();
    return () => {
      cancelled = true;
    };
  }, [roomParam]);

  /** Per-device language choice ('' = follow the browser). */
  const changeDeviceLocale = useCallback((pref: string) => {
    storeLocale(pref);
    setLocalePref(pref);
    setLocale(pref);
  }, []);

  const leaveTable = useCallback((message?: string) => {
    setPlayerCredentials(null);
    setNotice(message ?? null);
    setSeat({ kind: 'join' });
  }, []);

  if (seat.kind === 'loading') return <div className="min-h-screen" />;

  // Remount on language change so every label (including memoised ones) is re-translated.
  if (seat.kind === 'player') {
    return (
      <PlayerApp
        key={locale}
        credentials={seat.credentials}
        locale={localePref}
        onLocaleChange={changeDeviceLocale}
        onLeave={leaveTable}
      />
    );
  }
  if (seat.kind === 'join') {
    return (
      <JoinScreen
        key={locale}
        initialRoom={roomParam || getPlayerCredentials()?.roomCode || ''}
        notice={notice}
        locale={localePref}
        onLocaleChange={changeDeviceLocale}
        onJoined={(credentials) => {
          setNotice(null);
          setSeat({ kind: 'player', credentials });
        }}
        onGm={() => setSeat({ kind: 'gm' })}
      />
    );
  }
  if (new URLSearchParams(window.location.search).get('screen') === 'board') return <BoardScreen key={locale} />;
  return <App key={locale} onDeviceLocaleChange={changeDeviceLocale} />;
};

export default Root;
