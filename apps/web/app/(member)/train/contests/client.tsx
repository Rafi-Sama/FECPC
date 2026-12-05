'use client';
import './contests.styles.css';
import { useOpenProfile } from '@/components/app/shared/ProfileProvider';
import { useEffect, useState } from 'react';
import { rankFor, type ClubRounds } from '@fecpc/contracts';
import { cfUrl } from '@fecpc/content/member-area';
import { useMore } from '@/components/site/More';
import { useStore } from '@/components/app/Store';
import { HandleBox, useJudge, useSolved } from '@/components/app/Judge';
import { MemberFace } from '@/components/app/shared/MemberFace';
import { ContestsPage } from '@/components/app/contests/Head';

export type ContestItem = {
  id: number;
  name: string;
  when: string;
  start: number;
  durationH: number;
};

const css = (o: Record<string, string | number>) => o as React.CSSProperties;
// One colour per kind of round, so lists and tables read at a glance.
const KINDS = {
  div1: ['Div 1', '#C2185B'],
  div12: ['Div 1+2', '#8F1A8F'],
  div2: ['Div 2', '#5B6BFF'],
  div3: ['Div 3', '#3FCB6E'],
  div4: ['Div 4', '#0E9AA7'],
  edu: ['Edu', '#2CC8DB'],
  special: ['Special', '#F2A33A'],
} as const;
type Kind = keyof typeof KINDS;
const kindOf = (name: string): Kind =>
  /Educational/i.test(name)
    ? 'edu'
    : /Div\. ?1\b.*Div\. ?2/.test(name)
      ? 'div12'
      : /Div\. ?1\b/.test(name)
        ? 'div1'
        : /Div\. ?2/.test(name)
          ? 'div2'
          : /Div\. ?3/.test(name)
            ? 'div3'
            : /Div\. ?4/.test(name)
              ? 'div4'
              : 'special';
const pad = (n: number) => String(n).padStart(2, '0');
const until = (ms: number, now: number) => {
  const s = Math.max(0, Math.floor((ms - now) / 1000));
  return s < 86400
    ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`
    : `in ${Math.round(s / 86400)}d`;
};
const dur = (h: number) => (h >= 48 ? `${Math.round(h / 24)} days` : `${h}h`);
const day = (ms: number) =>
  new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const Ext = () => (
  <svg
    width="13"
    height="13"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="square"
    aria-hidden
  >
    <path d="M7 17L17 7M9 7h8v8" />
  </svg>
);
const Search = () => (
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
);

function Upcoming({ up }: { up: ContestItem[] }) {
  const [type, setType] = useState<Kind | 'all'>('all');
  const [now, setNow] = useState(() => Date.now());
  const soon = up.some((c) => c.start - now < 864e5 && c.start > now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), soon ? 1000 : 60_000);
    return () => clearInterval(t);
  }, [soon]);
  const present = (Object.keys(KINDS) as Kind[]).filter((k) =>
    up.some((c) => kindOf(c.name) === k),
  );
  const list = up.filter((c) => type === 'all' || kindOf(c.name) === type);
  return (
    <div className="cb-col">
      <h2 className="label cb-h">Upcoming rounds</h2>
      <div className="cb-chips">
        {(['all', ...present] as const).map((k) => (
          <button
            key={k}
            className={`shx-chip${type === k ? ' on' : ''}`}
            aria-pressed={type === k}
            onClick={() => setType(k)}
          >
            <i
              className="cb-dot"
              style={{ background: k === 'all' ? 'var(--ink)' : KINDS[k][1] }}
            />
            {k === 'all' ? 'All' : KINDS[k][0]}
            <span className="opacity-80">
              {k === 'all' ? up.length : up.filter((c) => kindOf(c.name) === k).length}
            </span>
          </button>
        ))}
      </div>
      <section className="shx-card strong flush cb-scroll" aria-label="Upcoming rounds">
        {up.length === 0 && <p className="cb-empty">Codeforces is not answering right now.</p>}
        {list.map((c, i) => {
          const k = KINDS[kindOf(c.name)];
          const hot = c.start > now && c.start - now < 864e5;
          return (
            <div key={c.id} className="up" style={{ animationDelay: `${i * 0.05}s` }}>
              <span className="up-k" style={{ background: k[1] }}>
                {k[0]}
              </span>
              <div className="min-w-0">
                <div className="up-n">{c.name}</div>
                <div className="shx-mono">
                  {c.when} · {dur(c.durationH)} · Codeforces
                </div>
              </div>
              <div className={`up-in ux${hot ? ' hot' : ''}`}>
                {hot && <i className="td-live" aria-hidden />}
                {until(c.start, now)}
              </div>
              <a
                className="btn xs line ux up-go"
                href={`https://codeforces.com/contestRegistration/${c.id}`}
                target="_blank"
                rel="noreferrer"
              >
                Register
                <Ext />
              </a>
            </div>
          );
        })}
      </section>
    </div>
  );
}

function Upsolve({ mine }: { mine?: ClubRounds }) {
  const { me } = useStore();
  const { data } = useJudge();
  const { isSolved } = useSolved();
  const [cap, setCap] = useState(false);
  const rounds = (data?.contests ?? []).map((c) => {
    const inContest = mine?.cf_contests.find((r) => r.id === c.id)?.solved ?? 0;
    const now = c.problems.filter((p) => isSolved(p.id)).length;
    return {
      ...c,
      inContest,
      left: c.problems.length - inContest,
      up: Math.max(0, now - inContest),
    };
  });
  const total = rounds.reduce((a, r) => a + r.left, 0),
    done = rounds.reduce((a, r) => a + Math.min(r.up, r.left), 0);
  return (
    <div className="cb-col">
      <h2 className="label cb-h">Upsolve queue</h2>
      {/* one row, the same height as the round-type chips beside it, so both lists start level */}
      <section className="shx-card strong cb-sum">
        <div className="flex items-center justify-between gap-3 h-full">
          <p className="cb-sum-n">
            {done}
            <span>/ {total} upsolved</span>
            <span className="label">last 3 rounds</span>
          </p>
          <label className="shx-switch-l">
            ≤1500
            <button
              className={`shx-switch${cap ? ' on' : ''}`}
              aria-pressed={cap}
              aria-label="Hide problems rated above 1500"
              onClick={() => setCap(!cap)}
            />
          </label>
        </div>
        <span className="cb-sum-bar">
          <i
            style={{
              width: `${total ? (done / total) * 100 : 0}%`,
              background: 'var(--tone-good)',
            }}
          />
        </span>
      </section>
      <div className="cb-scroll cb-list">
        {!me.handle && !data ? (
          <section className="shx-card">
            <p className="body">Link your Codeforces handle to see what to upsolve.</p>
            <HandleBox />
          </section>
        ) : !data ? (
          <p className="cb-empty">Loading from Codeforces…</p>
        ) : rounds.length === 0 ? (
          <p className="cb-empty">No rated rounds yet. Your first one will show up here.</p>
        ) : (
          rounds.map((r) => {
            const shown = r.problems.filter((p) => !cap || (p.rating ?? 0) <= 1500);
            return (
              <section
                key={r.id}
                className="shx-card cb-round"
                style={css({ borderLeftColor: KINDS[kindOf(r.name)][1] })}
              >
                <div className="flex justify-between items-baseline gap-3 flex-wrap">
                  <div className="min-w-0">
                    <a
                      className="cb-round-n"
                      href={`https://codeforces.com/contest/${r.id}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {r.name}
                    </a>
                    <div className="shx-mono">
                      {day(r.at)} · solved {r.inContest} in contest
                    </div>
                  </div>
                  <div className="cb-rank">
                    rank {r.rank.toLocaleString('en-US')} ·{' '}
                    <b className={r.delta >= 0 ? 'td-good' : 'td-bad'}>{signed(r.delta)}</b>
                  </div>
                </div>
                <div className="cb-probs">
                  {shown.map((p) => (
                    <a
                      key={p.id}
                      className={`pchip${isSolved(p.id) ? ' done' : ''}`}
                      href={cfUrl(p.id)}
                      target="_blank"
                      rel="noreferrer"
                      title={isSolved(p.id) ? 'Solved' : 'Open on Codeforces'}
                      style={css({ '--r': p.rating ? rankFor(p.rating).color : 'var(--dim)' })}
                    >
                      <b>{p.index}</b>
                      <span className="pchip-n">{p.name}</span>
                      {p.rating && <span className="shx-mono">{p.rating}</span>}
                    </a>
                  ))}
                  {r.problems.length > shown.length && (
                    <span className="shx-mono self-center">
                      +{r.problems.length - shown.length} above 1500
                    </span>
                  )}
                </div>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}

const SORTS = [
  ['gain', 'Biggest gain'],
  ['part', 'Most rounds'],
  ['name', 'Name A–Z'],
] as const;

function ClubResults({ members }: { members: ClubRounds[] }) {
  const { me } = useStore();
  const [q, setQ] = useState(''),
    [pick, setPick] = useState<number | 'all'>('all'),
    [sort, setSort] = useState<(typeof SORTS)[number][0]>('gain');
  // The three newest rated rounds any member took part in, from each member's synced rounds.
  const byId = new Map<number, { id: number; name: string; at: number }>();
  for (const m of members) for (const r of m.cf_contests ?? []) byId.set(r.id, r);
  const report = [...byId.values()].sort((a, b) => b.at - a.at).slice(0, 3);
  const cell = (m: ClubRounds, id: number) => m.cf_contests?.find((r) => r.id === id);
  const cards = report.map((r) => {
    const took = members.filter((m) => cell(m, r.id));
    const best = took.sort((a, b) => cell(b, r.id)!.delta - cell(a, r.id)!.delta)[0];
    return { ...r, n: took.length, best };
  });
  const needle = q.trim().toLowerCase();
  const ids = pick === 'all' ? report.map((r) => r.id) : [pick];
  const gain = (m: ClubRounds) => ids.reduce((a, id) => a + (cell(m, id)?.delta ?? 0), 0);
  const rounds = (m: ClubRounds) => report.filter((r) => cell(m, r.id)).length;
  const people = members
    .filter(
      (m) =>
        ids.some((id) => cell(m, id)) &&
        (!needle || `${m.name} ${m.handle ?? ''}`.toLowerCase().includes(needle)),
    )
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name)
        : sort === 'part'
          ? rounds(b) - rounds(a)
          : gain(b) - gain(a),
    );
  const [shown, more] = useMore(people, 50);
  const openProfile = useOpenProfile();
  if (!report.length)
    return (
      <div className="cb-results">
        <h2 className="label cb-h">Club results</h2>
        <section className="shx-card">
          <p className="body dim">
            No club member with a linked handle took part in the last few rated rounds.
          </p>
        </section>
      </div>
    );
  return (
    <div className="cb-results">
      <h2 className="label cb-h">Club results · last {report.length} rounds</h2>
      <div className="cb-cards">
        {cards.map((c) => {
          const k = KINDS[kindOf(c.name)];
          return (
            <a
              key={c.id}
              className="shx-card cb-rc"
              href={`https://codeforces.com/contest/${c.id}`}
              target="_blank"
              rel="noreferrer"
              title={c.name}
              style={{ borderTopColor: k[1] }}
            >
              <span className="label">
                {k[0]} · {day(c.at)}
              </span>
              <span className="cb-rc-n">
                {c.n} <span>member{c.n === 1 ? '' : 's'} took part</span>
              </span>
              <span className="shx-mono">
                best:{' '}
                {c.best ? `${c.best.name.split(' ')[0]} ${signed(cell(c.best, c.id)!.delta)}` : '—'}
              </span>
            </a>
          );
        })}
      </div>
      <div className="shx-tools">
        <label className="shx-search">
          <span className="sr">Search members</span>
          <Search />
          <input
            className="input"
            placeholder="Name or handle"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            data-save-ignore
          />
        </label>
        <div className="flex gap-1 flex-wrap" role="group" aria-label="Round">
          {(['all', ...report.map((r) => r.id)] as const).map((id) => {
            const r = report.find((x) => x.id === id);
            const k = r && KINDS[kindOf(r.name)];
            return (
              <button
                key={id}
                className={`shx-chip${pick === id ? ' on' : ''}`}
                aria-pressed={pick === id}
                onClick={() => setPick(id)}
              >
                <i className="cb-dot" style={{ background: k ? k[1] : 'var(--ink)' }} />
                {r && k ? `${k[0]} · ${day(r.at)}` : 'All rounds'}
              </button>
            );
          })}
        </div>
        <select
          className="input shx-select"
          aria-label="Sort members"
          value={sort}
          onChange={(e) => setSort(e.target.value as typeof sort)}
          data-save-ignore
        >
          {SORTS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <section className="shx-card strong flush scroll-x">
        <table className="tbl cb-t">
          <thead>
            <tr>
              <th>Member</th>
              {report.map((r) => {
                const k = KINDS[kindOf(r.name)];
                return (
                  <th key={r.id} className="r" style={{ color: k[1] }} title={r.name}>
                    {k[0]} · {day(r.at)}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((m) => (
              <tr key={m.id} className={m.id === me.id ? 'me' : ''}>
                <td>
                  <span className="flex items-center gap-2.5">
                    <button
                      type="button"
                      className="cb-who"
                      aria-label={`Open ${m.name}'s profile`}
                      onClick={(e) => openProfile(m.id, e.currentTarget)}
                    >
                      <MemberFace id={m.id} name={m.name} size={26} />
                      <strong>{m.name}</strong>
                    </button>
                    {m.handle && (
                      <span className="shx-mono" style={{ color: rankFor(m.cf_rating ?? 0).color }}>
                        @{m.handle}
                      </span>
                    )}
                  </span>
                </td>
                {report.map((r) => {
                  const x = cell(m, r.id);
                  return (
                    <td
                      key={r.id}
                      className="r cb-cell"
                      style={{ opacity: pick === 'all' || pick === r.id ? 1 : 0.35 }}
                    >
                      {x ? (
                        <>
                          {x.solved} solved · #{x.rank.toLocaleString('en-US')}{' '}
                          <b className={x.delta >= 0 ? 'td-good' : 'td-bad'}>{signed(x.delta)}</b>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {people.length === 0 && (
          <div className="shx-empty">
            <p>
              {needle
                ? `No member matches “${q.trim()}”.`
                : 'Nobody from the club took part in this round.'}
            </p>
            {(needle || pick !== 'all') && (
              <button className="btn xs line" onClick={() => (setQ(''), setPick('all'))}>
                Clear filters
              </button>
            )}
          </div>
        )}
        {more}
      </section>
    </div>
  );
}

export default function ContestsClient({
  up,
  members,
}: {
  up: ContestItem[];
  members: ClubRounds[];
}) {
  const { me } = useStore();
  return (
    <ContestsPage at="/train/contests">
      <div className="cb-grid">
        <Upcoming up={up} />
        <Upsolve mine={members.find((m) => m.id === me.id)} />
      </div>
      <ClubResults members={members} />
    </ContestsPage>
  );
}
