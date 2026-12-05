'use client';
import './finance.styles.css';
// Finance → a member's thread with the treasurer. The member opens it from My dues; whoever verifies payments answers
// from the Messages tab. Opening a thread reads it on the server, which clears the matching inbox item.
// shortcut: the inbox badge catches up on the store's next sync (tab focus or 3 minutes), not instantly
import { useCallback, useEffect, useRef, useState } from 'react';
import { MemberFace } from '@/components/app/shared/MemberFace';
import { relTime } from '@/components/app/shared/MarkdownEditor';

type Msg = { id: number; mine: boolean; from: string; body: string; at: string; read: boolean };
type ThreadRow = {
  id: string;
  name: string;
  last: string;
  at: string;
  fromMember: boolean;
  unread: number;
};

async function call<T>(body: Record<string, unknown>): Promise<T | string> {
  const r = await fetch('/api/members', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!r) return 'You seem to be offline.';
  if (!r.ok)
    return (
      ((await r.json().catch(() => null)) as { error?: string } | null)?.error ??
      'That did not work.'
    );
  return (await r.json()) as T;
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/** One conversation: bubbles, day dividers, and a box to write in. `member` is omitted for your own thread. */
function Thread({ member, empty, quick }: { member?: string; empty: string; quick?: string[] }) {
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    const r = await call<Msg[]>({ action: 'financeThread', ...(member ? { member } : {}) });
    if (typeof r === 'string') setErr(r);
    else {
      setErr('');
      setMsgs((old) =>
        old && old.length === r.length && old.at(-1)?.id === r.at(-1)?.id ? old : r,
      );
    }
  }, [member]);
  useEffect(() => {
    setMsgs(null);
    void load();
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 15000);
    return () => clearInterval(t);
  }, [load]);
  // Newest at the bottom; only the log scrolls, never the page behind it.
  useEffect(() => {
    const el = end.current?.parentElement;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs]);
  const send = async (said = text) => {
    const body = said.trim();
    if (!body || busy) return;
    setBusy(true);
    const r = await call<Msg[]>({ action: 'financeMessage', body, ...(member ? { member } : {}) });
    setBusy(false);
    if (typeof r === 'string') return setErr(r);
    if (said === text) setText('');
    setMsgs(r);
  };
  return (
    <div className="chat">
      <div className="chat-log" aria-live="polite">
        {msgs === null ? (
          <p className="chat-note">{err || 'Loading…'}</p>
        ) : msgs.length === 0 ? (
          <p className="chat-note">{empty}</p>
        ) : (
          msgs.map((m, i) => (
            <div key={m.id} className="contents">
              {(i === 0 || day(msgs[i - 1]!.at) !== day(m.at)) && (
                <p className="chat-day">{day(m.at)}</p>
              )}
              <div className={m.mine ? 'chat-msg mine' : 'chat-msg'}>
                {!m.mine && (i === 0 || msgs[i - 1]!.mine || msgs[i - 1]!.from !== m.from) && (
                  <small className="chat-from">{m.from}</small>
                )}
                <p>{m.body}</p>
                <time dateTime={m.at} title={new Date(m.at).toLocaleString('en-GB')}>
                  {relTime(m.at)}
                  {m.mine && i === msgs.length - 1 && (m.read ? ' · read' : ' · sent')}
                </time>
              </div>
            </div>
          ))
        )}
        <div ref={end} />
      </div>
      {err && msgs !== null && (
        <p className="chat-err" role="alert">
          {err}
        </p>
      )}
      {quick && (
        <div className="chat-quick" role="group" aria-label="Quick replies">
          {quick.map((t) => (
            <button
              key={t}
              type="button"
              className="ws-chip"
              disabled={busy}
              onClick={() => void send(t)}
            >
              {t}
            </button>
          ))}
        </div>
      )}
      <form
        className="chat-box"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <textarea
          rows={1}
          value={text}
          maxLength={1000}
          aria-label="Message"
          placeholder="Write a message"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button
          type="submit"
          className="chat-send"
          disabled={!text.trim() || busy}
          aria-label="Send"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M4 12l16-8-6 16-3-7z" />
          </svg>
        </button>
      </form>
      <p className="chat-hint">
        Enter to send · Shift+Enter for a new line
        {text.length > 800 ? ` · ${1000 - text.length} left` : ''}
      </p>
    </div>
  );
}

/** My dues → "Message the treasurer": a compact chat panel over the page. */
export function TreasurerChat({
  treasurer,
  onClose,
}: {
  treasurer: { id: string; name: string };
  onClose: () => void;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <section className="chat-pop" role="dialog" aria-label={`Messages with ${treasurer.name}`}>
      <header className="chat-head">
        <MemberFace id={treasurer.id} name={treasurer.name} size={32} />
        <span className="min-w-0 flex-1">
          <b>{treasurer.name}</b>
          <small>Treasurer · payments and dues</small>
        </span>
        <button type="button" className="chat-x" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      <Thread empty="Ask about a payment, a due date or a receipt. The treasurer sees it in their inbox." />
    </section>
  );
}

/** Every member's thread with the treasurer, newest first; reloads every 20 seconds while the page is in view. */
export function useThreads() {
  const [rows, setRows] = useState<ThreadRow[] | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const r = await call<ThreadRow[]>({ action: 'financeThreads' });
    if (typeof r === 'string') setErr(r);
    else setRows(r);
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 20000);
    return () => clearInterval(t);
  }, [load]);
  return { rows, err, setRows };
}

/** Run → Treasury → Messages: every member's thread, the open conversation, and beside it what they owe and paid.
 *  `start` opens a member's thread, even one with no messages yet. */
export function MessagesTab({
  threads: { rows, err, setRows },
  start,
  about,
  quick,
}: {
  threads: ReturnType<typeof useThreads>;
  start?: { id: string; name: string } | null;
  about?: (id: string, name: string) => React.ReactNode;
  quick?: string[];
}) {
  const [open, setOpen] = useState<string | null>(start?.id ?? null);
  useEffect(() => {
    if (start) setOpen(start.id);
  }, [start]);
  const [q, setQ] = useState('');
  const shown = (rows ?? []).filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()));
  const waiting = (rows ?? []).filter((r) => r.fromMember).length;
  const cur = rows?.find((r) => r.id === open) ?? (start && start.id === open ? start : undefined);
  return (
    <section className={about ? 'chat-inbox wide' : 'chat-inbox'} data-open={open ? '' : undefined}>
      <aside className="chat-list">
        <header>
          <span>Messages</span>
          <small>{waiting ? `${waiting} waiting` : 'all answered'}</small>
        </header>
        <input
          type="search"
          className="chat-search"
          placeholder="Find a member"
          aria-label="Find a member"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {rows === null ? (
          <p className="chat-note">{err || 'Loading…'}</p>
        ) : shown.length === 0 ? (
          <p className="chat-note">
            {rows.length ? 'No member by that name.' : 'No messages from members yet.'}
          </p>
        ) : (
          <ul>
            {shown.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  aria-current={open === r.id || undefined}
                  onClick={() => {
                    setOpen(r.id);
                    setRows((x) => x && x.map((y) => (y.id === r.id ? { ...y, unread: 0 } : y)));
                  }}
                >
                  <MemberFace id={r.id} name={r.name} size={32} />
                  <span className="min-w-0 flex-1">
                    <b>{r.name}</b>
                    <small>
                      {r.fromMember ? '' : 'You: '}
                      {r.last}
                    </small>
                  </span>
                  <span className="chat-meta">
                    <time dateTime={r.at}>{relTime(r.at)}</time>
                    {r.unread > 0 ? (
                      <b className="chat-unread">{r.unread}</b>
                    ) : r.fromMember ? (
                      <i className="chat-wait">reply</i>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <div className="chat-pane">
        {cur ? (
          <>
            <header className="chat-head">
              <button
                type="button"
                className="chat-back"
                onClick={() => setOpen(null)}
                aria-label="Back to all messages"
              >
                ←
              </button>
              <MemberFace id={cur.id} name={cur.name} size={32} />
              <span className="min-w-0 flex-1">
                <b>{cur.name}</b>
                <small>member</small>
              </span>
            </header>
            <Thread key={cur.id} member={cur.id} empty="No messages yet." quick={quick} />
          </>
        ) : (
          <p className="chat-pick">Pick a conversation.</p>
        )}
      </div>
      {about && cur && <aside className="chat-about">{about(cur.id, cur.name)}</aside>}
    </section>
  );
}
