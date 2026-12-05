'use client';
import './arena.styles.css';
import { ProfileLink } from '@/components/app/shared/ProfileProvider';
import { useMore } from '@/components/site/More';
import { useEffect, useMemo, useState } from 'react';
import { cfUrl, owes } from '@fecpc/content/member-area';
import { cfTitle } from '@fecpc/content/site';
import { can, type CfRound, type Roster } from '@fecpc/contracts';
import { toggle, useStore } from '../Store';
import { HandleBox, useJudge, useSolved } from '../Judge';
import { MemberFace } from '../shared/MemberFace';
import { SolveCheck } from '../home/Daily';
import { useConfirm } from '../shared/PromptDialog';
import { useClubRounds } from './rounds';

const WEEK = 7 * 864e5;
// Week keys are Mondays in club time (Asia/Dhaka, UTC+6).
const start = (monday: string) => Date.parse(`${monday}T00:00:00+06:00`);
const shift = (monday: string, days: number) =>
  new Date(start(monday) + days * 864e5 + 6 * 36e5).toISOString().slice(0, 10);
const day = (monday: string) =>
  new Date(start(monday)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const pad = (n: number) => String(n).padStart(2, '0');

/** Codeforces rating colour, tuned for the Arena's purple. */
export const cfCol = (r: number) =>
  r >= 2300
    ? '#FF9F43'
    : r >= 2100
      ? '#FFB86B'
      : r >= 1900
        ? '#E07BFF'
        : r >= 1600
          ? '#7B93FF'
          : r >= 1400
            ? '#38E1F0'
            : r >= 1200
              ? '#5CF08A'
              : '#BDB6D8';

/** A ten-block pixel meter. */
export function Blocks({ v, of, on, thin }: { v: number; of: number; on: string; thin?: boolean }) {
  const n = Math.round(Math.min(1, of ? v / of : 0) * 10);
  return (
    <div className={`a-blocks ${thin ? 'thin' : ''}`} aria-hidden>
      {Array.from({ length: 10 }, (_, i) => (
        <i key={i} style={i < n ? { background: on } : undefined} />
      ))}
    </div>
  );
}

const CROWN = 'M0 2h2v2h2V1h2v2h4V1h2v3h2V2h2v9H0z';
const CUP = 'M1 0h9v1h1v3H9v1H8v1H7v2h2v2H2V8h2V6H3V5H2V4H0V1h1z';
const Crown = ({ w }: { w: number }) => (
  <svg className="a-crown a-crisp" width={w} height={(w * 11) / 16} viewBox="0 0 16 11" aria-hidden>
    <path d={CROWN} fill="#FFD23F" />
  </svg>
);

/** A member's fantasy points for one week: rating change plus 5 per problem solved, in every rated round. */
const points = (rounds: CfRound[] | undefined, monday: string) =>
  (rounds ?? [])
    .filter((r: CfRound) => r.at >= start(monday) && r.at < start(monday) + WEEK)
    .reduce((a, r) => a + r.delta + 5 * r.solved, 0);

/** Counts down to `at`, refreshed every 30 seconds. */
function useLeft(at: number) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    setNow(Date.now());
    const iv = setInterval(() => setNow(Date.now()), 3e4);
    return () => clearInterval(iv);
  }, []);
  if (!now) return '';
  const m = Math.max(0, Math.floor((at - now) / 6e4));
  return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h ${pad(m % 60)}m`;
}

export function Fantasy() {
  const { s, me, act, members, fantasy } = useStore();
  const rounds = useClubRounds();
  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const lockIn = useLeft(start(fantasy.next));
  const last = shift(fantasy.week, -7);
  const league = (monday: string) =>
    fantasy.teams
      .filter((t) => t.week === monday)
      .map((t) => {
        const picks = t.picks.split(',').filter(Boolean);
        return {
          by: t.by,
          picks,
          pts: picks.reduce((a, id) => a + points(rounds.get(id), monday), 0),
        };
      })
      .sort((a, b) => b.pts - a.pts);
  const now = league(fantasy.week),
    before = league(last);
  const key = `fantasy:${fantasy.next}`;
  const mine = (s.kv[key] ?? '').split(',').filter(Boolean);
  const pool = members
    .filter((m) => m.cf_rating && !m.is_alumni && !m.suspended)
    .map((m) => ({
      m,
      form: (rounds.get(m.id) ?? []).slice(0, 3).reduce((a, r) => a + r.delta + 5 * r.solved, 0),
    }))
    .sort((a, b) => b.form - a.form);
  const [poolShown, poolMore] = useMore(pool, 20);
  const name = (id: string) => byId.get(id)?.name ?? id;
  const set = (id: string) => act('kv', { key, value: toggle(mine, id).join(',') });
  const proj = mine.reduce((a, id) => a + (pool.find((x) => x.m.id === id)?.form ?? 0), 0);
  const tone = (n: number) =>
    n > 0 ? 'var(--a-green)' : n < 0 ? 'var(--a-pink)' : 'var(--a-mute)';
  return (
    <>
      <p className="a-mono a-intro">
        Pick 3 members. They score rating change + 5 per problem in rated rounds that week. Picks
        lock in <span style={{ color: 'var(--a-gold)' }}>{lockIn || '…'}</span>.
      </p>
      <div className="a-g21">
        <section className="a-box" style={{ padding: 18 }}>
          <div className="a-hd" style={{ padding: 0, marginBottom: 12 }}>
            <span className="a-lbl">Your team · week of {day(fantasy.next)}</span>
            <span className="a-px" style={{ color: 'var(--a-cyan)', fontSize: 14 }}>
              {mine.length}/3
            </span>
          </div>
          <div className="a-slots">
            {[0, 1, 2].map((i) => {
              const id = mine[i];
              const m = id ? byId.get(id) : undefined;
              return id ? (
                <div key={i} className="a-slot full">
                  <MemberFace
                    url={m?.avatar_url}
                    name={name(id)}
                    size={30}
                    fg={cfCol(m?.cf_rating ?? 0)}
                    bg="#1D1145"
                  />
                  <span className="nm">{name(id)}</span>
                  <button className="a-x" onClick={() => set(id)} aria-label={`Remove ${name(id)}`}>
                    ✕
                  </button>
                </div>
              ) : (
                <div key={i} className="a-slot">
                  Empty slot
                </div>
              );
            })}
          </div>
          <div className="a-mono a-mute" style={{ fontSize: 12, marginTop: 12 }}>
            projected from recent form: <span style={{ color: 'var(--a-green)' }}>{proj} pts</span>
          </div>
        </section>
        <section className="a-box" style={{ padding: 18 }}>
          <div className="a-lbl" style={{ marginBottom: 10 }}>
            This week&apos;s league · live
          </div>
          {now.length === 0 ? (
            <p className="a-mute" style={{ fontSize: 13.5, margin: 0 }}>
              No teams this week. Pick yours for next week.
            </p>
          ) : (
            now.map((t, i) => (
              <div
                key={t.by}
                className="a-league"
                style={{ color: t.by === me.id ? 'var(--a-cyan)' : 'var(--a-ink)' }}
                title={t.picks.map(name).join(' · ')}
              >
                <span className="a-px n">{pad(i + 1)}</span>
                <span className="who">{t.by === me.id ? 'You' : name(t.by)}</span>
                <span className="a-px">{t.pts}</span>
              </div>
            ))
          )}
          {before[0] && (
            <div className="a-mono" style={{ fontSize: 12, color: 'var(--a-gold)', marginTop: 10 }}>
              Week of {day(last)} won by {name(before[0].by)} · {before[0].pts} pts
            </div>
          )}
        </section>
      </div>
      <section className="a-box">
        {pool.length === 0 ? (
          <p className="a-empty">No member has a synced Codeforces handle yet.</p>
        ) : (
          <>
            <div className="a-frow a-lbl">
              <span />
              <span>Member</span>
              <span className="r">Rating</span>
              <span className="fx r">Last round</span>
              <span className="fx r">Form · last 3</span>
              <span />
            </div>
            {poolShown.map(({ m, form }) => {
              const on = mine.includes(m.id),
                r = rounds.get(m.id)?.[0];
              return (
                <div key={m.id} className={`a-frow a-row ${on ? 'picked' : ''}`}>
                  <MemberFace
                    url={m.avatar_url}
                    name={m.name}
                    size={28}
                    fg={cfCol(m.cf_rating!)}
                    bg="#1D1145"
                  />
                  <ProfileLink id={m.id} name={m.name} className="a-link">
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{m.name}</span>
                  </ProfileLink>
                  <span className="a-mono r" style={{ fontSize: 13, color: cfCol(m.cf_rating!) }}>
                    {m.cf_rating}
                  </span>
                  <span
                    className="a-mono fx r"
                    style={{ fontSize: 13, color: tone(r?.delta ?? 0) }}
                  >
                    {r ? `${r.delta > 0 ? '+' : r.delta < 0 ? '−' : ''}${Math.abs(r.delta)}` : '—'}
                  </span>
                  <span className="a-mono fx r" style={{ fontSize: 13, color: tone(form) }}>
                    {form > 0 ? `+${form}` : form}
                  </span>
                  <button
                    className={`btn xs ${on ? '' : 'line'}`}
                    aria-pressed={on}
                    disabled={!on && mine.length >= 3}
                    onClick={() => set(m.id)}
                  >
                    {on ? 'PICKED ✓' : 'PICK'}
                  </button>
                </div>
              );
            })}
            {poolMore && <div style={{ display: 'grid', padding: '0 14px 14px' }}>{poolMore}</div>}
          </>
        )}
      </section>
    </>
  );
}

const METRICS = [
  ['rating', 'Rating', ''],
  ['solved', 'Solves', ''],
  ['streak', 'Streak', 'd'],
  ['xp', 'XP', ''],
] as const;
const PODIUM = [
  { col: '#FFD23F', h: 170, d: '0s' },
  { col: '#C9CDD6', h: 120, d: '.15s' },
  { col: '#D99556', h: 90, d: '.3s' },
];

export function Ranks() {
  const { me, members } = useStore();
  const [k, setK] = useState<(typeof METRICS)[number][0]>('rating');
  const [batch, setBatch] = useState(0);
  const list = members.filter((m) => !m.suspended);
  const unit = METRICS.find((x) => x[0] === k)![2];
  const fmt = (v: number) => (k === 'xp' ? v.toLocaleString('en') : `${v}${unit}`);
  const rows = list.filter((m) => !batch || m.batch === batch).sort((a, b) => b[k] - a[k]);
  const top = rows.slice(0, 3);
  const [shown, more] = useMore(rows.slice(3), 25, true);
  const at = rows.findIndex((m) => m.id === me.id);
  const above = at > 0 ? rows[at - 1] : undefined;
  const word = { rating: 'rating', solved: 'solves', streak: 'days of streak', xp: 'XP' }[k];
  return (
    <>
      <div className="a-filters">
        {METRICS.map(([key, label]) => (
          <button
            key={key}
            className={`a-tab ${k === key ? 'on' : ''}`}
            aria-pressed={k === key}
            onClick={() => setK(key)}
          >
            {label}
          </button>
        ))}
        <span className="a-sp" />
        <select
          className="a-field"
          aria-label="Batch"
          value={batch}
          onChange={(e) => setBatch(+e.target.value)}
        >
          <option value={0}>All batches</option>
          {[...new Set(list.map((m) => m.batch))]
            .filter(Boolean)
            .sort((a, b) => a - b)
            .map((b) => (
              <option key={b} value={b}>
                Batch {b}
              </option>
            ))}
        </select>
      </div>
      {top.length > 0 && (
        <div className="a-podium">
          {[top[1], top[0], top[2]].map((m) => {
            if (!m) return null;
            const p = PODIUM[top.indexOf(m)]!;
            return (
              <div key={m.id}>
                {m === top[0] && <Crown w={32} />}
                <MemberFace url={m.avatar_url} name={m.name} size={48} fg={p.col} bg="#1D1145" />
                <ProfileLink id={m.id} name={m.name} className="a-link who">
                  {m.name}
                </ProfileLink>
                <div
                  className="a-step"
                  style={{ height: p.h, background: p.col, animationDelay: p.d }}
                >
                  {fmt(m[k])}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <section className="a-box">
        {rows.length === 0 && <p className="a-empty">Nobody in this batch yet.</p>}
        {shown.map((m, i) => (
          <div
            key={m.id}
            className={`a-rrow ${i ? 'a-row' : ''} ${m.id === me.id ? 'mine' : ''}`}
            style={{ animationDelay: `${Math.min(i, 20) * 0.03}s` }}
            aria-current={m.id === me.id || undefined}
          >
            <span className="a-px a-mute" style={{ fontSize: 16 }}>
              {pad(i + 4)}
            </span>
            <MemberFace
              url={m.avatar_url}
              name={m.name}
              size={32}
              fg={cfCol(m.rating)}
              bg="#1D1145"
            />
            <div style={{ minWidth: 0 }}>
              <ProfileLink id={m.id} name={m.name} className="a-link">
                <span style={{ fontWeight: 600, fontSize: 14, color: cfCol(m.rating) }}>
                  {m.name}
                </span>
              </ProfileLink>
              <div className="a-mono a-mute" style={{ fontSize: 12 }}>
                {m.handle && `@${m.handle} · `}
                {cfTitle(m.rating)}
              </div>
            </div>
            <span className="a-mono a-mute rb" style={{ fontSize: 12 }}>
              Batch {m.batch}
            </span>
            <span
              className="a-px"
              style={{ fontSize: 20, textAlign: 'right', color: cfCol(m.rating) }}
            >
              {fmt(m[k])}
            </span>
          </div>
        ))}
        {above && (
          <div className="a-mono a-gap a-row">
            {Math.max(1, above[k] - rows[at]![k]).toLocaleString('en')} {word} to pass {above.name}
          </div>
        )}
        {more && <div style={{ display: 'grid', padding: '0 14px 14px' }}>{more}</div>}
      </section>
    </>
  );
}

const BADGE_COL = ['#FFD23F', '#38E1F0', '#FF4F8B', '#5CF08A', '#7B93FF'];

export function Trophies() {
  const { s, me, members, sheets } = useStore();
  const clubRounds = useClubRounds();
  const { data } = useJudge();
  const { isSolved } = useSolved();
  const people = members.filter((m) => !m.suspended);
  const top = <K,>(f: (m: Roster) => number, fmt: (n: number) => K) => {
    const m = [...people].sort((a, b) => f(b) - f(a))[0];
    return m && f(m) > 0 ? { m, v: fmt(f(m)) } : null;
  };
  const month = Date.now() - 30 * 864e5;
  const records = [
    ['Highest rating', top((m) => m.cf_rating ?? 0, String)],
    ['Most problems solved', top((m) => m.problems_solved, String)],
    [
      'Longest streak',
      top(
        (m) => m.current_streak ?? m.streak,
        (n) => `${n}d`,
      ),
    ],
    [
      'Most kudos',
      top(
        (m) => m.kudos ?? 0,
        (n) => `♥ ${n}`,
      ),
    ],
    [
      'Best round this month',
      top(
        (m) =>
          Math.max(
            0,
            ...(clubRounds.get(m.id) ?? []).filter((r) => r.at > month).map((r) => r.delta),
          ),
        (n) => `+${n}`,
      ),
    ],
  ] as const;
  const champ = [...people].sort((a, b) => b.xp - a.xp)[0];

  const solved = data?.solved.length ?? me.problems_solved;
  const rating = data?.rating ?? me.cf_rating ?? 0;
  const rounds = data?.history.length ?? clubRounds.get(me.id)?.length ?? 0;
  const streak = me.current_streak ?? me.streak;
  const kudos = s.kudosReceived; // the total: profile, ideas and milestones
  const week = sheets.find((x) => x.kind === 'weekly');
  const weekDone = week?.problems.filter((p) => isSolved(p.id)).length ?? 0;
  const badges = badgeList({
    solved,
    streak,
    rounds,
    rating,
    kudos,
    weekDone,
    weekTotal: week?.problems.length || 1,
    noDues: !(me.system || s.dues.some((i) => owes(s.pay, i.id))),
  });
  const got = badges.filter(([, , , v, goal]) => v >= goal).length;

  const year = String(new Date().getFullYear());
  const yearDays = data ? Object.entries(data.days).filter(([d]) => d.startsWith(year)) : [];
  const byMonth = new Map<string, number>();
  for (const [d, n] of yearDays) byMonth.set(d.slice(0, 7), (byMonth.get(d.slice(0, 7)) ?? 0) + n);
  const busiest = [...byMonth].sort((a, b) => b[1] - a[1])[0];
  const yearStart = Date.parse(`${year}-01-01T00:00:00Z`);
  const firstIn = data ? data.historyAt.findIndex((t) => t >= yearStart) : -1;
  const ratedThisYear = firstIn < 0 ? 0 : data!.historyAt.length - firstIn;
  const ratingChange =
    data && firstIn >= 0 ? data.rating - (firstIn > 0 ? data.history[firstIn - 1]! : 0) : 0;
  const topTag = data && Object.entries(data.tags).sort((a, b) => b[1] - a[1])[0];
  const myXp = people.find((m) => m.id === me.id)?.xp ?? 0;

  return (
    <>
      {/* Drawn before the roster arrives (it loads after paint), so nothing below jumps when it does. */}
      {(champ || !members.length) && (
        <section className="a-box a-champ">
          <Crown w={56} />
          <div style={{ minWidth: 0 }}>
            <div className="a-lbl">Club champion · most XP</div>
            <div
              className="a-px"
              style={{
                fontSize: 34,
                color: 'var(--a-gold)',
                marginTop: 4,
                overflowWrap: 'anywhere',
              }}
            >
              {champ?.name ?? '—'}
            </div>
            <div className="a-mono a-mute" style={{ fontSize: 12 }}>
              {!champ
                ? '\u00a0'
                : `${champ.xp.toLocaleString('en')} XP · ${
                    champ.id === me.id
                      ? 'that is you'
                      : `${(champ.xp - myXp).toLocaleString('en')} ahead of you`
                  }`}
            </div>
          </div>
        </section>
      )}
      <h2 className="a-lbl a-sect">Record holders</h2>
      <section className="a-box" style={{ marginBottom: 24 }}>
        {records.map(([title, r], i) => (
          <div key={title} className={`a-rec ${i ? 'a-row' : ''}`}>
            <span className="a-px" style={{ fontSize: 22, color: 'var(--a-gold)' }}>
              {r?.v ?? '—'}
            </span>
            <div style={{ minWidth: 0 }}>
              <div className="a-px" style={{ fontSize: 15 }}>
                {title}
              </div>
              <div className="a-mono a-mute" style={{ fontSize: 12, marginTop: 2 }}>
                {r ? `${r.m.name} · @${r.m.handle}` : 'Up for grabs'}
              </div>
            </div>
            <svg className="a-crisp" width="22" height="20" viewBox="0 0 11 10" aria-hidden>
              <path d={CUP} fill={r ? '#FFD23F' : '#3C2C78'} />
            </svg>
          </div>
        ))}
      </section>
      <h2 className="a-lbl a-sect">
        Badges · {got} of {badges.length}
      </h2>
      <ul className="a-badges">
        {badges.map(([glyph, nm, desc, v, goal], i) => {
          const pct = Math.min(1, v / goal);
          const col = BADGE_COL[i % BADGE_COL.length]!;
          return (
            <li
              key={nm}
              className={`a-badge ${pct >= 1 ? 'got' : ''}`}
              style={
                {
                  '--c': pct >= 1 ? col : '#8A80BE', // locked: still 4.5:1 on the arena panel
                  '--bd': pct >= 1 ? col : 'var(--a-line)',
                } as React.CSSProperties
              }
            >
              <span className="ico">{glyph}</span>
              <div style={{ flex: 1, minWidth: 0, color: 'var(--a-ink)' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                    gap: 8,
                  }}
                >
                  <span className="a-px" style={{ fontSize: 14 }}>
                    {nm}
                  </span>
                  <span className="a-px" style={{ fontSize: 14, color: 'var(--c)' }}>
                    {pct >= 1 ? 'GOT' : `${Math.floor(pct * 100)}%`}
                  </span>
                </div>
                <div className="a-mute" style={{ fontSize: 12.5, margin: '4px 0 8px' }}>
                  {desc}
                </div>
                <Blocks v={v} of={goal} on={pct >= 1 ? col : '#A79BD6'} thin />
                <div className="a-mono a-mute" style={{ fontSize: 12, marginTop: 5 }}>
                  {pct >= 1
                    ? 'unlocked'
                    : `${Math.min(v, goal).toLocaleString('en')} / ${goal.toLocaleString('en')}`}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <h2 className="a-lbl a-sect">Your {year} on Codeforces</h2>
      {data ? (
        <div className="a-g3 stats">
          {(
            [
              ['Problems solved', yearDays.reduce((a, [, n]) => a + n, 0), '#FFD23F'],
              ['Active days', yearDays.length, '#38E1F0'],
              ['Rated rounds', ratedThisYear, '#FF4F8B'],
              ['Rating change', `${ratingChange >= 0 ? '+' : ''}${ratingChange}`, '#5CF08A'],
              [
                'Busiest month',
                busiest
                  ? new Date(`${busiest[0]}-01`).toLocaleDateString('en-GB', { month: 'long' })
                  : '—',
                '#FFD23F',
              ],
              ['Top tag', topTag?.[0] ?? '—', '#7B93FF'],
            ] as const
          ).map(([k, v, c]) => (
            <div key={k} className="a-box a-stat">
              <span className="a-lbl">{k}</span>
              <span className={`v ${String(v).length > 6 ? 'sm' : ''}`} style={{ color: c }}>
                {v}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <section className="a-box" style={{ padding: 18 }}>
          <p className="a-mute" style={{ fontSize: 13.5, margin: '0 0 10px' }}>
            Link your Codeforces handle to see your year.
          </p>
          <HandleBox />
        </section>
      )}
    </>
  );
}

const ago = (ms: number) => {
  const m = Math.max(1, Math.round(ms / 6e4));
  return m < 60
    ? `${m}m`
    : m < 1440
      ? `${Math.floor(m / 60)}h ${m % 60}m`
      : `${Math.floor(m / 1440)}d`;
};
const MEDAL = ['#FFD23F', '#C9CDD6', '#D99556'];
const LINK = /codeforces\.com\/(?:problemset\/problem|contest|gym)\/\d+\/(?:problem\/)?[A-Z]\d?/i;

/** Paste one Codeforces problem and challenge the club; solvers are ranked by their first accept after it. */
export function Challenges() {
  const { s, me, act, members, challenges } = useStore();
  const sure = useConfirm();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);
  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const name = (id: string) => byId.get(id)?.name ?? id;
  const curator = !!can(s.roles, 'sheet.curate');
  const [shown, more] = useMore(challenges, 8, true);
  const ok = LINK.test(link);
  return (
    <>
      <form
        className="a-box a-post"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          if (await act('challenge', { link })) setLink('');
          else setShake((n) => n + 1);
          setBusy(false);
        }}
      >
        <div className="a-lbl" style={{ marginBottom: 10 }}>
          Challenge the club · paste one Codeforces problem link
        </div>
        <div key={shake} className={`in ${shake ? 'a-err' : ''}`}>
          <input
            className="a-field"
            aria-label="Codeforces problem link"
            placeholder="https://codeforces.com/problemset/problem/1352/C"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            required
          />
          <button className="btn sm" disabled={busy}>
            CHALLENGE
          </button>
        </div>
        <div
          className="a-mono"
          style={{
            fontSize: 12,
            marginTop: 10,
            color: !link ? 'var(--a-mute)' : ok ? 'var(--a-green)' : 'var(--a-mute)',
          }}
        >
          {!link
            ? 'Everyone is notified. Solves come from Codeforces; first accept after the challenge wins.'
            : ok
              ? 'Looks good · press Challenge'
              : 'Waiting for a problem link…'}
        </div>
      </form>
      <section className="a-box">
        <div className="a-hd">
          <span className="a-lbl">Open challenges</span>
          <span className="a-lbl">{challenges.length}</span>
        </div>
        {challenges.length === 0 && (
          <p className="a-empty a-row">No challenges yet. Post the first one.</p>
        )}
        {shown.map((ch) => {
          const t0 = Date.parse(ch.at);
          const race = ch.solvers.filter((x) => x.at && Date.parse(x.at) >= t0);
          const before = ch.solvers.filter((x) => !x.at || Date.parse(x.at) < t0);
          const cleared = ch.solvers.some((x) => x.id === me.id);
          return (
            <div key={ch.id} className="a-chal a-row">
              <div className="top">
                <a className="a-link ttl" href={cfUrl(ch.problem)} target="_blank" rel="noreferrer">
                  {ch.problem} {ch.name}
                </a>
                <span className="a-px" style={{ fontSize: 18, color: cfCol(ch.rating ?? 0) }}>
                  {ch.rating ?? '?'}
                </span>
                <span className="a-sp" />
                {(ch.by === me.id || curator) && (
                  <button
                    className="btn xs line"
                    onClick={async () =>
                      (await sure(`Remove the challenge on ${ch.name}?`, '', 'Remove', true)) &&
                      act('challengeDelete', { id: ch.id })
                    }
                  >
                    REMOVE
                  </button>
                )}
                {cleared ? (
                  <span className="a-px" style={{ fontSize: 14, color: 'var(--a-green)' }}>
                    You cleared it
                  </span>
                ) : (
                  <SolveCheck id={ch.problem} className="btn xs" />
                )}
              </div>
              <div className="a-mono a-mute" style={{ fontSize: 12, marginTop: 6 }}>
                by {name(ch.by)} · {ago(Date.now() - t0)} ago · {ch.since} solved since
              </div>
              {race.length ? (
                <ol className="a-race">
                  {race.map((x, i) => (
                    <li key={x.id} className={x.id === me.id ? 'mine' : ''}>
                      <span
                        className="a-px"
                        style={{ width: 26, color: MEDAL[i] ?? 'var(--a-mute)' }}
                      >
                        {pad(i + 1)}
                      </span>
                      <MemberFace
                        id={x.id}
                        name={name(x.id)}
                        size={24}
                        fg={MEDAL[i] ?? '#8E84C9'}
                        bg="#1D1145"
                      />
                      <ProfileLink id={x.id} name={name(x.id)} className="a-link">
                        <strong>{name(x.id)}</strong>
                      </ProfileLink>
                      <span className="a-mono a-mute" style={{ fontSize: 12 }}>
                        in {ago(Date.parse(x.at!) - t0)}
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <div style={{ fontSize: 13.5, marginTop: 6 }}>
                  Nobody has solved it since. Be the first.
                </div>
              )}
              {before.length > 0 && (
                <div className="a-mono" style={{ fontSize: 12, color: '#8A80BE', marginTop: 6 }}>
                  already solved before: {before.map((x) => name(x.id)).join(', ')}
                  {ch.earlier > before.length && ` and ${ch.earlier - before.length} more`}
                </div>
              )}
            </div>
          );
        })}
        {more && <div style={{ display: 'grid', padding: '0 14px 14px' }}>{more}</div>}
      </section>
    </>
  );
}

/**
 * Every badge, checked against real records: [glyph, name, what earns it, progress, goal]. Earned when
 * progress reaches the goal. Shared by the Arena and the profile.
 */
export function badgeList(m: {
  solved: number;
  streak: number;
  rounds: number;
  rating: number;
  kudos: number;
  weekDone: number;
  weekTotal: number;
  noDues: boolean;
}): [string, string, string, number, number][] {
  return [
    ['AC', 'First AC', 'Your first accepted solution.', m.solved, 1],
    ['100', 'Century', 'One hundred problems solved.', m.solved, 100],
    ['500', '500 Club', 'Five hundred problems solved.', m.solved, 500],
    ['30D', 'On Fire', 'A 30-day solving streak.', m.streak, 30],
    ['10X', 'Regular', 'Ten rated Codeforces rounds.', m.rounds, 10],
    ['PU', 'Pupil', 'Reach a 1200 rating.', m.rating, 1200],
    ['SP', 'Specialist', 'Reach a 1400 rating.', m.rating, 1400],
    ['WK', 'Week Cleared', "Solve all of this week's sheet.", m.weekDone, m.weekTotal],
    ['♥', 'Cheered', 'Receive 10 kudos.', m.kudos, 10],
    ['৳0', 'Zero Dues', 'Nothing owed to the club.', m.noDues ? 1 : 0, 1],
  ];
}
