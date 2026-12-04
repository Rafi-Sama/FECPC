'use client';
// Pieces shared by the officer screens (Desk, People): underlined section tabs, the square checkbox and the side
// drawer. Styles live in components/app/ops.css.
import { useEffect } from 'react';
import { createPortal } from 'react-dom';

/** Section tabs with a count; a hot count is filled with the accent. */
export function OpsTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: readonly (readonly [T, number, boolean?])[];
  value: T;
  onChange: (t: T) => void;
  label: string;
}) {
  return (
    <div className="ws-tabs" role="tablist" aria-label={label}>
      {tabs.map(([t, n, hot]) => (
        <button
          key={t}
          className="ws-tab"
          role="tab"
          aria-selected={value === t}
          onClick={() => onChange(t)}
        >
          {t}
          {n > 0 && <span className={hot ? 'n hot' : 'n'}>{n}</span>}
        </button>
      ))}
    </div>
  );
}

export const Tick = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="3.5"
    aria-hidden="true"
  >
    <path d="M4 12l5 5L20 6" />
  </svg>
);

/** The square checkbox of the mockups, as a pressed button. */
export function Cbx({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      className="ws-cbx"
      aria-pressed={on}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {on && <Tick />}
    </button>
  );
}

/** Portalled into <main> (which carries the theme): the page's entry animation is a transform that would trap
 *  anything fixed inside it. */
export const portal = (n: React.ReactNode) =>
  createPortal(n, document.querySelector('main') ?? document.body);

/** A right-hand drawer: head, scrolling body, footer. Escape and the backdrop close it. */
export function Drawer({
  head,
  label,
  onClose,
  foot,
  children,
}: {
  head: React.ReactNode;
  label: string;
  onClose: () => void;
  foot?: React.ReactNode;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  return portal(
    <div
      className="td-scrim ws"
      role="presentation"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <aside className="td-drawer" role="dialog" aria-modal="true" aria-label={label}>
        <div className="td-head">
          {head}
          <button type="button" className="btn xs line td-x" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="td-body">{children}</div>
        {foot && <div className="td-foot">{foot}</div>}
      </aside>
    </div>,
  );
}

export const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 6e4);
  return m < 60
    ? `${Math.max(m, 1)} min ago`
    : m < 2880
      ? `${Math.round(m / 60)} h ago`
      : `${Math.round(m / 1440)} days ago`;
};
