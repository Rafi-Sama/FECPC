'use client';
// Run → Desk → Recruit: one shareable form per intake, shown as cards. The open intake's header carries its link
// and actions; below it the applicants are a list and the one being read, decided one by one, in bulk or from the
// keyboard (J/K move, A accept, R reject, X select).
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  checkForm,
  CSV_TEMPLATE,
  RECRUIT,
  readApplicantCsv,
  MAIL_SAMPLE,
  type Applicant,
  type RecruitForm,
  type RecruitLink,
} from '@fecpc/contracts';
import { useStore } from '@/components/app/Store';
import { useConfirm, usePrompt } from '@/components/app/shared/PromptDialog';
import { MailEditor, MailStatus } from '@/components/app/shared/MailEditor';
import { site } from '@/lib/site';
import { poster } from './poster';
import { Cbx } from './parts';

const checkLabel =
  '[&_input]:w-[18px] [&_input]:h-[18px] [&_input]:[accent-color:var(--acc)] [&_input]:cursor-pointer flex items-center gap-2.5 min-h-[40px] cursor-pointer';

const urlOf = (l: RecruitLink) => `${location.origin}/apply/${l.token}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: site.tz,
  });
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: site.tz });
const left = (iso: string) => {
  const h = Math.round((Date.parse(iso) - Date.now()) / 36e5);
  return h < 1
    ? 'closes within the hour'
    : h < 48
      ? `closes in ${h} h`
      : `closes in ${Math.round(h / 24)} days`;
};
const STATUS = [
  ['pending', 'To review'],
  ['accepted', 'Accepted'],
  ['declined', 'Rejected'],
] as const;
const TONE = { pending: 'action', accepted: 'good', declined: 'urgent' } as const;
const WORD = { pending: 'To review', accepted: 'Accepted', declined: 'Rejected' } as const;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const initials = (n: string) =>
  n
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('');
/** Applicants with no link: from the old join page, or kept when their link was deleted. */
const EARLIER = 0;

/** Accept (after a confirm: it creates accounts and sends email) or reject (an optional reason, for the log). */
export function useDecideApplicants() {
  const { act } = useStore();
  const sure = useConfirm(),
    ask = usePrompt();
  return async (who: Applicant[], to: 'accepted' | 'declined') => {
    const one = who.length === 1 ? who[0]! : null;
    let reason: string | null = null;
    if (to === 'accepted') {
      const ok = await sure(
        one ? `Accept ${one.name}?` : `Accept ${who.length} applicants?`,
        one
          ? `Creates their account and emails ${one.email} a link to set their password.`
          : 'Each gets an account and an email with a link to set their password.',
        one ? 'Accept' : `Accept ${who.length}`,
      );
      if (!ok) return false;
    } else {
      reason = await ask({
        title: one ? `Reject ${one.name}?` : `Reject ${who.length} applicants?`,
        label: 'Reason (optional). Saved in the audit log; applicants are not told.',
        placeholder: 'e.g. not a student here',
        confirmLabel: one ? 'Reject' : `Reject ${who.length}`,
        maxLength: 200,
        danger: true,
      });
      if (reason === null) return false;
      if (reason.trim().length < 3) reason = '';
    }
    return one
      ? act('decide', { kind: 'application', id: one.id, to, ...(reason ? { reason } : {}) })
      : act('recruitDecide', { ids: who.map((a) => a.id), to, ...(reason ? { reason } : {}) });
  };
}

/** Every applicant, loaded on this page only and again whenever the server's state changes (a decision, an import).
 *  `initial` is the server's copy, rendered with the page: it stands until the state changes. */
function useApplicants(initial?: Applicant[]): Applicant[] | null {
  const { office } = useStore();
  const [list, setList] = useState<Applicant[] | null>(initial ?? null);
  const first = useRef(initial ? office.recruit : null);
  useEffect(() => {
    if (first.current === office.recruit) return;
    first.current = null;
    const ctl = new AbortController();
    fetch('/api/members', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'applicants' }),
      signal: ctl.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => Array.isArray(d) && setList(d))
      .catch(() => {});
    return () => ctl.abort();
  }, [office.recruit]);
  return list;
}

export function Recruit({ initial }: { initial?: Applicant[] }) {
  const { office, act, toast, origin } = useStore();
  const sure = useConfirm();
  const loaded = useApplicants(initial);
  const applicants = useMemo(() => loaded ?? [], [loaded]);
  const links = office.recruit?.links ?? [];
  const earlier = applicants.filter((a) => a.link === null);
  const [open, setOpen] = useState<number | null>(null);
  const [edit, setEdit] = useState<RecruitLink | 'new' | null>(null);
  const [openNewest, setOpenNewest] = useState(false);
  const [importing, setImporting] = useState(false);
  const [mailing, setMailing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [copied, setCopied] = useState(false);

  // A new recruitment opens straight away, so its link is the next thing the officer sees.
  useEffect(() => {
    if (openNewest && links[0]) {
      setOpen(links[0].id);
      setOpenNewest(false);
    }
  }, [openNewest, links]);

  // Without a pick: the first open intake with someone to review, else the newest.
  const pickId =
    open ??
    (links.find((l) => l.open && l.pending)?.id ||
      links[0]?.id ||
      (earlier.length ? EARLIER : null));
  const cur = pickId === EARLIER ? null : (links.find((l) => l.id === pickId) ?? null);
  const list = pickId === null ? [] : applicants.filter((a) => a.link === (cur?.id ?? null));

  const remove = async (l: RecruitLink) => {
    const gone = l.pending + l.declined;
    if (
      !(await sure(
        `Delete "${l.title}"?`,
        `The link stops working${gone ? ` and its ${plural(gone, 'pending or rejected applicant')} ${gone === 1 ? 'is' : 'are'} removed` : ''}.${l.accepted ? ` The ${plural(l.accepted, 'accepted member')} stay${l.accepted === 1 ? 's' : ''} on record.` : ''} This cannot be undone.`,
        'Delete',
        true,
      ))
    )
      return;
    if (await act('recruitDelete', { id: l.id })) setOpen(null);
  };
  const close = async (l: RecruitLink) =>
    (await sure(`Close "${l.title}" now?`, 'Nobody can apply until you reopen it.', 'Close now')) &&
    act('recruitClose', { id: l.id });
  const copy = (l: RecruitLink) =>
    navigator.clipboard.writeText(urlOf(l)).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      },
      () => toast('Copy failed. Select the link and copy it.', 'bad'),
    );
  const png = (l: RecruitLink) =>
    poster({
      url: urlOf(l),
      title: l.title,
      batch: l.batch,
      club: site.short,
      closes: when(l.closes),
    });
  const download = async (l: RecruitLink) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await png(l));
    a.download = `${site.short}-batch-${l.batch}-qr.png`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const share = async (l: RecruitLink) => {
    const file = new File([await png(l)], `${site.short}-batch-${l.batch}.png`, {
      type: 'image/png',
    });
    const text = `${l.title}: apply by ${when(l.closes)}`;
    try {
      if (navigator.canShare?.({ files: [file] }))
        return await navigator.share({
          files: [file],
          title: l.title,
          text: `${text}\n${urlOf(l)}`,
        });
      if (navigator.share) return await navigator.share({ title: l.title, text, url: urlOf(l) });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // the person closed the share sheet
    }
    await copy(l); // no share sheet on this device: the link is the next best thing
  };
  const item = (label: string, run: () => unknown, bad = false) => (
    <button
      className={bad ? 'bad' : undefined}
      onClick={() => {
        setMenu(false);
        run();
      }}
    >
      {label}
    </button>
  );

  return (
    <div className="ws-fade">
      <MailStatus />
      <div className="ws-intakes">
        {links.map((l) => (
          <Intake
            key={l.id}
            on={l.id === pickId}
            pick={() => setOpen(l.id)}
            tag={l.open ? ['Open', 'good'] : ['Closed', 'info']}
            when={l.open ? left(l.closes) : day(l.closes)}
            title={l.title}
            r={l.pending}
            a={l.accepted}
            x={l.declined}
          />
        ))}
        {earlier.length > 0 && (
          <Intake
            on={pickId === EARLIER}
            pick={() => setOpen(EARLIER)}
            tag={['Before links', 'info']}
            when=""
            title="Earlier applications"
            r={earlier.filter((a) => a.status === 'pending').length}
            a={earlier.filter((a) => a.status === 'accepted').length}
            x={earlier.filter((a) => a.status === 'declined').length}
          />
        )}
        <button className="ws-intk add" onClick={() => setEdit('new')}>
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span className="t">New recruitment</span>
          <small>one link per intake</small>
        </button>
      </div>

      {pickId === null ? (
        <div className="ws-card ws-allclear">
          <b>No recruitments yet</b>
          <span className="ws-help">
            Create a link, share it or print its QR poster, then review who applies
          </span>
          <button className="btn sm" onClick={() => setEdit('new')}>
            Create the first recruitment
          </button>
        </div>
      ) : (
        <>
          <section className="ws-card-strong ws-ikhead">
            <div className="flex-[1_1_260px] min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2>{cur?.title ?? 'Earlier applications'}</h2>
                {cur && (
                  <span className={`ws-tag ${cur.open ? 'good' : 'info'}`}>
                    {cur.open ? 'Open' : 'Closed'}
                  </span>
                )}
              </div>
              <div className="sub">
                {cur
                  ? `Batch ${cur.batch} · ${plural(list.length, 'applicant')} · by ${cur.by} · ${cur.open ? `open until ${when(cur.closes)}` : `closed ${when(cur.closes)}`}`
                  : 'From the old join page, or from deleted recruitments'}
              </div>
            </div>
            {cur?.open && (
              <div className="ws-linkbox">
                <span title={origin + '/apply/' + cur.token}>
                  {(origin + '/apply/' + cur.token).replace(/^https?:\/\//, '')}
                </span>
                <button
                  onClick={() => copy(cur)}
                  style={copied ? { color: 'var(--ws-good)' } : undefined}
                >
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
            {cur && (
              <button
                className="btn xs line"
                onClick={() => (cur.open ? close(cur) : setEdit(cur))}
              >
                {cur.open ? 'Close now' : 'Reopen'}
              </button>
            )}
            {cur && (
              <button className="btn xs ghost" onClick={() => setMailing(true)}>
                Acceptance email
              </button>
            )}
            {cur && (
              <div className="ws-menu-wrap">
                <button
                  className="ws-ibtn"
                  aria-label="More actions"
                  aria-expanded={menu}
                  onClick={() => setMenu(!menu)}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <circle cx="5" cy="12" r="1.8" />
                    <circle cx="12" cy="12" r="1.8" />
                    <circle cx="19" cy="12" r="1.8" />
                  </svg>
                </button>
                {menu && (
                  <div className="ws-menu">
                    {cur.open && item('Edit', () => setEdit(cur))}
                    {item('Import applicants (CSV)', () => setImporting(true))}
                    {cur.open && item('Share', () => share(cur))}
                    {cur.open && item('Download QR poster', () => download(cur))}
                    {cur.open && (
                      <a
                        href={urlOf(cur)}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => setMenu(false)}
                      >
                        Preview form ↗
                      </a>
                    )}
                    {item('Delete this recruitment…', () => remove(cur), true)}
                  </div>
                )}
              </div>
            )}
          </section>
          <Applicants key={pickId} list={list} loading={!loaded} />
        </>
      )}

      {edit && (
        <LinkEditor
          link={edit === 'new' ? null : edit}
          onClose={(saved) => {
            if (saved && edit === 'new') setOpenNewest(true);
            setEdit(null);
          }}
        />
      )}
      {importing && cur && <ImportCsv link={cur} onClose={() => setImporting(false)} />}
      {mailing && cur && (
        <MailEditor
          kind="recruit"
          title={`Acceptance email · ${cur.title}`}
          current={cur.mail}
          sample={{ ...MAIL_SAMPLE.recruit, recruitment: cur.title, batch: String(cur.batch) }}
          onSave={(t) => act('recruitMail', { id: cur.id, ...(t ?? { subject: '', html: '' }) })}
          onClose={() => setMailing(false)}
        />
      )}
    </div>
  );
}

function Intake(p: {
  on: boolean;
  pick: () => void;
  tag: readonly [string, string];
  when: string;
  title: string;
  r: number;
  a: number;
  x: number;
}) {
  return (
    <button className="ws-intk" aria-pressed={p.on} onClick={p.pick}>
      <span className="flex justify-between items-center gap-2">
        <span className={`ws-tag ${p.tag[1]}`}>{p.tag[0]}</span>
        <small>{p.when}</small>
      </span>
      <span className="t">{p.title}</span>
      <span className="ws-prog" aria-hidden="true">
        <i style={{ flex: p.r, background: 'var(--acc)' }} />
        <i style={{ flex: p.a, background: 'var(--ws-good)' }} />
        <i style={{ flex: p.x, background: 'var(--ws-bad)' }} />
      </span>
      <small>
        {p.r} to review · {p.a} in · {p.x} out
      </small>
    </button>
  );
}

function Applicants({ list, loading }: { list: Applicant[]; loading: boolean }) {
  const { office } = useStore();
  const decide = useDecideApplicants();
  const [status, setStatus] = useState<Applicant['status']>(
    list.some((a) => a.status === 'pending') || !list.length ? 'pending' : 'accepted',
  );
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [curId, setCurId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const needle = q.trim().toLowerCase();
  const shown = useMemo(
    () =>
      list.filter(
        (a) =>
          a.status === status &&
          (!needle ||
            [a.name, a.sid, a.email, a.phone, a.dept].some((v) =>
              v.toLowerCase().includes(needle),
            )),
      ),
    [list, status, needle],
  );
  const cur = shown.find((a) => a.id === curId) ?? shown[0] ?? null;
  const sel = shown.filter((a) => picked.has(a.id));
  const allOn = status === 'pending' && shown.length > 0 && sel.length === shown.length;
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const run = async (who: Applicant[], to: 'accepted' | 'declined') => {
    if (busy || !who.length) return;
    setBusy(true);
    const ok = await decide(who, to);
    setBusy(false);
    if (ok) setPicked(new Set());
  };

  // Keyboard review: J/K move, A accept, R reject, X select. Not while typing or while a dialog is open.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const t = e.target as HTMLElement;
    if (
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      /INPUT|TEXTAREA|SELECT/.test(t.tagName) ||
      t.isContentEditable
    )
      return;
    if (document.querySelector('[aria-modal="true"]')) return;
    const i = cur ? shown.indexOf(cur) : -1;
    const k = e.key.toLowerCase();
    if (k === 'j' || k === 'k') {
      const next = shown[Math.min(shown.length - 1, Math.max(0, i + (k === 'j' ? 1 : -1)))];
      if (next) setCurId(next.id);
    } else if (cur?.status === 'pending' && k === 'a') run([cur], 'accepted');
    else if (cur?.status === 'pending' && k === 'r') run([cur], 'declined');
    else if (cur?.status === 'pending' && k === 'x') toggle(cur.id);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keys.current(e);
    addEventListener('keydown', h);
    return () => removeEventListener('keydown', h);
  }, []);

  const m = office.mail;
  const count = (st: Applicant['status']) => list.filter((a) => a.status === st).length;
  return (
    <>
      <div className="flex gap-2.5 items-center flex-wrap mb-2.5">
        <div className="ws-chips m-0" role="group" aria-label="Applicant status">
          {STATUS.map(([k, label]) => (
            <button
              key={k}
              className="ws-chip"
              aria-pressed={status === k}
              onClick={() => {
                setStatus(k);
                setPicked(new Set());
                setCurId(null);
              }}
            >
              {label}
              <span>{count(k)}</span>
            </button>
          ))}
        </div>
        <label className="ws-search relative m-0 flex-[1_1_200px]">
          <span className="sr-only">Search applicants</span>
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
            placeholder="Name, ID, email or phone"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <div className="ws-hint max-[640px]:hidden">
          <span>
            <span className="ws-kbd">J</span>
            <span className="ws-kbd">K</span>move
          </span>
          {status === 'pending' && (
            <>
              <span>
                <span className="ws-kbd">A</span>accept
              </span>
              <span>
                <span className="ws-kbd">R</span>reject
              </span>
              <span>
                <span className="ws-kbd">X</span>select
              </span>
            </>
          )}
        </div>
      </div>

      <div className="ws-split">
        <div className="ws-lpane">
          <div className="ws-lhead">
            {status === 'pending' && (
              <Cbx
                on={allOn}
                label="Select all shown"
                onClick={() => setPicked(allOn ? new Set() : new Set(shown.map((a) => a.id)))}
              />
            )}
            {shown.length} shown
          </div>
          <div className="ws-lscroll">
            {shown.map((a) => (
              <div key={a.id} className={`ws-li${a.id === cur?.id ? ' on' : ''}`}>
                {a.status === 'pending' && (
                  <Cbx
                    on={picked.has(a.id)}
                    label={`Select ${a.name}`}
                    onClick={() => toggle(a.id)}
                  />
                )}
                <button onClick={() => setCurId(a.id)}>
                  <span className="flex-1 min-w-0">
                    <b>{a.name}</b>
                    <small>
                      {a.sid} · {a.dept}
                    </small>
                  </span>
                  <span className={`ws-tag ${TONE[a.status]}`}>{WORD[a.status]}</span>
                </button>
              </div>
            ))}
            {shown.length === 0 && (
              <p className="ws-help p-[28px_16px] text-center">
                {loading
                  ? 'Loading…'
                  : needle
                    ? 'Nobody matches that search'
                    : status === 'pending'
                      ? 'Nobody is waiting for a decision'
                      : `Nobody ${status === 'accepted' ? 'accepted' : 'rejected'} yet`}
              </p>
            )}
          </div>
        </div>
        <div className="ws-rpane">
          {cur ? (
            <div className="ws-app" key={cur.id}>
              <div className="flex gap-4 items-center">
                {cur.photo ? (
                  <img className="ws-ini" src={`/api/recruit/photo/${cur.id}`} alt="" />
                ) : (
                  <span className="ws-ini" title="No photo (imported from a CSV)">
                    {initials(cur.name)}
                  </span>
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-[22px] font-semibold tracking-[-0.01em]">{cur.name}</div>
                  <div className="ws-help">
                    {cur.src === 'CSV import'
                      ? 'Imported from CSV'
                      : `Applied via ${cur.src || 'the form'}`}{' '}
                    · {when(cur.at)}
                  </div>
                </div>
                <span className={`ws-tag ${TONE[cur.status]}`}>{WORD[cur.status]}</span>
              </div>
              <dl className="ws-kv">
                <dt>Student ID</dt>
                <dd className="mono">{cur.sid}</dd>
                <dt>Dept · batch</dt>
                <dd>
                  {cur.dept} · Batch {cur.batch}
                </dd>
                <dt>Email</dt>
                <dd>
                  <a href={`mailto:${cur.email}`}>{cur.email}</a>
                </dd>
                <dt>Phone</dt>
                <dd>
                  {cur.phone ? (
                    <a href={`tel:${cur.phone}`}>{cur.phone}</a>
                  ) : (
                    <span className="ws-help">not given</span>
                  )}
                </dd>
                <dt>Codeforces</dt>
                <dd>
                  {cur.cf ? (
                    <a
                      className="mono"
                      href={`https://codeforces.com/profile/${encodeURIComponent(cur.cf)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {cur.cf}
                    </a>
                  ) : (
                    <span className="ws-help">not given</span>
                  )}
                </dd>
              </dl>
              {cur.why && (
                <div>
                  <p className="label mb-1.5">What do you want to build or learn?</p>
                  <div className="ws-ans">{cur.why}</div>
                </div>
              )}
              {cur.answers.map((x) => (
                <div key={x.q}>
                  <p className="label mb-1.5">{x.q}</p>
                  <div className="ws-ans">{x.a}</div>
                </div>
              ))}
              <div className="ws-appfoot">
                {cur.status === 'pending' ? (
                  <>
                    <button
                      className="btn sm"
                      disabled={busy}
                      onClick={() => run([cur], 'accepted')}
                    >
                      ✓ Accept
                    </button>
                    <button
                      className="btn sm line danger"
                      disabled={busy}
                      onClick={() => run([cur], 'declined')}
                    >
                      Reject
                    </button>
                    <small>
                      {m?.ready
                        ? `accepting sends the welcome email · ${Math.max(0, m.limit - m.sent)} left today`
                        : 'accepting creates their account; email is not set up, so you share the link'}
                    </small>
                  </>
                ) : (
                  <small>
                    Decided · {WORD[cur.status]}
                    {cur.decidedBy ? ` by ${cur.decidedBy}` : ''}
                    {cur.reason ? ` · “${cur.reason}”` : ''}
                  </small>
                )}
              </div>
            </div>
          ) : (
            <div className="ws-allclear m-auto">
              <b>Pick someone on the left</b>
              <span className="ws-help">or press J to start</span>
            </div>
          )}
        </div>
      </div>

      {sel.length > 0 && (
        <div className="ws-bulk" role="region" aria-label="Bulk actions">
          <span>{sel.length} selected</span>
          <button className="go" disabled={busy} onClick={() => run(sel, 'accepted')}>
            Accept {sel.length}
          </button>
          <button disabled={busy} onClick={() => run(sel, 'declined')}>
            Reject {sel.length}
          </button>
          <button onClick={() => setPicked(new Set())}>Clear</button>
        </div>
      )}
    </>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div
      className="cm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="cm-modal">
        <header className="cm-modal-head">
          <h2 className="h3">{title}</h2>
          <button type="button" className="cm-modal-close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

// datetime-local works in the viewer's local time; the API gets an ISO time with a zone.
const toLocal = (d: Date) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
const inDays = (n: number) => {
  const d = new Date(Date.now() + n * 864e5);
  d.setHours(23, 59, 0, 0);
  return toLocal(d);
};
const PRESETS = [
  [3, '3 days'],
  [7, '1 week'],
  [14, '2 weeks'],
  [30, '1 month'],
] as const;
const COLUMN: Record<string, string> = {
  name: 'Name',
  sid: 'Student ID',
  dept: 'Department',
  email: 'Email',
  phone: 'Phone',
  cf: 'Codeforces',
};
const LOCKED = ['Photo', 'Full name', 'Student ID', 'Department', 'Batch', 'Email', 'Phone number'];

function LinkEditor({
  link,
  onClose,
}: {
  link: RecruitLink | null;
  onClose: (saved: boolean) => void;
}) {
  const { act } = useStore();
  const used = !!link && link.pending + link.accepted + link.declined > 0;
  const [batch, setBatch] = useState(link ? String(link.batch) : '');
  const [title, setTitle] = useState(link?.title ?? '');
  const [closes, setCloses] = useState(link?.open ? toLocal(new Date(link.closes)) : inDays(7));
  const [form, setForm] = useState<RecruitForm>(
    link?.form ?? { cf: true, why: true, questions: [] },
  );
  const [busy, setBusy] = useState(false);
  const check = checkForm(form);
  const b = Number(batch);
  const problem = !/^\d{1,2}$/.test(batch)
    ? 'Enter the batch number, like 27.'
    : title.trim() && (title.trim().length < 3 || title.trim().length > 80)
      ? 'The title must be 3 to 80 characters.'
      : !closes || Date.parse(closes) < Date.now() + 6e4
        ? 'The closing time must be in the future.'
        : Date.parse(closes) > Date.now() + RECRUIT.maxDays * 864e5
          ? `A link can stay open for at most ${RECRUIT.maxDays} days.`
          : check.error;
  const loud = problem && batch !== '' ? problem : null; // no red text before the officer has typed
  const q = (n: number, patch: Partial<RecruitForm['questions'][number]> | null) =>
    setForm((f) => ({
      ...f,
      questions:
        patch === null
          ? f.questions.filter((_, j) => j !== n)
          : f.questions.map((x, j) => (j === n ? { ...x, ...patch } : x)),
    }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem) return;
    setBusy(true);
    const ok = await act(link ? 'recruitUpdate' : 'recruitCreate', {
      ...(link && { id: link.id }),
      title: title.trim() || `Batch ${b} recruitment`,
      batch: b,
      closes: new Date(closes).toISOString(),
      form: check.value,
    });
    setBusy(false);
    if (ok) onClose(true);
  };
  return (
    <Modal
      title={link ? (link.open ? 'Edit recruitment' : 'Reopen recruitment') : 'New recruitment'}
      onClose={() => onClose(false)}
    >
      <form className="stack [--g:20px]" onSubmit={save}>
        <div className="[display:grid] grid-cols-[180px_1fr] gap-4 max-[721px]:grid-cols-[1fr]">
          <label className="field">
            <span className="label">Batch</span>
            <input
              className="input"
              inputMode="numeric"
              value={batch}
              maxLength={2}
              disabled={used}
              onChange={(e) => setBatch(e.target.value.replace(/\D/g, ''))}
              placeholder="27"
              autoFocus={!link}
            />
            <span className="label dim">
              {used ? 'Locked: people applied.' : 'Fixed for applicants.'}
            </span>
          </label>
          <label className="field">
            <span className="label">Title</span>
            <input
              className="input"
              value={title}
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={batch ? `Batch ${batch} recruitment` : 'Batch 27 recruitment'}
            />
          </label>
        </div>
        <div className="field">
          <span className="label">Open until</span>
          <div className="row [--g:8px]">
            {PRESETS.map(([n, l]) => (
              <button
                type="button"
                key={n}
                className={`tag ${closes === inDays(n) ? 'on' : ''}`}
                onClick={() => setCloses(inDays(n))}
              >
                {l}
              </button>
            ))}
          </div>
          <input
            className="input"
            type="datetime-local"
            value={closes}
            min={toLocal(new Date())}
            onChange={(e) => setCloses(e.target.value)}
          />
        </div>

        <div className="field">
          <span className="label">Always asked · required</span>
          <div className="flex flex-wrap gap-1.5">
            {LOCKED.map((f) => (
              <span key={f} className="tag">
                🔒 {f}
              </span>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="label">Optional questions</span>
          <label className={checkLabel}>
            <input
              type="checkbox"
              checked={form.cf}
              onChange={(e) => setForm({ ...form, cf: e.target.checked })}
            />
            Codeforces handle
          </label>
          <label className={checkLabel}>
            <input
              type="checkbox"
              checked={form.why}
              onChange={(e) => setForm({ ...form, why: e.target.checked })}
            />
            What do you want to build or learn?
          </label>
          {form.questions.map((x, n) => (
            <div
              key={x.id}
              className="[display:grid] grid-cols-[1fr_auto_auto] gap-2 max-[721px]:grid-cols-[1fr]"
            >
              <input
                className="input sm"
                value={x.label}
                maxLength={120}
                placeholder="Your question"
                aria-label={`Question ${n + 1}`}
                onChange={(e) => q(n, { label: e.target.value })}
              />
              <select
                className="input sm"
                value={x.long ? 'long' : 'short'}
                onChange={(e) => q(n, { long: e.target.value === 'long' })}
                aria-label="Answer length"
              >
                <option value="short">Short answer</option>
                <option value="long">Paragraph</option>
              </select>
              <button
                type="button"
                className="btn xs line"
                onClick={() => q(n, null)}
                aria-label={`Remove question ${n + 1}`}
              >
                Remove
              </button>
            </div>
          ))}
          {form.questions.length < RECRUIT.maxQuestions && (
            <button
              type="button"
              className="btn xs line self-start"

              onClick={() =>
                setForm({
                  ...form,
                  questions: [
                    ...form.questions,
                    { id: `q${Date.now().toString(36)}`, label: '', long: false },
                  ],
                })
              }
            >
              + Add a question
            </button>
          )}
          <span className="label dim">Extra questions are always optional for applicants.</span>
        </div>

        <div className="row between [--g:12px]">
          <span className={loud ? 'body bad' : 'label'} role={loud ? 'alert' : undefined}>
            {loud ??
              (problem
                ? 'Enter the batch to continue.'
                : link
                  ? 'Changes apply to the live form at once.'
                  : 'You get a link and a QR to share.')}
          </span>
          <button className="btn sm" disabled={!!problem || busy}>
            {busy ? 'Saving…' : link ? (link.open ? 'Save' : 'Reopen') : 'Create link'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ImportCsv({ link, onClose }: { link: RecruitLink; onClose: (done: boolean) => void }) {
  const { act } = useStore();
  const [parsed, setParsed] = useState<ReturnType<typeof readApplicantCsv> | null>(null);
  const [fileErr, setFileErr] = useState('');
  const [busy, setBusy] = useState(false);
  const good = useMemo(
    () => parsed?.rows.filter((r) => !Object.keys(r.errors).length) ?? [],
    [parsed],
  );
  const bad = useMemo(
    () => parsed?.rows.filter((r) => Object.keys(r.errors).length) ?? [],
    [parsed],
  );
  const read = async (f?: File) => {
    setParsed(null);
    setFileErr('');
    if (!f) return;
    if (f.size > 2_000_000)
      return setFileErr('That file is over 2 MB. Split it into smaller files.');
    setParsed(readApplicantCsv(await f.text()));
  };
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`;
  const tooMany = good.length > RECRUIT.importRows;
  const go = async () => {
    setBusy(true);
    const ok = await act('recruitImport', {
      id: link.id,
      rows: good.map(({ value: { name, sid, dept, email, phone, cf } }) => ({
        name,
        sid,
        dept,
        email,
        phone,
        cf,
      })),
    });
    setBusy(false);
    if (ok) onClose(true);
  };
  return (
    <Modal title={`Import CSV · ${link.title}`} onClose={() => onClose(false)}>
      <p>
        Rows become <b>pending</b> applicants for Batch {link.batch}; you still accept or reject
        each one. A CSV cannot carry photos.
      </p>
      <div className="row [--g:12px]">
        <label className="btn sm">
          Choose CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr"
            onChange={(e) => read(e.target.files?.[0])}
          />
        </label>
        <a className="link" href={template} download="recruit-template.csv">
          Download the template
        </a>
      </div>
      {fileErr && (
        <p className="body bad" role="alert">
          {fileErr}
        </p>
      )}
      {parsed &&
        (parsed.missing.length ? (
          <p className="body bad" role="alert">
            Missing columns: {parsed.missing.join(', ')}. Use the template&apos;s header row.
          </p>
        ) : (
          <>
            <p>
              <b className="ok">{good.length} ready</b>
              {bad.length > 0 && (
                <>
                  {' · '}
                  <b className="bad">{bad.length} with problems</b> (skipped; fix them in the file
                  and import again)
                </>
              )}
            </p>
            {bad.length > 0 && (
              <div className="scroll-x max-h-[260px] overflow-y-auto">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Name</th>
                      <th>Problem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bad.slice(0, 50).map((r) => (
                      <tr key={r.row}>
                        <td className="mono">{r.row}</td>
                        <td>{r.value.name || '–'}</td>
                        <td>
                          {Object.entries(r.errors)
                            .map(([k, v]) => `${COLUMN[k] ?? k}: ${v}`)
                            .join(' · ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {tooMany && (
              <p className="body bad" role="alert">
                At most {RECRUIT.importRows} rows per import. Split the file.
              </p>
            )}
            <div className="row [--g:8px] justify-end">
              <button className="btn sm" disabled={!good.length || tooMany || busy} onClick={go}>
                {busy ? 'Adding…' : `Add ${good.length} for review`}
              </button>
            </div>
          </>
        ))}
    </Modal>
  );
}
