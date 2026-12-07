import React, { useEffect, useId, useRef } from 'react';
import { CloseIcon } from './icons';
import { t } from '../i18n';


// ---------------------------------------------------------------------------
// Modal: accessible dialog with focus trap, Escape handling and opt-in backdrop close
// ---------------------------------------------------------------------------

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** Close when the dimmed backdrop is clicked. Off for forms so typing is never lost. */
  closeOnBackdrop?: boolean;
  /** Intercept Escape (return true to stop the modal from closing). */
  onEscape?: () => boolean | void;
  widthClass?: string;
  hideTitle?: boolean;
}

export const Modal: React.FC<ModalProps> = ({
  title,
  onClose,
  children,
  closeOnBackdrop = false,
  onEscape,
  widthClass = 'max-w-lg',
  hideTitle = false,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  const onEscapeRef = useRef(onEscape);
  onCloseRef.current = onClose;
  onEscapeRef.current = onEscape;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    // Respect React's autoFocus (already applied by the time this effect runs)
    if (!panel?.contains(document.activeElement)) {
      const first = panel?.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? panel)?.focus();
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (onEscapeRef.current?.()) return;
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null
      );
      if (items.length === 0) return;
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      previouslyFocused?.focus?.();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center z-50 p-4"
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`bg-slate-900 rounded-xl p-6 w-full ${widthClass} max-h-[90vh] overflow-y-auto border border-slate-700 shadow-2xl focus:outline-none`}
      >
        <h2 id={titleId} className={hideTitle ? 'sr-only' : 'text-lg font-bold text-white mb-4'}>
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Confirm dialog
// ---------------------------------------------------------------------------

export interface ConfirmRequest {
  title: string;
  message: React.ReactNode;
  confirmLabel: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
}

export const ConfirmDialog: React.FC<{ request: ConfirmRequest; onClose: () => void }> = ({
  request,
  onClose,
}) => (
  <Modal title={request.title} onClose={onClose} closeOnBackdrop widthClass="max-w-md">
    <div className="text-sm text-slate-300 space-y-2">{request.message}</div>
    <div className="mt-6 flex justify-end gap-2">
      <button
        type="button"
        onClick={onClose}
        className="px-4 py-2 text-sm font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg"
      >
        {t('Cancel')}</button>
      <button
        type="button"
        autoFocus
        onClick={() => {
          request.onConfirm();
          onClose();
        }}
        className={`px-4 py-2 text-sm font-semibold text-white rounded-lg ${
          request.tone === 'danger' ? 'bg-rose-600 hover:bg-rose-500' : 'bg-sky-600 hover:bg-sky-500'
        }`}
      >
        {request.confirmLabel}
      </button>
    </div>
  </Modal>
);

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  id: number;
  message: string;
  tone?: 'info' | 'success' | 'warning' | 'agent';
  action?: ToastAction;
}

export type Notify = (message: string, options?: Omit<Toast, 'id' | 'message'>) => void;

const TOAST_TONE: Record<NonNullable<Toast['tone']>, string> = {
  info: 'border-slate-700',
  success: 'border-emerald-600/70',
  warning: 'border-amber-500/70',
  agent: 'border-violet-500/70',
};

export const ToastStack: React.FC<{ toasts: Toast[]; onDismiss: (id: number) => void }> = ({
  toasts,
  onDismiss,
}) => (
  <div
    className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[60] flex flex-col items-center gap-2 pointer-events-none"
    role="status"
    aria-live="polite"
  >
    {toasts.map((toast) => (
      <div
        key={toast.id}
        className={`pointer-events-auto flex items-center gap-4 pl-4 pr-2 py-2 bg-slate-900/95 backdrop-blur-sm border ${
          TOAST_TONE[toast.tone ?? 'info']
        } rounded-lg shadow-xl text-sm text-slate-100`}
      >
        {toast.tone === 'agent' && (
          <span className="text-xs font-semibold text-violet-300 uppercase tracking-wide">{t('Agent')}</span>
        )}
        <span>{toast.message}</span>
        {toast.action && (
          <button
            type="button"
            onClick={() => {
              toast.action!.run();
              onDismiss(toast.id);
            }}
            className="px-2.5 py-1 text-sm font-semibold text-sky-300 hover:text-sky-200 hover:bg-slate-800 rounded-md"
          >
            {toast.action.label}
          </button>
        )}
        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          aria-label={t('Dismiss notification')}
          className="p-1 text-slate-400 hover:text-white rounded-md"
        >
          <CloseIcon className="w-4 h-4" />
        </button>
      </div>
    ))}
  </div>
);

// ---------------------------------------------------------------------------
// Tabs (segmented control with tablist semantics)
// ---------------------------------------------------------------------------

export interface TabItem<T extends string> {
  id: T;
  label: React.ReactNode;
  badge?: React.ReactNode;
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  size = 'md',
  stretch = false,
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  size?: 'sm' | 'md';
  stretch?: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const nextIdx = (idx + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
    onChange(items[nextIdx].id);
    refs.current[nextIdx]?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`${stretch ? 'flex' : 'inline-flex'} items-center gap-1 p-1 bg-slate-950/80 border border-slate-800 rounded-lg`}
    >
      {items.map((item, idx) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => onKeyDown(e, idx)}
            className={`${stretch ? 'flex-1' : ''} flex items-center justify-center gap-1.5 rounded-md font-semibold transition-colors whitespace-nowrap ${
              size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm'
            } ${selected ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}
          >
            {item.label}
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Keyboard shortcuts help
// ---------------------------------------------------------------------------

const SHORTCUTS: { group: string; items: [string, string][] }[] = [
  {
    group: 'Map tools',
    items: [
      ['1 / 2 / 3', 'Inspect · Pan · Measure'],
      ['Space + drag', 'Pan temporarily (or middle mouse / Shift + drag)'],
      ['Mouse wheel', 'Zoom at the cursor'],
      ['+ / − / 0', 'Zoom in · Zoom out · Fit map'],
      ['Arrow keys', 'Move the selected hex'],
      ['Enter', 'Open the events of the selected hex'],
      ['Esc', 'Clear selection / measurement, stop painting'],
    ],
  },
  {
    group: 'Timeline',
    items: [
      ['[ / ]', 'Previous · next turn'],
      ['P', 'Play / pause'],
      ['A', 'Toggle all turns / by turn'],
    ],
  },
  {
    group: 'General',
    items: [
      ['Ctrl + Z', 'Undo'],
      ['Ctrl + Shift + Z', 'Redo'],
      ['?', 'Show this help'],
    ],
  },
];

export const ShortcutsDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <Modal title={t('Keyboard shortcuts')} onClose={onClose} closeOnBackdrop widthClass="max-w-xl">
    <div className="grid sm:grid-cols-2 gap-x-8 gap-y-5">
      {SHORTCUTS.map((group) => (
        <section key={group.group} className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{t(group.group)}</h3>
          <dl className="space-y-1.5">
            {group.items.map(([keys, desc]) => (
              <div key={keys} className="flex items-start justify-between gap-3 text-sm">
                <dt>
                  <kbd className="px-1.5 py-0.5 font-mono text-xs text-slate-100 bg-slate-800 border border-slate-700 rounded">
                    {t(keys)}
                  </kbd>
                </dt>
                <dd className="text-slate-300 text-right">{t(desc)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
    <p className="mt-5 text-xs text-slate-400">
      {t('Everything here can also be done by an AI agent through the MCP server (')}<code>POST /mcp</code> {t('or')}{' '}
      <code>npm run mcp</code>).
    </p>
  </Modal>
);
