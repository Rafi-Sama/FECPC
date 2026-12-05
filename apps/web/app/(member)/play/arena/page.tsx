'use client';
import './arena.styles.css';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useStore } from '@/components/app/Store';
import { useTab } from '@/lib/useTab';
import { useSolved } from '@/components/app/Judge';
import { cfUrl } from '@fecpc/content/member-area';
import { LEVEL, level, xpRates } from '@fecpc/contracts';
import {
  Blocks,
  Challenges,
  Fantasy,
  Ranks,
  Trophies,
  cfCol,
} from '@/components/app/arena/ArenaExtra';
import { SolveCheck, useDaily } from '@/components/app/home/Daily';

const tabs = [
  ['daily', 'Daily'],
  ['chal', 'Challenges'],
  ['ranks', 'Ranks'],
  ['fantasy', 'Fantasy'],
  ['trophies', 'Trophies'],
] as const;
const SLUGS = {
  daily: '',
  chal: 'challenges',
  ranks: 'ranks',
  fantasy: 'fantasy',
  trophies: 'trophies',
};

// The three daily monsters: easy, medium, hard (11×8 pixel sprites).
const MOBS = [
  {
    col: '#38E1F0',
    rows: [
      '.....#.....',
      '....###....',
      '...#####...',
      '..##.#.##..',
      '..#######..',
      '...#.#.#...',
      '..#.....#..',
      '...#...#...',
    ],
  },
  {
    col: '#FF4F8B',
    rows: [
      '..#.....#..',
      '...#...#...',
      '..#######..',
      '.##.###.##.',
      '###########',
      '#.#######.#',
      '#.#.....#.#',
      '...##.##...',
    ],
  },
  {
    col: '#FFD23F',
    rows: [
      '...#####...',
      '.#########.',
      '###########',
      '###..#..###',
      '###########',
      '..##...##..',
      '.##.###.##.',
      '##.......##',
    ],
  },
].map((m) => ({
  col: m.col,
  d: m.rows
    .flatMap((r, y) => [...r].map((c, x) => (c === '#' ? `M${x} ${y}h1v1h-1z` : '')))
    .join(''),
}));

const HEART = 'M1 1h4v1h1v1h1V2h1V1h4v1h1v4h-1v1h-1v1H9v1H8v1H5V9H4V8H3V7H2V6H1z';
const pad = (n: number) => String(n).padStart(2, '0');

/** Time to the member's local midnight, when the daily three change. */
function useReset() {
  const left = () => {
    const m = new Date();
    m.setHours(24, 0, 0, 0);
    const s = Math.max(0, Math.floor((m.getTime() - Date.now()) / 6e4));
    return `${Math.floor(s / 60)}h ${pad(s % 60)}m`;
  };
  const [t, setT] = useState('');
  useEffect(() => {
    setT(left());
    const iv = setInterval(() => setT(left()), 3e4);
    return () => clearInterval(iv);
  }, []);
  return t;
}

export default function Arena() {
  const { s, me, xp, members, sheets, counts } = useStore();
  const { isSolved, synced } = useSolved();
  const potd = useDaily();
  const reset = useReset();
  const [tab, setTab] = useTab('/play/arena', SLUGS);
  const lv = level(xp);
  const solveXp = xpRates(s.kv).solve;
  const week = sheets.find((x) => x.kind === 'weekly');
  const weekDone = week?.problems.filter((p) => isSolved(p.id)).length ?? 0;
  const rank = [...members].sort((x, y) => y.xp - x.xp).findIndex((m) => m.id === me.id) + 1;
  // Bounties: this week's problems no member has solved yet, hardest first. The first solver claims it.
  const bounties = [...(week?.problems ?? [])]
    .sort((a, b) => +(a.club > 0) - +(b.club > 0) || (b.rating ?? 0) - (a.rating ?? 0))
    .slice(0, 6);
  return (
    <div className="page arena">
      <header className="a-head">
        <h1 className="a-title">ARENA</h1>
        <div className="a-tabs" role="tablist" aria-label="Arena modes">
          {tabs.map(([k, l]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              className={`a-tab ${tab === k ? 'on' : ''}`}
              onClick={() => setTab(k)}
            >
              {l}
            </button>
          ))}
        </div>
      </header>

      <div className="a-hud">
        <div className="a-box">
          <div className="a-lbl">Club rank</div>
          <div className="v" style={{ color: 'var(--a-gold)' }}>
            #
            {members.length ? (
              rank || '—'
            ) : (
              // The roster loads after the page: hold the rank's width so the box does not wrap later.
              <span style={{ visibility: 'hidden' }}>
                {'0'.repeat(String(counts.peopleCount).length)}
              </span>
            )}
            <small> /{counts.peopleCount}</small>
          </div>
        </div>
        <Link className="a-box" href="/xp">
          <div className="a-lbl">
            LV {lv.lv} → {lv.lv + 1}
          </div>
          <div className="v">
            {LEVEL - lv.into}
            <small> xp</small>
          </div>
          <Blocks v={lv.into} of={LEVEL} on="#FFD23F" />
        </Link>
        <div className="a-box">
          <div className="a-lbl">
            Daily cleared
            {/* Kept in the layout before the time is known, so the label does not wrap later and push the page. */}
            <span style={reset ? undefined : { visibility: 'hidden' }}>
              {` · resets ${reset || '0h 00m'}`}
            </span>
          </div>
          <div
            className="a-hearts"
            role="img"
            aria-label={`${potd.filter((p) => synced.has(p.id)).length} of ${potd.length} cleared`}
          >
            {potd.map((p) => (
              <svg key={p.id} width="26" height="22" viewBox="0 0 13 11" aria-hidden>
                <path d={HEART} fill={synced.has(p.id) ? '#FF4F8B' : '#2A1F55'} />
              </svg>
            ))}
          </div>
        </div>
        <Link className="a-box" href="/train/sheets">
          <div className="a-lbl">Weekly sheet</div>
          <div className="v">
            {weekDone}
            <small> /{week?.problems.length ?? 0}</small>
          </div>
        </Link>
      </div>

      {tab === 'daily' && (
        <>
          {potd.length ? (
            <div className="a-g3">
              {potd.map((p, i) => {
                const mob = MOBS[i % 3]!;
                const dead = synced.has(p.id);
                return (
                  <article key={p.id} className={`a-box a-mob ${dead ? 'dead' : ''}`}>
                    <div className="stage">
                      <svg
                        className={`a-sprite a-crisp ${dead ? 'dead' : ''}`}
                        viewBox="0 0 11 8"
                        aria-hidden
                      >
                        <path d={mob.d} fill={mob.col} />
                      </svg>
                      {dead && <div className="a-boom">+{solveXp} XP</div>}
                    </div>
                    <div className="a-px" style={{ fontSize: 14, color: mob.col }}>
                      {p.tier.toUpperCase()} · {p.rating}
                    </div>
                    <a className="a-link name" href={cfUrl(p.id)} target="_blank" rel="noreferrer">
                      {p.name} ↗
                    </a>
                    <div className="a-mono a-mute" style={{ fontSize: 12 }}>
                      {p.id} · {p.club} in club cleared it
                    </div>
                    <div className="a-foot">
                      {dead ? <div className="a-cleared">Cleared</div> : <SolveCheck id={p.id} />}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="a-box a-empty" style={{ marginBottom: 24 }}>
              This week&apos;s problems are being picked.
            </p>
          )}
          <section className="a-box" style={{ padding: '8px 0' }}>
            <div className="a-hd" style={{ padding: '12px 20px' }}>
              <span className="a-lbl">Bounties · first in club claims the points</span>
              <span className="a-lbl">{bounties.filter((b) => b.club === 0).length} open</span>
            </div>
            {bounties.map((b) => (
              <div key={b.id} className="a-row a-bounty" style={{ opacity: b.club > 0 ? 0.5 : 1 }}>
                <span className="a-mono id">{b.id}</span>
                <span className="nm">{b.name}</span>
                <span className="a-mono st">
                  {b.club > 0
                    ? `claimed · ${b.club} solved it`
                    : isSolved(b.id)
                      ? 'you solved it · claim shows after sync'
                      : 'unclaimed'}
                </span>
                <span className="pts" style={{ color: cfCol(b.rating ?? 0) }}>
                  {b.rating ?? '—'}
                </span>
                <a className="a-tab" href={cfUrl(b.id)} target="_blank" rel="noreferrer">
                  Hunt
                </a>
              </div>
            ))}
            {bounties.length === 0 && <p className="a-row a-empty">No sheet this week yet.</p>}
          </section>
        </>
      )}
      {tab === 'chal' && <Challenges />}
      {tab === 'ranks' && <Ranks />}
      {tab === 'fantasy' && <Fantasy />}
      {tab === 'trophies' && <Trophies />}
    </div>
  );
}
