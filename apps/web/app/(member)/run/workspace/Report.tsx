'use client';
// Run → Workspace → Reports: the club's year from the API, laid out as a printable report. Each section's box
// decides whether it is in the PDF; the contents column jumps to it.
import { useEffect, useState } from 'react';
import {
  postName,
  RANKS,
  roleName,
  type AnnualReport,
  type Post,
  type Role,
} from '@fecpc/contracts';
import { fmtDate } from '@fecpc/content/site';
import { MemberFace } from '@/components/app/shared/MemberFace';
import { Cbx } from '@/components/app/admin/parts';
import { site } from '@/lib/site';

const KEYS = [
  ['mem', 'Membership and retention', 'Membership'],
  ['con', 'Contest results', 'Contests'],
  ['ev', 'Events and attendance', 'Events'],
  ['mon', 'Money in and out', 'Money'],
  ['alu', 'Alumni and jobs', 'Alumni and jobs'],
  ['off', 'Officers and thanks', 'Officers'],
] as const;
type Key = (typeof KEYS)[number][0];

const tk = (n: number) => (n < 0 ? '−' : '') + '৳' + Math.abs(n).toLocaleString('en-US');
const num = (n: number) => n.toLocaleString('en-US');
const signed = (n: number, unit = '') => `${n < 0 ? '−' : '+'}${num(Math.abs(n))}${unit}`;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const s = (n: number, w: string) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;
const PLACE = ['', '1st', '2nd', '3rd'];
const DEPT = ['var(--acc)', '#00796F', '#B95E00', '#8F1A8F', 'var(--mut)'];
// Event status as a word plus a shared tone.
const TONE: Record<string, string> = {
  completed: 'good',
  ongoing: 'action',
  open: 'action',
  published: 'info',
  closed: 'info',
};
/** Titles that read as someone trying the form out: "test", "tst", or letters with no vowel ("dkdk"). */
const looksLikeTest = (t: string) =>
  /\b(test|tst|asdf|demo)\b/i.test(t) || /^[^aeiou\s\d]{3,}$/i.test(t.trim());

export function Report() {
  const [year, setYear] = useState<number | null>(null);
  const [r, setR] = useState<AnnualReport | null>(null);
  const [err, setErr] = useState(false);
  const [secs, setSecs] = useState<Record<Key, boolean>>({
    mem: true,
    con: true,
    ev: true,
    mon: true,
    alu: true,
    off: true,
  });
  const [hideTest, setHideTest] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    setErr(false);
    fetch('/api/members', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'annualReport', ...(year ? { year } : {}) }),
    })
      .then((x) => (x.ok ? (x.json() as Promise<AnnualReport>) : Promise.reject()))
      .then((x) => live && setR(x))
      .catch(() => live && setErr(true));
    return () => {
      live = false;
    };
  }, [year]);

  if (err)
    return <p className="ws-empty">Could not load the report. Reload the page to try again.</p>;
  if (!r) return <p className="ws-empty label">Loading the report…</p>;
  const { trend, membership: m, contests: c, money: $, alumni: a, officers: o } = r;
  const tests = r.events.list.filter((e) => looksLikeTest(e.title));
  const evs = hideTest ? r.events.list.filter((e) => !looksLikeTest(e.title)) : r.events.list;

  // The last month of this year is still running: headline figures read the last finished one.
  const last = trend.months.length - 1;
  const partial = r.year === new Date().getFullYear() && last > 0;
  const at = partial ? last - 1 : last;
  const from = Math.max(0, last - 5); // the bars show up to six months
  const kpis = (
    [
      ['Members', trend.members, '', ''],
      ['Active members', trend.active, '%', ' pts'],
      ['Problems solved', trend.solves, '', ''],
    ] as const
  ).map(([l, data, unit, dUnit]) => {
    const v = data[at] ?? 0,
      d = at > 0 ? v - data[at - 1]! : null,
      shown = data.slice(from),
      mx = Math.max(1, ...shown);
    return {
      l,
      v: num(v) + unit,
      d: d === null ? null : `${signed(d, dUnit || unit)} vs ${trend.months[at - 1]}`,
      up: (d ?? 0) >= 0,
      bars: shown.map((x, i) => ({
        m: trend.months[from + i]!,
        lab: x ? num(x) + unit : '',
        h: x ? Math.max(6, Math.round((x / mx) * 100)) : 2,
        cls: from + i === at ? 'cur' : partial && from + i === last ? 'part' : '',
      })),
    };
  });

  // One line per section, from the same numbers the section shows.
  const bigBatch = [...m.byBatch].sort((x, y) => y.n - x.n)[0];
  const topDept = m.byDept[0];
  const shortTeams = c.icpc.filter((t) => t.members.length < 3).length;
  const topEv = [...evs].sort((x, y) => y.entries - x.entries)[0];
  const net = $.inflow - $.outflow;
  const fullest = [...$.budgets]
    .filter((b) => b.plan > 0)
    .sort((x, y) => y.spent / y.plan - x.spent / x.plan)[0];
  const tasks = o.tasksDone.reduce((n, t) => n + t.n, 0);
  const line = (...parts: unknown[]) => parts.filter(Boolean).join(' · ');
  const TAKE: Record<Key, string> = {
    mem: line(
      `${s(m.total, 'member')}, ${m.activeRate}% active in ${r.year}`,
      bigBatch && `Batch ${bigBatch.batch} is the largest`,
      topDept && `${num(topDept.n)} of ${num(m.total)} study ${topDept.dept}`,
    ),
    con: line(
      `Members solved ${s(c.solved, 'problem')}`,
      c.promotions.length > 0 && s(c.promotions.length, 'promotion'),
      shortTeams > 0 && `${s(shortTeams, 'ICPC team')} still need members`,
    ),
    ev: line(
      s(evs.length, 'event'),
      topEv?.entries && `${topEv.title} drew the most people (${topEv.entries})`,
      r.events.rating !== null && `average rating ${r.events.rating} / 5`,
    ),
    mon: line(
      net < 0 ? `Spent ${tk(-net)} more than came in` : `${tk(net)} more came in than went out`,
      $.pending > 0 && `${s($.pending, 'payment')} still to check`,
      fullest && `${fullest.name} budget is ${pct(fullest.spent, fullest.plan)}% used`,
    ),
    alu: line(
      `${num(a.total)} alumni, ${num(a.available)} of them answer questions`,
      `${s(a.jobs, 'job')} shared from ${num(a.companies.length)} ${a.companies.length === 1 ? 'company' : 'companies'}`,
    ),
    off: line(
      `${s(o.people.length, 'officer')} finished ${s(tasks, 'task')} and filed ${s(o.docs, 'document')}`,
      o.helpers.length > 0 && `${s(o.helpers.length, 'member')} were thanked for helping`,
    ),
  };

  const on = (k: Key) => secs[k];
  const count = KEYS.filter(([k]) => on(k)).length;
  const copy = () => {
    const text =
      `${site.short} annual report ${r.year}\n` +
      KEYS.filter(([k]) => on(k))
        .map(([k, , l]) => `• ${l}: ${TAKE[k]}`)
        .join('\n');
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };
  const sect = (k: Key, i: number, children: React.ReactNode) => {
    const title = KEYS[i]![1];
    return (
      <section className={on(k) ? 'rp-sec' : 'rp-sec off'} id={`r-${k}`} aria-labelledby={`h-${k}`}>
        <header>
          <span className="no">0{i + 1}</span>
          <h2 id={`h-${k}`}>{title}</h2>
          {!on(k) && <span className="ws-tag info">Not in the PDF</span>}
          <span className="no-print">
            <Cbx
              on={on(k)}
              label={`Include ${title} in the PDF`}
              onClick={() => setSecs({ ...secs, [k]: !secs[k] })}
            />
          </span>
        </header>
        {on(k) && (
          <>
            <div className="rp-take">{TAKE[k]}</div>
            {children}
          </>
        )}
      </section>
    );
  };

  // Promotions grouped by the rank reached, highest first.
  const tiers = [...RANKS]
    .reverse()
    .map((t) => ({ ...t, names: c.promotions.filter((p) => p.to === t.title).map((p) => p.name) }))
    .filter((t) => t.names.length);
  const evMax = Math.max(1, ...evs.map((e) => e.entries));
  const lastMoney = $.byMonth.at(-1);

  return (
    <div className="rp ws-fade">
      <aside className="rp-toc no-print">
        <div>
          <p className="rp-lbl">Annual report</p>
          <div className="ws-seg" role="group" aria-label="Year">
            {r.years.map((y) => (
              <button key={y} aria-pressed={y === r.year} onClick={() => setYear(y)}>
                {y}
              </button>
            ))}
          </div>
        </div>
        <nav aria-label="Report sections">
          {KEYS.map(([k, l], i) => (
            <a key={k} className={on(k) ? 'rp-ti' : 'rp-ti off'} href={`#r-${k}`}>
              <span className="no">0{i + 1}</span>
              <span>{l}</span>
              <span className={on(k) ? 'mk on' : 'mk'}>{on(k) ? '✓' : '—'}</span>
            </a>
          ))}
        </nav>
        <p className="ws-help m-0">
          {count} of {KEYS.length} sections in the PDF · tick a section&apos;s box to change
        </p>
        <button className="btn sm" onClick={() => print()} disabled={!count}>
          Print or save PDF
        </button>
        <button className="btn sm line" onClick={copy}>
          {copied ? 'Summary copied' : 'Copy summary'}
        </button>
      </aside>

      <div className="rp-main">
        <div>
          <p className="rp-lbl m-0">
            {site.short} · Jan – {trend.months[last] ?? 'Dec'} {r.year}
          </p>
          <h2>Annual report {r.year}</h2>
        </div>

        <div className="rp-kpis">
          {kpis.map((k) => (
            <div key={k.l} className="rp-kpi">
              <p className="rp-lbl m-0">{k.l}</p>
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="v">{k.v}</span>
                {k.d && <span className={k.up ? 'rp-dl up' : 'rp-dl dn'}>{k.d}</span>}
              </div>
              <div
                className="rp-mb"
                role="img"
                aria-label={`${k.l} by month: ${k.bars.map((b) => `${b.m} ${b.lab || 0}`).join(', ')}`}
              >
                {k.bars.map((b) => (
                  <div key={b.m}>
                    <b>{b.lab}</b>
                    <i className={b.cls} style={{ height: `${b.h}%` }} />
                    <span>{b.m}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {sect(
          'mem',
          0,
          <>
            <Stats
              items={[
                ['Members', num(m.total)],
                ['Joined', num(m.joined), `in ${r.year}`],
                ['Active', `${m.activeRate}%`, `of ${num(m.total)}`, 'var(--ws-good)'],
                ['Alumni', num(m.alumni)],
                ['Suspended', num(m.suspended)],
              ]}
            />
            <div className="rp-grid">
              <div>
                <p className="rp-lbl">By batch</p>
                <Hbars
                  rows={m.byBatch.map((b) => [`Batch ${b.batch}`, b.n])}
                  color={(n, mx) => (n === mx ? 'var(--acc)' : 'var(--mut)')}
                  empty="No members yet"
                />
              </div>
              <div>
                <p className="rp-lbl">By department</p>
                {m.byDept.length ? (
                  <>
                    <div className="rp-stack" aria-hidden="true">
                      {m.byDept.map((d, i) => (
                        <i key={d.dept} style={{ flex: d.n, background: DEPT[Math.min(i, 4)] }} />
                      ))}
                    </div>
                    <div className="rp-lg">
                      {m.byDept.map((d, i) => (
                        <span key={d.dept}>
                          <em style={{ background: DEPT[Math.min(i, 4)] }} />
                          {d.dept}
                          <b>
                            {num(d.n)} · {pct(d.n, m.total)}%
                          </b>
                        </span>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="ws-help">No members yet</p>
                )}
              </div>
              <div>
                <p className="rp-lbl">Squads</p>
                <Hbars rows={m.bySquad.map((q) => [q.squad, q.n])} empty="No members yet" />
              </div>
            </div>
          </>,
        )}

        {sect(
          'con',
          1,
          <>
            <Stats
              items={[
                ['Rated rounds', num(c.rounds)],
                ['Round entries', num(c.entries)],
                ['Contestants', num(c.contestants)],
                ['Problems solved', num(c.solved)],
                [
                  'Best rank',
                  c.best ? `#${num(c.best.rank)}` : '—',
                  c.best ? `${c.best.name} · ${c.best.contest}` : '',
                ],
              ]}
            />
            <div className="rp-grid">
              <div>
                <p className="rp-lbl">Most problems solved</p>
                <Hbars
                  rows={c.solvers.slice(0, 6).map((x) => [x.name, x.n])}
                  color={() => 'var(--acc)'}
                  empty={`Nobody solved a problem in ${r.year}`}
                />
                <p className="rp-lbl mt-3.5">Rating gains</p>
                {c.gains.map((g) => (
                  <div key={g.id} className="rp-kv">
                    <span>
                      {g.name} <small>· {s(g.rounds, 'round')}</small>
                    </span>
                    <b style={{ color: g.delta < 0 ? 'var(--ws-bad)' : 'var(--ws-good)' }}>
                      {signed(g.delta)}
                    </b>
                  </div>
                ))}
                {c.gains.length === 0 && <p className="ws-help">No rated rounds in {r.year}</p>}
              </div>
              <div className="w2">
                <p className="rp-lbl">Promotions · {c.promotions.length}</p>
                {tiers.map((t) => (
                  <div key={t.title} className="rp-tier">
                    <div>
                      <b style={{ color: t.textColor }}>{t.title}</b>
                      <div className="ws-help">{s(t.names.length, 'member')}</div>
                    </div>
                    <div>
                      {t.names.map((n, i) => (
                        <span
                          key={i}
                          className="rp-chip"
                          style={{ borderLeft: `3px solid ${t.color}` }}
                        >
                          {n}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
                {tiers.length === 0 && <p className="ws-help">No rank promotions in {r.year}</p>}
              </div>
              <div className="all">
                <p className="rp-lbl">ICPC teams</p>
                <div className="rp-teams">
                  {c.icpc.map((t) => (
                    <div key={t.name} className="rp-team">
                      <div className="flex justify-between gap-2 items-center">
                        <b>{t.name}</b>
                        {t.members.length < 3 && (
                          <span className="ws-tag action">needs {3 - t.members.length} more</span>
                        )}
                      </div>
                      <div className="ws-help">Coach · {t.coach ?? 'none yet'}</div>
                      <div>{t.members.join(', ') || 'No members yet'}</div>
                    </div>
                  ))}
                </div>
                {c.icpc.length === 0 && <p className="ws-help">No ICPC teams</p>}
                <p className="rp-lbl mt-4">Club contest winners</p>
                {c.winners.map((w, i) => (
                  <div key={i} className="rp-kv">
                    <span>
                      {w.name} <small>· {w.event}</small>
                    </span>
                    <b>{PLACE[w.place] ?? `#${w.place}`}</b>
                  </div>
                ))}
                {c.winners.length === 0 && (
                  <p className="ws-help">No club contest winners recorded in {r.year}</p>
                )}
              </div>
            </div>
          </>,
        )}

        {sect(
          'ev',
          2,
          <>
            <Stats
              items={[
                ['Events', num(evs.length)],
                ['Approved entries', num(evs.reduce((n, e) => n + e.entries, 0))],
                ['People who came', num(r.events.people)],
                ['Certificates', num(evs.reduce((n, e) => n + e.certs, 0))],
                [
                  'Average rating',
                  r.events.rating === null ? '—' : `${r.events.rating} / 5`,
                  '',
                  'var(--tone-action, var(--ink))',
                ],
              ]}
            />
            <div className="rp-erow hd">
              <span>Date</span>
              <span>Event</span>
              <span className="hx">Type</span>
              <span>Status</span>
              <span className="hx">Entries</span>
              <span className="hx" title="Certificates">
                Cert
              </span>
            </div>
            {evs.map((e) => {
              const t = looksLikeTest(e.title);
              return (
                <div key={e.id} className={t ? 'rp-erow test' : 'rp-erow'}>
                  <span className="d">{fmtDate(e.date).replace(/,? \d{4}$/, '')}</span>
                  <span className="min-w-0">
                    <span className="font-medium">{e.title}</span>
                    {e.rating !== null && (
                      <span className="ws-help" style={{ color: 'var(--tone-action, var(--ink))' }}>
                        {' '}
                        ★ {e.rating}
                      </span>
                    )}
                    {t && <span className="ws-tag info ml-1.5">test?</span>}
                  </span>
                  <span className="ty hx">{e.type}</span>
                  <span>
                    <span className={`ws-tag ${TONE[e.status] ?? 'info'}`}>{e.status}</span>
                  </span>
                  <span className="en hx">
                    <span className="rp-bar">
                      <i style={{ width: `${pct(e.entries, evMax)}%`, background: 'var(--acc)' }} />
                    </span>
                    <b>{e.entries}</b>
                  </span>
                  <span className="c hx">{e.certs || '—'}</span>
                </div>
              );
            })}
            {evs.length === 0 && <p className="ws-help p-[14px_18px]">No events in {r.year}</p>}
            {tests.length > 0 && (
              <div className="rp-foot no-print">
                <button
                  className="rp-switch"
                  aria-pressed={hideTest}
                  aria-label="Leave out test events"
                  onClick={() => setHideTest(!hideTest)}
                />
                <span>Leave out {s(tests.length, 'event')} that look like tests</span>
                <span className="ws-help ml-auto truncate max-w-[45%]">
                  {tests.map((e) => e.title).join(', ')}
                </span>
              </div>
            )}
          </>,
        )}

        {sect(
          'mon',
          3,
          <>
            <Stats
              items={[
                ['In · verified', tk($.inflow), '', 'var(--ws-good)'],
                ['Out · approved', tk($.outflow), '', 'var(--ws-bad)'],
                ['Net', tk(net), String(r.year), net < 0 ? 'var(--ws-bad)' : 'var(--ws-good)'],
                ['Waiting to be checked', num($.pending), 'payments', 'var(--acc)'],
              ]}
            />
            <div className="rp-grid">
              <div>
                {lastMoney && (
                  <>
                    <p className="rp-lbl">{lastMoney.month} · in vs out</p>
                    <Hbars
                      rows={[
                        ['In', lastMoney.in],
                        ['Out', lastMoney.out],
                      ]}
                      color={(_, __, i) => (i ? 'var(--ws-bad)' : 'var(--ws-good)')}
                      fmt={tk}
                    />
                  </>
                )}
                <p className={`rp-lbl${lastMoney ? ' mt-3.5' : ''}`}>Income</p>
                {$.bySource.map((x) => (
                  <div key={x.label} className="rp-kv">
                    <span>
                      {x.label} <small>· {num(x.n)} paid</small>
                    </span>
                    <b>{tk(x.total)}</b>
                  </div>
                ))}
                {$.bySource.length === 0 && (
                  <p className="ws-help">No verified payments in {r.year}</p>
                )}
                <p className="rp-lbl mt-3.5">Spending</p>
                {$.byCategory.map((x) => (
                  <div key={x.category} className="rp-kv">
                    <span>{x.category}</span>
                    <b>{tk(x.total)}</b>
                  </div>
                ))}
                {$.byCategory.length === 0 && (
                  <p className="ws-help">No approved expenses in {r.year}</p>
                )}
              </div>
              <div className="w2">
                <p className="rp-lbl">Event budgets</p>
                {$.budgets.map((b) => {
                  const p = pct(b.spent, b.plan),
                    col =
                      p > 100
                        ? 'var(--ws-bad)'
                        : p >= 80
                          ? 'var(--tone-action, var(--acc))'
                          : 'var(--ws-good)';
                  return (
                    <div
                      key={b.name}
                      className="py-2 [border-top:1px_solid_var(--line)] first-of-type:border-t-0"
                    >
                      <div className="rp-kv p-0">
                        <span className="font-semibold">{b.name}</span>
                        <span className="ws-help">
                          {tk(b.spent)} of {tk(b.plan)} ·{' '}
                          <b style={{ color: col }}>{p > 100 ? `over · ${p}%` : `${p}%`}</b>
                        </span>
                      </div>
                      <div className="rp-bar mt-1.5">
                        <i style={{ width: `${Math.min(p, 100)}%`, background: col }} />
                      </div>
                    </div>
                  );
                })}
                {$.budgets.length === 0 && <p className="ws-help">No event budgets</p>}
              </div>
            </div>
          </>,
        )}

        {sect(
          'alu',
          4,
          <>
            <Stats
              items={[
                ['Alumni', num(a.total)],
                [
                  'Answer questions',
                  num(a.available),
                  `${pct(a.available, a.total)}%`,
                  'var(--ws-good)',
                ],
                ['Jobs shared', num(a.jobs), `in ${r.year}`],
                ['Blog posts', num(a.posts)],
              ]}
            />
            <div className="p-[16px_18px]">
              <p className="rp-lbl">Companies that hired through the club</p>
              {a.companies.map((x) => (
                <span key={x.company} className="rp-chip">
                  {x.company}
                  {x.n > 1 && <small>· {x.n}</small>}
                </span>
              ))}
              {a.companies.length === 0 && <p className="ws-help">No jobs posted in {r.year}</p>}
            </div>
          </>,
        )}

        {sect(
          'off',
          5,
          <>
            <Stats
              items={[
                ['Officers', num(o.people.length)],
                ['Tasks finished', num(tasks)],
                ['Documents filed', num(o.docs)],
              ]}
            />
            <div className="rp-grid">
              <div>
                <p className="rp-lbl">Officers</p>
                {o.people.map((p) => (
                  <div key={p.id} className="flex items-center gap-2 py-1 text-[14px]">
                    <MemberFace id={p.id} name={p.name} size={22} />
                    <span className="flex-1">{p.name}</span>
                    <span className="ws-help">
                      {p.post
                        ? (postName[p.post as Post] ?? p.post)
                        : (roleName[p.role as Role] ?? p.role)}
                    </span>
                  </div>
                ))}
                {o.people.length === 0 && <p className="ws-help">No officers</p>}
              </div>
              <div>
                <p className="rp-lbl">Finished tasks</p>
                <Hbars
                  rows={o.tasksDone.map((t) => [t.name, t.n])}
                  color={() => 'var(--ws-good)'}
                  empty={`No tasks finished in ${r.year}`}
                />
              </div>
              <div>
                <p className="rp-lbl">Thanked for helping others</p>
                {o.helpers.map((h) => (
                  <span key={h.id} className="rp-chip">
                    ♥ {h.name}
                    {h.n > 1 && <small>· {h.n}</small>}
                  </span>
                ))}
                {o.helpers.length === 0 && <p className="ws-help">No help recorded in {r.year}</p>}
              </div>
            </div>
          </>,
        )}
      </div>
    </div>
  );
}

function Stats({ items }: { items: (readonly [string, string, string?, string?])[] }) {
  return (
    <div className="rp-stats">
      {items.map(([k, v, sub, col]) => (
        <div key={k}>
          <p className="rp-lbl m-0">{k}</p>
          <div className="v" style={col ? { color: col } : undefined}>
            {v}
          </div>
          {sub && <div className="s">{sub}</div>}
        </div>
      ))}
    </div>
  );
}

/** Horizontal bars, scaled to the largest row. */
function Hbars({
  rows,
  color = () => 'var(--mut)',
  fmt = num,
  empty,
}: {
  rows: [string, number][];
  color?: (n: number, max: number, i: number) => string;
  fmt?: (n: number) => string;
  empty?: string;
}) {
  const mx = Math.max(1, ...rows.map((r) => r[1]));
  if (!rows.length) return empty ? <p className="ws-help">{empty}</p> : null;
  return rows.map(([l, n], i) => (
    <div key={l + i} className="rp-hb" style={{ '--c': color(n, mx, i) } as React.CSSProperties}>
      <span className="t" title={l}>
        {l}
      </span>
      <span className="tr">
        <i style={{ width: `${pct(n, mx)}%` }} />
      </span>
      <span className="n">{fmt(n)}</span>
    </div>
  ));
}
