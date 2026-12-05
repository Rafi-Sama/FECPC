'use client';
import './sheets.styles.css';
import { ProfileLink } from '@/components/app/shared/ProfileProvider';
import { useState } from 'react';
import { can, rankFor, type Sheet, type SheetSuggestion } from '@fecpc/contracts';
import { cfUrl } from '@fecpc/content/member-area';
import { fmtDate } from '@fecpc/content/site';
import { useStore } from '../Store';
import { HandleBox, useSolved } from '../Judge';
import { useDaily } from '../home/Daily';
import { SaveForm } from '../SaveBar';
import { useConfirm } from '../shared/PromptDialog';
import { MemberFace } from '../shared/MemberFace';

const css = (o: Record<string, string | number>) => o as React.CSSProperties;
// Topic colours, matching the Core tab; any other tag gets a stable colour from the same palette.
const HUE: Record<string, string> = {
  implementation: '#12a150',
  strings: '#d98e00',
  dp: '#e5413a',
  greedy: '#7c4dff',
  math: '#2f5bff',
  graphs: '#d6266f',
  'dfs and similar': '#d6266f',
  trees: '#d6266f',
  'binary search': '#0e9aa7',
  'data structures': '#b45309',
  'constructive algorithms': '#9333ea',
  'number theory': '#1d4ed8',
  combinatorics: '#be185d',
  sortings: '#0891b2',
  'brute force': '#64748b',
  bitmasks: '#0d9488',
  'two pointers': '#ca8a04',
};
const PALETTE = Object.values(HUE);
const hue = (t: string) =>
  HUE[t] ?? PALETTE[[...t].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length]!;
const tier = (r: number | null) => (r ? rankFor(r).color : 'var(--dim)');
const daysTo = (iso: string) =>
  Math.round((Date.parse(iso) - Date.parse(new Date().toLocaleDateString('en-CA'))) / 864e5);
const Check = ({ size = 16 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="3"
    aria-hidden
  >
    <path d="M4 12l5 5L20 6" />
  </svg>
);

type Row = Sheet['problems'][number];

/** Problem rows: status, name (struck through once solved), tags, club solves and the rating. */
function Rows({ rows, showTags = true }: { rows: Row[]; showTags?: boolean }) {
  const { counts, who } = useStore();
  const { isSolved, synced } = useSolved();
  const today = new Set(useDaily().map((p) => p.id));
  const people = Math.max(1, counts.peopleCount);
  return (
    <>
      <div className="shx-row shx-th label">
        <span />
        <span>Problem</span>
        <span className="shx-club">Club solved</span>
        <span className="text-right">Rating</span>
      </div>
      {rows.map((p, k) => {
        const ok = isSolved(p.id);
        return (
          <div
            key={p.id}
            className={`shx-row${ok ? ' done' : ''}`}
            style={css({ '--r': tier(p.rating), animationDelay: `${k * 0.03}s` })}
          >
            <span className="shx-chk" aria-label={ok ? 'Solved' : 'Not solved'}>
              {ok ? <Check /> : String(k + 1).padStart(2, '0')}
            </span>
            <div className="min-w-0">
              <div className="shx-name">
                {/* the link covers the whole row */}
                <a className="shx-open" href={cfUrl(p.id)} target="_blank" rel="noreferrer">
                  <span className="pname">{p.name}</span>
                </a>
                <span className="shx-mono">{p.id} ↗</span>
                {today.has(p.id) && <span className="shx-st today">Today</span>}
                {ok && (
                  <span className="shx-mono good">{synced.has(p.id) ? 'synced' : 'ticked'}</span>
                )}
              </div>
              {showTags && p.tags.length > 0 && (
                <div className="shx-tags">
                  {p.tags.slice(0, 3).map((t) => (
                    <span key={t} style={css({ '--t': hue(t) })}>
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="shx-club">
              <span className="shx-faces">
                {(p.solvers ?? []).map((id) => (
                  <ProfileLink key={id} id={id} name={who(id).name}>
                    <MemberFace id={id} name={who(id).name} size={18} />
                  </ProfileLink>
                ))}
              </span>
              <span className="shx-bar">
                <i style={{ width: `${(p.club / people) * 100}%` }} />
              </span>
              <span className="shx-mono">
                {p.club}/{counts.peopleCount}
              </span>
            </div>
            <span className="shx-rating">{p.rating ?? 'unrated'}</span>
          </div>
        );
      })}
    </>
  );
}

/** The sheet's progress strip: one cell per problem, easiest first, coloured by its Codeforces tier. */
function Strip({ problems }: { problems: Row[] }) {
  const { isSolved } = useSolved();
  const byRating = [...problems].sort((a, b) => (a.rating ?? 0) - (b.rating ?? 0));
  const rated = byRating.filter((p) => p.rating);
  return (
    <>
      <div className="shx-strip" role="img" aria-label="Progress by problem, easiest first">
        {byRating.map((p, k) => (
          <i
            key={p.id}
            className={isSolved(p.id) ? 'on' : ''}
            title={`${p.name} · ${p.rating ?? 'unrated'}`}
            style={css({ '--r': tier(p.rating), animationDelay: `${k * 0.05}s` })}
          />
        ))}
      </div>
      {rated.length > 1 && rated[0]!.rating !== rated.at(-1)!.rating && (
        <div className="shx-scale">
          <span>{rated[0]!.rating}</span>
          <i />
          <span>Easy → hard</span>
          <i />
          <span>{rated.at(-1)!.rating}</span>
        </div>
      )}
    </>
  );
}

const SORTS = [
  ['diff', 'Easiest first'],
  ['most', 'Most solved in club'],
  ['least', 'Least solved'],
] as const;

/** Search, status, sort and tags over a sheet's problems, then the rows. */
function Problems({ problems, extra }: { problems: Row[]; extra?: React.ReactNode }) {
  const { isSolved } = useSolved();
  const [q, setQ] = useState(''),
    [status, setStatus] = useState<'all' | 'todo' | 'done'>('all'),
    [sort, setSort] = useState<(typeof SORTS)[number][0]>('diff'),
    [tags, setTags] = useState(true);
  const done = problems.filter((p) => isSolved(p.id)).length;
  const n = { all: problems.length, todo: problems.length - done, done };
  const needle = q.trim().toLowerCase();
  const rows = problems
    .filter(
      (p) =>
        (status === 'all' || (status === 'done') === isSolved(p.id)) &&
        (!needle || `${p.name} ${p.id} ${p.tags.join(' ')}`.toLowerCase().includes(needle)),
    )
    .sort((a, b) =>
      sort === 'most'
        ? b.club - a.club
        : sort === 'least'
          ? a.club - b.club
          : (a.rating ?? 0) - (b.rating ?? 0),
    );
  return (
    <>
      <div className="shx-tools col-span-full">
        <label className="shx-search">
          <span className="sr">Search problems</span>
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
            className="input"
            placeholder="Name, ID or tag"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            data-save-ignore
          />
        </label>
        <div className="flex gap-1" role="group" aria-label="Status">
          {(
            [
              ['all', 'All'],
              ['todo', 'To do'],
              ['done', 'Solved'],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              className={`shx-chip${status === k ? ' on' : ''}`}
              aria-pressed={status === k}
              onClick={() => setStatus(k)}
            >
              {l} <span className="opacity-80">{n[k]}</span>
            </button>
          ))}
        </div>
        <select
          className="input shx-select"
          aria-label="Sort"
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
        <label className="shx-switch-l">
          Tags
          <button
            className={`shx-switch${tags ? ' on' : ''}`}
            aria-pressed={tags}
            aria-label="Show tags"
            onClick={() => setTags(!tags)}
          />
        </label>
        {extra}
      </div>

      <section className="shx-card strong flush col-span-full" aria-label="Problems">
        <Rows rows={rows} showTags={tags} />
        {rows.length === 0 && (
          <div className="shx-empty">
            <p>
              {status === 'done' && !needle
                ? 'Nothing solved yet.'
                : status === 'todo' && !needle
                  ? 'Every problem is solved.'
                  : `Nothing matches “${q.trim()}”.`}
            </p>
            {(needle || status !== 'all') && (
              <button className="btn xs line" onClick={() => (setQ(''), setStatus('all'))}>
                Clear filters
              </button>
            )}
          </div>
        )}
      </section>
    </>
  );
}

export function WeeklyTab() {
  const { s, me, sheets, counts, who } = useStore();
  const { isSolved } = useSolved();
  const week = sheets.find((x) => x.kind === 'weekly');
  if (!week)
    return (
      <section className="panel col-span-full">
        <p className="body">This week&apos;s sheet is being built. Check back soon.</p>
      </section>
    );
  const done = week.problems.filter((p) => isSolved(p.id)).length;
  const left = week.week ? daysTo(week.week) + 7 : null;
  const avg = week.problems.reduce((a, p) => a + p.club, 0) / Math.max(1, counts.peopleCount);
  // Rank by Codeforces-confirmed solves on this sheet; ties share a place.
  const board = week.board ?? [];
  const mine = board.find((b) => b.id === me.id)?.n ?? 0;
  const rank = mine ? board.filter((b) => b.n > mine).length + 1 : null;
  return (
    <>
      <section className="shx-card strong col-span-full">
        <div className="shx-sum">
          <div>
            <p className="label">{week.title} · resets Mon</p>
            <p className="shx-big">
              {done}
              <span> / {week.problems.length} solved</span>
            </p>
          </div>
          <div className="shx-stats">
            {left !== null && left > 0 && (
              <div>
                <span className="label">Days left</span>
                <b>{left}</b>
              </div>
            )}
            <div>
              <span className="label">Club avg</span>
              <b>{avg.toFixed(1)}</b>
            </div>
            {!me.system && (
              <div>
                <span className="label">Your rank</span>
                <b className="acc">{rank ? `#${rank}` : '—'}</b>
              </div>
            )}
            {board.length > 0 && (
              <div>
                <span className="label">Top</span>
                <span className="shx-faces top">
                  {board.slice(0, 3).map((b, i) => (
                    <ProfileLink
                      key={b.id}
                      id={b.id}
                      name={who(b.id).name}
                      title={`${i + 1}. ${who(b.id).name} · ${b.n}`}
                    >
                      <MemberFace id={b.id} name={who(b.id).name} size={22} />
                    </ProfileLink>
                  ))}
                </span>
              </div>
            )}
          </div>
        </div>
        <Strip problems={week.problems} />
        {!s.handle && (
          <div className="mt-3">
            <HandleBox />
          </div>
        )}
      </section>
      <Problems problems={week.problems} />
    </>
  );
}

function CurateForm({ edit, done }: { edit?: Sheet; done: () => void }) {
  const { act } = useStore();
  const [title, setTitle] = useState(edit?.title ?? ''),
    [note, setNote] = useState(edit?.note ?? ''),
    [links, setLinks] = useState(
      edit?.problems
        .map((p) => {
          const m = p.id.match(/^(\d+)(\w+)$/)!;
          return `https://codeforces.com/contest/${m[1]}/problem/${m[2]}`;
        })
        .join('\n') ?? '',
    );
  // Lines that look like a Codeforces problem link; the server parses them again.
  const found = links
    .split('\n')
    .filter((l) =>
      /codeforces\.com\/(contest|problemset\/problem|gym)\/\d+\/(problem\/)?\w+/i.test(l),
    ).length;
  const lines = links.split('\n').filter((l) => l.trim()).length;
  return (
    <SaveForm
      className="panel col-span-full [display:grid] gap-4"
      label={edit ? `Changes to “${edit.title}”` : 'New sheet'}
      saveLabel={edit ? 'Save sheet' : 'Publish sheet'}
      onDiscard={() => {
        setTitle(edit?.title ?? '');
        setNote(edit?.note ?? '');
        done();
      }}
      onSubmit={async () => {
        const ok = await act('sheetSave', {
          id: edit?.id,
          title: title.trim(),
          note: note.trim(),
          links,
        });
        if (ok) done();
        return !!ok;
      }}
    >
      <div className="row between items-center">
        <p className="h3">{edit ? 'Edit sheet' : 'New curated sheet'}</p>
        <button type="button" className="btn xs line" data-close onClick={done}>
          Cancel
        </button>
      </div>
      <label className="field">
        <span className="label">Title</span>
        <input
          className="input"
          placeholder="Two pointers warm-up"
          maxLength={60}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />
      </label>
      <label className="field">
        <span className="label">Note · optional</span>
        <input
          className="input"
          placeholder="Who it is for, what to focus on"
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <label className="field">
        <span className="label row between">
          <span>Problems · one Codeforces link per line</span>
          <span className={found && found === lines ? 'ok' : lines ? 'warn' : ''}>
            {found} of {lines} recognised
          </span>
        </span>
        <textarea
          className="input font-label text-[14px]"
          rows={8}
          placeholder="https://codeforces.com/problemset/problem/1352/C"
          value={links}
          onChange={(e) => setLinks(e.target.value)}
          required
        />
      </label>
    </SaveForm>
  );
}

/** Any member proposes a sheet; the CP Head or President reviews it. */
function SuggestForm({ done }: { done: () => void }) {
  const { act } = useStore();
  return (
    <SaveForm
      className="panel col-span-full [display:grid] gap-3"
      label="New sheet suggestion"
      saveLabel="Send"
      onSubmit={async (e) => {
        const f = new FormData(e.currentTarget);
        const ok = await act('sheetSuggest', {
          title: String(f.get('title')).trim(),
          links: String(f.get('links')).trim(),
          why: String(f.get('why')).trim(),
        });
        if (ok) done();
        return !!ok;
      }}
    >
      <div className="row between">
        <p className="label">Suggest a sheet</p>
        <button
          type="button"
          className="btn xs ghost"
          aria-label="Close suggestion"
          data-close
          onClick={done}
        >
          Cancel
        </button>
      </div>
      <input
        className="input"
        name="title"
        placeholder="Title, e.g. Prefix sums in 8 problems"
        aria-label="Title"
        minLength={2}
        maxLength={60}
        required
      />
      <textarea
        className="input"
        name="links"
        rows={5}
        aria-label="Codeforces links"
        placeholder="One Codeforces problem link per line"
        required
      />
      <textarea
        className="input"
        name="why"
        rows={2}
        aria-label="Why this order"
        placeholder="Why this order? (optional)"
        maxLength={300}
      />
    </SaveForm>
  );
}

const SUGG_TONE = { pending: 'action', published: 'good', declined: 'info' } as const;

/** Pending suggestions for a reviewer, with Publish and Decline; a member's own, with where they stand. */
function Suggestions({ list, reviewer }: { list: SheetSuggestion[]; reviewer: boolean }) {
  const { act } = useStore();
  const sure = useConfirm();
  const pending = reviewer ? list.filter((g) => g.status === 'pending') : [];
  const mine = list.filter((g) => g.mine && !(reviewer && g.status === 'pending'));
  if (!pending.length && !mine.length) return null;
  return (
    <section className="shx-card col-span-full" aria-label="Sheet suggestions">
      {reviewer && (
        <>
          <p className="label">Suggestions to review · {pending.length}</p>
          {pending.length === 0 && <p className="body dim mt-2">Nothing waiting for review.</p>}
          {pending.map((g) => (
            <div key={g.id} className="shx-sugg">
              <div className="min-w-0 grow">
                <p className="shx-sugg-t">{g.title}</p>
                <p className="shx-mono">
                  by {g.by} · {fmtDate(g.at.slice(0, 10))} · {g.problems.length} problem
                  {g.problems.length === 1 ? '' : 's'}
                </p>
                {g.why && <p className="body mt-1">{g.why}</p>}
                <div className="shx-sugg-p">
                  {g.problems.map((p) => (
                    <a
                      key={p.id}
                      href={cfUrl(p.id)}
                      target="_blank"
                      rel="noreferrer"
                      style={css({ '--r': tier(p.rating) })}
                    >
                      {p.id} {p.name}
                      {p.rating ? <b>{p.rating}</b> : null}
                    </a>
                  ))}
                </div>
              </div>
              <div className="flex gap-2 flex-none">
                <button
                  className="btn xs"
                  onClick={() => act('sheetReview', { id: g.id, decision: 'publish' })}
                >
                  Publish
                </button>
                <button
                  className="btn xs line"
                  onClick={async () =>
                    (await sure(`Decline “${g.title}”?`, '', 'Decline', true)) &&
                    act('sheetReview', { id: g.id, decision: 'decline' })
                  }
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </>
      )}
      {mine.length > 0 && (
        <>
          <p className={`label${reviewer ? ' mt-5' : ''}`}>Your suggestions</p>
          {mine.map((g) => (
            <div key={g.id} className="shx-sugg">
              <div className="min-w-0 grow">
                <p className="shx-sugg-t">{g.title}</p>
                <p className="shx-mono">
                  {fmtDate(g.at.slice(0, 10))} · {g.problems.length} problem
                  {g.problems.length === 1 ? '' : 's'}
                </p>
              </div>
              <span className="shx-st" data-tone={SUGG_TONE[g.status]}>
                {g.status === 'pending' ? 'In review' : g.status}
              </span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

/** The most common tag on a sheet, shown as its topic. */
const topTag = (x: Sheet) => {
  const n = new Map<string, number>();
  for (const p of x.problems) for (const t of p.tags) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
};

export function CuratedTab() {
  const { s, me, sheets, act, sheetSuggestions } = useStore();
  const { isSolved } = useSolved();
  const sure = useConfirm();
  const list = sheets.filter((x) => x.kind === 'custom');
  const curator = !!can(s.roles, 'sheet.curate');
  const [pick, setPick] = useState<number | null>(null),
    [form, setForm] = useState<'new' | 'edit' | 'suggest' | null>(null);
  const cur = list.find((x) => x.id === pick) ?? list[0];
  return (
    <>
      <div className="shx-cards col-span-full" role="group" aria-label="Curated sheets">
        {list.map((x) => {
          const d = x.problems.filter((p) => isSolved(p.id)).length;
          const t = topTag(x);
          const avg =
            Math.round(
              x.problems.reduce((a, p) => a + (p.rating ?? 0), 0) /
                Math.max(1, x.problems.filter((p) => p.rating).length),
            ) || null;
          return (
            <button
              key={x.id}
              aria-pressed={cur?.id === x.id}
              className={`shx-cs${cur?.id === x.id ? ' on' : ''}`}
              style={css({ '--r': tier(avg) })}
              onClick={() => (setPick(x.id), setForm(null))}
            >
              <span className="flex items-start gap-2">
                {t ? (
                  <span className="shx-topic" style={css({ '--t': hue(t) })}>
                    {t}
                  </span>
                ) : (
                  <span />
                )}
                {d === x.problems.length && x.problems.length > 0 && (
                  <span className="shx-st" data-tone="good">
                    Complete
                  </span>
                )}
                <span className="shx-upd">
                  Updated
                  <b>{fmtDate(x.at.slice(0, 10))}</b>
                </span>
              </span>
              <strong>{x.title}</strong>
              <span className="shx-mono">
                {x.problems.length} problems · by {x.by ?? 'the club'}
              </span>
              <span className="flex items-center gap-2.5">
                <span className="shx-bar flex-1">
                  <i
                    style={{
                      width: `${(d / Math.max(1, x.problems.length)) * 100}%`,
                      background: 'var(--r)',
                    }}
                  />
                </span>
                <span className="shx-mono">
                  {d}/{x.problems.length}
                </span>
              </span>
            </button>
          );
        })}
        {!me.system && (
          <button className="shx-cs add" data-nav onClick={() => setForm('suggest')}>
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
            <strong>Suggest a sheet</strong>
            <span className="shx-mono">the CP Head or President reviews it</span>
          </button>
        )}
        {curator && (
          <button className="shx-cs add" data-nav onClick={() => setForm('new')}>
            <strong>+ New sheet</strong>
            <span className="shx-mono">paste Codeforces links</span>
          </button>
        )}
      </div>
      {form === 'suggest' ? (
        <SuggestForm done={() => setForm(null)} />
      ) : (
        form && (
          <CurateForm
            key={form + (cur?.id ?? '')}
            edit={form === 'edit' ? cur : undefined}
            done={() => setForm(null)}
          />
        )
      )}
      <Suggestions list={sheetSuggestions} reviewer={curator && !me.system} />
      {cur ? (
        <>
          <Problems
            key={cur.id}
            problems={cur.problems}
            extra={
              curator && (
                <span className="flex gap-2">
                  <button className="btn xs line" data-nav onClick={() => setForm('edit')}>
                    Edit sheet
                  </button>
                  <button
                    className="btn xs line danger"
                    onClick={async () =>
                      (await sure(`Delete “${cur.title}”?`, '', 'Delete', true)) &&
                      act('sheetDelete', { id: cur.id })
                    }
                  >
                    Delete sheet
                  </button>
                </span>
              )
            }
          />
        </>
      ) : (
        !form && (
          <section className="panel col-span-full">
            <p className="body">No curated sheets yet.</p>
          </section>
        )
      )}
    </>
  );
}
