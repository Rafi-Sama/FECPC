'use client';
import './sheets.styles.css';

import { Page } from '@/components/app/Shell';
import { useStore } from '@/components/app/Store';
import { recheck, useSolved } from '@/components/app/Judge';
import { cfUrl, sheet } from '@fecpc/content/member-area';
import { can } from '@fecpc/contracts';
import { Verified } from '@/components/app/sheets/Verified';
import { CuratedTab, WeeklyTab } from '@/components/app/sheets/SheetBoard';
import { useEffect, useState } from 'react';
import { useTab } from '@/lib/useTab';

const tabs = [
  ['week', 'This week'],
  ['curated', 'Curated'],
  ['core', 'Core'],
] as const;
type Tab = (typeof tabs)[number][0];

const topics = [...new Set(sheet.map((p) => p.topic))];

/** Asks Codeforces again for the member's solves; the sheets pick the result up at once. */
function Sync() {
  const { s, syncJudges } = useStore();
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  // A click re-reads Codeforces even when the server's once-a-minute sync turns it away, so it counts as a sync.
  const [local, setLocal] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000); // keep "synced 3m ago" current
    return () => clearInterval(t);
  }, []);
  if (!s.handle) return null;
  const last = Math.max(s.syncedAt ? Date.parse(s.syncedAt) : 0, local);
  const min = last ? Math.floor((Date.now() - last) / 60_000) : null;
  const ago =
    min === null
      ? 'never'
      : min < 1
        ? 'now'
        : min < 60
          ? `${min}m ago`
          : min < 1440
            ? `${Math.floor(min / 60)}h ago`
            : `${Math.floor(min / 1440)}d ago`;
  return (
    <button
      className="btn xs ghost shx-sync"
      title="Solved status comes from Codeforces. Click to sync again."
      aria-label={`Sync Codeforces, last synced ${ago}`}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const ok = await recheck(s.handle);
        await syncJudges();
        if (ok) setLocal(Date.now());
        setBusy(false);
      }}
    >
      <svg
        className={busy ? 'spin' : ''}
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden
      >
        <path d="M20 12a8 8 0 01-14 5.3M4 12a8 8 0 0114-5.3M18 3v4h-4M6 21v-4h4" />
      </svg>
      {busy ? 'syncing…' : `synced ${ago}`}
    </button>
  );
}

export default function Sheets() {
  const [tab, setTab] = useTab<Tab>('/train/sheets', {
    week: '',
    curated: 'curated',
    core: 'core',
  });
  const i = tabs.findIndex(([k]) => k === tab);
  return (
    <Page
      title={
        <>
          Sheets<span className="acc">.</span>
        </>
      }
      aside={
        <div className="flex gap-2.5 items-center flex-wrap">
          <Sync />
          <div className="shx-seg" role="tablist" aria-label="Sheet kinds">
            <span
              className="shx-seg-ind"
              style={{
                width: `calc((100% - 6px) / ${tabs.length})`,
                transform: `translateX(${i * 100}%)`,
              }}
              aria-hidden
            />
            {tabs.map(([k, label]) => (
              <button
                key={k}
                role="tab"
                aria-selected={tab === k}
                className={tab === k ? 'on' : ''}
                onClick={() => setTab(k)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      }
    >
      <div className="bento">
        {tab === 'week' ? <WeeklyTab /> : tab === 'curated' ? <CuratedTab /> : <Core />}
      </div>
    </Page>
  );
}

/** The fixed starter ladder by topic. Ticks here count for sheet XP once Codeforces confirms them. */
function Core() {
  const { s, act, counts } = useStore();
  const rate = (id: string) =>
    Math.round(((counts.solved[id] ?? 0) / Math.max(1, counts.peopleCount)) * 100); // share of members who marked it solved
  const { synced: auto, isSolved: isDone } = useSolved();
  const done = sheet.filter((p) => isDone(p.id)).length;

  // Pick up to 4 unsolved problems from distinct topics
  const nextUp = (() => {
    const seen = new Set<string>();
    const picks: typeof sheet = [];
    for (const p of sheet) {
      if (isDone(p.id)) continue;
      if (!seen.has(p.topic)) {
        seen.add(p.topic);
        picks.push(p);
      }
      if (picks.length === 4) break;
    }
    return picks;
  })();

  return (
    <>
      <section className="panel col-span-full">
        <div className="row between items-end">
          <div>
            <p className="label">overall</p>
            <p className="big">
              {done} / {sheet.length}
            </p>
          </div>
        </div>
        <div
          className="meter h-[20px]"
          style={{ '--v': `${(done / sheet.length) * 100}%` } as React.CSSProperties}
        >
          <i />
        </div>
        {nextUp.length > 0 && (
          <div className="flex flex-row flex-nowrap items-center gap-[0.5rem] mt-[0.5rem] overflow-x-auto text-[inherit]">
            <span className="dim whitespace-nowrap">next up:</span>
            {nextUp.map((p, i) => (
              <span className="whitespace-nowrap" key={p.id}>
                <a className="link acc" href={cfUrl(p.id)} target="_blank" rel="noreferrer">
                  {p.id} {p.name}
                </a>
                {i < nextUp.length - 1 && <span className="dim"> ·</span>}
              </span>
            ))}
          </div>
        )}
      </section>
      {topics.map((t) => {
        const ps = sheet.filter((p) => p.topic === t),
          d = ps.filter((p) => isDone(p.id)).length;
        return (
          <section key={t} className="panel c6 topic" data-topic={t}>
            <div className="row between">
              <h2 className="h3">{t.toLowerCase()}/</h2>
              <span className="acc num">
                {d}/{ps.length}
              </span>
            </div>
            <div
              className="meter"
              style={{ '--v': `${(d / ps.length) * 100}%` } as React.CSSProperties}
            >
              <i />
            </div>
            <div>
              {ps.map((p) => (
                <div
                  key={p.id}
                  className={`core-row [&_a]:[text-decoration:none] [&_a]:text-hi [&_a:hover]:text-acc [&.done_a]:[color:var(--dim)]  [display:grid] grid-cols-[28px_minmax(0,1fr)_auto_auto] gap-3 items-center p-[9px_0] text-[15px] ${isDone(p.id) ? 'done' : ''}`}
                >
                  <input
                    type="checkbox"
                    className="check"
                    aria-label={`${p.name} solved`}
                    checked={isDone(p.id)}
                    disabled={auto.has(p.id)}
                    onChange={() => act('toggle', { list: 'solved', id: p.id })}
                  />
                  <a className="core-open" href={cfUrl(p.id)} target="_blank" rel="noreferrer">
                    <span className="dim">{p.id}</span> <span className="pname">{p.name}</span>
                  </a>
                  <span className={`label ${p.must ? '' : 'dim'} inline-flex items-center gap-1.5`}>
                    {(s.solved.includes(p.id) || auto.has(p.id)) && (
                      <Verified on={auto.has(p.id) || s.verified.includes(p.id)} />
                    )}
                    {auto.has(p.id) ? 'synced' : p.must ? 'must' : 'optional'}
                  </span>
                  <span className="num acc2">{p.rating}</span>
                </div>
              ))}
            </div>
          </section>
        );
      })}
      {can(s.roles, 'sheet.stats') ? (
        <section className="panel c8 col-span-full">
          <p className="label">where members get stuck · least-solved problems on the sheet</p>
          <div className="scroll-x">
            <table className="tbl">
              <thead>
                <tr>
                  <th>problem</th>
                  <th>topic</th>
                  <th className="r">rating</th>
                  <th className="r">club completion</th>
                </tr>
              </thead>
              <tbody>
                {[...sheet]
                  .sort((a, b) => rate(a.id) - rate(b.id))
                  .slice(0, 6)
                  .map((p) => (
                    <tr key={p.id}>
                      <td className="hi">
                        {p.id} {p.name}
                      </td>
                      <td>{p.topic}</td>
                      <td className="r">{p.rating}</td>
                      <td className="r">
                        <span className={rate(p.id) < 40 ? 'bad' : 'acc'}>{rate(p.id)}%</span>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </>
  );
}
