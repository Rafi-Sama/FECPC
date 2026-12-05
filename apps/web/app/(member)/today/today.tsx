'use client';
import './today.styles.css';
import {
  AnnouncementModal,
  type UnifiedAnnouncement,
} from '@/components/app/announcements/AnnouncementModal';
import { ProfileLink, useOpenProfile } from '@/components/app/shared/ProfileProvider';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useStore } from '@/components/app/Store';
import { HandleBox, recheck, useJudge, useSolved } from '@/components/app/Judge';
import { Onboarding } from '@/components/app/home/Onboarding';
import { SolveCheck, useDaily } from '@/components/app/home/Daily';
import { MemberFace } from '@/components/app/shared/MemberFace';
import { relTime } from '@/components/app/shared/MarkdownEditor';
import { cfUrl, owes } from '@fecpc/content/member-area';
import { fmtDate } from '@fecpc/content/site';
import { usePublicEvents } from '@/lib/events';
import {
  formatMilestoneTarget,
  LEVEL,
  level,
  quests,
  RANKS,
  rankFor,
  xpRates,
} from '@fecpc/contracts';

// Whole days from the member's local today to a YYYY-MM-DD date.
const daysTo = (iso: string) =>
  Math.round((Date.parse(iso) - Date.parse(new Date().toLocaleDateString('en-CA'))) / 864e5);
const dueIn = (d: number) =>
  d < 0
    ? `overdue by ${-d} day${d === -1 ? '' : 's'}`
    : d === 0
      ? 'due today'
      : `due in ${d} day${d === 1 ? '' : 's'}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const questLink = ['/train/sheets', '/club/wiki', '/club/community'];
const pad = (n: number) => String(n).padStart(2, '0');
const until = (ms: number, now: number) => {
  const s = Math.max(0, Math.floor((ms - now) / 1000));
  return s < 86400
    ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`
    : `in ${Math.round(s / 86400)}d`;
};
const Ico = ({ d, size = 14, w = 2 }: { d: string; size?: number; w?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={w}
    aria-hidden
  >
    <path d={d} />
  </svg>
);
const CLOCK = 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2';
const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** The streak flame: lit once the member checked in today, a dashed outline with an ember otherwise. */
function Flame({ lit }: { lit: boolean }) {
  const outer =
    'M32 3C36 13 47 20 49 32C51 45 44 57 32 59C20 57 13 47 15 36C16 28 21 24 24 17C26 24 27 28 30 30C29 21 30 11 32 3Z';
  return (
    <svg
      className={`td-flame${lit ? ' lit' : ''}`}
      width="58"
      height="58"
      viewBox="0 0 64 64"
      aria-hidden
    >
      <defs>
        <radialGradient id="fl-outer" cx="50%" cy="88%" r="80%">
          <stop offset="0" stopColor="#FFD23F" />
          <stop offset=".42" stopColor="#FF8A1F" />
          <stop offset=".78" stopColor="#E8430E" />
          <stop offset="1" stopColor="#A61B08" />
        </radialGradient>
        <radialGradient id="fl-mid" cx="50%" cy="88%" r="72%">
          <stop offset="0" stopColor="#FFF6C2" />
          <stop offset=".5" stopColor="#FFC23A" />
          <stop offset="1" stopColor="#FF7A1A" />
        </radialGradient>
        <radialGradient id="fl-core" cx="50%" cy="82%" r="65%">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset=".55" stopColor="#FFF4B8" />
          <stop offset="1" stopColor="#FFD23F" />
        </radialGradient>
        <filter id="fl-blur" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
      </defs>
      {lit ? (
        <g>
          <ellipse
            className="glow"
            cx="32"
            cy="40"
            rx="22"
            ry="21"
            fill="#FF7A1A"
            filter="url(#fl-blur)"
          />
          <path className="fg t1" d={outer} fill="url(#fl-outer)" />
          <path
            className="fg t2"
            d="M21 23C17 31 13 38 16 47C18 53 24 57 30 58C24 51 22 41 26 33Z"
            fill="#E8430E"
            opacity=".85"
          />
          <path
            className="fg t3"
            d="M32 17C35 25 42 31 42 42C42 51 37 57 32 57C27 57 22 52 23 45C24 39 28 36 29 30C31 34 32 36 34 37C33 31 33 24 32 17Z"
            fill="url(#fl-mid)"
          />
          <path
            className="fg t4"
            d="M32 33C34 39 38 43 38 48C38 53 35 56.5 32 56.5C29 56.5 26 53 26 49C26 45 30 41 32 33Z"
            fill="url(#fl-core)"
          />
          <circle
            className="sp"
            cx="28"
            cy="20"
            r="1.3"
            fill="#FFD23F"
            style={{ '--dx': '-5px' } as React.CSSProperties}
          />
          <circle
            className="sp"
            cx="36"
            cy="16"
            r="1"
            fill="#FF8A1F"
            style={{ '--dx': '6px', animationDelay: '.9s' } as React.CSSProperties}
          />
          <circle
            className="sp"
            cx="33"
            cy="22"
            r="1.1"
            fill="#FFF1A8"
            style={{ '--dx': '2px', animationDelay: '1.4s' } as React.CSSProperties}
          />
        </g>
      ) : (
        <g>
          <path
            d={outer}
            fill="none"
            stroke="var(--dim)"
            strokeWidth="1.8"
            strokeDasharray="3 3"
            strokeLinejoin="round"
          />
          <ellipse cx="32" cy="52" rx="5" ry="3" fill="#8A3A1A" opacity=".55" />
          <circle className="ember" cx="32" cy="51" r="1.6" fill="#FF7A1A" />
          <path
            className="smoke"
            d="M32 46C29 41 35 38 32 33C29 29 34 26 32 22"
            fill="none"
            stroke="var(--dim)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </g>
      )}
    </svg>
  );
}

export default function Today({
  up,
}: {
  up: { id: number; name: string; when: string; start: number; durationH: number }[];
}) {
  const { s, me, xp, act, sheets, news, members, counts, recentMilestones, giveKudos, syncJudges } =
    useStore();
  const XP = xpRates(s.kv);
  const { isSolved } = useSolved();
  const { data: cf } = useJudge();
  const daily = useDaily();
  const events = usePublicEvents();
  const [tags, setTags] = useState(false);
  const openProfile = useOpenProfile();
  // An announcement opens here, over Today; reading it marks it read as on Community.
  const [ann, setAnn] = useState<UnifiedAnnouncement | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // A ticking clock only while a round starts within a day; otherwise once a minute.
  const soon = up.some((c) => c.start - now < 864e5);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), soon ? 1000 : 60000);
    return () => clearInterval(t);
  }, [soon]);

  const owed = s.dues.filter((i) => owes(s.pay, i.id));
  const week = sheets.find((x) => x.kind === 'weekly');
  const weekDone = week?.problems.filter((p) => isSolved(p.id)).length ?? 0;
  const next = week?.problems.find((p) => !isSolved(p.id));
  const weekLeft = week?.week ? daysTo(week.week) + 7 : null;
  const people = counts.peopleCount; // same base as the Sheets page
  const clubAvg = week && people ? week.problems.reduce((a, p) => a + p.club, 0) / people : null;
  const unread = news.filter((a) => !s.read.includes(a.id));
  const streak = s.run,
    lv = level(xp);
  const q = quests(s),
    qn = q.filter((x) => x.done).length;
  const qxp = [XP.solve, XP.resource, XP.kudos];
  const last = cf?.contests?.[0];
  const upsolve = cf
    ? (cf.contests ?? []).flatMap((c) => c.problems).filter((p) => !isSolved(p.id)).length
    : 0;

  // Streak days this week: the run ends today once checked in, otherwise yesterday.
  const d = new Date(now);
  const today = (d.getDay() + 6) % 7;
  const end = s.checkin ? today : today - 1;
  const hour = d.getHours();
  const resetIn = Math.max(1, 24 - hour);

  // The member just above in club XP.
  const ranked = [...members].sort((a, b) => b.xp - a.xp);
  const myRank = ranked.findIndex((m) => m.id === me.id);
  const rival = myRank > 0 ? ranked[myRank - 1] : null;

  const nextRank = cf ? RANKS.find((r) => r.min > cf.rating) : undefined;
  const curRank = cf ? rankFor(cf.rating) : undefined;
  const hist = cf?.history.slice(-10) ?? [];
  const lo = Math.min(...hist),
    hi = Math.max(...hist);
  const spark = hist
    .map(
      (r, i) =>
        `${(i * 126) / Math.max(1, hist.length - 1)},${50 - ((r - lo) / Math.max(1, hi - lo)) * 44}`,
    )
    .join(' ');

  return (
    <div className="page today">
      <header className="td-head">
        <div className="td-hero">
          <div
            className={`td-flame-box${s.checkin ? ' lit' : ''}`}
            title={`Streak: ${plural(streak, 'day')}`}
          >
            <Flame lit={s.checkin} />
          </div>
          <div className="min-w-0">
            <p className="label">
              {d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}{' '}
              · Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'},{' '}
              {me.name.split(' ')[0]}
            </p>
            <h1 className="h2">
              {streak ? `${plural(streak, 'day')}.` : 'No streak yet.'}{' '}
              <span className="acc">
                {s.checkin
                  ? 'Safe until tomorrow.'
                  : streak
                    ? 'Don’t break it.'
                    : 'Light it today.'}
              </span>
            </h1>
          </div>
        </div>
        <div className="td-act">
          <div
            className="td-week"
            aria-label={`Streak days this week: ${Math.max(0, Math.min(streak, end + 1))}`}
          >
            {DAYS.map((l, i) => (
              <span
                key={i}
                className={`td-wk${i <= end && i > end - streak ? ' on' : ''}${i === today ? ' now' : ''}`}
                title={i === today ? 'Today' : undefined}
              >
                {l}
              </span>
            ))}
          </div>
          <button
            className={`btn td-ci${s.checkin ? ' done' : ''}`}
            disabled={s.checkin}
            onClick={() => act('checkin')}
          >
            {s.checkin ? '✓ Checked in' : `Check in · +${XP.checkin} XP`}
          </button>
        </div>
      </header>

      {owed.length > 0 && (
        <div className="alert">
          <span>
            <strong>৳{owed.reduce((a, i) => a + i.amount, 0)}</strong> across {owed.length} invoice
            {owed.length > 1 ? 's' : ''} · ৳{owed[0].amount} {dueIn(daysTo(owed[0].due))}
          </span>
          <Link href="/club/finance" className="btn xs line">
            Pay
          </Link>
        </div>
      )}

      <div className="td-grid">
        <section className="td-card strong s8" aria-labelledby="potd-h">
          <div className="td-potd-head">
            <div className="td-row">
              <h2 id="potd-h" className="td-h">
                Problems of the day
              </h2>
              <span className="td-chip-soft">
                <Ico d={CLOCK} size={12} />
                new in {resetIn}h
              </span>
            </div>
            <div className="td-row">
              <button
                className={`td-chip${tags ? ' on' : ''}`}
                aria-pressed={tags}
                title={tags ? 'Hide tags' : 'Show tags'}
                onClick={() => setTags(!tags)}
              >
                <Ico
                  d={
                    tags
                      ? 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z'
                      : 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM4 4l16 16'
                  }
                />
                Tags
              </button>
              <Link className="td-chip" href="/train/sheets">
                Weekly sheet →
              </Link>
            </div>
          </div>
          {daily.length ? (
            <div className="td-potds">
              {daily.map((p) => {
                const done = isSolved(p.id);
                const n = p.tier === 'Easy' ? 1 : p.tier === 'Medium' ? 2 : 3;
                return (
                  <article
                    key={p.id}
                    className={`potd td-potd${done ? ' done' : ''}`}
                    data-tier={p.tier}
                  >
                    <p className="td-tier">
                      <span aria-hidden>
                        {[1, 2, 3].map((k) => (
                          <i key={k} className={k <= n ? 'on' : ''} />
                        ))}
                      </span>
                      {p.tier} · {p.rating}
                    </p>
                    <h3>
                      <a className="td-open" href={cfUrl(p.id)} target="_blank" rel="noreferrer">
                        {p.name}
                      </a>
                    </h3>
                    <p className="td-mono">
                      {p.id} · +{XP.solve} XP
                    </p>
                    {tags && p.tags.length > 0 && (
                      <div className="td-tags">
                        {p.tags.map((t) => (
                          <span key={t} className="td-tag">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                    {done && (
                      <span className="td-stamp">
                        <span>Solved</span>
                      </span>
                    )}
                    <p className="td-mono td-club">{p.club} in club</p>
                    <div className="td-solve">
                      <SolveCheck id={p.id} className="btn sm w-full" />
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="body dim">This week&apos;s sheet is being built.</p>
          )}
        </section>

        <section className="td-card strong s4 flex flex-col" aria-labelledby="lvl-h">
          <div className="td-between">
            <h2 id="lvl-h" className="label">
              Level {lv.lv} · {lv.title}
            </h2>
            <Link className="td-more" href="/xp">
              XP log →
            </Link>
          </div>
          <p className="td-big">
            {(LEVEL - lv.into).toLocaleString('en-US')}
            <span> XP to level {lv.lv + 1}</span>
            <span className={`td-bonus${qn === 3 ? ' ok' : ''}`}>
              {q.map((x) => (
                <i key={x.id} className={x.done ? 'on' : ''} />
              ))}
              all three +{XP.quest}
            </span>
          </p>
          <div
            className="td-lvbar"
            role="progressbar"
            aria-label="Level progress"
            aria-valuenow={Math.round((lv.into / LEVEL) * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <i style={{ width: `${(lv.into / LEVEL) * 100}%` }} />
          </div>
          <div className="mt-5">
            {q.map((x, i) => (
              <Link
                key={x.id}
                href={questLink[i]}
                className={`td-quest td-hov${x.done ? ' done' : ''}`}
              >
                <span className="td-box">{x.done && <Ico d="M4 12l5 5L20 6" w={3} />}</span>
                <span className="grow">
                  {x.text}
                  {x.done && <span className="sr"> (done)</span>}
                </span>
                <span className="td-mono">+{qxp[i]}</span>
                <Ico d="M5 12h13M13 6l6 6-6 6" />
              </Link>
            ))}
          </div>
          {!me.system && myRank >= 0 && (
            <div className="td-rival">
              {rival ? (
                <>
                  <ProfileLink id={rival.id} name={rival.name}>
                    <MemberFace id={rival.id} name={rival.name} size={28} />
                  </ProfileLink>
                  <span className="grow">
                    <ProfileLink id={rival.id} name={rival.name} className="plink-name">
                      {rival.name.split(' ')[0]}
                    </ProfileLink>{' '}
                    is {(rival.xp - xp).toLocaleString('en-US')} XP ahead of you for #{myRank}
                  </span>
                </>
              ) : (
                <span className="grow">You&apos;re #1 in club XP.</span>
              )}
              <Link className="td-more acc" href="/play/arena">
                ranks →
              </Link>
            </div>
          )}
        </section>

        <section className="td-card s4 flex flex-col gap-1.5" aria-labelledby="cf-h">
          <div className="td-between">
            <h2 id="cf-h" className="label">
              Codeforces
              {cf && (
                <>
                  {' · '}
                  <a
                    className="td-u"
                    href={`https://codeforces.com/profile/${cf.handle}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {cf.handle}
                  </a>
                </>
              )}
            </h2>
            {cf && (
              <button
                className="td-icb"
                aria-label="Sync Codeforces"
                title="Sync Codeforces"
                disabled={syncing}
                onClick={async () => {
                  setSyncing(true);
                  if (await recheck(cf.handle)) await syncJudges();
                  setSyncing(false);
                }}
              >
                <span className={syncing ? 'td-spin' : ''}>
                  <Ico
                    d="M20 12a8 8 0 01-14 5.3M4 12a8 8 0 0114-5.3M18 3v4h-4M6 21v-4h4"
                    size={15}
                  />
                </span>
              </button>
            )}
          </div>
          {cf ? (
            <>
              <div className="td-between items-end mt-3">
                <p className="td-big" style={{ color: curRank!.color }}>
                  {cf.rating}
                  <span className="td-rk">{cf.rank}</span>
                </p>
                <div className="td-stats">
                  <div>
                    <span className="label">Peak</span>
                    <b style={{ color: rankFor(cf.maxRating).color }}>{cf.maxRating}</b>
                  </div>
                  <div>
                    <span className="label">Solved</span>
                    <b>{cf.solved.length}</b>
                  </div>
                </div>
              </div>
              <div className="td-between items-end flex-nowrap! mt-3.5 mb-4">
                {nextRank ? (
                  <div className="min-w-0 flex-[1_1_120px] max-w-[200px]">
                    <div className="td-between td-mono">
                      <span>to {nextRank.title}</span>
                      <b style={{ color: nextRank.color }}>{nextRank.min - cf.rating} left</b>
                    </div>
                    <div className="td-bar">
                      <i
                        style={{
                          width: `${((cf.rating - curRank!.min) / Math.max(1, nextRank.min - curRank!.min)) * 100}%`,
                          background: nextRank.color,
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <span />
                )}
                {hist.length > 1 && (
                  <svg
                    width="120"
                    height="54"
                    viewBox="0 0 130 54"
                    role="img"
                    aria-label={`Rating trend, last ${hist.length} rounds`}
                  >
                    <polyline
                      className="td-spark"
                      points={spark}
                      fill="none"
                      stroke="var(--acc)"
                      strokeWidth="2"
                    />
                  </svg>
                )}
              </div>
              <div className="td-between td-foot">
                {last ? (
                  <span>
                    Last round <span className="td-mono">#{last.rank.toLocaleString('en-US')}</span>{' '}
                    <b className={last.delta >= 0 ? 'td-good' : 'td-bad'}>
                      {last.delta >= 0 ? '+' : '−'}
                      {Math.abs(last.delta)}
                    </b>
                  </span>
                ) : (
                  <span />
                )}
                <Link href="/train/contests" className="btn xs line">
                  Upsolve queue{upsolve ? ` · ${upsolve}` : ''}
                </Link>
              </div>
            </>
          ) : (
            <HandleBox />
          )}
        </section>

        <section className="td-card s4 flex flex-col" aria-labelledby="sh-h">
          <div className="td-between">
            <h2 id="sh-h" className="label">
              This week&apos;s sheet
            </h2>
            {weekLeft !== null && weekLeft > 0 && (
              <span className="td-chip-soft warn">
                <Ico d={CLOCK} size={12} />
                {plural(weekLeft, 'day')} left
              </span>
            )}
          </div>
          {week ? (
            <>
              <div className="td-between items-end mt-3">
                <p className="td-big">
                  {weekDone}
                  <span> / {week.problems.length} solved</span>
                </p>
                {clubAvg !== null && (
                  <div className="td-stats">
                    <div>
                      <span className="label">Club avg</span>
                      <b>{clubAvg.toFixed(1)}</b>
                    </div>
                  </div>
                )}
              </div>
              <div
                className="td-cells"
                role="img"
                aria-label={`${weekDone} of ${week.problems.length} solved this week`}
              >
                {week.problems.map((p, i) => (
                  <span
                    key={p.id}
                    className={isSolved(p.id) ? 'on' : ''}
                    title={p.name}
                    style={{ animationDelay: `${0.3 + i * 0.03}s` }}
                  >
                    {String.fromCharCode(65 + (i % 26))}
                  </span>
                ))}
              </div>
              {next ? (
                <a
                  className="td-next td-hov mb-3"
                  href={cfUrl(next.id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="grow min-w-0">
                    <span className="label block">Up next</span>
                    <span className="td-next-name">{next.name}</span>
                    <span className="td-mono block">{next.id}</span>
                  </span>
                  {next.rating && (
                    <span
                      className="td-rating"
                      style={{ '--r': rankFor(next.rating).color } as React.CSSProperties}
                    >
                      {next.rating}
                    </span>
                  )}
                  <Ico d="M7 17L17 7M9 7h8v8" />
                </a>
              ) : (
                <p className="body mt-4 mb-3">All done this week.</p>
              )}
            </>
          ) : (
            <p className="body dim my-3">Being built.</p>
          )}
          <Link href="/train/sheets" className="btn xs line mt-auto self-end">
            Open sheets →
          </Link>
        </section>

        <section className="td-card s4" aria-labelledby="rd-h">
          <div className="td-between mb-1.5">
            <h2 id="rd-h" className="label">
              Next Codeforces rounds
            </h2>
            <Link className="td-more" href="/train/contests">
              All →
            </Link>
          </div>
          {up.length ? (
            up.map((c, i) => {
              const hot = c.start - now < 864e5;
              return (
                <a
                  key={c.id}
                  className={`td-line td-hov${i ? '' : ' first'}`}
                  href={`https://codeforces.com/contests/${c.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="grow min-w-0">
                    <span className="td-ell">{c.name}</span>
                    <span className="td-mono block">{c.when}</span>
                  </span>
                  <span className={`td-in${hot ? ' hot' : ''}`}>
                    {hot && <i className="td-live" aria-hidden />}
                    {until(c.start, now)}
                  </span>
                </a>
              );
            })
          ) : (
            <p className="body dim">Codeforces is not answering right now.</p>
          )}
        </section>

        <section className="td-card s5" aria-labelledby="ev-h">
          <div className="td-between mb-2">
            <h2 id="ev-h" className="label">
              Club events
            </h2>
            <Link className="td-more" href="/club/events">
              All →
            </Link>
          </div>
          {events.length ? (
            events.slice(0, 4).map((e) => {
              const going = s.reg.includes(e.id),
                full = !!e.seats && e.taken >= e.seats;
              const [tone, word] = going
                ? ['good', 'Going']
                : full
                  ? ['urgent', 'Full']
                  : e.seats
                    ? ['info', `${e.seats - e.taken} seats`]
                    : ['action', 'Open'];
              return (
                <Link key={e.id} className="td-line td-hov" href={`/club/events/${e.id}`}>
                  <span className="td-date">
                    <span>
                      {fmtDate(e.startsAt.slice(0, 10), { month: 'short' }).toUpperCase()}
                    </span>
                    <b>{Number(e.startsAt.slice(8, 10))}</b>
                  </span>
                  <span className="grow min-w-0">
                    <span className="td-ell td-strong">{e.title}</span>
                    <span className="td-mono block">
                      {[e.startsAt.slice(11, 16), e.place, e.fee ? `৳${e.fee}` : 'free']
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="td-st" data-tone={tone}>
                    {word}
                  </span>
                </Link>
              );
            })
          ) : (
            <p className="body dim">No events scheduled.</p>
          )}
        </section>

        <section className="td-card s4" aria-labelledby="an-h">
          <div className="td-between mb-2">
            <h2 id="an-h" className="label">
              Announcements · {unread.length} unread
            </h2>
            <Link className="td-more" href="/club/community">
              All →
            </Link>
          </div>
          {news.length ? (
            news.slice(0, 3).map((a) => {
              const read = s.read.includes(a.id);
              return (
                <button
                  key={a.id}
                  className={`td-line td-hov td-news${read ? ' read' : ''}`}
                  onClick={() => setAnn({ ...a, scope: 'Everyone' })}
                >
                  <i aria-label={read ? undefined : 'Unread'} />
                  <span className="grow min-w-0">
                    <span className="block">{a.title}</span>
                    <span className="td-mono block">
                      {a.by} · {fmtDate(a.at.slice(0, 10))}
                    </span>
                  </span>
                  {a.requires_ack && <span className="td-st must">Must read</span>}
                </button>
              );
            })
          ) : (
            <p className="body dim">No announcements yet.</p>
          )}
        </section>

        <section className="td-card s3" aria-labelledby="pl-h">
          <div className="td-between mb-2">
            <h2 id="pl-h" className="label">
              Club pulse
            </h2>
            <i className="td-live ok" aria-hidden />
          </div>
          {recentMilestones.length ? (
            recentMilestones.slice(0, 4).map((m, i) => {
              const mine = m.user_id === me.id;
              return (
                <div
                  key={m.id}
                  className="td-pulse"
                  style={{ animationDelay: `${0.5 + i * 0.12}s` }}
                >
                  <button
                    className="td-av"
                    aria-label={`Open ${m.member_name}'s profile`}
                    onClick={(e) => openProfile(m.user_id, e.currentTarget)}
                  >
                    <MemberFace url={m.member_avatar} name={m.member_name} size={24} />
                  </button>
                  <div className="grow min-w-0">
                    <button
                      className="td-name"
                      onClick={(e) => openProfile(m.user_id, e.currentTarget)}
                    >
                      {m.member_name.split(' ')[0]}
                    </button>{' '}
                    reached {formatMilestoneTarget(m.type, m.to_value)}
                    <span className="td-mono block">{relTime(m.created_at)}</span>
                  </div>
                  {!mine && !me.system && (
                    <button
                      className={`td-icb${m.has_kudos ? ' on' : ''}`}
                      aria-label={`Cheer ${m.member_name.split(' ')[0]}`}
                      aria-pressed={m.has_kudos}
                      disabled={m.has_kudos}
                      onClick={() => void giveKudos(m.id)}
                    >
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill={m.has_kudos ? 'currentColor' : 'none'}
                        stroke="currentColor"
                        strokeWidth="2"
                        aria-hidden
                      >
                        <path d="M12 20s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.5-7 10-7 10z" />
                      </svg>
                    </button>
                  )}
                </div>
              );
            })
          ) : (
            <p className="body dim">Nothing new this week.</p>
          )}
        </section>
        <Onboarding />
      </div>
      <AnnouncementModal
        item={ann}
        alreadyRead={!!ann && s.read.includes(ann.id)}
        onMarkRead={(id) => void act('markAnnouncementRead', { id })}
        onClose={() => setAnn(null)}
      />
    </div>
  );
}
