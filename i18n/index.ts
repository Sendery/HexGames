import { useSyncExternalStore } from 'react';
import { es } from './es';

/**
 * Lightweight i18n.
 *
 * Keys are the English source strings (gettext style): `t('Add event')`.
 * English needs no dictionary; every other language maps English -> translation.
 * Missing keys fall back to English, so a partial translation never breaks the UI.
 *
 * Add a language:
 *   1. Create `i18n/<code>.ts` exporting a `Dictionary` (copy `es.ts` and translate the values).
 *   2. Register it in `LOCALES` below.
 *   3. Run `npm run i18n:check` to list missing or unused keys.
 *
 * Placeholders use braces: t('Turn {n}', { n: 3 }).
 */

export type Dictionary = Record<string, string>;

export interface LocaleDefinition {
  code: string;
  /** Name of the language in that language (shown in the language menu). */
  label: string;
  dict: Dictionary;
}

export const LOCALES: LocaleDefinition[] = [
  { code: 'en', label: 'English', dict: {} },
  { code: 'es', label: 'Español', dict: es },
];

export const DEFAULT_LOCALE = 'en';
const STORAGE_KEY = 'hex-map-creator-locale';

const isSupported = (code: string | null | undefined): code is string =>
  !!code && LOCALES.some((l) => l.code === code);

/** Best guess from the browser languages ("auto"). */
export function detectLocale(): string {
  if (typeof navigator === 'undefined') return DEFAULT_LOCALE;
  for (const lang of navigator.languages ?? [navigator.language]) {
    const base = lang?.toLowerCase().split('-')[0];
    if (isSupported(base)) return base;
  }
  return DEFAULT_LOCALE;
}

/** Resolve a stored preference ('' = auto) to a supported locale code. */
export function resolveLocale(preference: string | null | undefined): string {
  return isSupported(preference) ? preference : detectLocale();
}

let currentLocale = DEFAULT_LOCALE;
let currentDict: Dictionary = {};
const listeners = new Set<() => void>();

export function getLocale(): string {
  return currentLocale;
}

/** Switch the interface language ('' or 'auto' = follow the browser). */
export function setLocale(preference: string | null | undefined): void {
  const next = resolveLocale(preference === 'auto' ? '' : preference);
  if (next === currentLocale) return;
  currentLocale = next;
  currentDict = LOCALES.find((l) => l.code === next)?.dict ?? {};
  if (typeof document !== 'undefined') document.documentElement.lang = next;
  listeners.forEach((fn) => fn());
}

/** Per-device preference ('' = auto). */
export function loadStoredLocale(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function storeLocale(preference: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, preference);
  } catch {
    // Storage unavailable: the choice lasts for this page only
  }
}

/** Translate an English source string, filling {placeholders}. */
export function t(key: string, params?: Record<string, string | number>): string {
  const template = currentDict[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    params[name] !== undefined ? String(params[name]) : match
  );
}

/** Re-render on language change. Returns the active locale code. */
export function useLocale(): string {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => currentLocale,
    () => currentLocale
  );
}

setLocale(loadStoredLocale());
