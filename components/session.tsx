import React, { useState } from 'react';
import { LOCALES, t, useLocale } from '../i18n';
import { SessionInfo } from '../types';
import { becomeGm, joinRoom, PlayerCredentials } from '../services/sessionClient';
import { Modal } from './ui';
import {
  ChevronDownIcon,
  CopyIcon,
  CrownIcon,
  DeleteIcon,
  EyeIcon,
  GlobeIcon,
  KeyIcon,
  LogoIcon,
  ResetIcon,
  UsersIcon,
} from './icons';

// ---------------------------------------------------------------------------
// Language menu (header). Extensible: every locale registered in i18n/index.ts appears here.
// ---------------------------------------------------------------------------

export const LanguageMenu: React.FC<{ value: string; onChange: (locale: string) => void }> = ({ value, onChange }) => {
  const active = useLocale();
  const activeLabel = LOCALES.find((l) => l.code === active)?.label ?? active;
  // A native <select> is as wide as its longest option; show the short current choice instead and
  // lay the (invisible) select over it, so the header keeps its width in every language.
  return (
    <label
      className="relative flex items-center gap-1.5 px-2 py-1.5 text-sm text-slate-300 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
      title={t('Language')}
    >
      <GlobeIcon />
      <span className="font-medium uppercase">{value ? value : `${active} · ${t('Auto')}`}</span>
      <ChevronDownIcon />
      <select
        value={value || 'auto'}
        onChange={(e) => onChange(e.target.value === 'auto' ? '' : e.target.value)}
        className="absolute inset-0 opacity-0 cursor-pointer"
        aria-label={t('Language')}
      >
        <option value="auto">
          {t('Auto')} ({activeLabel})
        </option>
        {LOCALES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
};

// ---------------------------------------------------------------------------
// Entry screen: join a table with a room code, or become the Game Master
// ---------------------------------------------------------------------------

export const JoinScreen: React.FC<{
  initialRoom?: string;
  notice?: string | null;
  locale: string;
  onLocaleChange: (locale: string) => void;
  onJoined: (credentials: PlayerCredentials) => void;
  onGm: () => void;
}> = ({ initialRoom = '', notice, locale, onLocaleChange, onJoined, onGm }) => {
  const [code, setCode] = useState(initialRoom);
  const [name, setName] = useState('');
  const [gmKey, setGmKeyInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [gmError, setGmError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submitJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await joinRoom(code, name);
      if (result.ok) onJoined(result.credentials);
      else setError(t('That room code does not exist. Check it with your Game Master.'));
    } catch {
      setError(t('The game server is not reachable.'));
    } finally {
      setBusy(false);
    }
  };

  const submitGm = async (e: React.FormEvent) => {
    e.preventDefault();
    setGmError(null);
    try {
      const result = await becomeGm(gmKey.trim());
      if (result.ok) onGm();
      else setGmError(t('Wrong Game Master key.'));
    } catch {
      setGmError(t('The game server is not reachable.'));
    }
  };

  const inputClass =
    'w-full px-3 py-2.5 text-sm bg-slate-950 border border-slate-700 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500';

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100 flex flex-col">
      <header className="w-full max-w-5xl mx-auto flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2.5">
          <LogoIcon />
          <span className="text-lg font-bold tracking-tight text-white font-display">Hex Map Creator</span>
        </div>
        <LanguageMenu value={locale} onChange={onLocaleChange} />
      </header>
      <main className="flex-grow flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-4xl grid md:grid-cols-[1.4fr_1fr] gap-5">
          <form
            onSubmit={submitJoin}
            className="p-6 bg-slate-900/80 border border-slate-800 rounded-2xl space-y-4 shadow-2xl"
          >
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-lg bg-sky-950 text-sky-300">
                <UsersIcon />
              </span>
              <div>
                <h1 className="text-xl font-bold text-white">{t('Join a game')}</h1>
                <p className="text-sm text-slate-400">{t('Enter the room code your Game Master shared.')}</p>
              </div>
            </div>
            {notice && (
              <p className="px-3 py-2 text-sm text-amber-200 bg-amber-950/50 border border-amber-800/60 rounded-lg">
                {notice}
              </p>
            )}
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-400">{t('Room code')}</span>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="ABC234"
                autoFocus={!initialRoom}
                className={`${inputClass} font-mono text-lg tracking-[0.3em] uppercase`}
                maxLength={12}
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-400">{t('Your name')}</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('e.g., Ana the Scout')}
                autoFocus={Boolean(initialRoom)}
                className={inputClass}
                maxLength={40}
              />
            </label>
            {error && <p className="text-sm text-rose-300">{error}</p>}
            <button
              type="submit"
              disabled={busy || code.trim().length < 4}
              className="w-full py-2.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg"
            >
              {t('Join the table')}
            </button>
            <p className="text-xs text-slate-400">
              {t('Players see the map, the regions and the events the Game Master reveals, always on the current turn.')}
            </p>
          </form>

          <form
            onSubmit={submitGm}
            className="p-6 bg-slate-900/50 border border-slate-800 rounded-2xl space-y-4 self-start"
          >
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-lg bg-amber-950 text-amber-300">
                <CrownIcon />
              </span>
              <div>
                <h2 className="text-lg font-bold text-white">{t('Game Master')}</h2>
                <p className="text-sm text-slate-400">{t('Create the map and run the timeline.')}</p>
              </div>
            </div>
            <p className="text-sm text-slate-300">
              {t('On the computer running the server you are the Game Master automatically. From another device, enter the Game Master key printed in the server console.')}
            </p>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-400">{t('Game Master key')}</span>
              <input
                value={gmKey}
                onChange={(e) => setGmKeyInput(e.target.value)}
                type="password"
                autoComplete="off"
                className={`${inputClass} font-mono`}
              />
            </label>
            {gmError && <p className="text-sm text-rose-300">{gmError}</p>}
            <button
              type="submit"
              disabled={!gmKey.trim()}
              className="w-full flex items-center justify-center gap-2 py-2.5 text-sm font-semibold text-slate-100 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 rounded-lg"
            >
              <KeyIcon /> {t('Continue as Game Master')}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Room dialog (Game Master): code, invite link, players
// ---------------------------------------------------------------------------

export const RoomButton: React.FC<{ session: SessionInfo | null; onClick: () => void }> = ({ session, onClick }) => {
  const online = session?.players.filter((p) => p.connected).length ?? 0;
  return (
    <button
      type="button"
      onClick={onClick}
      title={t('Room code and players')}
      className="flex items-center gap-2 px-2.5 py-1.5 text-sm font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg whitespace-nowrap"
    >
      <UsersIcon className="w-4 h-4 text-sky-300" />
      <span className="font-mono tracking-wider text-white">{session?.roomCode ?? '······'}</span>
      <span className="text-xs text-slate-400 tabular-nums">
        {online === 1 ? t('1 online') : t('{n} online', { n: online })}
      </span>
    </button>
  );
};

export const SessionDialog: React.FC<{
  session: SessionInfo | null;
  gmKey: string | null;
  onClose: () => void;
  onRotate: () => void;
  onRemovePlayer: (playerId: string) => void;
  onPreview: () => void;
}> = ({ session, gmKey, onClose, onRotate, onRemovePlayer, onPreview }) => {
  const [copied, setCopied] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const link = session ? `${window.location.origin}/?room=${session.roomCode}` : '';

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      // Clipboard blocked: the text stays visible to copy by hand
    }
  };

  return (
    <Modal title={t('Game session')} onClose={onClose} closeOnBackdrop widthClass="max-w-lg">
      <div className="space-y-5">
        <section className="space-y-2">
          <p className="text-sm text-slate-300">
            {t('Players join from any device on this network with the room code, and follow your turn.')}
          </p>
          <div className="flex items-center gap-3">
            <span className="px-4 py-2 font-mono text-2xl font-bold tracking-[0.35em] text-white bg-slate-950 border border-slate-700 rounded-lg">
              {session?.roomCode}
            </span>
            <button
              type="button"
              onClick={() => session && copy(session.roomCode, 'code')}
              className="flex items-center gap-1.5 px-3 py-2 text-sm text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg"
            >
              <CopyIcon /> {copied === 'code' ? t('Copied') : t('Copy code')}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-grow min-w-0 truncate px-3 py-2 text-xs text-sky-200 bg-slate-950 border border-slate-800 rounded-lg">
              {link}
            </code>
            <button
              type="button"
              onClick={() => copy(link, 'link')}
              className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg"
            >
              <CopyIcon /> {copied === 'link' ? t('Copied') : t('Copy invite link')}
            </button>
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-white">
            {t('Players')} <span className="text-slate-400 font-normal">({session?.players.length ?? 0})</span>
          </h3>
          {session && session.players.length > 0 ? (
            <ul className="space-y-1.5 max-h-48 overflow-y-auto">
              {session.players.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-950/70 border border-slate-800 rounded-lg"
                >
                  <span className="flex items-center gap-2 text-sm text-slate-100">
                    <span
                      className={`w-2 h-2 rounded-full ${p.connected ? 'bg-emerald-400' : 'bg-slate-600'}`}
                      title={p.connected ? t('Online') : t('Offline')}
                    />
                    {p.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemovePlayer(p.id)}
                    aria-label={t('Remove {name}', { name: p.name })}
                    className="p-1.5 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-800"
                  >
                    <DeleteIcon />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-400">{t('Nobody has joined yet.')}</p>
          )}
        </section>

        <section className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={onPreview}
            className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-violet-100 bg-violet-950/60 hover:bg-violet-900/60 border border-violet-700/60 rounded-lg"
          >
            <EyeIcon /> {t('Preview as player')}
          </button>
          <button
            type="button"
            onClick={onRotate}
            className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg"
            title={t('Everyone at the table is disconnected and must join with the new code.')}
          >
            <ResetIcon /> {t('New room code')}
          </button>
        </section>

        {gmKey && (
          <section className="pt-3 border-t border-slate-800 space-y-1.5">
            <p className="text-xs text-slate-400">
              {t('To run the game from another device, use the Game Master key:')}
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-grow px-3 py-1.5 text-xs font-mono text-amber-200 bg-slate-950 border border-slate-800 rounded-lg">
                {showKey ? gmKey : '•'.repeat(16)}
              </code>
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="px-2.5 py-1.5 text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg"
              >
                {showKey ? t('Hide') : t('Show')}
              </button>
            </div>
          </section>
        )}
      </div>
    </Modal>
  );
};
