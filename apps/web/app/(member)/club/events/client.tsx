'use client';
import './events.styles.css';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Page, Seg } from '@/components/app/Shell';
import { useCanLeave } from '@/components/app/SaveBar';
import { useTab } from '@/lib/useTab';
import { EventsCalendar } from '@/components/app/events/EventsExtra';
import { useStore } from '@/components/app/Store';
import { useMore } from '@/components/site/More';
import { HighlightMatch } from '@/components/app/alumni/HighlightMatch';
import { MemberFace } from '@/components/app/shared/MemberFace';
import { can, EVENT_TYPES, xpRates, type ClubEvent } from '@fecpc/contracts';
import { fmtDate } from '@fecpc/content/site';
import {
  bannerStyle,
  clubNow,
  eventBadgeStatus,
  fmtWhen,
  isOver as over,
  eventsQuery,
  useEventsQuery,
} from '@/lib/events';

const TAGS = ['All', ...EVENT_TYPES] as const;
const WHEN = { 'Any time': 0, 'Next 7 days': 7, 'Next 30 days': 30 } as const;
const ONLY = ['Sign-up open', 'Free', 'Seats left'] as const;
const PAST_ONLY = ['Free'] as const;

export default function EventsPage({
  upcoming,
  all: allFirst,
}: {
  upcoming?: ClubEvent[];
  all?: ClubEvent[];
}) {
  const { s } = useStore();
  const organiser = !!can(s.roles, 'event.publish');
  const tabs = ['Upcoming', 'Mine', 'Past', 'Calendar'] as const;
  const [tab, setTab] = useTab<(typeof tabs)[number]>('/club/events', {
    Upcoming: '',
    Mine: 'mine',
    Past: 'past',
    Calendar: 'calendar',
  });
  const canLeave = useCanLeave();
  const [tag, setTag] = useState<(typeof TAGS)[number]>('All');
  const [q, setQ] = useState('');
  const [when, setWhen] = useState<keyof typeof WHEN>('Any time');
  const [only, setOnly] = useState<(typeof ONLY)[number][]>([]);
  // The server sends what is still to come (the first tab); every event, past ones included, loads on the first
  // visit to another tab. Without a server copy, the upcoming list loads here.
  const [all, setAll] = useState<ClubEvent[] | null | undefined>(allFirst);
  // The server sends one screen of upcoming events; the rest loads when the member asks for more, filters or
  // searches (loading it unasked was a long task on every visit).
  const [full, setFull] = useState(!upcoming);
  const soon = useEventsQuery<ClubEvent[]>(
    full ? { action: 'list', upcoming: true } : { action: 'list', upcoming: true, limit: 24 },
    full ? undefined : upcoming,
  );
  useEffect(() => {
    if (tab !== 'Upcoming' && all === undefined)
      void eventsQuery<ClubEvent[]>({ action: 'list' }).then(setAll);
  }, [tab, all]);
  const data = tab === 'Upcoming' ? soon.data : all;
  const events = useMemo(() => data ?? [], [data]);
  const query = q.trim().toLowerCase();
  useEffect(() => {
    if (query || tag !== 'All' || when !== 'Any time' || only.length) setFull(true);
  }, [query, tag, when, only]);
  const listed = tab === 'Upcoming' || tab === 'Past';
  const days = WHEN[when];
  const until = days && tab === 'Upcoming' ? clubNow(-days * 864e5) : null;
  // sign-up and seats mean nothing once an event is over
  const toggles: readonly (typeof ONLY)[number][] = tab === 'Past' ? PAST_ONLY : ONLY;

  const list = useMemo(() => {
    const on = only.filter((o) => toggles.includes(o));
    return events
      .filter(
        (e) =>
          (tab === 'Mine'
            ? e.mine.some((x) => x.status !== 'cancelled')
            : tab === 'Past'
              ? over(e)
              : !over(e)) &&
          (tag === 'All' || e.type === tag) &&
          (!until || e.startsAt <= until) &&
          (!on.includes('Sign-up open') ||
            (e.mode === 'platform' ? e.regOpen : e.status === 'open')) &&
          (!on.includes('Free') || e.fee === 0) &&
          (!on.includes('Seats left') || e.seats === null || e.taken < e.seats) &&
          (!query || `${e.title} ${e.about} ${e.place} ${e.type}`.toLowerCase().includes(query)),
      )
      .sort((a, b) => (tab === 'Upcoming' ? 1 : -1) * a.startsAt.localeCompare(b.startsAt));
  }, [events, tab, tag, query, until, only, toggles]);
  const [shown, more] = useMore(list, 24);

  return (
    <Page
      title={
        <>
          Events<span className="acc">.</span>
        </>
      }
      aside={
        <div className="row ev-head-actions items-center [--g:8px]">
          {/* Phones: the sections fold into one dropdown beside the title. */}
          <select
            className="input sm hidden max-[641px]:block"
            aria-label="Section"
            value={tab}
            onChange={(e) => canLeave() && setTab(e.target.value as typeof tab)}
          >
            {tabs.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <div className="max-[641px]:hidden">
            <Seg tabs={tabs} value={tab} onChange={setTab} label="Event sections" />
          </div>
          {organiser && (
            <Link className="btn sm b" href="/club/events/new">
              + New event
            </Link>
          )}
        </div>
      }
    >
      {listed && (
        <div className="ev-filter flex-wrap">
          <label className="mf-search ev-search">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden
            >
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-4-4" />
            </svg>
            <input
              type="search"
              className="member-filter-ctrl"
              aria-label="Search events"
              placeholder="Search events, places, topics"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <select
            className="member-filter-ctrl ev-sel"
            aria-label="Type"
            value={tag}
            onChange={(e) => setTag(e.target.value as (typeof TAGS)[number])}
          >
            {TAGS.map((t) => (
              <option key={t} value={t}>
                {t === 'All' ? 'All types' : t}
              </option>
            ))}
          </select>
          {tab === 'Upcoming' && (
            <select
              className="member-filter-ctrl ev-sel"
              aria-label="When"
              value={when}
              onChange={(e) => setWhen(e.target.value as keyof typeof WHEN)}
            >
              {Object.keys(WHEN).map((w) => (
                <option key={w}>{w}</option>
              ))}
            </select>
          )}
          <div className="ev-toggles" role="group" aria-label="Only show">
            {toggles.map((o) => (
              <button
                key={o}
                type="button"
                aria-pressed={only.includes(o)}
                onClick={() =>
                  setOnly(only.includes(o) ? only.filter((x) => x !== o) : [...only, o])
                }
              >
                {o}
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'Calendar' && <EventsCalendar events={events} />}
      {tab === 'Mine' && data !== undefined && <MineTab events={events} />}
      {listed && (
        <div className="[display:grid] gap-5 items-stretch grid-cols-[repeat(auto-fill,_minmax(min(100%,_280px),_1fr))]">
          {shown.map((e, i) => {
            const left = e.seats === null ? null : Math.max(0, e.seats - e.taken);
            const past = tab === 'Past';
            const went = s.present.includes(e.id);
            const status = past ? pastStatus(e, went) : cardStatus(e, left);
            const day = new Date(`${e.startsAt.slice(0, 10)}T00:00`);
            const going = e.going ?? [];
            return (
              <Link
                key={e.id}
                href={`/club/events/${e.id}`}
                className={past ? 'evc past' : 'evc'}
                style={{ '--i': i % 24 } as React.CSSProperties}
              >
                <div className="evc-ban ev-ban" data-type={e.type} style={bannerStyle(e.banner)}>
                  <span className="evc-type">{e.type}</span>
                  <span className="evc-status" style={{ background: status[1], color: status[2] }}>
                    {status[0]}
                  </span>
                  <span className="evc-date">
                    <small>{day.toLocaleString('en', { month: 'short' })}</small>
                    <b>{day.getDate()}</b>
                  </span>
                </div>
                <div className="evc-body">
                  <h2>
                    <HighlightMatch text={e.title} query={q} />
                  </h2>
                  {past ? (
                    <>
                      <p className="evc-meta">
                        {e.place || 'Venue TBA'} · {e.arrived ?? 0} attended
                      </p>
                      {went && (
                        <span className="btn sm evc-cta">
                          {e.certs ? 'Certificate ↓' : 'Feedback & certificate'}
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="evc-meta">
                        <span>
                          {day.toLocaleString('en', { weekday: 'short' })} ·{' '}
                          {e.startsAt.slice(11, 16)}
                        </span>
                        <span>{e.place || 'Venue TBA'}</span>
                      </p>
                      <p className="evc-going">
                        {going.length > 0 && (
                          <span>
                            {going.map((g) => (
                              <MemberFace
                                key={g.id}
                                id={g.id}
                                name={g.name}
                                size={20}
                                fg="#0F6E37"
                                bg="#0F6E3726"
                              />
                            ))}
                          </span>
                        )}
                        {going.length
                          ? `${going[0]!.name}${e.taken > 1 ? ` +${e.taken - 1}` : ''} ${over(e) ? 'went' : 'going'}`
                          : 'be the first'}
                      </p>
                      <div className="evc-foot">
                        <span className="evc-bar">
                          <i
                            style={{
                              width: e.seats ? `${Math.min(100, (100 * e.taken) / e.seats)}%` : 0,
                            }}
                          />
                        </span>
                        <span>
                          {e.mode === 'form'
                            ? 'Google Form'
                            : left === null
                              ? 'open seating'
                              : `${left} of ${e.seats} left`}
                        </span>
                        <strong>{e.fee > 0 ? `৳${e.fee}` : 'Free'}</strong>
                      </div>
                    </>
                  )}
                </div>
              </Link>
            );
          })}
          {data !== undefined && list.length === 0 && <p className="empty">Nothing matches.</p>}
        </div>
      )}
      {listed && more}
      {tab === 'Upcoming' && !full && events.length >= 24 && (
        <button
          type="button"
          className="btn sm line self-center mt-4"

          onClick={() => setFull(true)}
        >
          Show all upcoming events
        </button>
      )}
    </Page>
  );
}

// The redesign's corner badge colours: [word, background, text].
const GOOD = 'var(--tone-good)',
  YELLOW = '#FFD23F',
  BLACK = '#0B0B0B',
  WHITE = '#FFFFFF';

/** The card's corner word: the member's own sign-up first, else whether there is room. */
function cardStatus(e: ClubEvent, left: number | null): [string, string, string] {
  const mine = e.mine.filter((x) => x.status !== 'cancelled').at(-1);
  if (mine?.status === 'approved')
    return [e.status === 'completed' && e.certs ? 'Certificates' : 'Going', GOOD, WHITE];
  if (mine?.status === 'pending') return [e.fee > 0 ? 'Pay to confirm' : 'Applied', YELLOW, BLACK];
  if (mine?.status === 'rejected') return ['Declined', 'var(--tone-urgent)', WHITE];
  if (e.status === 'cancelled') return ['Cancelled', 'var(--tone-urgent)', WHITE];
  if (over(e)) return ['Ended', BLACK, WHITE];
  if (!e.regOpen && !(e.mode === 'form' && e.status === 'open'))
    return [eventBadgeStatus(e).replace('Registration closed', 'Closed'), BLACK, WHITE];
  if (left === 0) return ['Full', BLACK, WHITE];
  if (left !== null && left <= 5) return [`${left} seat${left > 1 ? 's' : ''} left`, BLACK, YELLOW];
  return ['Open', WHITE, BLACK];
}

/** A past card's corner word: whether the member came. */
function pastStatus(e: ClubEvent, went: boolean): [string, string, string] {
  if (went) return ['Went', GOOD, WHITE];
  if (e.status === 'cancelled') return ['Cancelled', 'var(--tone-urgent)', WHITE];
  const mine = e.mine.at(-1);
  return [mine?.status === 'cancelled' ? 'Withdrew' : 'Missed', BLACK, WHITE];
}

const CLOCK = (ms: number) => {
  const t = Math.max(0, Math.floor(ms / 1000)),
    p = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(t / 86400)}d ${p(Math.floor(t / 3600) % 24)}h ${p(Math.floor(t / 60) % 60)}m ${p(t % 60)}s`;
};
// Club-local `YYYY-MM-DDTHH:MM` strings share a zone, so their difference is real time.
const untilStart = (startsAt: string) =>
  Date.parse(`${startsAt}:00Z`) - Date.parse(`${clubNow()}:00Z`) - (Date.now() % 60000);

/** The Mine tab: every sign-up with its next step, the next event the member holds a seat for, and their record. */
function MineTab({ events }: { events: ClubEvent[] }) {
  const { s } = useStore();
  const rows = events
    .flatMap((e) => e.mine.map((x) => ({ e, x })))
    .sort((a, b) => b.x.at.localeCompare(a.x.at));
  const [shown, more] = useMore(rows, 10);
  const rates = xpRates(s.kv);
  const attended = events.filter((e) => s.present.includes(e.id)).length;
  const approved = rows.filter((r) => r.x.status === 'approved');
  const certs = approved.filter((r) => r.e.certs && s.present.includes(r.e.id)).length;
  const next = rows
    .filter((r) => (r.x.status === 'approved' || r.x.status === 'pending') && !over(r.e))
    .sort((a, b) => a.e.startsAt.localeCompare(b.e.startsAt))[0];
  const [, tick] = useState(0);
  useEffect(() => {
    if (!next) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [next]);
  if (!rows.length) return <p className="empty">You have not signed up for anything yet.</p>;
  return (
    <div className="ev-mine">
      <section className="ev-hist">
        <p className="ev-hist-head">
          <span>Registration history</span>
          <span>
            {approved.length} approved · {rows.length} total
          </span>
        </p>
        {shown.map(({ e, x }) => {
          const [word, tone, cta] = entryState(e, x.status, s.present.includes(e.id));
          return (
            <div key={x.id} className="ev-hrow">
              <div className="min-w-0">
                <Link href={`/club/events/${e.id}`}>{e.title}</Link>
                <small>
                  {e.roles.find((r) => r.id === x.roleId)?.title.toLowerCase() ?? 'participant'} ·
                  applied {fmtDate(x.at.slice(0, 10), { day: 'numeric', month: 'short' })} · event{' '}
                  {fmtWhen(e.startsAt).split(' · ')[0]}
                </small>
                {x.status === 'rejected' && x.reason && <small className="bad">{x.reason}</small>}
              </div>
              <span className="ev-hst" data-tone={tone}>
                {word}
              </span>
              {cta ? (
                <Link className="btn sm line" href={`/club/events/${e.id}`}>
                  {cta}
                </Link>
              ) : (
                <span />
              )}
            </div>
          );
        })}
        {more}
      </section>
      <aside>
        {next && (
          <section className="ev-next">
            <p className="ev-lbl">Next for you</p>
            <h2>{next.e.title}</h2>
            <small>
              {fmtWhen(next.e.startsAt)}
              {next.e.place && ` · ${next.e.place}`}
            </small>
            <strong>{CLOCK(untilStart(next.e.startsAt))}</strong>
            <Link className="btn sm b" href={`/club/events/${next.e.id}`}>
              {next.x.status === 'pending' && next.e.fee > 0
                ? `Pay ৳${next.e.fee} to confirm`
                : 'View event'}
            </Link>
          </section>
        )}
        <section className="ev-rec">
          <p className="ev-lbl">Your record</p>
          <div>
            <p>
              <b>{attended}</b>attended
            </p>
            <p>
              <b>{certs}</b>
              {certs === 1 ? 'certificate' : 'certificates'}
            </p>
            <p>
              <b>{attended * rates.attend + approved.length * rates.register}</b>event XP
            </p>
          </div>
        </section>
      </aside>
    </div>
  );
}

/** A history row's tag, its tone, and the next step if there is one. */
function entryState(
  e: ClubEvent,
  status: string,
  went: boolean,
): [string, 'good' | 'warn' | 'bad' | 'none', string | null] {
  if (status === 'cancelled') return ['Withdrawn', 'none', null];
  if (status === 'rejected') return ['Declined', 'bad', null];
  if (status === 'pending')
    return e.fee > 0 ? ['Payment due', 'warn', `Pay ৳${e.fee}`] : ['Pending', 'warn', null];
  if (!over(e)) return ['Approved', 'good', null];
  if (went) return ['Attended', 'good', e.certs ? 'Certificate' : 'Feedback'];
  return ['Missed', 'none', null];
}
