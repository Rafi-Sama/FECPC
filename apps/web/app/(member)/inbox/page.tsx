'use client';
import './inbox.styles.css';
import Link from 'next/link';
import { useState } from 'react';
import type { AppState, InboxTone } from '@fecpc/contracts';
import { Page } from '@/components/app/Shell';
import { useStore } from '@/components/app/Store';
import { InboxActions, sortInbox, TONES } from '@/components/app/Inbox';
import { relTime } from '@/components/app/shared/MarkdownEditor';

type Note = AppState['inbox'][number];
const FILTERS = [
  ['All', () => true],
  ['Unread', (n: Note, read: boolean) => !read],
  ['Needs you', (n: Note) => n.tone === 'urgent' || n.tone === 'action'],
  ['Updates', (n: Note) => n.tone === 'good' || n.tone === 'info'],
] as const;
type Filter = (typeof FILTERS)[number][0];

const ICON: Record<InboxTone, string> = {
  urgent:
    'M12 8v5M12 16h.01M10.3 3.9L2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  action: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9',
  good: 'M12 2l2.9 6.9 7.1.6-5.4 4.7 1.7 7-6.3-3.9-6.3 3.9 1.7-7L2 9.5l7.1-.6z',
  info: 'M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5',
};

/** Today / This week / Earlier, by when it happened; standing items (dues, open requests) count as today. */
function when(at?: string | null) {
  if (!at) return 'Today';
  const days = (Date.now() - Date.parse(at)) / 864e5;
  return days < 1 && new Date(at).toDateString() === new Date().toDateString()
    ? 'Today'
    : days < 7
      ? 'This week'
      : 'Earlier';
}

// Everything here is worked out on the server from real records (dues, decisions, announcements, requests from people).
export default function Inbox() {
  const { s, inbox, act } = useStore();
  const [filter, setFilter] = useState<Filter>('All');
  const isRead = (n: Note) => s.read.includes(n.id);
  const needs = (n: Note) => n.tone === 'urgent' || n.tone === 'action';
  const unread = inbox.filter((n) => !isRead(n)).length;
  const needUnread = inbox.filter((n) => needs(n) && !isRead(n)).length;
  const test = FILTERS.find((f) => f[0] === filter)![1];
  const shown = sortInbox(inbox, s.read).filter((n) => test(n, isRead(n)));
  const groups = ['Today', 'This week', 'Earlier']
    .map((g) => ({ g, items: shown.filter((n) => when(n.at) === g) }))
    .filter((x) => x.items.length);
  return (
    <Page
      title={
        <>
          {needUnread
            ? `${needUnread} ${needUnread === 1 ? 'thing needs' : 'things need'} you`
            : unread
              ? `${unread} unread`
              : 'You’re caught up'}
          <span className="acc">.</span>
        </>
      }
      aside={
        <button className="nt-btn" disabled={!unread} onClick={() => act('readAll')}>
          Mark all read
        </button>
      }
    >
      <div className="nt-page">
        <div className="nt-tabs">
          {/* `contents`: the tabs stay laid out in .nt-tabs, but the legend is not inside the tablist. */}
          <div className="contents" role="tablist" aria-label="Filter">
            {FILTERS.map(([label, f]) => (
              <button
                key={label}
                role="tab"
                aria-selected={filter === label}
                className={filter === label ? 'ntab on' : 'ntab'}
                onClick={() => setFilter(label)}
              >
                {label}
                <span className="n">{inbox.filter((n) => f(n, isRead(n))).length}</span>
              </button>
            ))}
          </div>
          <div className="nt-legend" aria-label="Notification colours">
            {(Object.keys(TONES) as InboxTone[]).map((t) => (
              <span key={t} data-tone={t}>
                <i aria-hidden />
                {TONES[t].label}
              </span>
            ))}
          </div>
        </div>

        {groups.map((x) => (
          <div key={x.g}>
            <p className="nt-day">{x.g}</p>
            <section className="nt-box">
              {x.items.map((n, i) => {
                const read = isRead(n);
                return (
                  <div
                    key={n.id}
                    className={`nt${n.tone === 'urgent' && !read ? ' urgent' : ''}`}
                    data-tone={n.tone}
                    style={{ animationDelay: `${i * 0.04}s` }}
                  >
                    <span className="nt-bar" />
                    <span className="nt-ico">
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden
                      >
                        <path d={ICON[n.tone]} />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <div className="nt-head">
                        {!read && <span className="udot" role="img" aria-label="Unread" />}
                        {/* Opening a notification reads it. */}
                        <Link
                          href={n.href}
                          className="ntitle"
                          data-unread={!read || undefined}
                          onClick={() =>
                            !read && void act('toggle', { list: 'read', id: n.id, on: true })
                          }
                        >
                          {n.text}
                        </Link>
                      </div>
                      <p className="nt-meta">
                        <b>{TONES[n.tone].label}</b> · {n.cat}
                        {n.at && (
                          <time dateTime={n.at} title={new Date(n.at).toLocaleString('en-GB')}>
                            {' '}
                            · {relTime(n.at)}
                          </time>
                        )}
                      </p>
                    </div>
                    <div className="nt-cta">
                      {n.actions?.length ? (
                        <InboxActions n={n} />
                      ) : (
                        <Link
                          className="nt-btn"
                          href={n.href}
                          onClick={() =>
                            !read && void act('toggle', { list: 'read', id: n.id, on: true })
                          }
                        >
                          Open
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          </div>
        ))}

        {groups.length === 0 && (
          <div className="nt-clear">
            <svg
              width="64"
              height="64"
              viewBox="0 0 64 64"
              fill="none"
              stroke="var(--tone-good)"
              strokeWidth="3"
              aria-hidden
            >
              <circle cx="32" cy="32" r="25" />
              <path d="M21 33l7 7 15-16" />
            </svg>
            <p>
              {filter === 'Needs you'
                ? 'Nothing needs you right now'
                : filter === 'Unread'
                  ? 'All read'
                  : 'All clear'}
            </p>
            <Link className="nt-btn" href="/today">
              Back to today
            </Link>
          </div>
        )}
      </div>
    </Page>
  );
}
