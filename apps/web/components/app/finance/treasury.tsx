'use client';
// Run → Treasury: the money work of the Treasurer and the President. Payments to check against wallet statements,
// expense decisions, member dues, members' messages and the club fund. Each tab shows only to roles whose
// capability allows it; the API checks every action again. Styles: components/app/ops.css (`ws-*`).
import { useEffect, useRef, useState } from 'react';
import { APPROVAL_THRESHOLD } from '@fecpc/content/member-area';
import { fmtDate } from '@fecpc/content/site';
import {
  can,
  canFully,
  cleanWallets,
  PERIOD_MONTHS,
  WALLET_PROVIDERS,
  walletsOf,
  type DuesMember,
  type Expense,
  type Office,
  type PayMethod,
  type WalletProvider,
} from '@fecpc/contracts';
import { useMore } from '@/components/site/More';
import { useStore } from '@/components/app/Store';
import { SaveForm } from '@/components/app/SaveBar';
import { MemberFace } from '@/components/app/shared/MemberFace';
import { useConfirm, usePrompt } from '@/components/app/shared/PromptDialog';
import { Cbx, Drawer, portal } from '@/components/app/admin/parts';
import { billLabel, download } from './officer';

export const tk = (n: number) => '৳' + Math.round(Math.abs(n)).toLocaleString('en-US');
const first = (name: string) => name.split(' ')[0] ?? name;
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

type Pay = NonNullable<Office['queue']>[number];
type PayState = 'waiting' | 'verified' | 'rejected';
type Due = DuesMember;

/** Every member's dues standing: its own query (1 MB at 5,000 members), fetched again after every change. */
function useDues(): Due[] | null {
  const { office } = useStore();
  const [list, setList] = useState<Due[] | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    fetch('/api/members', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'dues' }),
      signal: ctl.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => Array.isArray(d) && setList(d))
      .catch(() => {});
    return () => ctl.abort();
  }, [office.dues]);
  return list;
}
export type Go = (tab: string, opts?: { thread?: { id: string; name: string }; xf?: XF }) => void;

/** The live state of a payment: the store's optimistic answer first, then the server's. */
export function usePayState() {
  const { s } = useStore();
  return (q: Pay): PayState => {
    const st = s.queue[q.id] ?? q.status;
    return st === 'verified' ? 'verified' : st === 'rejected' ? 'rejected' : 'waiting';
  };
}
const PAY_TAG: Record<PayState, [string, string]> = {
  waiting: ['action', 'Waiting'],
  verified: ['good', 'Verified'],
  rejected: ['urgent', 'Rejected'],
};
const Tag = ({ tone, children }: { tone: string; children: React.ReactNode }) => (
  <span className={`ws-tag ${tone}`}>{children}</span>
);

/** The last reversible change, offered for 5 seconds (as in Workspace). */
export function useUndo() {
  const [undo, setUndo] = useState<{ msg: string; run: () => unknown; n: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const offer = (msg: string, run: () => unknown) => {
    clearTimeout(timer.current);
    setUndo((u) => ({ msg, run, n: (u?.n ?? 0) + 1 }));
    timer.current = setTimeout(() => setUndo(null), 5000);
  };
  const bar =
    undo &&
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
    );
  return [offer, bar] as const;
}

const Search = ({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  placeholder: string;
}) => (
  <label className="ws-search relative m-0 flex-[1_1_200px]">
    <span className="sr-only">{label}</span>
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
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  </label>
);

/** Filter chips, each with its count; an optional colour square names the status it stands for. */
function Chips<K extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: readonly (readonly [K, string, number, string?])[];
  value: K;
  onChange: (k: K) => void;
  label: string;
}) {
  return (
    <div className="ws-chips m-0" role="group" aria-label={label}>
      {items.map(([k, name, n, col]) => (
        <button key={k} className="ws-chip" aria-pressed={value === k} onClick={() => onChange(k)}>
          {col && <i className="ws-sq" style={{ background: col }} aria-hidden />}
          {name}
          <span>{n}</span>
        </button>
      ))}
    </div>
  );
}

/* ───────────────────────────── Payments ───────────────────────────── */

const PAY_EMPTY: Record<PayState | 'all', string> = {
  waiting: 'All checked',
  verified: 'No payments verified yet',
  rejected: 'No payments were rejected',
  all: 'No payments submitted yet',
};
const REASONS = ['Not on the statement', 'Amount does not match', 'Duplicate payment'];
// A transaction ID that repeats a short pattern (12121212) or uses few characters is worth a closer look.
const oddTrx = (t: string) => /^(.{1,4})\1+$/.test(t) || new Set(t).size < 4;

export function Payments({ go }: { go: Go }) {
  const { s, act, office } = useStore();
  const stateOf = usePayState();
  const [offer, undoBar] = useUndo();
  const queue = office.queue ?? [];
  const full = canFully(s.roles, 'payments.verify');
  const count = (f: PayState | 'all') =>
    queue.filter((q) => f === 'all' || stateOf(q) === f).length;
  const [filter, setFilter] = useState<PayState | 'all'>(() =>
    count('waiting') ? 'waiting' : 'all',
  );
  const [q, setQ] = useState('');
  const [curId, setCurId] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, boolean[]>>({});
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const needle = q.trim().toLowerCase();
  const list = queue.filter(
    (x) =>
      (filter === 'all' || stateOf(x) === filter) &&
      (!needle || `${x.name} ${x.id} ${x.trx}`.toLowerCase().includes(needle)),
  );
  const cur = list.find((x) => x.id === curId) ?? list[0] ?? null;
  // 500 payments at once made the page slow to start; the pane shows 50 and more on request.
  const [shown, more] = useMore(list, 50);
  const st = cur ? stateOf(cur) : null;
  const canAct = !!cur && st === 'waiting' && full && !cur.mine;
  const pick = (id: string | null) => {
    setCurId(id);
    setRejecting(false);
    setReason('');
    setNote('');
  };

  const decide = async (x: Pay, to: PayState, why?: string) => {
    if (busy) return;
    const i = list.indexOf(x);
    // The next one in the list, so the queue can be worked through without the mouse.
    const next = list.slice(i + 1).find((y) => stateOf(y) === 'waiting') ?? null;
    setBusy(true);
    const ok = await act('decide', {
      kind: 'payment',
      id: x.id,
      to: to === 'waiting' ? 'pending' : to,
      ...(why ? { reason: why } : {}),
    });
    setBusy(false);
    if (!ok) return;
    if (to === 'waiting') return pick(x.id);
    pick(filter === 'waiting' ? (next?.id ?? null) : x.id);
    offer(
      `${x.id} ${to} · ${to === 'verified' ? 'receipt sent to' : 'reason sent to'} ${first(x.name)}`,
      () => act('decide', { kind: 'payment', id: x.id, to: 'pending' }),
    );
  };
  const reject = () =>
    cur && reason && decide(cur, 'rejected', note.trim() ? `${reason} · ${note.trim()}` : reason);

  // J/K move, V verify, R reject. Not while typing or while a dialog is open.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const t = e.target as HTMLElement;
    if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
    if (t.isContentEditable || document.querySelector('[aria-modal="true"]')) return;
    const i = cur ? list.indexOf(cur) : -1;
    const k = e.key.toLowerCase();
    if (k === 'j' || k === 'arrowdown' || k === 'k' || k === 'arrowup') {
      const n = list[Math.min(list.length - 1, Math.max(0, i + (/j|down/.test(k) ? 1 : -1)))];
      if (n) pick(n.id);
    } else if (canAct && k === 'v') void decide(cur!, 'verified');
    else if (canAct && k === 'r') setRejecting(true);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keys.current(e);
    addEventListener('keydown', h);
    return () => removeEventListener('keydown', h);
  }, []);

  const ck = (cur && checks[cur.id]) || [];
  const CHECKS = cur
    ? [
        `Amount is ${tk(cur.amount)}`,
        `Transaction ${cur.trx} is on the statement`,
        `Sender number matches ${cur.sender}`,
      ]
    : [];
  const matched = CHECKS.filter((_, i) => ck[i]).length;

  return (
    <div className="ws-fade">
      <div className="flex gap-2.5 items-center flex-wrap mb-2.5">
        <Chips
          label="Payment status"
          value={filter}
          onChange={(f) => {
            setFilter(f);
            pick(null);
          }}
          items={[
            ['waiting', 'Waiting', count('waiting')],
            ['verified', 'Verified', count('verified')],
            ['rejected', 'Rejected', count('rejected')],
            ['all', 'All', count('all')],
          ]}
        />
        <Search
          value={q}
          onChange={(v) => {
            setQ(v);
            pick(null);
          }}
          label="Search payments"
          placeholder="Name, PAY id or transaction"
        />
        <div className="ws-hint max-[640px]:hidden">
          <span>
            <span className="ws-kbd">J</span>
            <span className="ws-kbd">K</span>move
          </span>
          {full && (
            <>
              <span>
                <span className="ws-kbd">V</span>verify
              </span>
              <span>
                <span className="ws-kbd">R</span>reject
              </span>
            </>
          )}
        </div>
        <button
          className="btn xs ghost"
          disabled={!queue.length}
          onClick={() =>
            download('payments.csv', [
              ['id', 'member', 'for', 'amount', 'via', 'to', 'trx', 'sender', 'status', 'sent'],
              ...queue.map((x) => [
                x.id,
                x.name,
                x.label,
                x.amount,
                x.via,
                x.paidTo,
                x.trx,
                x.sender,
                stateOf(x),
                x.at,
              ]),
            ])
          }
        >
          Export CSV
        </button>
      </div>

      <div className="ws-split">
        <div className="ws-lpane">
          <div className="ws-lscroll">
            {shown.map((x) => {
              const [tone, word] = PAY_TAG[stateOf(x)];
              return (
                <div key={x.id} className={`ws-li${x.id === cur?.id ? ' on' : ''}`}>
                  <button onClick={() => pick(x.id)}>
                    <span className="flex-1 min-w-0">
                      <span className="flex justify-between gap-2">
                        <b>{x.name}</b>
                        <span className="mono font-semibold">{tk(x.amount)}</span>
                      </span>
                      <span className="flex justify-between gap-2 mt-0.5">
                        <small>
                          {x.id} · {x.via} · {fmtDate(x.at.slice(0, 10))}
                        </small>
                        <Tag tone={tone}>{word}</Tag>
                      </span>
                    </span>
                  </button>
                </div>
              );
            })}
            {list.length === 0 && (
              <div className="ws-empty">
                {filter === 'waiting' && !needle && <AllChecked />}
                <b>{needle ? 'No payment matches that search' : PAY_EMPTY[filter]}</b>
              </div>
            )}
            {more && <div className="flex justify-center pb-4">{more}</div>}
          </div>
        </div>
        <div className="ws-rpane">
          {cur && st ? (
            <div className="ws-app ws-pop" key={cur.id}>
              <div className="flex gap-3.5 items-start">
                <MemberFace id={cur.user} name={cur.name} size={40} />
                <div className="flex-1 min-w-0">
                  <div className="text-[18px] font-semibold">{cur.name}</div>
                  <div className="ws-help">{cur.label}</div>
                </div>
                <div className="text-right">
                  <div className="ws-amt">{tk(cur.amount)}</div>
                  <Tag tone={PAY_TAG[st][0]}>{PAY_TAG[st][1]}</Tag>
                </div>
              </div>
              <dl className="ws-kv">
                <dt>Method</dt>
                <dd>
                  {cur.via}
                  {cur.paidTo ? ` · to ${cur.paidTo}` : ''}
                </dd>
                <dt>Transaction</dt>
                <dd className="flex items-center gap-2">
                  <span className="mono font-semibold text-[15px] tracking-[0.04em]">
                    {cur.trx}
                  </span>
                  {cur.via !== 'Cash' && (
                    <button
                      className={`btn xs line${copied ? ' ws-ok' : ''}`}
                      onClick={() => {
                        void navigator.clipboard?.writeText(cur.trx);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      }}
                    >
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  )}
                </dd>
                <dt>From</dt>
                <dd className="mono">{cur.sender || '—'}</dd>
                <dt>Sent</dt>
                <dd>{when(cur.at)}</dd>
                <dt>Pays for</dt>
                <dd>{cur.label}</dd>
              </dl>
              {st === 'waiting' && cur.via !== 'Cash' && oddTrx(cur.trx) && (
                <div className="ws-warn" role="note">
                  This transaction ID repeats a pattern. Check the statement closely.
                </div>
              )}
              {canAct && (
                <div>
                  <p className="label mb-1">Match it against the {cur.via} statement</p>
                  {CHECKS.map((t, i) => (
                    <button
                      key={t}
                      className="ws-chk"
                      aria-pressed={!!ck[i]}
                      onClick={() =>
                        setChecks((c) => {
                          const n = [...(c[cur.id] ?? [])];
                          n[i] = !n[i];
                          return { ...c, [cur.id]: n };
                        })
                      }
                    >
                      <span className="ws-cbx" aria-hidden>
                        {ck[i] && '✓'}
                      </span>
                      {t}
                    </button>
                  ))}
                </div>
              )}
              <div className="ws-appfoot flex-col items-stretch!">
                {canAct && !rejecting && (
                  <div className="flex gap-2 items-center flex-wrap">
                    <button
                      className="btn sm b"
                      disabled={busy}
                      onClick={() => decide(cur, 'verified')}
                    >
                      ✓ Verify · {tk(cur.amount)}
                    </button>
                    <button
                      className="btn sm line danger"
                      disabled={busy}
                      onClick={() => setRejecting(true)}
                    >
                      Reject…
                    </button>
                    <button
                      className="btn sm ghost"
                      onClick={() => go('Messages', { thread: { id: cur.user, name: cur.name } })}
                    >
                      Message {first(cur.name)}
                    </button>
                    <small className="ml-auto">
                      {matched === 3 ? 'all matched' : `${matched} of 3 matched`}
                    </small>
                  </div>
                )}
                {canAct && rejecting && (
                  <div className="flex flex-col gap-2">
                    <div className="ws-chips m-0">
                      {REASONS.map((t) => (
                        <button
                          key={t}
                          className="ws-chip"
                          aria-pressed={reason === t}
                          onClick={() => setReason(t)}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      <input
                        className="input flex-[1_1_200px]"
                        placeholder={`What ${first(cur.name)} should do next`}
                        aria-label="Note to the member"
                        maxLength={150}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && reject()}
                      />
                      <button
                        className="btn sm line danger"
                        disabled={!reason || busy}
                        onClick={reject}
                      >
                        Reject
                      </button>
                      <button className="btn sm ghost" onClick={() => setRejecting(false)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
                {st === 'waiting' && cur.mine && <small>Yours · another officer checks it</small>}
                {st === 'waiting' && !full && !cur.mine && (
                  <small>Only the treasurer verifies payments. You can view them.</small>
                )}
                {st !== 'waiting' && (
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <small className="flex-1">
                      {st === 'verified'
                        ? `Verified${cur.decidedBy ? ` by ${cur.decidedBy}` : ''} · receipt is in their My dues`
                        : `Rejected${cur.decidedBy ? ` by ${cur.decidedBy}` : ''} · ${cur.note ?? 'reason sent'}`}
                    </small>
                    {full && !cur.mine && cur.via !== 'Cash' && (
                      <button
                        className="btn xs ghost"
                        disabled={busy}
                        onClick={() => decide(cur, 'waiting')}
                      >
                        Move back to waiting
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="ws-allclear m-auto">
              <b>Nothing selected</b>
            </div>
          )}
        </div>
      </div>
      {undoBar}
    </div>
  );
}

const AllChecked = () => (
  <svg
    width="48"
    height="48"
    viewBox="0 0 64 64"
    fill="none"
    stroke="var(--ws-good)"
    strokeWidth="3"
    aria-hidden="true"
  >
    <circle cx="32" cy="32" r="25" />
    <path d="M21 33l7 7 15-16" />
  </svg>
);

/* ───────────────────────────── Expenses ───────────────────────────── */

export type XF = 'decide' | 'others' | 'approved' | 'rejected' | 'mine';
const XF_EMPTY: Record<XF, string> = {
  decide: 'Nothing waits on you',
  others: 'Nothing is waiting on another officer',
  approved: 'No expenses approved yet',
  rejected: 'No expenses were rejected',
  mine: 'You have not requested an expense',
};

/** Whether this officer may decide the expense now: never their own, never twice on a large one. */
export function useExpenseRules() {
  const { s, me } = useStore();
  const approve = can(s.roles, 'expense.approve');
  const open = (x: Expense) => x.status === 'pending' || x.status === 'sent to President';
  const passedByMe = (x: Expense) => x.status === 'sent to President' && x.decidedBy === me.name;
  const canAct = (x: Expense) =>
    !!approve &&
    open(x) &&
    x.by !== me.id &&
    !passedByMe(x) &&
    (x.status === 'pending' || approve === true);
  return { open, passedByMe, canAct };
}

export function Expenses({ initial }: { initial?: XF }) {
  const { me, act, office } = useStore();
  const sure = useConfirm();
  const { open, passedByMe, canAct } = useExpenseRules();
  const all = office.expenses ?? [];
  const F: Record<XF, (x: Expense) => boolean> = {
    decide: canAct,
    others: (x) => open(x) && !canAct(x),
    approved: (x) => x.status === 'approved',
    rejected: (x) => x.status === 'rejected',
    mine: (x) => x.by === me.id,
  };
  const [xf, setXf] = useState<XF>(initial ?? 'decide');
  useEffect(() => {
    if (initial) setXf(initial);
  }, [initial]);
  const rows = all.filter(F[xf]);
  const [shown, more] = useMore(rows, 20);
  const decide = async (x: Expense, to: string, q: string) =>
    (await sure(q)) && act('decide', { kind: 'expense', id: x.id, to });

  return (
    <div className="ws-fade">
      <div className="ws-panel ws-rules">
        <span className="label">How expenses get decided</span>
        <span>
          <b>≤ {tk(APPROVAL_THRESHOLD)}</b> · one officer approves
        </span>
        <span>
          <b>&gt; {tk(APPROVAL_THRESHOLD)}</b> · one approves, the President confirms
        </span>
        <span>
          <b>Your own</b> · always someone else
        </span>
      </div>
      <Chips
        label="Expense status"
        value={xf}
        onChange={setXf}
        items={[
          ['decide', 'For you', all.filter(F.decide).length],
          ['others', 'Waiting on others', all.filter(F.others).length],
          ['approved', 'Approved', all.filter(F.approved).length],
          ['rejected', 'Rejected', all.filter(F.rejected).length],
          ['mine', 'Mine', all.filter(F.mine).length],
        ]}
      />
      <section className="ws-card-strong mt-2.5">
        {shown.map((x) => {
          const big = x.amount > APPROVAL_THRESHOLD;
          const first2 = x.status === 'sent to President' || (big && x.status === 'approved');
          const label =
            x.status === 'approved'
              ? 'approved'
              : x.status === 'rejected'
                ? 'rejected'
                : x.status === 'sent to President'
                  ? `1st by ${first(x.decidedBy ?? 'an officer')}`
                  : big
                    ? 'needs 2 officers'
                    : 'needs 1 officer';
          return (
            <div key={x.id} className="ws-xrow">
              <div className="min-w-0">
                <div className="font-semibold">{x.what}</div>
                <div className="ws-help">
                  {x.id} · {x.by === me.id ? 'you' : x.name}
                  {x.event ? ` · ${x.event}` : ''}
                  {x.at ? ` · filed ${fmtDate(x.at.slice(0, 10))}` : ''}
                </div>
              </div>
              <div className="mono text-[16px] font-semibold text-right">{tk(x.amount)}</div>
              <div className="ws-steps hx" aria-label={`Status: ${label}`}>
                <i className="on" />
                <b />
                <i className={first2 || (!big && x.status === 'approved') ? 'on' : ''} />
                {big && (
                  <>
                    <b />
                    <i className={x.status === 'approved' ? 'on' : ''} />
                  </>
                )}
                <span>{label}</span>
              </div>
              <div className="ws-acts">
                {canAct(x) ? (
                  <>
                    <button
                      className="btn xs"
                      onClick={() =>
                        big && x.status === 'pending'
                          ? decide(
                              x,
                              'sent to President',
                              `Approve ${x.id} (${tk(x.amount)})? It is above ${tk(APPROVAL_THRESHOLD)}, so the President confirms it next.`,
                            )
                          : decide(
                              x,
                              'approved',
                              `Approve ${x.id}: ${tk(x.amount)} for “${x.what}”?`,
                            )
                      }
                    >
                      {!big ? 'Approve' : x.status === 'pending' ? 'Approve · 1 of 2' : 'Confirm'}
                    </button>
                    <button
                      className="btn xs line"
                      onClick={() =>
                        decide(x, 'rejected', `Reject ${x.id}? This cannot be undone.`)
                      }
                    >
                      Reject
                    </button>
                  </>
                ) : open(x) ? (
                  <Tag tone="info">
                    {x.by === me.id
                      ? 'Yours · another officer decides'
                      : passedByMe(x)
                        ? 'Waiting for the President'
                        : 'Waiting'}
                  </Tag>
                ) : (
                  <Tag tone={x.status === 'approved' ? 'good' : 'urgent'}>
                    {x.status === 'approved' ? 'Approved' : 'Rejected'}
                  </Tag>
                )}
              </div>
            </div>
          );
        })}
        {rows.length === 0 && (
          <div className="ws-empty">
            <b>{XF_EMPTY[xf]}</b>
          </div>
        )}
      </section>
      {more}
    </div>
  );
}

/** Run → Treasury → Request an expense: a side drawer. Any committee member files; another officer decides. */
export function RequestExpense({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const { act, office } = useStore();
  const [what, setWhat] = useState('');
  const [amt, setAmt] = useState('');
  const [ev, setEv] = useState('');
  const [busy, setBusy] = useState(false);
  const n = Number(amt);
  const bud = office.fund?.budgets.find((b) => b.name === ev);
  const left = bud ? bud.plan - bud.spent : 0;
  const big = n > APPROVAL_THRESHOLD;
  const bad = what.trim().length < 3 || !(n > 0) || !Number.isInteger(n);
  const send = async () => {
    if (bad || busy) return;
    setBusy(true);
    const ok = await act('expense', { what: what.trim(), amount: n, event: ev });
    setBusy(false);
    if (ok) onSent();
  };
  return (
    <Drawer
      label="Request an expense"
      onClose={onClose}
      head={<h2 className="m-0 text-[20px] flex-1">Request an expense</h2>}
      foot={
        <>
          <span className="ws-help flex-1">You can’t decide your own request</span>
          <button className="btn sm ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn sm b" disabled={bad || busy} onClick={send}>
            Send request
          </button>
        </>
      }
    >
      <label className="ws-flabel">
        <span>
          What is it for <span className="text-(--ws-bad)">*</span>
        </span>
        <input
          className="input"
          autoFocus
          maxLength={140}
          placeholder="Printed problem sets, 60 copies"
          value={what}
          onChange={(e) => setWhat(e.target.value)}
        />
      </label>
      <div className="ws-g2">
        <label className="ws-flabel">
          <span>
            Amount (৳) <span className="text-(--ws-bad)">*</span>
          </span>
          <input
            className="input mono"
            inputMode="numeric"
            value={amt}
            onChange={(e) => setAmt(e.target.value.replace(/\D/g, '').slice(0, 7))}
          />
        </label>
        <label className="ws-flabel">
          <span>Event</span>
          <select className="input" value={ev} onChange={(e) => setEv(e.target.value)}>
            <option value="">No event</option>
            {(office.fund?.budgets ?? []).map((b) => (
              <option key={b.id}>{b.name}</option>
            ))}
          </select>
        </label>
      </div>
      {bud && (
        <p className="ws-help m-0" style={n > left ? { color: 'var(--ws-bad)' } : undefined}>
          {n > left
            ? `Over budget · ${tk(Math.max(0, left))} left for ${bud.name}`
            : `${tk(left)} left in this budget`}
        </p>
      )}
      <div className="ws-panel p-[12px_14px] flex gap-2.5 items-center text-[14px]">
        <Tag tone={big ? 'action' : 'good'}>{big ? 'Two officers' : 'One officer'}</Tag>
        <span>
          {big
            ? `Above ${tk(APPROVAL_THRESHOLD)}: one approves, the President confirms`
            : `Up to ${tk(APPROVAL_THRESHOLD)}: one officer decides`}
        </span>
      </div>
    </Drawer>
  );
}

/* ───────────────────────────── Member dues ───────────────────────────── */

type Standing = 'overdue' | 'due' | 'waiting' | 'paid';
const standingOf = (m: Due): Standing =>
  m.overdue ? 'overdue' : m.unpaid ? 'due' : m.waiting ? 'waiting' : 'paid';
const ORDER: Standing[] = ['overdue', 'due', 'waiting', 'paid'];
type DF = Standing | 'all';
const DF_EMPTY: Record<DF, string> = {
  overdue: 'Nobody is overdue',
  due: 'Nobody has a bill coming due',
  waiting: 'No payments are being checked',
  paid: 'Nobody is fully paid up yet',
  all: 'No members are billed yet',
};
const REMIND =
  'Hi! Your FECPC dues are still open. You can pay from My dues in the app. Thank you!';

export function MemberDues() {
  const { s, me, act, office, toast } = useStore();
  const sure = useConfirm();
  const ask = usePrompt();
  const full = canFully(s.roles, 'payments.verify');
  const loaded = useDues();
  const all = loaded ?? [];
  // Someone else records or chases your own dues.
  const mayChase = (m: Due) => full && m.unpaid > 0 && m.id !== me.id;
  const fee = office.dues?.term.fee ?? 0;
  const today = new Date().toISOString().slice(0, 10);
  const [df, setDf] = useState<DF>(() => (office.dues?.overdue ? 'overdue' : 'all'));
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [reminded, setReminded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const needle = q.trim().toLowerCase();
  const rows = all
    .filter((m) => df === 'all' || standingOf(m) === df)
    .filter(
      (m) => !needle || `${m.name} ${m.no ?? ''} ${m.batch ?? ''}`.toLowerCase().includes(needle),
    )
    .sort(
      (a, b) =>
        ORDER.indexOf(standingOf(a)) - ORDER.indexOf(standingOf(b)) ||
        b.overdue - a.overdue ||
        b.owed - a.owed ||
        a.name.localeCompare(b.name),
    );
  const [shown, more] = useMore(rows, 30);
  const owing = rows.filter(mayChase);
  const picked = owing.filter((m) => sel.has(m.id));
  const allOn = owing.length > 0 && picked.length === owing.length;
  const toggle = (id: string) =>
    setSel((p) => {
      const n = new Set(p);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  const remind = async (who: Due[], body: string) => {
    setBusy(true);
    const ok = await act('remindDues', {
      items: who.map((m) => ({
        member: m.id,
        body: `${body.trim()}\n\nYou owe ${tk(m.owed)}.`,
      })),
    });
    setBusy(false);
    if (!ok) return;
    setReminded((r) => new Set([...r, ...who.map((m) => m.id)]));
    setSel(new Set());
    toast(
      who.length === 1
        ? `Reminder sent to ${first(who[0]!.name)}`
        : `${who.length} reminders sent · in their messages`,
    );
  };
  const remindMany = async () => {
    const body = await ask({
      title: `Remind ${picked.length} member${picked.length === 1 ? '' : 's'}`,
      label: 'Message · each gets it with their own amount, in their messages',
      initial: REMIND,
      minLength: 3,
      confirmLabel: 'Send reminders',
    });
    if (body) await remind(picked, body);
  };
  const cash = async (m: Due) => {
    const bill = m.bills.find((b) => b.status === 'unpaid');
    if (!bill) return;
    if (
      await sure(
        `Record a cash payment from ${m.name} for ${billLabel(bill.id)}? It counts as verified at once.`,
      )
    )
      act('cashPayment', { member: m.id });
  };

  const DUES: [Standing, string, string][] = [
    ['overdue', 'Overdue', 'var(--ws-bad)'],
    ['due', 'Due', 'var(--tone-action, var(--acc))'],
    ['waiting', 'Being checked', 'var(--tone-info, var(--dim))'],
    ['paid', 'Paid up', 'var(--ws-good)'],
  ];
  const TAG: Record<Standing, [string, (m: Due) => string]> = {
    overdue: [
      'urgent',
      (m) => {
        const d = m.since
          ? Math.max(1, Math.round((Date.parse(today) - Date.parse(m.since)) / 864e5))
          : 0;
        return d >= 60 ? `Overdue · ${Math.round(d / 30)} mo` : `Overdue · ${d}d`;
      },
    ],
    due: ['action', () => 'Due'],
    waiting: ['info', () => 'Paid · checking'],
    paid: ['good', () => 'Paid up'],
  };

  return (
    <div className="ws-fade">
      <div className="flex gap-2.5 items-center flex-wrap mb-3">
        <Chips
          label="Dues standing"
          value={df}
          onChange={(k) => {
            setDf(k);
            setSel(new Set());
          }}
          items={[
            ...DUES.map(
              ([k, name, col]) =>
                [k, name, all.filter((m) => standingOf(m) === k).length, col] as const,
            ),
            ['all', 'Everyone', all.length, 'var(--ink)'] as const,
          ]}
        />
        <Search
          value={q}
          onChange={setQ}
          label="Search members"
          placeholder="Name, number or batch"
        />
        {fee > 0 && (
          <span className="ws-help">
            {tk(fee)} every {PERIOD_MONTHS} months
          </span>
        )}
        <button
          className="btn xs ghost"
          disabled={!rows.length}
          onClick={() =>
            download(`member-dues-${today}.csv`, [
              ['member', 'no', 'batch', 'standing', 'unpaid', 'overdue', 'owed', 'overdue since'],
              ...rows.map((m) => [
                m.name,
                m.no,
                m.batch,
                standingOf(m),
                m.unpaid,
                m.overdue,
                m.owed,
                m.since,
              ]),
            ])
          }
        >
          Export CSV
        </button>
      </div>
      <section className="ws-card-strong">
        <div className="ws-drow ws-dhead">
          {full ? (
            <Cbx
              on={allOn}
              label="Select everyone shown who owes"
              onClick={() => setSel(allOn ? new Set() : new Set(owing.map((m) => m.id)))}
            />
          ) : (
            <span />
          )}
          <span>Member</span>
          <span className="hx">Bills</span>
          <span className="text-right">Owes</span>
          <span>Standing</span>
          <span className="hx" />
        </div>
        {shown.map((m) => {
          const st = standingOf(m);
          const unpaid = m.bills.filter((b) => b.status === 'unpaid');
          return (
            <div key={m.id} className={`ws-drow${sel.has(m.id) ? ' sel' : ''}`}>
              {mayChase(m) ? (
                <Cbx on={sel.has(m.id)} label={`Select ${m.name}`} onClick={() => toggle(m.id)} />
              ) : (
                <span />
              )}
              <div className="min-w-0">
                <div className="font-semibold text-[14px]">{m.name}</div>
                <div className="ws-help">
                  {[m.no && `No. ${m.no}`, m.batch && `Batch ${m.batch}`]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </div>
              </div>
              <div className="hx flex gap-1 flex-wrap">
                {unpaid.slice(0, 3).map((b) => (
                  <span
                    key={b.id}
                    className={`ws-bill${b.due < today ? ' late' : ''}`}
                    title={`due ${fmtDate(b.due)}`}
                  >
                    {billLabel(b.id)}
                  </span>
                ))}
                {unpaid.length > 3 && <span className="ws-bill">+{unpaid.length - 3}</span>}
              </div>
              <span className="mono text-right font-semibold">{m.owed ? tk(m.owed) : '—'}</span>
              <Tag tone={TAG[st][0]}>{TAG[st][1](m)}</Tag>
              <div className="ws-acts hx">
                {mayChase(m) && (
                  <>
                    <button
                      className={`btn xs line${reminded.has(m.id) ? ' ws-ok' : ''}`}
                      disabled={busy || reminded.has(m.id)}
                      onClick={() => remind([m], REMIND)}
                    >
                      {reminded.has(m.id) ? 'Reminded' : 'Remind'}
                    </button>
                    <button className="btn xs ghost" onClick={() => cash(m)}>
                      Paid in cash
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
        {rows.length === 0 && (
          <div className="ws-empty">
            <b>{!loaded ? 'Loading…' : needle ? 'Nobody matches that search' : DF_EMPTY[df]}</b>
          </div>
        )}
      </section>
      {more}
      {picked.length > 0 && (
        <div className="ws-bulk" role="region" aria-label="Bulk actions">
          <span>
            {picked.length} selected · {tk(picked.reduce((a, m) => a + m.owed, 0))} owed
          </span>
          <button className="go" disabled={busy} onClick={remindMany}>
            Remind {picked.length}
          </button>
          <button
            onClick={() =>
              download(`reminders-${today}.csv`, [
                ['member', 'no', 'batch', 'owed'],
                ...picked.map((m) => [m.name, m.no, m.batch, m.owed]),
              ])
            }
          >
            Export
          </button>
          <button onClick={() => setSel(new Set())}>Clear</button>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────────── Messages: about the member ───────────────────────────── */

/** Beside a member's thread: what they owe, their batch, and their payments, verifiable from here. */
export function AboutMember({ id, name }: { id: string; name: string }) {
  const { s, act, office } = useStore();
  const stateOf = usePayState();
  const full = canFully(s.roles, 'payments.verify');
  const due = useDues()?.find((m) => m.id === id);
  const pays = (office.queue ?? []).filter((q) => q.user === id);
  const owes = !due
    ? '—'
    : due.overdue
      ? `${tk(due.owed)} · overdue`
      : due.owed
        ? tk(due.owed)
        : due.waiting
          ? 'paid, being checked'
          : 'nothing';
  return (
    <>
      <p className="label m-0">About {first(name)}</p>
      <dl className="ws-kv ws-kv-sm">
        <dt>Owes</dt>
        <dd>{owes}</dd>
        <dt>Batch</dt>
        <dd>{due?.batch ?? '—'}</dd>
      </dl>
      {pays.map((p) => {
        const st = stateOf(p);
        return (
          <div key={p.id} className="ws-panel p-[10px_12px] flex flex-col gap-1.5">
            <div className="flex justify-between gap-2">
              <span className="mono text-[12px]">
                {p.id} · {tk(p.amount)}
              </span>
              <Tag tone={PAY_TAG[st][0]}>{PAY_TAG[st][1]}</Tag>
            </div>
            <div className="ws-help">
              {p.trx} · {p.via}
            </div>
            {full && st === 'waiting' && !p.mine && (
              <button
                className="btn xs b self-start"
                onClick={() => act('decide', { kind: 'payment', id: p.id, to: 'verified' })}
              >
                Verify {p.id}
              </button>
            )}
          </div>
        );
      })}
      {pays.length === 0 && <p className="ws-help m-0">No payments yet</p>}
    </>
  );
}

/* ───────────────────────────── Club fund ───────────────────────────── */

export function ClubFund() {
  const { s, act, office } = useStore();
  const sure = useConfirm();
  const ask = usePrompt();
  const edit = canFully(s.roles, 'payments.verify');
  const { accounts = [], budgets = [], ledger = [] } = office.fund ?? {};
  const [ld, setLd] = useState<'all' | 'in' | 'out'>('all');
  const lines = ledger.filter((l) => ld === 'all' || (ld === 'in' ? l.amt > 0 : l.amt < 0));
  const [ledgerShown, ledgerMore] = useMore(lines, 30);
  return (
    <div className="ws-fade ws-fund">
      <section className="ws-panel p-[16px_18px] ws-s4">
        <h2 className="label m-0 mb-2">Accounts</h2>
        {accounts.map(([n, v]) => (
          <div key={n} className="ws-ldg two">
            <span>{n}</span>
            <span className="mono font-semibold">{tk(v)}</span>
          </div>
        ))}
        <p className="ws-help mt-2 mb-0">Opening figures are samples</p>
      </section>
      <section className="ws-panel p-[16px_18px] ws-s8">
        <h2 className="label m-0 mb-3">Event budgets</h2>
        {budgets.length === 0 && <p className="ws-help">No budgets yet</p>}
        {budgets.map((g) => {
          const pct = Math.round((g.spent / g.plan) * 100);
          const col = pct >= 80 ? 'var(--ws-bad)' : 'var(--ws-good)';
          return (
            <div key={g.id} className="ws-budget">
              <div className="flex justify-between gap-3 flex-wrap text-[14px]">
                <b className="font-semibold">{g.name}</b>
                <span className="mono">
                  {tk(g.spent)} / {tk(g.plan)} · <span style={{ color: col }}>{pct}% used</span>
                </span>
              </div>
              <div className="ws-bar">
                <i style={{ width: `${Math.min(100, pct)}%`, background: col }} />
              </div>
              <div className="flex justify-between items-center gap-2 flex-wrap">
                <span className="ws-help">{tk(Math.max(0, g.plan - g.spent))} left</span>
                {edit && (
                  <span className="inline-flex gap-1.5">
                    <button
                      className="btn xs ghost"
                      onClick={async () => {
                        const plan = Number(
                          await ask({
                            title: `Plan for ${g.name}`,
                            label: 'Amount in taka',
                            initial: String(g.plan),
                            numeric: true,
                            confirmLabel: 'Save plan',
                          }),
                        );
                        if (plan > 0) act('saveBudget', { id: g.id, name: g.name, plan });
                      }}
                    >
                      Edit plan
                    </button>
                    <button
                      className="btn xs line danger"
                      onClick={async () =>
                        (await sure(`Delete the ${g.name} budget?`)) &&
                        act('deleteBudget', { id: g.id })
                      }
                    >
                      Delete
                    </button>
                  </span>
                )}
              </div>
            </div>
          );
        })}
        {edit && (
          <SaveForm
            className="flex gap-2 flex-wrap mt-3"
            label="Budget not added"
            saveLabel="Add budget"
            onSubmit={async (e) => {
              const f = e.currentTarget,
                d = new FormData(f);
              const ok = await act('saveBudget', {
                name: String(d.get('name')).trim(),
                plan: Number(d.get('plan')),
              });
              if (ok) f.reset();
              return ok;
            }}
          >
            <input
              name="name"
              className="input flex-[1_1_160px]"
              placeholder="Event name"
              aria-label="Budget name"
              required
              minLength={3}
              maxLength={80}
            />
            <input
              name="plan"
              type="number"
              inputMode="numeric"
              min={1}
              max={10000000}
              step={1}
              className="input w-32!"
              placeholder="Plan ৳"
              aria-label="Plan in taka"
              required
            />
            <button type="submit" className="btn sm line">
              Add budget
            </button>
          </SaveForm>
        )}
      </section>
      <section className="ws-panel p-[16px_18px] ws-s12">
        <div className="flex justify-between items-center gap-3 mb-1.5">
          <h2 className="label m-0">Ledger · {lines.length}</h2>
          <div className="ws-seg" role="group" aria-label="Show">
            {(
              [
                ['all', 'All'],
                ['in', 'In'],
                ['out', 'Out'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} aria-pressed={ld === k} onClick={() => setLd(k)}>
                {l}
              </button>
            ))}
          </div>
        </div>
        {ledgerShown.map((l, i) => (
          <div key={l.date + l.what + i} className="ws-ldg">
            <span className="mono text-(--dim)">{fmtDate(l.date)}</span>
            <span>{l.what}</span>
            <span
              className="mono font-semibold"
              style={{ color: l.amt < 0 ? 'var(--ws-bad)' : 'var(--ws-good)' }}
            >
              {l.amt < 0 ? '−' : '+'}
              {tk(l.amt)}
            </span>
          </div>
        ))}
        {lines.length === 0 && (
          <p className="ws-help">
            {ledger.length ? `No money ${ld === 'in' ? 'in' : 'out'} yet` : 'Nothing recorded yet'}
          </p>
        )}
        {ledgerMore}
      </section>
      {canFully(s.roles, 'finance.wallets') && (
        <div className="ws-s12">
          <PaymentMethods />
        </div>
      )}
    </div>
  );
}

/** The wallets members pay into. A switched-off one is hidden from members. */
function PaymentMethods() {
  const { s, act } = useStore();
  const saved = walletsOf(s.kv);
  const [list, setList] = useState(saved);
  const savedKey = JSON.stringify(saved);
  useEffect(() => setList(JSON.parse(savedKey) as typeof saved), [savedKey]);
  const set = (i: number, patch: Partial<PayMethod>) =>
    setList((l) => l.map((w, j) => (j === i ? { ...w, ...patch } : w)));
  return (
    <SaveForm
      className="ws-panel p-[16px_18px]"
      label="Unsaved payment methods"
      saveLabel="Save methods"
      baselineKey={savedKey}
      extraDirty={JSON.stringify(list) !== savedKey}
      onDiscard={() => setList(saved)}
      onSubmit={async () => {
        const clean = cleanWallets(list);
        if (typeof clean === 'string') return clean;
        return act('setWallets', { wallets: clean });
      }}
    >
      <div className="flex justify-between gap-3 flex-wrap mb-2">
        <h2 className="label m-0">Payment methods</h2>
        <span className="ws-help">Members see the active ones when they pay</span>
      </div>
      {list.map((w, i) => (
        <div
          className="ws-ldg flex! flex-wrap gap-2 items-center"
          key={w.id + i}
          style={{ opacity: w.active ? 1 : 0.6 }}
        >
          <select
            className="input w-auto"
            aria-label={`Method ${i + 1} wallet`}
            value={w.provider}
            onChange={(e) => set(i, { provider: e.target.value as WalletProvider })}
          >
            {WALLET_PROVIDERS.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <input
            className="input mono flex-[1_1_150px]"
            aria-label={`Method ${i + 1} number`}
            inputMode="numeric"
            required
            pattern="01[3-9][0-9]{8}"
            title="11 digits, starting 01"
            placeholder="01XXXXXXXXX"
            value={w.number}
            onChange={(e) => set(i, { number: e.target.value.replace(/\D/g, '').slice(0, 11) })}
          />
          <input
            className="input flex-[2_1_200px]"
            aria-label={`Method ${i + 1} account holder`}
            required
            minLength={2}
            maxLength={60}
            placeholder="Personal · Club Treasurer"
            value={w.account}
            onChange={(e) => set(i, { account: e.target.value })}
          />
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[14px]">
            <input
              type="checkbox"
              checked={w.active}
              onChange={(e) => set(i, { active: e.target.checked })}
            />
            Active
          </label>
          <button
            type="button"
            className="btn xs ghost"
            disabled={list.length === 1}
            onClick={() => setList((l) => l.filter((_, j) => j !== i))}
          >
            Remove
          </button>
        </div>
      ))}
      <div className="flex gap-2 pt-3">
        <button
          type="button"
          className="btn sm line"
          disabled={list.length >= 10}
          onClick={() =>
            setList((l) => [
              ...l,
              { id: `new-${Date.now()}`, provider: 'bKash', number: '', account: '', active: true },
            ])
          }
        >
          + Add method
        </button>
        <button type="submit" className="btn sm">
          Save methods
        </button>
      </div>
    </SaveForm>
  );
}
