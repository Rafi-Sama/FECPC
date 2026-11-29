'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Page } from '@/components/app/Shell';
import { useStore } from '@/components/app/Store';
import { HandleBox, recheck, useJudge, VjudgeBox } from '@/components/app/Judge';
import { badgeList } from '@/components/app/arena/ArenaExtra';
import { cfTitle } from '@fecpc/content/site';
import { owes, sheet } from '@fecpc/content/member-area';
import {
  level,
  PROFILE_LABEL,
  RANKS,
  rankFor,
  roleName,
  type MemberProfile,
  type ProfileField,
} from '@fecpc/contracts';
import { MemberFace } from '@/components/app/shared/MemberFace';
import { ProfileForm } from '@/components/app/members/ProfileForm';
import { printCv } from '@/lib/cv';

/** The member's full profile (with their private details), from the same read the Members page uses. */
function useMyProfile(id: string) {
  const [p, setP] = useState<MemberProfile | null>(null);
  const load = useCallback(async () => {
    const res = await fetch('/api/members', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'getMemberProfile', userId: id }),
    }).catch(() => null);
    if (res?.ok) setP((await res.json()) as MemberProfile);
  }, [id]);
  useEffect(() => void load(), [load]);
  return [p, load] as const;
}

const since = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '—';
const n = (x: number) => x.toLocaleString('en-US');

function Password({ handle }: { handle: string }) {
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<[boolean, string] | null>(null);
  const rules: [string, boolean][] = [
    ['10+ characters', pw.length >= 10],
    [
      'not your handle',
      pw.length > 0 && !(handle && pw.toLowerCase().includes(handle.toLowerCase())),
    ],
    ['both match', pw.length > 0 && pw === pw2],
  ];
  const good = cur.length > 0 && rules.every((r) => r[1]);
  const submit = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword: cur, newPassword: pw }),
      });
      setMsg(
        res.ok
          ? [true, 'Password changed. Your other devices have been signed out.']
          : [false, (await res.json()).error ?? 'That did not work.'],
      );
      if (res.ok) {
        setCur('');
        setPw('');
        setPw2('');
      }
    } catch {
      setMsg([false, 'You seem to be offline. Nothing was changed.']);
    }
    setBusy(false);
  };
  const type = show ? 'text' : 'password';
  return (
    <section className="pf-card no-print">
      <p className="pf-lbl mb-2.5">Change password</p>
      <div className="pf-fields">
        <label>
          Current password
          <input
            className="pf-field"
            type={type}
            autoComplete="current-password"
            value={cur}
            onChange={(e) => setCur(e.target.value)}
          />
        </label>
        <label>
          New password
          <input
            className="pf-field"
            type={type}
            autoComplete="new-password"
            maxLength={200}
            value={pw}
            onChange={(e) => setPw(e.target.value)}
          />
        </label>
        <label>
          Repeat new password
          <input
            className="pf-field"
            type={type}
            autoComplete="new-password"
            maxLength={200}
            value={pw2}
            onChange={(e) => setPw2(e.target.value)}
          />
        </label>
      </div>
      <div className="pf-rules">
        {rules.map(([l, ok]) => (
          <span key={l} className={ok ? 'chk ok' : 'chk'}>
            <i aria-hidden>{ok ? '✓' : ''}</i>
            {l}
          </span>
        ))}
      </div>
      {msg && (
        <p className={`pf-msg ${msg[0] ? 'ok' : 'bad'}`} role="status">
          {msg[1]}
        </p>
      )}
      <div className="pf-pw-foot">
        <button className="pf-btn ghost" onClick={() => setShow(!show)}>
          {show ? 'Hide' : 'Show'}
        </button>
        <button className="pf-btn pri" disabled={!good || busy} onClick={() => void submit()}>
          Update password
        </button>
      </div>
    </section>
  );
}

/** Rating over every rated round, on the Codeforces tier bands; hovering a round reads it out. */
function RatingChart({ hist }: { hist: number[] }) {
  const [hover, setHover] = useState(-1);
  const W = 760,
    H = 200;
  const lo = Math.max(0, Math.floor((Math.min(...hist) - 100) / 100) * 100),
    hi = Math.ceil((Math.max(...hist) + 150) / 100) * 100;
  const X = (i: number) => Math.round((i / Math.max(1, hist.length - 1)) * W);
  const Y = (r: number) => Math.round(H - ((r - lo) / (hi - lo)) * H);
  const line = hist.map((r, i) => `${X(i)},${Y(r)}`).join(' ');
  const peak = Math.max(...hist);
  const read =
    hover >= 0
      ? `round ${hover + 1} · ${hist[hover]}${hover ? ` (${hist[hover]! - hist[hover - 1]! >= 0 ? '+' : ''}${hist[hover]! - hist[hover - 1]!})` : ''}`
      : `${hist[0]} → ${hist.at(-1)} · peak ${peak}`;
  const bands = RANKS.filter((r) => r.max > lo && r.min < hi);
  return (
    <section className="pf-card">
      <p className="pf-head">
        <span className="pf-lbl">Rating history · {hist.length} rounds</span>
        <span className="pf-read">{read}</span>
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        height="200"
        preserveAspectRatio="none"
        role="img"
        aria-label={`Rating history from ${hist[0]} to ${hist.at(-1)}, peak ${peak}`}
        onMouseLeave={() => setHover(-1)}
      >
        {bands.map((b) => {
          const top = Y(Math.min(hi, b.max)),
            bot = Y(Math.max(lo, b.min));
          return (
            <g key={b.title}>
              <rect x="0" y={top} width={W} height={bot - top} fill={b.color} opacity="0.08" />
              {b.min > lo && (
                <text x={W - 6} y={bot - 6} textAnchor="end" className="pf-band">
                  {b.min} {b.title.toLowerCase()}
                </text>
              )}
            </g>
          );
        })}
        <polygon
          className="pf-area"
          points={`0,${H} ${line} ${W},${H}`}
          fill="var(--acc)"
          fillOpacity="0.12"
        />
        <polyline
          className="pf-line"
          points={line}
          fill="none"
          stroke="var(--acc)"
          strokeWidth="2.5"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        {hist.map((r, i) => (
          <circle
            key={i}
            className="pf-pt"
            cx={X(i)}
            cy={Y(r)}
            r={hover === i ? 6 : 3.5}
            fill={hover === i ? 'var(--acc)' : 'var(--panel)'}
            stroke="var(--acc)"
            strokeWidth="2"
            onMouseEnter={() => setHover(i)}
          />
        ))}
      </svg>
    </section>
  );
}

const BADGE_COL = ['#B8860B', '#00ACC1', '#2E9E5B'];

export default function Profile() {
  const { s, me, counts, xp, act, profileRequest, sheets } = useStore();
  const [p, reload] = useMyProfile(me.id);
  useEffect(() => void reload(), [me, reload]); // an approved change arrives with fresh state
  const [editing, setEditing] = useState(false);
  const [linking, setLinking] = useState<'cf' | 'vj' | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [copied, setCopied] = useState(false);
  const kudos = counts.kudos?.[`member:${me.id}`] ?? 0; // every kudos received, wherever it was given
  const { data, err } = useJudge();
  const days = data
    ? Array.from(
        { length: 364 },
        (_, i) =>
          data.days[new Date(Date.now() - (363 - i) * 864e5).toISOString().slice(0, 10)] ?? 0,
      )
    : [];
  const hist = data?.history ?? [];
  // Without a judge handle the bars show what the member cleared on the club sheet, never made-up numbers.
  const tags: [string, number][] = (
    data
      ? Object.entries(data.tags)
      : [...new Set(sheet.map((x) => x.topic))].map((t): [string, number] => [
          t.toLowerCase(),
          sheet.filter((x) => x.topic === t && s.solved.includes(x.id)).length,
        ])
  )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const tagTop = Math.max(1, ...tags.map((t) => t[1]));
  const rating = data?.rating ?? me.rating,
    peak = data?.maxRating ?? me.peak,
    solved = data?.solved.length ?? me.solved,
    lv = level(xp),
    streak = me.streak + (s.checkin ? 1 : 0),
    active = days.filter(Boolean).length;
  const role = me.role || roleName[s.role];
  const stats = [
    {
      l: 'Rating',
      v: rating ? String(rating) : '—',
      s: data?.rank ?? cfTitle(rating),
      c: rating ? rankFor(rating).textColor : undefined,
      href: '/train/contests',
    },
    {
      l: 'Peak',
      v: peak ? String(peak) : '—',
      s: peak ? rankFor(peak).title.toLowerCase() : 'unrated',
      c: peak ? rankFor(peak).textColor : undefined,
      href: '/train/contests',
    },
    {
      l: 'Solved',
      v: n(solved),
      s: s.vjSolved ? `+${n(s.vjSolved)} VJudge` : 'problems',
      href: '/train/sheets',
    },
    {
      l: 'Rated',
      v: String(hist.length),
      s: data ? 'rounds' : 'link a handle',
      href: '/train/contests',
    },
    {
      l: 'Streak',
      v: `${streak}d`,
      s: 'days',
      c: streak ? undefined : 'var(--dim)',
      href: '/today',
    },
    { l: 'Level', v: String(lv.lv), s: `${n(xp)} XP`, c: 'var(--acc)', href: '/xp' },
  ];
  const week = sheets.find((x) => x.kind === 'weekly');
  const badges = badgeList({
    solved,
    streak,
    rounds: hist.length,
    rating,
    kudos,
    weekDone: week?.problems.filter((q) => s.solved.includes(q.id)).length ?? 0,
    weekTotal: week?.problems.length || 1,
    noDues: !(me.system || s.dues.some((d) => owes(s.pay, d.id))),
  }).filter((b) => b[3] >= b[4]);
  // Ten things make a full profile; each missing one is a button that opens the change request.
  const parts: [string, boolean][] = [
    ['Photo', !!me.avatar_url],
    ['Phone', !!p?.phone],
    ['Student ID', !!p?.student_id],
    ['Location', !!p?.location],
    ['Bio', !!p?.bio],
    ['Skills', !!p?.skills.length],
    ['Codeforces', !!s.handle],
    ['VJudge', !!s.vjudge],
    ['GitHub', !!p?.github_url],
    ['LinkedIn', !!p?.linkedin_url],
  ];
  const complete = Math.round((parts.filter((x) => x[1]).length / parts.length) * 100);
  const missing = parts.filter((x) => !x[1]).map((x) => x[0]);
  const filled: [string, string, string?][] = [
    ...(p?.phone ? [['Phone', p.phone, `tel:${p.phone}`] as [string, string, string]] : []),
    ...(p?.student_id ? [['Student ID', p.student_id] as [string, string]] : []),
    ...(p?.location ? [['Location', p.location] as [string, string]] : []),
  ];
  const pending = profileRequest?.status === 'pending';
  const request = () => p && !pending && setEditing(true);
  const lvlOf = (v: number) => (v === 0 ? 0 : v === 1 ? 1 : v === 2 ? 2 : 3);
  const HEAT = [
    'var(--pf-sunk)',
    'var(--pf-soft)',
    'color-mix(in srgb, var(--acc) 60%, var(--panel))',
    'var(--acc)',
  ];

  return (
    <Page
      title={
        <>
          {me.name}
          <span className="acc">.</span>
        </>
      }
      aside={
        <span className="pf-actions no-print">
          <button
            className="pf-btn ghost"
            onClick={() => {
              void navigator.clipboard
                ?.writeText(
                  `${location.origin}/club/members?q=${encodeURIComponent(s.handle || me.name)}`,
                )
                .then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                });
            }}
          >
            {copied ? 'Link copied ✓' : 'Share profile'}
          </button>
          <button
            className="pf-btn"
            onClick={() =>
              printCv({
                name: me.name,
                photo: me.avatar_url ?? null,
                headline: `${role} · ${me.dept} · Batch ${me.batch}`,
                member: `FECPC member FEC-${String(me.no).padStart(4, '0')} · since ${since(p?.joined)}`,
                accent: '#1f3bff', // the club's colour; tier colours like grey print poorly
                contact: [
                  ...(p?.email ? [{ label: p.email, href: `mailto:${p.email}` }] : []),
                  ...(p?.phone ? [{ label: p.phone, href: `tel:${p.phone}` }] : []),
                  ...(p?.location ? [{ label: p.location }] : []),
                  ...(p?.github_url ? [{ label: 'GitHub', href: p.github_url }] : []),
                  ...(p?.linkedin_url ? [{ label: 'LinkedIn', href: p.linkedin_url }] : []),
                ],
                bio: p?.bio ?? null,
                skills: p?.skills ?? [],
                experience: p?.experience ?? [],
                stats: stats.map((x) => [x.l, x.v, x.s]),
                handle: s.handle || null,
                history: hist,
                contests: data?.contests ?? [],
                club: 'FEC Programming Club',
              })
            }
          >
            ↓ Export CV as PDF
          </button>
          <button className="pf-btn pri" disabled={!p || pending} onClick={request}>
            Request a change
          </button>
        </span>
      }
    >
      <div className="pf">
        {profileRequest && (
          <div className="pf-pend no-print" data-status={profileRequest.status} role="status">
            {pending && (
              <span className="pf-spin" aria-hidden>
                ◌
              </span>
            )}
            <span className="flex-1">
              {pending ? (
                <>
                  <b>Change request pending:</b>{' '}
                  {Object.keys(profileRequest.changes)
                    .map((k) => PROFILE_LABEL[k as ProfileField] ?? k)
                    .join(', ')}
                  . The Secretary or President reviews it.
                </>
              ) : profileRequest.status === 'approved' ? (
                <>
                  <b>Your change was approved</b> and is on your profile.
                </>
              ) : (
                <>
                  <b>Your change was not approved:</b> {profileRequest.reason}
                </>
              )}
            </span>
            {pending && (
              <button className="pf-btn ghost" onClick={() => act('profileRequestCancel', {})}>
                Withdraw request
              </button>
            )}
          </div>
        )}

        <div className="pf-grid">
          <section className="pf-id">
            <div className="pf-id-top">
              <div className="relative">
                <MemberFace
                  url={me.avatar_url}
                  name={me.name}
                  size={88}
                  fg="#FF5B1F"
                  bg="#1a1a17"
                />
                <button className="pf-photo no-print" onClick={request} disabled={!p || pending}>
                  {me.avatar_url ? 'PHOTO' : '+ PHOTO'}
                </button>
              </div>
              <span className="pf-id-no">
                FECPC · MEMBER CARD
                <br />
                FEC-{String(me.no).padStart(4, '0')}
              </span>
            </div>
            <p className="pf-id-name">{me.name}</p>
            <p className="pf-id-sub">
              {role} · {me.dept} · Batch {me.batch} · since {since(p?.joined)}
            </p>
            <div className="pf-id-chips">
              {data ? (
                <a
                  href={`https://codeforces.com/profile/${data.handle}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {data.handle} · {data.rank} ↗
                </a>
              ) : (
                <span className="pf-id-out">
                  {s.handle
                    ? `${s.handle} · ${err ? 'not found' : 'syncing…'}`
                    : 'Codeforces not linked'}
                </span>
              )}
              <span className="pf-kudos" title="Kudos on your profile, ideas and milestones">
                ♥ {kudos} kudos
              </span>
            </div>
            <div className="pf-id-body">
              <div>
                <p className="pf-id-k">EMAIL</p>
                <p className="pf-id-v">{p?.email ?? '—'}</p>
              </div>
              {filled.map(([k, v, href]) => (
                <div key={k}>
                  <p className="pf-id-k">{k.toUpperCase()}</p>
                  <p className="pf-id-v">{href ? <a href={href}>{v}</a> : v}</p>
                </div>
              ))}
              {(p?.github_url || p?.linkedin_url) && (
                <div className="pf-id-chips">
                  {p.github_url && (
                    <a href={p.github_url} target="_blank" rel="noreferrer">
                      GitHub ↗
                    </a>
                  )}
                  {p.linkedin_url && (
                    <a href={p.linkedin_url} target="_blank" rel="noreferrer">
                      LinkedIn ↗
                    </a>
                  )}
                </div>
              )}
              <div className="pf-id-row">
                <span className="pf-id-k">PROFILE</span>
                <span className="pf-id-pct">{complete}%</span>
              </div>
              <div className="pf-id-bar">
                <i style={{ width: `${complete}%` }} />
              </div>
              {missing.length > 0 && (
                <div className="pf-id-miss no-print">
                  {missing.map((m) => (
                    <button key={m} className="miss" onClick={request} disabled={!p || pending}>
                      + {m}
                    </button>
                  ))}
                </div>
              )}
              <p className="pf-id-lock">
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden
                >
                  <rect x="5" y="11" width="14" height="10" />
                  <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                </svg>
                email, phone, student ID: you + officers only
              </p>
            </div>
          </section>

          <div className="pf-main">
            <div className="pf-stats">
              {stats.map((x) => (
                <Link key={x.l} href={x.href}>
                  <span className="pf-lbl">{x.l}</span>
                  <b style={x.c ? { color: x.c } : undefined}>{x.v}</b>
                  <small>{x.s}</small>
                </Link>
              ))}
            </div>

            {hist.length > 1 ? (
              <RatingChart hist={hist} />
            ) : (
              <section className="pf-card">
                <p className="pf-lbl">Rating history</p>
                <p className="pf-dim">
                  {data
                    ? 'Rated rounds will draw a line here.'
                    : 'Link a Codeforces handle to draw your rating history.'}
                </p>
              </section>
            )}

            <div className="pf-two wide">
              <section className="pf-card overflow-hidden">
                <p className="pf-head">
                  <span className="pf-lbl">Solves · last 52 weeks</span>
                  {data && <span className="pf-dim">{active} active days</span>}
                </p>
                {data ? (
                  <>
                    <div className="pf-hscroll">
                      <div
                        className="pf-hm"
                        role="img"
                        aria-label="Daily solves over the last year"
                      >
                        {days.map((v, i) => (
                          <span
                            key={i}
                            style={{
                              background: HEAT[lvlOf(v)],
                              animationDelay: `${((Math.floor(i / 7) + (i % 7)) * 0.012).toFixed(3)}s`,
                            }}
                            title={v ? `${v} solved` : 'no solves'}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="pf-hm-key">
                      <span>a year ago</span>
                      <span className="pf-hm-scale">
                        less
                        {HEAT.map((c) => (
                          <i key={c} style={{ background: c }} />
                        ))}
                        more
                      </span>
                      <span>today</span>
                    </div>
                  </>
                ) : (
                  <p className="pf-dim">Link a handle to fill this in from the judge.</p>
                )}
              </section>
              <section className="pf-card">
                <p className="pf-lbl mb-3">Strongest tags{data ? '' : ' · club sheet'}</p>
                {tags.map(([t, v], i) => (
                  <div key={t} className="pf-tag">
                    <span title={t}>{t}</span>
                    <span className="pf-tag-bar">
                      <i
                        style={{
                          width: `${Math.round((v / tagTop) * 100)}%`,
                          animationDelay: `${i * 0.08}s`,
                        }}
                      />
                    </span>
                    <span>{v}</span>
                  </div>
                ))}
              </section>
            </div>

            <div className="pf-two">
              <section className="pf-card">
                <p className="pf-lbl mb-1">Recent rated rounds</p>
                {data?.contests.length ? (
                  data.contests.map((c) => (
                    <div key={c.id} className="pf-round">
                      <div className="min-w-0">
                        <p className="pf-round-n">{c.name}</p>
                        <p className="pf-round-d">
                          {new Date(c.at).toLocaleDateString('en-GB', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </p>
                      </div>
                      <span>#{n(c.rank)}</span>
                      <b data-down={c.delta < 0 || undefined}>
                        {c.delta >= 0 ? '+' : '−'}
                        {Math.abs(c.delta)}
                      </b>
                    </div>
                  ))
                ) : (
                  <p className="pf-dim mt-3">
                    {data ? 'No rated rounds yet.' : 'Link a Codeforces handle to list them.'}
                  </p>
                )}
              </section>
              <section className="pf-card no-print">
                <p className="pf-lbl mb-1">Judge handles</p>
                <div className="pf-handle">
                  <span className="pf-ab" style={{ background: '#1F6FEB' }}>
                    CF
                  </span>
                  <div className="min-w-0">
                    <p className="pf-round-n">Codeforces{s.handle ? ` · ${s.handle}` : ''}</p>
                    <p className="pf-round-d">
                      {data
                        ? `${data.rank} ${data.rating} · ${n(data.solved.length)} solved`
                        : s.handle
                          ? (err ?? 'syncing…')
                          : 'rating, rounds and solves'}
                    </p>
                  </div>
                  {s.handle ? (
                    <button
                      className="pf-btn ghost icon"
                      aria-label="Sync Codeforces"
                      title="Sync now"
                      disabled={syncing}
                      onClick={async () => {
                        setSyncing(true);
                        await recheck(s.handle);
                        setSyncing(false);
                      }}
                    >
                      <span className={syncing ? 'pf-spin' : ''}>↻</span>
                    </button>
                  ) : (
                    <button
                      className="pf-btn"
                      onClick={() => setLinking(linking === 'cf' ? null : 'cf')}
                    >
                      Link
                    </button>
                  )}
                </div>
                {linking === 'cf' && !s.handle && <HandleBox />}
                <div className="pf-handle">
                  <span className="pf-ab" style={{ background: '#B8241A' }}>
                    VJ
                  </span>
                  <div className="min-w-0">
                    <p className="pf-round-n">VJudge{s.vjudge ? ` · ${s.vjudge}` : ''}</p>
                    <p className="pf-round-d">
                      {s.vjudge
                        ? `${n(s.vjSolved)} solved outside Codeforces`
                        : 'adds solves outside Codeforces'}
                    </p>
                  </div>
                  {s.vjudge ? (
                    <span />
                  ) : (
                    <button
                      className="pf-btn"
                      onClick={() => setLinking(linking === 'vj' ? null : 'vj')}
                    >
                      Link
                    </button>
                  )}
                </div>
                {linking === 'vj' && !s.vjudge && <VjudgeBox />}
              </section>
            </div>

            <div className="pf-two">
              <section className="pf-card">
                <p className="pf-head mb-3">
                  <span className="pf-lbl">Badges · {badges.length} of 10</span>
                  <Link className="pf-all" href="/play/arena">
                    all →
                  </Link>
                </p>
                {badges.length ? (
                  <div className="pf-badges">
                    {badges.map(([g, name], i) => (
                      <span
                        key={name}
                        title={name}
                        style={{ '--c': BADGE_COL[i % 3] } as React.CSSProperties}
                      >
                        {g}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="pf-dim">None yet. Solve your first problem for First AC.</p>
                )}
                <p className="pf-lbl mt-4.5 mb-2">About</p>
                {p?.bio ? (
                  <p className="pf-bio">{p.bio}</p>
                ) : (
                  <button
                    className="miss pf-addbio no-print"
                    onClick={request}
                    disabled={!p || pending}
                  >
                    + Add a bio so others know what to ask you
                  </button>
                )}
                {!!p?.skills.length && (
                  <div className="pf-skills">
                    {p.skills.map((x) => (
                      <span key={x} className="pf-skill">
                        {x}
                      </span>
                    ))}
                  </div>
                )}
                {!!p?.experience.length && (
                  <ul className="pf-exp">
                    {p.experience.map((x, i) => (
                      <li key={i}>
                        <span className="pf-round-d">{x.period}</span>
                        <b>{x.role}</b>
                        {x.summary && <span>{x.summary}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <Password handle={s.handle} />
            </div>
            <ChangeHistory />
          </div>
        </div>
      </div>
      {editing && p && <ProfileForm profile={p} mode="request" onClose={() => setEditing(false)} />}
    </Page>
  );
}

const REQ_STATUS = {
  pending: ['Waiting for review', 'warn'],
  approved: ['Approved', 'ok'],
  rejected: ['Not approved', 'bad'],
  cancelled: ['Withdrawn', ''],
} as const;
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const shownValue = (k: string, v: unknown) =>
  k === 'avatar_url'
    ? v
      ? 'new photo'
      : 'photo removed'
    : v === null || v === ''
      ? 'removed'
      : Array.isArray(v)
        ? v.join(', ')
        : String(v);

/** Every change this member asked for, what it asked, and how it was decided. */
function ChangeHistory() {
  const { profileHistory } = useStore();
  if (!profileHistory?.length) return null;
  return (
    <section className="pf-card no-print">
      <p className="pf-lbl">Profile change requests</p>
      <ul className="list">
        {profileHistory.map((r) => {
          const [label, tone] = REQ_STATUS[r.status];
          return (
            <li key={r.id} className="flex-wrap items-start!">
              <span className="grow min-w-0">
                <span className="label">
                  Asked {shortDate(r.at)}
                  {r.decidedAt &&
                    ` · ${label.toLowerCase()}${r.decidedBy ? ` by ${r.decidedBy}` : ''} ${shortDate(r.decidedAt)}`}
                </span>
                <span className="block mt-1 [overflow-wrap:anywhere]">
                  {Object.entries(r.changes).map(([k, v], i) => (
                    <span key={k}>
                      {i > 0 && ' · '}
                      <b>{PROFILE_LABEL[k as ProfileField] ?? k}</b> →{' '}
                      {shownValue(k, v).slice(0, 80)}
                    </span>
                  ))}
                </span>
                {r.note && <span className="block label mt-1">Your note: {r.note}</span>}
                {r.status === 'rejected' && r.reason && (
                  <span className="block bad mt-1">Reason: {r.reason}</span>
                )}
              </span>
              <span className={`pill ${tone}`}>{label}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
