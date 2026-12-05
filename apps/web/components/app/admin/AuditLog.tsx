'use client';
// Run → People → Audit log: every recorded action, newest first, by section, searchable, a day at a glance.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AUDIT_AREAS,
  posts,
  postShort,
  roleName,
  type AuditArea,
  type AuditEntry,
  type AuditPage,
} from '@fecpc/contracts';
import { site } from '@/lib/site';

const HUE: Record<AuditArea, string> = {
  Recruitment: '#1f3bff',
  'Members & roles': '#7a2fd0',
  Finance: '#1a7f37',
  Events: '#c2410c',
  Community: '#d4a72c',
  Workspace: '#0e7490',
  Training: '#b91c1c',
  Alumni: '#5e5a50',
  Email: '#0d9488',
  'Security & settings': 'var(--ink)',
  Other: '#8a857a',
};
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: site.tz });
const dayLabel = (key: string) => {
  const today = dayKey(new Date().toISOString()),
    yesterday = dayKey(new Date(Date.now() - 864e5).toISOString());
  return key === today
    ? 'Today'
    : key === yesterday
      ? 'Yesterday'
      : new Date(`${key}T12:00:00`).toLocaleDateString('en-GB', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
};
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: site.tz,
  });

export function AuditLog() {
  const [area, setArea] = useState<AuditArea | null>(null);
  const [post, setPost] = useState('');
  const [actors, setActors] = useState<AuditPage['actors']>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  // Each account under the post it holds today, or its role when it has none.
  const tagOf = (a: AuditPage['actors'][number]) => (a.post ? postShort[a.post] : roleName[a.role]);
  // Posts highest first; filtering by one reads every account that holds it.
  const ORDER = [
    'President',
    ...posts.filter((p) => p !== 'member').map((p) => postShort[p]),
    'Super Admin',
    'Secretary',
    'Treasurer',
    'CP Head',
    'Member',
    'Alumni',
  ];
  const groups = new Map<string, AuditPage['actors']>();
  for (const a of actors) groups.set(tagOf(a), [...(groups.get(tagOf(a)) ?? []), a]);
  const postList = [...groups].sort(([x], [y]) => ORDER.indexOf(x) - ORDER.indexOf(y));
  // Account ids, joined so the loader below only reruns when the set changes.
  const who = (groups.get(post) ?? []).map((a) => a.id).join('\n');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<AuditEntry[]>([]);
  const [counts, setCounts] = useState<AuditPage['counts']>({});
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState('');

  // Only the latest request may fill the list: an older, slower answer arriving later is dropped.
  const reqSeq = useRef(0);
  const load = useCallback(
    async (before?: string) => {
      const mine = ++reqSeq.current;
      setBusy(true);
      setErr('');
      try {
        const res = await fetch('/api/audit', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            action: 'list',
            area,
            q: query,
            who: who ? who.split('\n') : [],
            before,
          }),
        });
        const j = await res.json();
        if (mine !== reqSeq.current) return;
        if (!res.ok) throw new Error(j.error ?? 'The log could not be loaded.');
        const page = j as AuditPage;
        setRows((r) => (before ? [...r, ...page.rows] : page.rows));
        setCounts(page.counts);
        setActors(page.actors);
        setMore(page.more);
      } catch (e) {
        if (mine === reqSeq.current) setErr((e as Error).message);
      } finally {
        if (mine === reqSeq.current) setBusy(false);
      }
    },
    [area, query, who],
  );
  useEffect(() => void load(), [load]);
  // Search as you type, a moment after the last key.
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  // Every matching entry, not only the loaded pages, as CSV. A leading = + - @ would run as a formula.
  const exportCsv = async () => {
    const res = await fetch('/api/audit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'list',
        area,
        q: query,
        who: who ? who.split('\n') : [],
        export: true,
      }),
    });
    if (!res.ok) return setErr('The export failed.');
    const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replaceAll('"', '""')}"`;
    const csv = [
      ['When', 'Who', 'What', 'Section'],
      ...((await res.json()) as AuditPage).rows.map((r) => [r.at, r.who, r.what, r.area]),
    ]
      .map((r) => r.map(cell).join(','))
      .join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'audit-log.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const total = Object.values(counts).reduce((a, n) => a + (n ?? 0), 0);
  const days: [string, AuditEntry[]][] = [];
  for (const r of rows) {
    const k = dayKey(r.at);
    if (days.at(-1)?.[0] === k) days.at(-1)![1].push(r);
    else days.push([k, [r]]);
  }

  return (
    <div className="ws-fade">
      <div className="flex gap-2.5 items-center flex-wrap mb-3">
        <label className="ws-search relative m-0 flex-[1_1_220px]">
          <span className="sr-only">Search the audit log</span>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--dim)"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          <input
            className="input"
            type="search"
            placeholder="Search name, email or what"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <select
          className="input sm w-auto"
          aria-label="Filter by post"
          value={post}
          onChange={(e) => setPost(e.target.value)}
        >
          <option value="">Every post</option>
          {postList.map(([tag, names]) => (
            <option key={tag} value={tag}>
              {tag} ({names.length === 1 ? names[0]!.name : `${names.length} people`})
            </option>
          ))}
        </select>
        <button className="btn sm line" onClick={exportCsv} disabled={!rows.length}>
          Export CSV
        </button>
      </div>
      <div className="ws-chips" role="group" aria-label="Sections">
        <button className="ws-chip" aria-pressed={!area} onClick={() => setArea(null)}>
          All<span>{total}</span>
        </button>
        {AUDIT_AREAS.filter((a) => counts[a]).map((a) => (
          <button key={a} className="ws-chip" aria-pressed={area === a} onClick={() => setArea(a)}>
            <i style={{ background: HUE[a] }} />
            {a}
            <span>{counts[a]}</span>
          </button>
        ))}
      </div>
      <p className="ws-help mb-1">Entries can&apos;t be edited or deleted, by anyone.</p>

      {err && (
        <p className="body bad" role="alert">
          {err}
        </p>
      )}
      {!busy && !err && rows.length === 0 && (
        <div className="ws-card ws-allclear">
          <b>{query || post ? 'Nothing matches these filters' : 'Nothing recorded here yet'}</b>
        </div>
      )}
      <div className="ws-days">
        {days.map(([k, list]) => (
          <section key={k}>
            <h2 className="label">
              {dayLabel(k)} · {list.length}
            </h2>
            <div>
              {list.map((r) => {
                const c = { '--c': HUE[r.area] ?? HUE.Other } as React.CSSProperties;
                return (
                  <div key={r.id}>
                    <button
                      className="ws-arow"
                      style={c}
                      aria-expanded={openId === r.id}
                      onClick={() => setOpenId(openId === r.id ? null : r.id)}
                    >
                      <time dateTime={r.at}>{time(r.at)}</time>
                      <span>
                        <b>{r.who}</b> {r.what}
                      </span>
                      {!area && <em>{r.area}</em>}
                    </button>
                    {openId === r.id && (
                      <div className="ws-adet" style={c}>
                        <span>Entry #{r.id}</span>
                        {r.email && <span>{r.email}</span>}
                        <span>
                          {new Date(r.at).toLocaleString('en-GB', {
                            timeZone: site.tz,
                            dateStyle: 'full',
                            timeStyle: 'medium',
                          })}
                        </span>
                        <span>{r.area}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      {more && (
        <button
          className="btn sm line mx-auto mt-4 block"
          disabled={busy}
          onClick={() => load(rows.at(-1)?.id)}
        >
          {busy ? 'Loading…' : 'Load older'}
        </button>
      )}
    </div>
  );
}
