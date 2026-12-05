'use client';
import './xp.styles.css';
// XP as a climb: the total is your altitude, each level a camp, the history a trail log of where the XP came from.
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Page } from '@/components/app/Shell';
import { useStore } from '@/components/app/Store';
import {
  LEVEL,
  level,
  titles,
  xpRates,
  XP_RULES,
  type XpHistoryItem,
  type XpKey,
} from '@fecpc/contracts';
import { relTime } from '@/components/app/shared/MarkdownEditor';

type Data = {
  items: XpHistoryItem[];
  more: boolean;
  breakdown: { kind: XpKey; count: number; points: number }[];
};
type Group = (typeof XP_RULES)[number]['group'] | 'start' | 'rate';
const RULE = Object.fromEntries(XP_RULES.map((r) => [r.key, r])) as Record<
  XpKey,
  (typeof XP_RULES)[number]
>;
const GROUPS = [...new Set(XP_RULES.map((r) => r.group))];
const n = (x: number) => x.toLocaleString('en-US');

// One line icon per kind of XP, drawn in the nav icons' stroke.
const ICON: Record<Group, string> = {
  Training: 'M8 6l-5 6 5 6M16 6l5 6-5 6M13.5 4l-3 16',
  Habits: 'M12 3c1 4 6 5.5 6 11a6 6 0 01-12 0c0-3 2-4.5 2-7 2 1.5 3 3 3 5 1.5-1 2-3 1-9z',
  Club: 'M5 21V4M5 4h12l-2.5 4L17 12H5',
  Community: 'M4 5h16v11H9l-5 4V5z',
  Kudos: 'M12 20s-7-4.4-7-9.2A3.8 3.8 0 0112 8.5a3.8 3.8 0 017 2.3C19 15.6 12 20 12 20z',
  start: 'M3 20l6-10 4 6 3-4 5 8H3z',
  rate: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6',
};
const Icon = ({ g, size = 18 }: { g: Group; size?: number }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d={ICON[g]} />
  </svg>
);

const groupOf = (it: XpHistoryItem): Group =>
  it.note === 'start'
    ? 'start'
    : it.note === 'rate'
      ? 'rate'
      : (RULE[it.kind]?.group ?? 'Training');
const dayKey = (iso: string) => new Date(iso).toDateString();
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString(),
    yday = new Date(Date.now() - 864e5).toDateString();
  return d.toDateString() === today
    ? 'Today'
    : d.toDateString() === yday
      ? 'Yesterday'
      : d.toLocaleDateString('en-GB', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
};

async function load(before?: number): Promise<Data | null> {
  try {
    const res = await fetch('/api/members', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'xpHistory', ...(before ? { before } : {}) }),
    });
    return res.ok ? ((await res.json()) as Data) : null;
  } catch {
    return null;
  }
}

// The climb from this level's flag to the next: the trail's corners, in the art's 540×280 box.
const TRAIL: [number, number][] = [
  [40, 230],
  [120, 196],
  [170, 214],
  [250, 150],
  [290, 176],
  [360, 112],
  [392, 128],
  [452, 70],
  [500, 40],
];
function pointAt(f: number): [number, number] {
  const seg = TRAIL.slice(1).map((p, i) => Math.hypot(p[0] - TRAIL[i]![0], p[1] - TRAIL[i]![1]));
  let d = f * seg.reduce((a, x) => a + x, 0);
  for (let i = 0; i < seg.length; i++) {
    if (d <= seg[i]!) {
      const r = d / seg[i]!,
        [a, b] = [TRAIL[i]!, TRAIL[i + 1]!];
      return [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r];
    }
    d -= seg[i]!;
  }
  return TRAIL.at(-1)!;
}

function Climb({ f, from }: { f: number; from: number }) {
  // The climber walks up to where you are over two seconds, easing out.
  const [t, setT] = useState(0);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setT(1);
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 2000);
      setT(1 - Math.pow(1 - k, 3));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);
  const [x, y] = pointAt(f * t);
  const flag = (px: number, py: number, label: string, tx: number, ty: number) => (
    <g transform={`translate(${px} ${py})`}>
      <path d="M0 0 V-28" stroke="var(--ink)" strokeWidth="2" />
      <path className="xp-flag" d="M0 -28 h18 l-5 6 5 6 h-18z" fill="var(--acc)" />
      <text x={tx} y={ty} className="xp-svgt">
        {label}
      </text>
    </g>
  );
  return (
    <svg
      viewBox="0 0 540 280"
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMax meet"
      role="img"
      aria-label={`Climb from level ${from} to level ${from + 1}; you are ${Math.round(f * 100)}% of the way`}
    >
      <path
        d="M0 120 C120 90 200 150 320 110 S480 60 540 80"
        fill="none"
        stroke="var(--xp-hair)"
        strokeWidth="1"
      />
      <path
        d="M0 160 C140 130 220 190 340 150 S480 100 540 120"
        fill="none"
        stroke="var(--xp-hair)"
        strokeWidth="1"
      />
      <path
        d="M0 280 L40 230 L120 196 L170 214 L250 150 L290 176 L360 112 L392 128 L452 70 L500 40 L540 70 L540 280 Z"
        fill="var(--panel)"
        stroke="var(--line2)"
        strokeWidth="1.5"
      />
      <path
        className="xp-climb"
        d="M40 230 L120 196 L170 214 L250 150 L290 176 L360 112 L392 128 L452 70 L500 40"
        fill="none"
        stroke="var(--acc)"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M360 112 L392 128 L452 70 L500 40"
        fill="none"
        stroke="var(--ink)"
        strokeWidth="1.5"
        strokeDasharray="4 4"
      />
      {flag(40, 230, `LV ${from}`, -34, -12)}
      {flag(500, 40, `LV ${from + 1}`, -44, -14)}
      <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
        <circle r="7" fill="var(--acc)" stroke="var(--panel)" strokeWidth="3" />
        <text x="-12" y="-14" className="xp-svgt" fontSize="12" fontWeight="700">
          You
        </text>
      </g>
    </svg>
  );
}

const ROUTES = ['Training', 'Habits', 'Club', 'Community', 'Kudos'] as const;
const EMPTY: Record<string, [string, string]> = {
  Training: ['/train/sheets', 'Open this week’s sheet'],
  Habits: ['/today', 'Check in today'],
  Club: ['/club/events', 'Find an event'],
  Community: ['/club/community', 'Write a post'],
  Kudos: ['/club/members', 'Give kudos'],
};

export default function XpHistory() {
  const { s, xp, me } = useStore();
  const rates = xpRates(s.kv);
  const lv = level(xp);
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [route, setRoute] = useState<Group | 'all'>('all');
  const [open, setOpen] = useState<Record<string, boolean>>({
    Training: true,
    Habits: true,
    Kudos: true,
  });

  // Reload when the total changes, so a new line shows up right after the action that earned it.
  const refresh = useCallback(async () => {
    const d = await load();
    if (d) setData(d);
    else setFailed(true);
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh, xp]);

  const older = async () => {
    const last = data?.items.at(-1);
    if (!last) return;
    setBusy(true);
    const d = await load(last.id);
    setBusy(false);
    if (d) setData((x) => x && { ...x, items: [...x.items, ...d.items], more: d.more });
  };

  // What was earned before history began is one opening line.
  const lines: XpHistoryItem[] = [];
  for (const it of data?.items ?? []) {
    const prev = lines.at(-1);
    if (it.note === 'start' && prev?.note === 'start' && prev.at === it.at)
      lines[lines.length - 1] = { ...prev, delta: prev.delta + it.delta };
    else lines.push(it);
  }
  const shown = lines.filter((it) => route === 'all' || groupOf(it) === route);
  const days: [string, XpHistoryItem[]][] = [];
  // Base camp is its own group, whatever day it was recorded.
  const key = (it: XpHistoryItem) => (it.note === 'start' ? 'start' : dayKey(it.at));
  for (const it of shown) {
    if (days.at(-1) && key(days.at(-1)![1][0]!) === key(it)) days.at(-1)![1].push(it);
    else days.push([it.note === 'start' ? 'Earlier' : dayLabel(it.at), [it]]);
  }
  const earned = lines.filter((x) => x.note !== 'start');
  const gained = (since: number) =>
    earned.filter((x) => Date.parse(x.at) >= since).reduce((a, x) => a + x.delta, 0);
  const midnight = new Date(new Date().toDateString()).getTime();
  const today = gained(midnight),
    week = gained(midnight - 6 * 864e5);
  const left = LEVEL - lv.into;
  const pace = week > 0 ? Math.ceil(left / (week / 7)) : 0;
  const paceText = !pace
    ? ''
    : pace <= 1
      ? ' · about a day at your pace'
      : pace < 14
        ? ` · about ${pace} days at your pace`
        : pace < 60
          ? ` · about ${Math.round(pace / 7)} weeks at your pace`
          : ` · about ${Math.round(pace / 30)} months at your pace`;
  // The last 14 days, oldest first, from the loaded part of the log.
  const daily = Array.from({ length: 14 }, (_, i) => {
    const from = midnight - (13 - i) * 864e5;
    return {
      at: from,
      v: earned
        .filter((x) => {
          const t = Date.parse(x.at);
          return t >= from && t < from + 864e5;
        })
        .reduce((a, x) => a + Math.max(0, x.delta), 0),
    };
  });
  const dmax = Math.max(1, ...daily.map((d) => d.v));

  const by = new Map((data?.breakdown ?? []).map((b) => [b.kind, b]));
  const best = [...by.values()].sort((a, b) => b.points - a.points)[0];
  const upvotesToday = earned
    .filter((x) => x.kind === 'feedUpvote' && Date.parse(x.at) >= midnight)
    .reduce((a, x) => a + Math.max(0, x.count ?? 0), 0);
  const caps = [
    {
      l: 'Kudos that earn XP',
      v: Math.min(s.kudosGiven ?? 0, rates.kudosGivenCap),
      m: rates.kudosGivenCap,
      g: 'Kudos',
    },
    {
      l: 'Feed upvote XP today',
      v: Math.min(upvotesToday, rates.feedUpvoteDailyCap),
      m: rates.feedUpvoteDailyCap,
      g: 'Community',
    },
  ];

  return (
    <Page
      title="XP"
      aside={
        <Link className="xp-btn" href="/play/arena">
          See club ranks →
        </Link>
      }
    >
      <div className="xp">
        <section className="xp-hero">
          <div className="xp-hero-l">
            <p className="xp-big">
              <span>{n(xp)}</span>
              <b>XP</b>
            </p>
            <p className="xp-rank">
              <b>Level {lv.lv}</b> · {lv.title} · {me.name.split(' ')[0]}&apos;s climb
            </p>
            <div>
              <div
                className="xp-meter"
                role="progressbar"
                aria-label={`Level ${lv.lv + 1}`}
                aria-valuemin={0}
                aria-valuemax={LEVEL}
                aria-valuenow={lv.into}
              >
                <i style={{ width: `${(lv.into / LEVEL) * 100}%` }} />
              </div>
              <p className="xp-left">
                <b>{n(left)} XP</b> to level {lv.lv + 1}
                {paceText}
              </p>
            </div>
            <dl className="xp-stats">
              <div>
                <dt>Today</dt>
                <dd data-up={today > 0 || undefined}>{today > 0 ? `+${n(today)}` : n(today)}</dd>
              </div>
              <div>
                <dt>Last 7 days</dt>
                <dd data-up={week > 0 || undefined}>{week > 0 ? `+${n(week)}` : n(week)}</dd>
              </div>
              <div>
                <dt>Best source</dt>
                <dd className="xp-best">{best ? RULE[best.kind]?.label : '—'}</dd>
              </div>
            </dl>
            <div className="xp-days" role="img" aria-label="XP earned per day, last 14 days">
              {daily.map((d, i) => (
                <div
                  key={d.at}
                  className="xp-day"
                  title={`${i === 13 ? 'Today' : new Date(d.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · +${d.v} XP`}
                >
                  <span
                    style={{
                      height: Math.max(3, Math.round((d.v / dmax) * 56)),
                      animationDelay: `${i * 0.04}s`,
                    }}
                    data-zero={!d.v || undefined}
                  />
                </div>
              ))}
            </div>
            <p className="xp-days-x">
              <span>
                {new Date(daily[0]!.at).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                })}
              </span>
              <span>today</span>
            </p>
          </div>
          <div className="xp-hero-r">
            <Climb f={lv.into / LEVEL} from={lv.lv} />
          </div>
        </section>

        <section className="xp-ladder-box">
          <p className="xp-sec-h">
            <span className="xp-lbl">The ladder</span>
            <span>a new title every {n(LEVEL)} XP</span>
          </p>
          <div className="xp-ladder">
            {titles.map((t, i) => {
              const at = Math.min(lv.lv, titles.length) - 1;
              return (
                <div key={t} className={i < at ? 'rung past' : i === at ? 'rung now' : 'rung'}>
                  <span className="rung-lv">
                    LV {i + 1}
                    {i === titles.length - 1 ? '+' : ''}
                  </span>
                  <span className="rung-t">{t}</span>
                  <span className="rung-x">from {n(i * LEVEL)} XP</span>
                </div>
              );
            })}
          </div>
        </section>

        <div className="xp-grid">
          <section className="xp-log">
            <p className="xp-sec-h">
              <span className="xp-h2">Trail log</span>
              <span className="xp-lbl">every change to your XP</span>
            </p>
            <div className="xp-chips" role="group" aria-label="Route">
              {(['all', ...ROUTES] as const).map((g) => (
                <button key={g} aria-pressed={route === g} data-g={g} onClick={() => setRoute(g)}>
                  <i />
                  {g === 'all' ? 'All' : g}
                </button>
              ))}
            </div>
            {failed && !data ? (
              <p className="xp-note">Could not load your trail. Reload the page to try again.</p>
            ) : !data ? (
              <p className="xp-note">Loading…</p>
            ) : days.length === 0 ? (
              <div className="xp-empty">
                <p>Nothing on this route yet</p>
                <Link className="xp-btn" href={(route !== 'all' && EMPTY[route]?.[0]) || '/today'}>
                  {(route !== 'all' && EMPTY[route]?.[1]) || 'Back to today'}
                </Link>
              </div>
            ) : (
              <>
                {days.map(([d, list]) => {
                  const sum = list.reduce((a, x) => a + x.delta, 0);
                  return (
                    <div key={d + list[0]!.id}>
                      <p className="xp-dayh">
                        <span>{d}</span>
                        <b>
                          {sum >= 0 ? '+' : '−'}
                          {n(Math.abs(sum))} XP
                        </b>
                      </p>
                      <div>
                        {list.map((it, i) => {
                          const g = groupOf(it);
                          const rule = RULE[it.kind];
                          return (
                            <div
                              key={it.id}
                              className="trail"
                              data-g={g}
                              style={{ animationDelay: `${i * 0.05}s` }}
                            >
                              <span className="tico">
                                <Icon g={g} size={16} />
                              </span>
                              <div className="min-w-0">
                                <p className="trail-t">
                                  {it.note === 'start' ? 'Base camp' : (rule?.label ?? it.kind)}
                                </p>
                                <p className="trail-s">
                                  {it.note === 'start'
                                    ? 'Everything earned before the trail log began'
                                    : it.note === 'rate'
                                      ? 'XP amount changed by the Super Admin'
                                      : it.count
                                        ? `${it.count > 0 ? '+' : '−'}${Math.abs(it.count)} × ${rates[it.kind] ?? 0} XP`
                                        : ''}
                                  {it.note !== 'start' && (
                                    <>
                                      {' · '}
                                      <time
                                        dateTime={it.at}
                                        title={new Date(it.at).toLocaleString('en-GB')}
                                      >
                                        {relTime(it.at)}
                                      </time>
                                    </>
                                  )}
                                </p>
                              </div>
                              <span className="trail-amt" data-down={it.delta < 0 || undefined}>
                                {it.delta >= 0 ? '+' : '−'}
                                {n(Math.abs(it.delta))}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                {data.more && (
                  <button className="xp-btn mt-4" disabled={busy} onClick={() => void older()}>
                    {busy ? 'Loading…' : 'Show older'}
                  </button>
                )}
              </>
            )}
          </section>

          <aside className="xp-side">
            <section className="xp-card">
              <p className="xp-sec-h">
                <span className="xp-h2">Routes</span>
                <span className="xp-lbl">where XP comes from</span>
              </p>
              {GROUPS.map((g) => {
                const rules = XP_RULES.filter((r) => r.group === g);
                const top = Math.max(1, ...rules.map((r) => by.get(r.key)?.points ?? 0));
                const total = rules.reduce((a, r) => a + (by.get(r.key)?.points ?? 0), 0);
                const on = !!open[g];
                return (
                  <div key={g} className="route" data-g={g}>
                    <button
                      className={on ? 'route-h open' : 'route-h'}
                      aria-expanded={on}
                      onClick={() => setOpen({ ...open, [g]: !on })}
                    >
                      <span className="route-ico">
                        <Icon g={g} size={14} />
                      </span>
                      <span className="flex-1">{g}</span>
                      <span className="route-tot">{n(total)} XP</span>
                      <svg
                        className="car"
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        aria-hidden
                      >
                        <path d="M9 6l6 6-6 6" />
                      </svg>
                    </button>
                    {on && (
                      <div className="route-rows">
                        {rules.map((r) => {
                          const b = by.get(r.key);
                          const pts = b?.points ?? 0;
                          return (
                            <div key={r.key} className="rrow" data-zero={pts ? undefined : ''}>
                              <span>
                                {r.label}
                                {b && b.count > 0 && <small> ×{n(b.count)}</small>}
                              </span>
                              <span className="rrow-v">
                                {pts ? n(pts) : `+${rates[r.key]} each`}
                              </span>
                              <span className="rbar">
                                <i
                                  style={{
                                    width: `${pts ? Math.max(2, Math.round((pts / top) * 100)) : 0}%`,
                                  }}
                                />
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
            <section className="xp-card">
              <p className="xp-lbl mb-3">Caps</p>
              {caps.map((c) => (
                <div key={c.l} className="xp-cap" data-g={c.g}>
                  <p>
                    <span>{c.l}</span>
                    <span>
                      {c.v}/{c.m}
                    </span>
                  </p>
                  <div className="xp-cap-bar">
                    <i style={{ width: `${Math.round((c.v / Math.max(1, c.m)) * 100)}%` }} />
                  </div>
                </div>
              ))}
              <p className="xp-foot">Upvotes reset at midnight; the kudos cap is for good.</p>
            </section>
          </aside>
        </div>
      </div>
    </Page>
  );
}
