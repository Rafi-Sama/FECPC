'use client';
import '@/components/app/ops.css';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTab } from '@/lib/useTab';
import { Denied, Page } from '@/components/app/Shell';
import { useStore } from '@/components/app/Store';
import { Report } from './Report';
import { cols } from '@fecpc/content/training';
import { DOC_FOLDERS } from '@fecpc/content/member-area';
import { fmtDate } from '@fecpc/content/site';
import { isAdmin, type AppState } from '@fecpc/contracts';
import { MemberFace } from '@/components/app/shared/MemberFace';
import { DatePicker } from '@/components/app/shared/DatePicker';
import { PersonPicker } from '@/components/app/shared/PersonPicker';
import { SaveForm } from '@/components/app/SaveBar';
import { useConfirm } from '@/components/app/shared/PromptDialog';

type OpsData = NonNullable<AppState['office']['ops']>;
type Task = OpsData['tasks'][number];
type Person = { id: string; name: string; handle: string };

const allTabs = ['Board', 'Documents', 'Inventory', 'Reports'] as const;
const SLUGS = { Board: '', Documents: 'documents', Inventory: 'inventory', Reports: 'reports' };
const COL_HUE: Record<string, string> = { 'To do': '#2CC8DB', Doing: '#FF7A3D', Done: '#3FCB6E' };
const FILTERS = [
  ['all', 'All', 'Nothing here'],
  ['mine', 'Mine', 'Nothing of yours'],
  ['late', 'Late', 'Nothing late'],
  ['none', 'Nobody on it', 'Everything has someone'],
] as const;
type Filter = (typeof FILTERS)[number][0];

const first = (name: string) => name.split(' ')[0];
const short = (t: string, n = 28) => (t.length > n ? t.slice(0, n) + '…' : t);
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
// [badge, colour, what it looks like]: from the link alone.
const kind = (u: string) =>
  /spreadsheets/.test(u)
    ? (['SHEET', '#0F6E37', 'a Google Sheet'] as const)
    : /document/.test(u)
      ? (['DOC', '#1A33D6', 'a Google Doc'] as const)
      : /drive\.google/.test(u)
        ? (['FILE', '#B95E00', 'a Drive file'] as const)
        : /canva/.test(u)
          ? (['DSGN', '#8F1A8F', 'a Canva design'] as const)
          : /\.pdf$/i.test(u)
            ? (['PDF', '#B8241A', 'a PDF'] as const)
            : (['LINK', '#5F5B53', ''] as const);

const Chevron = ({ d }: { d: string }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
);
const Cross = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    aria-hidden="true"
  >
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

/** Portalled into <main> (which carries the theme): the page's entry animation is a transform that would trap
 *  anything fixed inside it. */
const portal = (n: React.ReactNode) =>
  createPortal(n, document.querySelector('main') ?? document.body);

export default function Ops() {
  const sure = useConfirm();
  const { s, me, act, office, who, members } = useStore();
  const [tab, setTab] = useTab('/run/workspace', SLUGS);
  const [kf, setKf] = useState<Filter>('all');
  const [edit, setEdit] = useState<Task | null>(null);
  const [docOpen, setDocOpen] = useState(false);
  const [dq, setDq] = useState('');
  const [folder, setFolder] = useState('All');
  const [ni, setNi] = useState('');
  const [lending, setLending] = useState<number | null>(null);
  // Drag a card onto a column to move it; `moving` shows it there until the server confirms.
  const [over, setOver] = useState<string | null>(null);
  const [moving, setMoving] = useState<{ id: number; col: string } | null>(null);
  // One undo at a time: the last reversible change, offered for 5 seconds.
  const [undo, setUndo] = useState<{ msg: string; run: () => unknown; n: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const undoable = (msg: string, run: () => unknown) => {
    clearTimeout(timer.current);
    setUndo((u) => ({ msg, run, n: (u?.n ?? 0) + 1 }));
    timer.current = setTimeout(() => setUndo(null), 5000);
  };

  if (!office.ops)
    return (
      <Page title="Executive workspace">
        <Denied need="a committee role" />
      </Page>
    );
  const { docs, inventory, tasks } = office.ops;
  const people = members.filter((m) => !m.suspended);
  const admin = isAdmin(s.roles);
  const today = new Date().toISOString().slice(0, 10);
  const late = (t: Task) => t.col !== 'Done' && !!t.due && t.due < today;
  const KF: Record<Filter, (t: Task) => boolean> = {
    all: () => true,
    mine: (t) => t.who === me.id,
    late,
    none: (t) => !t.who,
  };
  const open = tasks.filter((t) => t.col !== 'Done');
  const save = (t: Task, patch: Partial<Task>) => act('saveTask', { ...t, ...patch });
  const move = async (t: Task, col: string) => {
    if (await save(t, { col })) undoable(`“${short(t.title)}” → ${col}`, () => save(t, {}));
  };
  const lent = inventory.filter((i) => i.holder);
  const docsF = docs
    .filter(
      (d) =>
        (folder === 'All' || d.folder === folder) &&
        (!dq.trim() || d.title.toLowerCase().includes(dq.trim().toLowerCase())),
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const tabN = { Board: open.length, Documents: docs.length, Inventory: lent.length, Reports: 0 };

  const addItem = async () => {
    const name = ni.trim();
    if (name.length >= 2 && (await act('saveItem', { name }))) setNi('');
  };
  const hold = async (it: OpsData['inventory'][number], to: string | null, msg: string) => {
    if (await act('holdItem', { id: it.id, to }))
      undoable(msg, () => act('holdItem', { id: it.id, to: it.holder }));
  };

  return (
    <Page
      title={
        tab === 'Board' ? (
          <>
            {open.length} tasks open<span className="acc">.</span>
          </>
        ) : (
          <>
            {tab}
            <span className="acc">.</span>
          </>
        )
      }
      aside={
        tab === 'Documents' ? (
          <button className="btn sm" onClick={() => setDocOpen(true)}>
            Add document
          </button>
        ) : null
      }
    >
      <div className="ws">
        <div className="ws-tabs" role="tablist" aria-label="Workspace sections">
          {allTabs.map((t) => (
            <button
              key={t}
              className="ws-tab"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
            >
              {t}
              {tabN[t] > 0 && (
                <span className={t === 'Board' && tasks.some(late) ? 'n hot' : 'n'}>{tabN[t]}</span>
              )}
            </button>
          ))}
        </div>

        {tab === 'Board' && (
          <div className="ws-fade">
            <SaveForm
              className="ws-add task"
              label="New task"
              saveLabel="Add"
              onSubmit={async (e) => {
                const f = e.currentTarget,
                  d = new FormData(f);
                const ok = await act('saveTask', {
                  title: String(d.get('title')).trim(),
                  who: d.get('who') || null,
                  due: d.get('due') || null,
                });
                if (ok) f.reset();
                return ok;
              }}
            >
              <input
                name="title"
                className="input sm"
                placeholder="Add a task · Enter to save"
                aria-label="New task"
                required
                minLength={3}
                maxLength={140}
              />
              <PersonPicker name="who" people={people} label="Assign to" />
              <DatePicker name="due" label="Due date" placeholder="Due date" />
              <button type="submit" className="btn sm">
                Add
              </button>
            </SaveForm>
            <div className="ws-chips" role="group" aria-label="Filter">
              {FILTERS.map(([k, l]) => (
                <button
                  key={k}
                  className="ws-chip"
                  aria-pressed={kf === k}
                  onClick={() => setKf(k)}
                >
                  {l}
                  <span>{open.filter(KF[k]).length}</span>
                </button>
              ))}
            </div>
            <div className="ws-board">
              {cols.map((c, ci) => {
                const list = tasks.filter(
                  (t) => (moving?.id === t.id ? moving.col : t.col) === c && KF[kf](t),
                );
                return (
                  <section
                    key={c}
                    aria-label={c}
                    className={over === c ? 'ws-col drop' : 'ws-col'}
                    style={{ '--c': COL_HUE[c] } as React.CSSProperties}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setOver(c);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
                    }}
                    onDrop={async (e) => {
                      e.preventDefault();
                      setOver(null);
                      const t = tasks.find(
                        (x) => String(x.id) === e.dataTransfer.getData('text/plain'),
                      );
                      if (!t || t.col === c) return;
                      setMoving({ id: t.id, col: c });
                      await move(t, c);
                      setMoving(null);
                    }}
                  >
                    <header>
                      {c} · {list.length}
                    </header>
                    {list.map((t) => (
                      <article
                        key={t.id}
                        className="ws-card"
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', String(t.id));
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                      >
                        <button className="tt" onClick={() => setEdit(t)}>
                          {t.title}
                        </button>
                        <div className="row items-center [--g:8px]">
                          {t.who ? (
                            <span className="who">
                              <MemberFace id={t.who} name={who(t.who).name} size={18} />
                              {first(who(t.who).name)}
                              {t.who === me.id && ' (you)'}
                            </span>
                          ) : (
                            <button
                              className="btn xs ghost take"
                              onClick={async () =>
                                (await save(t, { who: me.id })) &&
                                undoable(`You took “${short(t.title, 30)}”`, () => save(t, {}))
                              }
                            >
                              Take it
                            </button>
                          )}
                          {t.due && (
                            <span className={late(t) ? 'ws-due late' : 'ws-due'}>
                              {late(t) && 'late · '}
                              {fmtDate(t.due)}
                            </span>
                          )}
                        </div>
                        <div className="foot">
                          <button
                            className="ws-ibtn"
                            disabled={ci === 0}
                            aria-label={
                              ci > 0 ? `Move to ${cols[ci - 1]}` : 'Already in the first column'
                            }
                            onClick={() => move(t, cols[ci - 1]!)}
                          >
                            <Chevron d="M15 6l-6 6 6 6" />
                          </button>
                          <button
                            className="btn xs ghost"
                            disabled={ci === cols.length - 1}
                            onClick={() => move(t, cols[ci + 1]!)}
                          >
                            {ci === 0 ? 'Start' : 'Done'}
                            <Chevron d="M9 6l6 6-6 6" />
                          </button>
                        </div>
                      </article>
                    ))}
                    {list.length === 0 && (
                      <p className="ws-empty-col">{FILTERS.find(([k]) => k === kf)![2]}</p>
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'Documents' && (
          <div className="ws-fade">
            <div className="ws-search">
              <label>
                <span className="sr-only">Search documents</span>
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
                  placeholder="Search titles"
                  value={dq}
                  onChange={(e) => setDq(e.target.value)}
                />
              </label>
              <div className="ws-chips" role="group" aria-label="Folder">
                {['All', ...DOC_FOLDERS].map((f) => (
                  <button
                    key={f}
                    className="ws-chip"
                    aria-pressed={folder === f}
                    onClick={() => setFolder(f)}
                  >
                    {f}
                    <span>
                      {f === 'All' ? docs.length : docs.filter((d) => d.folder === f).length}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <section className="ws-list">
              {docsF.map((d) => {
                const [badge, colour] = kind(d.url);
                return (
                  <div key={d.id} className="ws-row">
                    <span className="ws-ftype" style={{ background: colour }}>
                      {badge}
                    </span>
                    <div className="min-w-0">
                      <a href={d.url} target="_blank" rel="noopener noreferrer">
                        {d.title} ↗
                      </a>
                      <div className="sub">{host(d.url)}</div>
                    </div>
                    <div className="hx meta">
                      {d.folder} · {d.by ? first(d.by) : 'former member'} · {fmtDate(d.at)}
                    </div>
                    <button
                      className="ws-ibtn"
                      aria-pressed={d.pinned}
                      aria-label={`${d.pinned ? 'Unpin' : 'Pin'} ${d.title}`}
                      title={d.pinned ? 'Unpin' : 'Pin to top'}
                      onClick={() => act('pinDoc', { id: d.id, pinned: !d.pinned })}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill={d.pinned ? 'currentColor' : 'none'}
                        stroke="currentColor"
                        strokeWidth="1.8"
                        aria-hidden="true"
                      >
                        <path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8" />
                      </svg>
                    </button>
                    {admin || d.byId === me.id ? (
                      <button
                        className="ws-ibtn"
                        aria-label={`Remove ${d.title}`}
                        title="Remove"
                        onClick={async () =>
                          (await sure(
                            `Remove ${d.title}?`,
                            'The link is removed for everyone on the committee.',
                            'Remove',
                            true,
                          )) && act('deleteDoc', { id: d.id })
                        }
                      >
                        <Cross />
                      </button>
                    ) : (
                      <span />
                    )}
                  </div>
                );
              })}
              {docsF.length === 0 &&
                (docs.length === 0 ? (
                  <div className="ws-empty">
                    <b>No documents</b>
                    <button className="btn xs line" onClick={() => setDocOpen(true)}>
                      Add the first one
                    </button>
                  </div>
                ) : (
                  <div className="ws-empty">
                    <b>{dq.trim() ? 'No titles match' : `Nothing in ${folder}`}</b>
                  </div>
                ))}
            </section>
            {docOpen && (
              <AddDoc
                folder={folder === 'All' ? 'Events' : folder}
                onClose={() => setDocOpen(false)}
              />
            )}
          </div>
        )}

        {tab === 'Inventory' && (
          <div className="ws-fade">
            <form
              className="ws-add"
              onSubmit={(e) => {
                e.preventDefault();
                addItem();
              }}
            >
              <input
                className="input sm"
                placeholder="Add equipment · e.g. Extension cable, 10 m"
                aria-label="New item"
                maxLength={80}
                value={ni}
                onChange={(e) => setNi(e.target.value)}
              />
              <button type="submit" className="btn sm" disabled={ni.trim().length < 2}>
                Add
              </button>
              <span className="meta">
                {lent.length} lent out · {lent.filter((i) => (i.days ?? 0) > 14).length} over 2
                weeks
              </span>
            </form>
            <section className="ws-list">
              {inventory.map((it) => {
                const mine = it.holder === me.id;
                return (
                  <div key={it.id} className="ws-row inv">
                    <strong className="min-w-0">{it.name}</strong>
                    <div className="where">
                      {it.holder && (
                        <MemberFace id={it.holder} name={who(it.holder).name} size={22} />
                      )}
                      <span>
                        {it.holder
                          ? `With ${who(it.holder).name}${it.days === null ? '' : it.days ? ` · ${it.days} days` : ' · today'}`
                          : 'In the club room'}
                      </span>
                      {(it.days ?? 0) > 14 && <span className="ws-pill">Overdue</span>}
                    </div>
                    <div className="acts">
                      {lending === it.id ? (
                        <>
                          {/* Only an admin hands equipment to someone else; anyone else can take it themselves. */}
                          <PersonPicker
                            people={admin ? people : people.filter((p) => p.id === me.id)}
                            label={`Lend ${it.name} to`}
                            none={null}
                            placeholder="Lend to…"
                            onPick={async (v) => {
                              if (!v) return;
                              setLending(null);
                              await hold(it, v, `${it.name} lent to ${first(who(v).name)}`);
                            }}
                          />
                          <button className="btn xs ghost" onClick={() => setLending(null)}>
                            Cancel
                          </button>
                        </>
                      ) : it.holder ? (
                        (admin || mine) && (
                          <button
                            className="btn xs line"
                            onClick={() => hold(it, null, `${it.name} back in the club room`)}
                          >
                            Returned
                          </button>
                        )
                      ) : (
                        <button className="btn xs line" onClick={() => setLending(it.id)}>
                          Lend…
                        </button>
                      )}
                    </div>
                    <button
                      className="ws-ibtn"
                      aria-label={`Remove ${it.name}`}
                      title="Remove"
                      onClick={async () =>
                        (await sure(`Remove ${it.name}?`, '', 'Remove', true)) &&
                        act('deleteItem', { id: it.id })
                      }
                    >
                      <Cross />
                    </button>
                  </div>
                );
              })}
              {inventory.length === 0 && (
                <div className="ws-empty">
                  <b>No equipment yet</b>
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'Reports' && <Report />}
      </div>

      {edit && <TaskDrawer task={edit} people={people} onClose={() => setEdit(null)} />}
      {undo &&
        portal(
          <div key={undo.n} className="ws-undo" role="status" aria-live="polite">
            <span>{undo.msg}</span>
            <button
              onClick={() => {
                clearTimeout(timer.current);
                setUndo(null);
                undo.run();
              }}
            >
              Undo
            </button>
            <i />
          </div>,
        )}
    </Page>
  );
}

/** The task editor: a side drawer; one Save writes every field. */
function TaskDrawer({
  task,
  people,
  onClose,
}: {
  task: Task;
  people: Person[];
  onClose: () => void;
}) {
  const { act } = useStore();
  const sure = useConfirm();
  const [d, setD] = useState(task);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);
  return portal(
    <div
      className="td-scrim ws"
      role="presentation"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        className="td-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ws-task"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const ok = await act('saveTask', { ...d, title: d.title.trim() });
          setBusy(false);
          if (ok) onClose();
        }}
      >
        <div className="td-head">
          <h2 id="ws-task" className="h3 m-0 grow">
            Task
          </h2>
          <button type="button" className="btn xs line td-x" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="td-body">
          <label className="field">
            <span className="label">Title</span>
            <input
              className="input"
              required
              minLength={3}
              maxLength={140}
              autoFocus
              value={d.title}
              onChange={(e) => setD({ ...d, title: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="label">Notes</span>
            <textarea
              className="input"
              rows={4}
              maxLength={2000}
              placeholder="Links, contacts, what done looks like"
              value={d.notes}
              onChange={(e) => setD({ ...d, notes: e.target.value })}
            />
          </label>
          <div className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
            <div className="field">
              <span className="label">Assigned to</span>
              <PersonPicker
                people={people}
                label="Assigned to"
                className="grow"
                value={d.who}
                onPick={(v) => setD({ ...d, who: v })}
              />
            </div>
            <div className="field">
              <span className="label">Due</span>
              <DatePicker
                label="Due"
                placeholder="Due date"
                className="grow"
                value={d.due}
                onChange={(v) => setD({ ...d, due: v || null })}
              />
            </div>
          </div>
          <div className="field">
            <span className="label">Status</span>
            <div className="ws-seg" role="group" aria-label="Status">
              {cols.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={d.col === c}
                  onClick={() => setD({ ...d, col: c })}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="td-foot">
          <button
            type="button"
            className="btn xs line danger"
            onClick={async () =>
              (await sure(`Delete “${task.title}”?`, '', 'Delete', true)) &&
              (await act('deleteTask', { id: task.id })) &&
              onClose()
            }
          >
            Delete
          </button>
          <span className="grow" />
          <button type="button" className="btn xs ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn xs" disabled={busy || d.title.trim().length < 3}>
            Save
          </button>
        </div>
      </form>
    </div>,
  );
}

/** Add document: link first, so the kind of file shows before the title is typed. */
function AddDoc({ folder, onClose }: { folder: string; onClose: () => void }) {
  const { act } = useStore();
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [f, setF] = useState(folder);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);
  const u = url.trim();
  const badUrl = !!u && !/^https?:\/\//.test(u);
  return portal(
    <div
      className="cm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Add document"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        className="cm-modal max-w-[480px]"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const ok = await act('saveDoc', { url: u, title: title.trim(), folder: f });
          setBusy(false);
          if (ok) onClose();
        }}
      >
        <div className="cm-modal-head">
          <h2 className="h3">Add document</h2>
          <button type="button" className="cm-modal-close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <label className="field">
          <span className="label">
            Link <span className="bad">*</span>
          </span>
          <input
            className="input"
            placeholder="https://docs.google.com/…"
            autoFocus
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          {badUrl ? (
            <span className="label bad">Start with https://</span>
          ) : (
            u && kind(u)[2] && <span className="label">Looks like {kind(u)[2]}</span>
          )}
        </label>
        <label className="field">
          <span className="label">
            Title <span className="bad">*</span>
          </span>
          <input
            className="input"
            placeholder="e.g. Sponsor contract 2026"
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Folder</span>
          <select className="input" value={f} onChange={(e) => setF(e.target.value)}>
            {DOC_FOLDERS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <div className="row justify-end [--g:8px]">
          <button type="button" className="btn sm line" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn sm"
            disabled={busy || !u || badUrl || title.trim().length < 3}
          >
            Add
          </button>
        </div>
      </form>
    </div>,
  );
}
