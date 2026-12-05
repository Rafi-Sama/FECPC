'use client';
import './wiki.styles.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { canFully, xpRates, type WikiPage, type WikiSuggestion } from '@fecpc/contracts';
import { fmtDate } from '@fecpc/content/site';
import { Page } from '@/components/app/Shell';
import { useStore } from '@/components/app/Store';
import { SaveForm } from '@/components/app/SaveBar';
import { useConfirm } from '@/components/app/shared/PromptDialog';

const CATS = ['All', 'Contests', 'Practice', 'Setup', 'Club'] as const;
const KINDS = ['Fix', 'Add', 'Out of date'] as const;
const TONE = { pending: 'action', merged: 'good', declined: 'info' } as const;
const minutes = (w: WikiPage) =>
  Math.max(1, Math.round(w.body.join(' ').split(/\s+/).length / 200));
const day = (iso: string) => fmtDate(iso.slice(0, 10));

export default function Wiki() {
  const { s, me, act, wiki, wikiVotes, wikiSuggestions } = useStore();
  const editor = !me.system && !!canFully(s.roles, 'wiki.edit');
  const rate = xpRates(s.kv);
  // Each page is its own route, /club/wiki/<id>; /club/wiki opens the first one.
  const open = decodeURIComponent(usePathname().split('/')[3] ?? '') || (wiki[0]?.id ?? '');
  const setOpen = (id: string) => {
    const to = `/club/wiki/${encodeURIComponent(id)}`;
    if (to !== location.pathname) history.pushState(null, '', to);
  };
  const [cat, setCat] = useState<(typeof CATS)[number]>('All');
  const [q, setQ] = useState('');
  const [prog, setProg] = useState(0);
  const [mode, setMode] = useState<'read' | 'edit' | 'new'>('read');
  const [suggest, setSuggest] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const sent = useRef(new Set<string>());

  const isRead = (id: string) => s.done.includes('wiki:' + id);
  const w = wiki.find((x) => x.id === open) ?? wiki[0];
  const read = !!w && isRead(w.id);
  const readN = wiki.filter((x) => isRead(x.id)).length;
  const inCat = (x: WikiPage, c: string) => c === 'All' || x.cat === c;
  const needle = q.trim().toLowerCase();
  const pages = wiki.filter(
    (x) =>
      inCat(x, cat) &&
      (!needle || (x.title + ' ' + x.body.join(' ')).toLowerCase().includes(needle)),
  );
  const next = wiki.find((x) => x.id !== w?.id && !isRead(x.id));
  const vote = w ? (wikiVotes[w.id] ?? 0) : 0;
  const related = wiki.filter((x) => w?.related.includes(x.id));

  // Scrolling to the end and the button both land here; a page is sent once, and the server keeps it read.
  const markRead = useCallback(
    (id: string) => {
      if (s.done.includes('wiki:' + id) || sent.current.has(id)) return;
      sent.current.add(id);
      void act('toggle', { list: 'done', id: 'wiki:' + id, on: true }).then(
        (ok) => ok || sent.current.delete(id),
      );
    },
    [act, s.done],
  );

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el || !w) return;
    const room = el.scrollHeight - el.clientHeight;
    const p = room > 4 ? el.scrollTop / room : 1;
    setProg(p);
    if (room > 4 && p > 0.97) markRead(w.id);
  }, [w, markRead]);

  // A new page starts at the top; one too short to scroll is already at its end.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTo(0, 0);
    setProg(el.scrollHeight - el.clientHeight > 4 ? 0 : 1);
  }, [open, mode]);

  const go = (id: string) => {
    setOpen(id);
    setMode('read');
  };

  return (
    <Page
      title={
        <>
          Wiki<span className="acc">.</span>
        </>
      }
      aside={
        <div className="wk-count">
          <span className="wk-bar" aria-hidden="true">
            {wiki.map((x) => (
              <i key={x.id} className={isRead(x.id) ? 'on' : ''} />
            ))}
          </span>
          <span>
            {readN} of {wiki.length} read · +{rate.resource} XP each
          </span>
        </div>
      }
    >
      <div className="bento">
        <aside className="panel c4 wk-nav" aria-label="Pages">
          <label className="wk-search">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-4-4" />
            </svg>
            <input
              className="input"
              type="search"
              placeholder="Search pages"
              aria-label="Search the wiki"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <div className="wk-chips" role="tablist" aria-label="Category">
            {CATS.map((c) => (
              <button
                key={c}
                role="tab"
                aria-selected={c === cat}
                className={`wk-chip ${c === cat ? 'on' : ''}`}
                onClick={() => setCat(c)}
              >
                {c} · {wiki.filter((x) => inCat(x, c)).length}
              </button>
            ))}
          </div>
          <div className="wk-list">
            {pages.map((x) => {
              const done = isRead(x.id);
              const fresh = !done && Date.now() - Date.parse(x.at) < 14 * 864e5;
              return (
                <button
                  key={x.id}
                  className={`wk-item ${x.id === w?.id ? 'on' : ''}`}
                  aria-current={x.id === w?.id ? 'page' : undefined}
                  onClick={() => go(x.id)}
                >
                  <span
                    className={`wk-rd ${done ? 'on' : ''}`}
                    aria-label={done ? 'Read' : 'Unread'}
                  >
                    {done && <Check size={12} />}
                  </span>
                  <span className="grow min-w-0">
                    <span className="wk-t">{x.title}</span>
                    <span className="wk-meta">
                      {x.cat} · {minutes(x)} min · rev {x.rev}
                    </span>
                  </span>
                  {fresh && <span className="wk-new">New</span>}
                </button>
              );
            })}
            {!pages.length && (
              <p className="wk-empty">
                {needle ? `No page matches “${q.trim()}”.` : `No ${cat} pages yet.`}
              </p>
            )}
          </div>
          {editor && (
            <button className="btn sm line mx-3" onClick={() => setMode('new')}>
              New page
            </button>
          )}
        </aside>

        {mode !== 'read' ? (
          <PageForm
            key={mode === 'new' ? 'new' : w?.id}
            page={mode === 'edit' ? w : undefined}
            done={() => setMode('read')}
          />
        ) : w ? (
          <article key={w.id} className="panel c8 wk-art">
            <div className="wk-prog" aria-hidden="true">
              <i style={{ transform: `scaleX(${read ? 1 : Math.max(0.04, prog)})` }} />
            </div>
            <div className="wk-head">
              <div className="row between [--g:10px] flex-wrap">
                <span className="wk-meta grow basis-[220px]">
                  {w.cat} · rev {w.rev}
                  {w.by ? ` by ${w.by}` : ''} · updated {day(w.at)}
                </span>
                <div className="row [--g:8px]">
                  {editor && (
                    <button className="btn xs line wk-sm" onClick={() => setMode('edit')}>
                      Edit
                    </button>
                  )}
                  <button className="btn xs line wk-sm" onClick={() => setSuggest(true)}>
                    Suggest an edit
                  </button>
                </div>
              </div>
              <h2 className="wk-h">{w.title}</h2>
            </div>
            <div className="wk-scroll" ref={scroller} onScroll={measure}>
              {w.body.map((b, k) => (
                <div key={k} className="wk-rule">
                  <span>{String(k + 1).padStart(2, '0')}</span>
                  <p>{b}</p>
                </div>
              ))}
              <div className="wk-useful">
                <span className="wk-q">Was this useful?</span>
                <button
                  className={`wk-thumb ${vote === 1 ? 'on' : ''}`}
                  aria-pressed={vote === 1}
                  aria-label={`Useful, ${w.up}`}
                  onClick={() => act('wikiVote', { page: w.id, value: vote === 1 ? 0 : 1 })}
                >
                  <Thumb /> {w.up}
                </button>
                <button
                  className={`wk-thumb ${vote === -1 ? 'on' : ''}`}
                  aria-pressed={vote === -1}
                  aria-label="Not useful"
                  onClick={async () => {
                    const ok = await act('wikiVote', { page: w.id, value: vote === -1 ? 0 : -1 });
                    if (ok && vote !== -1) setSuggest(true); // say what is wrong
                  }}
                >
                  <Thumb down />
                </button>
              </div>
              {related.length > 0 && (
                <div className="wk-useful">
                  <span className="label">Related</span>
                  {related.map((r) => (
                    <button key={r.id} className="wk-chip" onClick={() => go(r.id)}>
                      {r.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {read ? (
              <div className="wk-done">
                <Check size={26} />
                <span className="grow">Read · +{rate.resource} XP</span>
                {next ? (
                  <button className="btn sm line" onClick={() => go(next.id)}>
                    Next: {next.title} →
                  </button>
                ) : (
                  <span className="wk-meta">Every page read</span>
                )}
              </div>
            ) : (
              <div className="wk-foot">
                <span className="grow">
                  {prog > 0.9 ? 'You reached the end.' : 'Scroll to the end to claim your XP.'}
                </span>
                <button className="btn sm" onClick={() => markRead(w.id)}>
                  Mark as read · +{rate.resource} XP
                </button>
              </div>
            )}
          </article>
        ) : (
          <div className="panel c8">
            <p className="body dim">No wiki pages yet.</p>
          </div>
        )}

        <Suggestions list={wikiSuggestions} reviewer={editor} merge={rate.wikiMerge} />
      </div>

      {suggest && w && (
        <SuggestModal page={w} merge={rate.wikiMerge} close={() => setSuggest(false)} />
      )}
    </Page>
  );
}

function Thumb({ down }: { down?: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      style={down ? { transform: 'rotate(180deg)' } : undefined}
    >
      <path d="M7 11v9H4v-9zM7 11l4-8a2 2 0 0 1 2 2v4h6a2 2 0 0 1 2 2l-2 7a2 2 0 0 1-2 2H7" />
    </svg>
  );
}

function Check({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      aria-hidden="true"
    >
      <path d="M4 12l5 5L20 6" />
    </svg>
  );
}

/** Secretary or President: a new page, or a new revision of `page`. One paragraph per line. */
function PageForm({ page, done }: { page?: WikiPage; done: () => void }) {
  const { act, wiki } = useStore();
  const sure = useConfirm();
  const others = wiki.filter((x) => x.id !== page?.id);
  return (
    <SaveForm
      className="panel c8 [display:grid] gap-3"
      label={page ? `Edit “${page.title}”` : 'New wiki page'}
      saveLabel={page ? 'Save revision' : 'Publish'}
      onSubmit={async (e) => {
        const f = new FormData(e.currentTarget);
        const ok = await act('wikiSave', {
          id: page?.id,
          title: String(f.get('title')),
          cat: String(f.get('cat')),
          body: String(f.get('body')),
          related: f.getAll('related').map(String),
        });
        if (ok) done();
        return ok;
      }}
    >
      <div className="row between">
        <p className="label">{page ? `Edit · rev ${page.rev} → ${page.rev + 1}` : 'New page'}</p>
        <button type="button" className="btn xs ghost" data-close onClick={done}>
          Cancel
        </button>
      </div>
      <div className="[display:grid] grid-cols-[1fr_200px] max-[640px]:grid-cols-1 gap-3">
        <label className="field">
          <span className="label">Title</span>
          <input
            className="input"
            name="title"
            placeholder="How to upsolve properly"
            defaultValue={page?.title}
            minLength={2}
            maxLength={80}
            required
          />
        </label>
        <label className="field">
          <span className="label">Section</span>
          <select className="input" name="cat" defaultValue={page?.cat ?? 'Club'}>
            {CATS.slice(1).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span className="label">Page · each line becomes one numbered point</span>
        <textarea
          className="input"
          name="body"
          rows={12}
          placeholder="One point per line"
          defaultValue={page?.body.join('\n')}
          required
        />
      </label>
      {others.length > 0 && (
        <fieldset className="wk-rel">
          <legend className="label">Related pages · up to 5</legend>
          {others.map((x) => (
            <label key={x.id} className="row [--g:8px]">
              <input
                type="checkbox"
                name="related"
                value={x.id}
                defaultChecked={page?.related.includes(x.id)}
              />
              {x.title}
            </label>
          ))}
        </fieldset>
      )}
      {page && (
        <button
          type="button"
          className="btn xs line danger justify-self-start"
          onClick={async () =>
            (await sure(
              `Delete “${page.title}”?`,
              'Its votes and suggestions go too.',
              'Delete',
              true,
            )) &&
            (await act('wikiDelete', { id: page.id })) &&
            done()
          }
        >
          Delete page
        </button>
      )}
    </SaveForm>
  );
}

function SuggestModal({
  page,
  merge,
  close,
}: {
  page: WikiPage;
  merge: number;
  close: () => void;
}) {
  const { act } = useStore();
  const [kind, setKind] = useState<(typeof KINDS)[number]>('Fix');
  const [body, setBody] = useState('');
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [close]);
  return (
    <div
      className="cm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wk-sg"
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <div className="cm-modal wk-modal">
        <header className="wk-mhead">
          <div className="grow min-w-0">
            <h2 id="wk-sg" className="h3">
              Suggest an edit
            </h2>
            <p className="wk-meta">{page.title}</p>
          </div>
          <button type="button" className="cm-modal-close" aria-label="Close" onClick={close}>
            ×
          </button>
        </header>
        <SaveForm
          className="wk-mbody"
          label="Unsent suggestion"
          saveLabel="Send"
          onDiscard={() => setBody('')}
          onSubmit={async () => {
            const ok = await act('wikiSuggest', { page: page.id, kind, body: body.trim() });
            if (ok) close();
            return ok;
          }}
        >
          <div className="field">
            <span className="label">What kind?</span>
            <div className="wk-chips" role="radiogroup" aria-label="Kind">
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={k === kind}
                  className={`wk-chip ${k === kind ? 'on' : ''}`}
                  onClick={() => setKind(k)}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
          <label className="field">
            <span className="label">Your suggestion</span>
            <textarea
              className="input"
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Be specific: which line, what it should say"
              minLength={5}
              maxLength={1000}
              required
            />
          </label>
          <div className="wk-mfoot">
            <span className="wk-meta grow basis-[220px]">
              The Secretary or President reviews it · +{merge} XP if merged
            </span>
            <button type="button" className="btn sm line" onClick={close}>
              Cancel
            </button>
            <button type="submit" className="btn sm" disabled={body.trim().length < 5}>
              Send
            </button>
          </div>
        </SaveForm>
      </div>
    </div>
  );
}

/** Pending suggestions for a reviewer, with Give points and Decline; a member's own, with where they stand. */
function Suggestions({
  list,
  reviewer,
  merge,
}: {
  list: WikiSuggestion[];
  reviewer: boolean;
  merge: number;
}) {
  const { act } = useStore();
  const sure = useConfirm();
  const pending = reviewer ? list.filter((g) => g.status === 'pending' && !g.mine) : [];
  const mine = list.filter((g) => g.mine);
  if (!reviewer && !mine.length) return null;
  return (
    <section className="panel col-span-full" aria-label="Wiki suggestions">
      {reviewer && (
        <>
          <p className="label">Suggestions to review · {pending.length}</p>
          {!pending.length && <p className="body dim mt-2">Nothing waiting for review.</p>}
          {pending.map((g) => (
            <div key={g.id} className="wk-sugg">
              <div className="grow min-w-0">
                <p className="wk-t">
                  {g.kind} · {g.title}
                </p>
                <p className="wk-meta">
                  by {g.by} · {day(g.at)}
                </p>
                <p className="body mt-1 whitespace-pre-wrap">{g.body}</p>
              </div>
              <div className="row [--g:8px] flex-none">
                <button
                  className="btn xs"
                  onClick={() => act('wikiReview', { id: g.id, decision: 'merge' })}
                >
                  Give points · +{merge} XP
                </button>
                <button
                  className="btn xs line"
                  onClick={async () =>
                    (await sure(`Decline ${g.by}’s suggestion?`, '', 'Decline', true)) &&
                    act('wikiReview', { id: g.id, decision: 'decline' })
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
          <p className={`label${reviewer ? ' mt-5' : ''}`}>Your suggestions · {mine.length}</p>
          {mine.map((g) => (
            <div key={g.id} className="wk-sugg">
              <div className="grow min-w-0">
                <p className="wk-t">
                  {g.kind} · {g.title}
                </p>
                <p className="wk-meta">{day(g.at)}</p>
              </div>
              <span className="shx-st" data-tone={TONE[g.status]}>
                {g.status === 'pending' ? 'In review' : g.status}
              </span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
