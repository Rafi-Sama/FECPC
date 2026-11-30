'use client';
import { useMore } from '@/components/site/More';
import { MessagesTab } from './Chat';
// The officer side of Finance: verifying payments, filing and deciding expenses, the club fund.
// Each tab appears only for roles whose capability allows it; the API enforces every decision again.
import { useEffect, useState } from 'react';
import { usePrompt, useConfirm } from '@/components/app/shared/PromptDialog';
import { SaveForm } from '@/components/app/SaveBar';
import QR from '@/components/app/QR';
import { useStore } from '@/components/app/Store';
import { APPROVAL_THRESHOLD } from '@fecpc/content/member-area';
import { fmtDate } from '@fecpc/content/site';
import {
  can,
  canFully,
  isCommittee,
  PERIOD_MONTHS,
  type Expense,
  type Who,
} from '@fecpc/contracts';

const tk = (n: number) => '৳' + Math.round(Math.abs(n)).toLocaleString('en-US');
const css = (o: Record<string, string | number>) => o as React.CSSProperties;
/** A Finance section: a bordered panel with a small uppercase header row. */
export const financePanel =
  '[background:var(--panel)] [border:1px_solid_var(--line)] p-6 min-w-0 t-b:[border:2px_solid_var(--ink)] t-b:[background:var(--panel)] [&>header]:flex [&>header]:justify-between [&>header]:gap-3 [&>header]:items-center [&>header]:pb-3 [&>header]:[border-bottom:1px_solid_var(--line)] [&>header]:mb-2 [&>header]:[font:11px_var(--f-label)] [&>header]:tracking-[0.06em] [&>header]:uppercase [&>header]:text-hi [&>header_small]:[color:var(--dim)] max-[640px]:p-4 max-[640px]:[&>header]:flex-col max-[640px]:[&>header]:items-start max-[640px]:[&>header]:gap-1';

/** The officer tabs this role may open, in display order. */
export function officerTabs(role: Who): string[] {
  const verify = can(role, 'payments.verify'),
    approve = can(role, 'expense.approve');
  return [
    ...(verify ? ['Payments', 'Messages'] : []),
    ...(verify || approve ? ['Member dues'] : []),
    ...(isCommittee(role) ? ['My requests'] : []),
    ...(approve ? ['Expenses'] : []),
    ...(verify || approve ? ['Club fund'] : []),
  ];
}

// For reconciling against wallet statements. A leading = + - @ would run as a formula in a spreadsheet.
function download(name: string, rows: unknown[][]) {
  const cell = (v: unknown) => {
    const t = String(v ?? '');
    return `"${(/^[=+\-@\t\r]/.test(t) ? "'" + t : t).replaceAll('"', '""')}"`;
  };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([rows.map((r) => r.map(cell).join(',')).join('\n') + '\n'], { type: 'text/csv' }),
  );
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function OfficerPanel({ tab }: { tab: string }) {
  if (tab === 'Payments') return <Payments />;
  if (tab === 'Messages') return <MessagesTab />;
  if (tab === 'Member dues') return <MemberDues />;
  if (tab === 'My requests') return <MyRequests />;
  if (tab === 'Expenses') return <Expenses />;
  if (tab === 'Club fund') return <ClubFund />;
  return null;
}

type DuesRow = NonNullable<ReturnType<typeof useStore>['office']['dues']>['members'][number];
type Standing = 'overdue' | 'due' | 'waiting' | 'paid';
const STANDING_ORDER: Standing[] = ['overdue', 'due', 'waiting', 'paid'];
const standingOf = (m: DuesRow): Standing =>
  m.overdue ? 'overdue' : m.unpaid ? 'due' : m.waiting ? 'waiting' : 'paid';
const DUE_FILTERS = [
  ['owing', 'Owing', (m: DuesRow) => m.unpaid > 0],
  ['overdue', 'Overdue', (m: DuesRow) => m.overdue > 0],
  ['waiting', 'Waiting', (m: DuesRow) => m.waiting > 0],
  ['paid', 'Paid up', (m: DuesRow) => standingOf(m) === 'paid'],
  ['all', 'Everyone', () => true],
] as const;
const EMPTY: Record<(typeof DUE_FILTERS)[number][0], string> = {
  owing: 'Nobody owes anything right now.',
  overdue: 'Nobody is overdue.',
  waiting: 'No payments are waiting for a check.',
  paid: 'Nobody is fully paid up yet.',
  all: 'No members are billed yet.',
};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** `TERM-2026-11` → "Nov ’26"; post dues say so. */
const billLabel = (id: string) => {
  const [kind, y, m] = id.split('-');
  return `${kind === 'POST' ? 'Post · ' : ''}${MON[Number(m) - 1]} ’${y!.slice(2)}`;
};
const longDate = (d: string) => fmtDate(d, { day: 'numeric', month: 'short', year: 'numeric' });

/** Who has paid, who has not, and for how long: every member's dues standing, worst first. */
function MemberDues() {
  const { office } = useStore();
  const all = office.dues?.members ?? [];
  const today = new Date().toISOString().slice(0, 10);
  const [filter, setFilter] = useState<(typeof DUE_FILTERS)[number][0]>('owing');
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const test = DUE_FILTERS.find((f) => f[0] === filter)![2];
  const rows = all
    .filter(test)
    .filter(
      (m) => !needle || `${m.name} ${m.no ?? ''} ${m.batch ?? ''}`.toLowerCase().includes(needle),
    )
    .sort(
      (a, b) =>
        STANDING_ORDER.indexOf(standingOf(a)) - STANDING_ORDER.indexOf(standingOf(b)) ||
        b.overdue - a.overdue ||
        b.owed - a.owed ||
        a.name.localeCompare(b.name),
    );
  const [shown, more] = useMore(rows, 30);
  const overdue = all.filter((m) => m.overdue > 0);
  const paid = all.filter((m) => standingOf(m) === 'paid').length;
  const owed = all.reduce((a, m) => a + m.owed, 0);
  const lateMonths = overdue.reduce((a, m) => a + m.overdue * PERIOD_MONTHS, 0);

  return (
    <div className="[display:grid] gap-6">
      <div className="finance-stats">
        <div>
          <small>Owed to the club</small>
          <b>{tk(owed)}</b>
          <small>{all.filter((m) => m.unpaid).length} members with an open bill</small>
        </div>
        <div>
          <small>Overdue</small>
          <b className={overdue.length ? 'text-bad' : '[color:var(--tone-good)]'}>
            {overdue.length}
          </b>
          <small>
            {overdue.length ? `${lateMonths} months late in total` : 'everyone is on time'}
          </small>
        </div>
        <div>
          <small>Waiting for a check</small>
          <b>{all.filter((m) => m.waiting).length}</b>
          <small>in the Payments tab</small>
        </div>
        <div>
          <small>Paid up</small>
          <b className="[color:var(--tone-good)]">
            {paid}
            <span className="text-[18px] text-dim"> / {all.length}</span>
          </b>
          <div
            className="dues-meter"
            role="img"
            aria-label={`${paid} of ${all.length} members paid up`}
          >
            <i style={{ width: `${all.length ? (paid / all.length) * 100 : 0}%` }} />
          </div>
        </div>
      </div>

      <section className={financePanel}>
        <header>
          <span>Member dues</span>
          <small>
            {rows.length} of {all.length} members · bills every {PERIOD_MONTHS} months
          </small>
        </header>
        <div className="finance-tools items-center">
          <input
            type="search"
            aria-label="Search members"
            placeholder="Name, number or batch"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button
            type="button"
            onClick={() =>
              download(`member-dues-${today}.csv`, [
                [
                  'member',
                  'no',
                  'batch',
                  'standing',
                  'paid',
                  'waiting',
                  'unpaid',
                  'overdue',
                  'owed',
                  'overdue since',
                ],
                ...rows.map((m) => [
                  m.name,
                  m.no,
                  m.batch,
                  standingOf(m),
                  m.paid,
                  m.waiting,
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
        <div className="finance-tabs mb-2! mt-2" role="tablist" aria-label="Show">
          {DUE_FILTERS.map(([k, label, f]) => (
            <button
              key={k}
              role="tab"
              aria-selected={k === filter}
              className={k === filter ? 'active' : ''}
              onClick={() => setFilter(k)}
            >
              {label} · {all.filter(f).length}
            </button>
          ))}
        </div>

        {rows.length === 0 ? (
          <p className="py-10 text-center text-mut">
            {needle ? `No member matches “${q.trim()}”.` : EMPTY[filter]}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="finance-table dues-table w-full border-collapse min-w-[540px]">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Standing</th>
                  <th>Bills, oldest first</th>
                  <th className="right">Owes</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((m) => {
                  const st = standingOf(m);
                  const next = m.bills.find((x) => x.status === 'unpaid');
                  return (
                    <tr key={m.id}>
                      <td>
                        <strong className="block">{m.name}</strong>
                        <span className="text-[14px] text-dim">
                          {[m.no && `No. ${m.no}`, m.batch && `Batch ${m.batch}`]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </span>
                      </td>
                      <td>
                        {st === 'overdue' ? (
                          <>
                            <span className="finance-tag rejected">
                              <i />
                              {m.overdue * PERIOD_MONTHS} months overdue
                            </span>
                            <span className="block mt-1.5 text-[14px] text-dim">
                              since {longDate(m.since!)}
                            </span>
                          </>
                        ) : st === 'due' ? (
                          <>
                            <span className="finance-tag due">
                              <i />
                              Due
                            </span>
                            <span className="block mt-1.5 text-[14px] text-dim">
                              by {longDate(next!.due)}
                            </span>
                          </>
                        ) : st === 'waiting' ? (
                          <span className="finance-tag pending">
                            <i />
                            Waiting for a check
                          </span>
                        ) : (
                          <span className="finance-tag ok">
                            <i />
                            Paid up
                          </span>
                        )}
                      </td>
                      <td>
                        <ul className="dues-bills" aria-label={`${m.name}: bills`}>
                          {m.bills.slice(-6).map((x) => {
                            const s =
                              x.status === 'unpaid' ? (x.due < today ? 'late' : 'open') : x.status;
                            const what = {
                              paid: 'paid',
                              waiting: 'waiting for a check',
                              late: 'overdue',
                              open: 'not due yet',
                            }[s];
                            return (
                              <li
                                key={x.id}
                                data-s={s}
                                title={`${billLabel(x.id)}: ${what}, due ${longDate(x.due)}`}
                              >
                                {billLabel(x.id)}
                                <span className="sr-only">: {what}</span>
                              </li>
                            );
                          })}
                          {m.bills.length > 6 && (
                            <li data-s="more">+{m.bills.length - 6} earlier</li>
                          )}
                        </ul>
                      </td>
                      <td className="right">
                        {m.owed ? (
                          <strong className={`num ${st === 'overdue' ? 'text-bad' : ''}`}>
                            {tk(m.owed)}
                          </strong>
                        ) : (
                          <span className="text-dim">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {more}
      </section>
    </div>
  );
}

type Tone = 'ok' | 'pending' | 'rejected' | 'due' | '';
/** A status as a word plus its tone colour. */
const Tag = ({ tone, children }: { tone: Tone; children: React.ReactNode }) => (
  <span className={`finance-tag ${tone}`}>
    <i aria-hidden />
    {children}
  </span>
);

/** A finance list's filters: each shows its count, as on Member dues. */
function Filters<K extends string>({
  items,
  value,
  onChange,
}: {
  items: readonly (readonly [K, string, number])[];
  value: K;
  onChange: (k: K) => void;
}) {
  return (
    <div className="finance-tabs mb-2! mt-2" role="tablist" aria-label="Show">
      {items.map(([k, label, n]) => (
        <button
          key={k}
          role="tab"
          aria-selected={k === value}
          className={k === value ? 'active' : ''}
          onClick={() => onChange(k)}
        >
          {label} · {n}
        </button>
      ))}
    </div>
  );
}

const PAY_EMPTY = {
  waiting: 'No payments are waiting for a check.',
  verified: 'No payments verified yet.',
  rejected: 'No payments were rejected.',
  all: 'No payments have been submitted yet.',
};
type PayFilter = keyof typeof PAY_EMPTY;

/** Members' submitted payments, waiting ones first: who, how much, which transfer, and the decision. */
function Payments() {
  const sure = useConfirm();
  const { s, act, office } = useStore();
  const ask = usePrompt();
  const queue = office.queue ?? [];
  const stateOf = (q: (typeof queue)[number]): Exclude<PayFilter, 'all'> => {
    const st = s.queue[q.id] ?? q.status;
    return st === 'verified' ? 'verified' : st === 'rejected' ? 'rejected' : 'waiting';
  };
  const count = (f: PayFilter) => queue.filter((q) => f === 'all' || stateOf(q) === f).length;
  const [filter, setFilter] = useState<PayFilter>(() => (count('waiting') ? 'waiting' : 'all'));
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const rows = queue.filter(
    (x) =>
      (filter === 'all' || stateOf(x) === filter) &&
      (!needle || `${x.name} ${x.id} ${x.trx} ${x.sender}`.toLowerCase().includes(needle)),
  );
  const [shown, more] = useMore(rows, 30);
  const verify = canFully(s.roles, 'payments.verify');
  const reject = async (id: string) => {
    const reason = await ask({
      title: 'Reject payment',
      label: 'Why is it rejected? The member is shown this.',
      minLength: 3,
      confirmLabel: 'Reject payment',
      danger: true,
    });
    if (reason) act('decide', { kind: 'payment', id, to: 'rejected', reason });
  };
  return (
    <section className={financePanel}>
      <header>
        <span>Payments</span>
        <small>{count('waiting')} waiting · check each against the wallet statement</small>
      </header>
      <div className="finance-tools items-center">
        <input
          type="search"
          aria-label="Search payments"
          placeholder="Name, PAY id or transaction"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button
          type="button"
          disabled={!queue.length}
          onClick={() =>
            download('payments.csv', [
              [
                'id',
                'member',
                'for',
                'amount',
                'via',
                'to',
                'trx',
                'sender',
                'status',
                'submitted',
              ],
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
      <Filters
        value={filter}
        onChange={setFilter}
        items={[
          ['waiting', 'Waiting', count('waiting')],
          ['verified', 'Verified', count('verified')],
          ['rejected', 'Rejected', count('rejected')],
          ['all', 'All', count('all')],
        ]}
      />
      {rows.length === 0 ? (
        <p className="py-10 text-center text-mut">
          {needle ? `No payment matches “${q.trim()}”.` : PAY_EMPTY[filter]}
        </p>
      ) : (
        <table className="finance-table fin-rows w-full border-collapse">
          <thead>
            <tr>
              <th>Member</th>
              <th>Sent</th>
              <th>Transfer</th>
              <th className="right">Amount</th>
              <th className="right">Decision</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => {
              const st = stateOf(x);
              return (
                <tr key={x.id}>
                  <td className="main">
                    <strong>{x.name}</strong>
                    <span className="block text-[13px] text-mut">{x.label}</span>
                  </td>
                  <td className="finance-mono text-mut whitespace-nowrap">
                    {fmtDate(x.at.slice(0, 10))} · {x.id}
                  </td>
                  <td className="finance-mono wrap-anywhere">
                    {x.via}
                    {x.paidTo ? ` to ${x.paidTo}` : ''} · {x.trx} · {x.sender}
                  </td>
                  <td className="amt right num">{tk(x.amount)}</td>
                  <td className="act right">
                    {st === 'verified' ? (
                      <Tag tone="ok">Verified</Tag>
                    ) : st === 'rejected' ? (
                      <Tag tone="rejected">Rejected</Tag>
                    ) : x.mine ? (
                      <Tag tone="pending">Yours · another officer checks</Tag>
                    ) : verify ? (
                      <span className="inline-flex gap-1.5">
                        <button
                          className="btn xs"
                          onClick={async () =>
                            (await sure(
                              `Verify ${x.id}: ${tk(x.amount)} from ${x.name}? Check it against the wallet statement first.`,
                            )) && act('decide', { kind: 'payment', id: x.id, to: 'verified' })
                          }
                        >
                          Verify
                        </button>
                        <button className="btn xs line" onClick={() => reject(x.id)}>
                          Reject
                        </button>
                      </span>
                    ) : (
                      <Tag tone="pending">Waiting</Tag>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {more}
    </section>
  );
}

/** Filed when, decided by whom and when: the request's history in one line. */
function ExpenseHistory({ x }: { x: Expense }) {
  if (!x.at) return null;
  return (
    <span className="block finance-mono text-mut mt-0.5">
      Filed {fmtDate(x.at.slice(0, 10))}
      {x.decidedAt && x.decidedBy
        ? ` · ${x.status} by ${x.decidedBy} on ${fmtDate(x.decidedAt.slice(0, 10))}`
        : ''}
    </span>
  );
}

/** An expense's state as a tag. */
function ExpenseTag({ status }: { status: string }) {
  if (status === 'approved') return <Tag tone="ok">Approved</Tag>;
  if (status === 'rejected') return <Tag tone="rejected">Rejected</Tag>;
  if (status === 'sent to President') return <Tag tone="pending">Needs a second officer</Tag>;
  return <Tag tone="pending">Waiting</Tag>;
}

function MyRequests() {
  const { act, myExpenses } = useStore();
  const [mineShown, mineMore] = useMore(myExpenses, 20);
  return (
    <div className="stack">
      <section className={financePanel}>
        <header>
          <span>New expense request</span>
          <small>up to {tk(APPROVAL_THRESHOLD)}: one officer decides · above: two</small>
        </header>
        <SaveForm
          className="grid mt-3"
          style={css({ '--min': '180px', '--g': '12px', alignItems: 'end' })}
          label="Expense request not filed"
          saveLabel="Request expense"
          onSubmit={async (e) => {
            const f = e.currentTarget,
              d = new FormData(f);
            const ok = await act('expense', {
              what: String(d.get('what')).trim(),
              amount: Number(d.get('amount')),
              event: String(d.get('event')).trim(),
            });
            if (ok) f.reset();
            return ok;
          }}
        >
          <label className="field col-span-full">
            <span className="label">What is it for</span>
            <input
              name="what"
              className="input"
              required
              minLength={3}
              maxLength={140}
              placeholder="Printed problem sets, 60 copies"
            />
          </label>
          <label className="field">
            <span className="label">Amount (৳)</span>
            <input
              name="amount"
              className="input mono"
              type="number"
              inputMode="numeric"
              required
              min={1}
              max={1000000}
              step={1}
            />
          </label>
          <label className="field">
            <span className="label">Event (optional)</span>
            <input name="event" className="input" maxLength={80} placeholder="Winter Hack Night" />
          </label>
          <div>
            <button type="submit" className="btn sm">
              Request expense
            </button>
          </div>
        </SaveForm>
      </section>
      <section className={financePanel}>
        <header>
          <span>Your requests</span>
          <small>{myExpenses.length} filed</small>
        </header>
        {myExpenses.length === 0 ? (
          <p className="py-10 text-center text-mut">You have not filed any expense requests.</p>
        ) : (
          <table className="finance-table fin-rows w-full border-collapse">
            <thead>
              <tr>
                <th>Request</th>
                <th className="right">Amount</th>
                <th className="right">Status</th>
              </tr>
            </thead>
            <tbody>
              {mineShown.map((x) => (
                <tr key={x.id}>
                  <td className="main">
                    <strong>{x.what}</strong>
                    <span className="block finance-mono text-mut">
                      {x.id}
                      {x.event ? ` · ${x.event}` : ''}
                    </span>
                    <ExpenseHistory x={x} />
                  </td>
                  <td className="amt right num">{tk(x.amount)}</td>
                  <td className="act right">
                    <ExpenseTag status={x.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {mineMore}
      </section>
    </div>
  );
}

const EXP_EMPTY = {
  open: 'Nothing is waiting for a decision.',
  approved: 'No expenses approved yet.',
  rejected: 'No expenses were rejected.',
  all: 'No expense requests yet.',
};
type ExpFilter = keyof typeof EXP_EMPTY;

function Expenses() {
  const sure = useConfirm();
  const { s, me, act, office } = useStore();
  const expenses = office.expenses ?? [];
  const approve = can(s.roles, 'expense.approve');
  const kind = (x: Expense): Exclude<ExpFilter, 'all'> =>
    x.status === 'approved' ? 'approved' : x.status === 'rejected' ? 'rejected' : 'open';
  const count = (f: ExpFilter) => expenses.filter((x) => f === 'all' || kind(x) === f).length;
  const [filter, setFilter] = useState<ExpFilter>(() => (count('open') ? 'open' : 'all'));
  const rows = expenses.filter((x) => filter === 'all' || kind(x) === filter);
  const [expShown, expMore] = useMore(rows, 20);
  return (
    <section className={financePanel}>
      <header>
        <span>Expense requests</span>
        <small>
          up to {tk(APPROVAL_THRESHOLD)}: one officer decides · above: a second confirms · nobody
          decides their own
        </small>
      </header>
      <Filters
        value={filter}
        onChange={setFilter}
        items={[
          ['open', 'To decide', count('open')],
          ['approved', 'Approved', count('approved')],
          ['rejected', 'Rejected', count('rejected')],
          ['all', 'All', count('all')],
        ]}
      />
      {rows.length === 0 ? (
        <p className="py-10 text-center text-mut">{EXP_EMPTY[filter]}</p>
      ) : (
        <table className="finance-table fin-rows w-full border-collapse">
          <thead>
            <tr>
              <th>Request</th>
              <th className="right">Amount</th>
              <th className="right">Decision</th>
            </tr>
          </thead>
          <tbody>
            {expShown.map((x) => {
              const big = x.amount > APPROVAL_THRESHOLD,
                // A request over the threshold needs one officer to pass it up and a full approver to decide.
                decided = x.status === 'approved' || x.status === 'rejected',
                waitingForMe =
                  x.status === 'pending' || (x.status === 'sent to President' && approve === true),
                mine = !big || x.status === 'sent to President';
              return (
                <tr key={x.id}>
                  <td className="main">
                    <strong>{x.what}</strong>
                    <span className="block finance-mono text-mut">
                      {x.id} · {x.name}
                      {x.event ? ` · ${x.event}` : ''}
                      {big ? ' · above threshold' : ''}
                    </span>
                    <ExpenseHistory x={x} />
                  </td>
                  <td className="amt right num">{tk(x.amount)}</td>
                  <td className="act right">
                    {decided || !waitingForMe ? (
                      <ExpenseTag status={x.status} />
                    ) : x.by === me.id ? (
                      <Tag tone="pending">Yours · another officer decides</Tag>
                    ) : mine ? (
                      <span className="inline-flex gap-1.5">
                        <button
                          className="btn xs"
                          onClick={async () =>
                            (await sure(`Approve ${x.id}: ${tk(x.amount)} for "${x.what}"?`)) &&
                            act('decide', { kind: 'expense', id: x.id, to: 'approved' })
                          }
                        >
                          Approve
                        </button>
                        <button
                          className="btn xs line"
                          onClick={async () =>
                            (await sure(`Reject ${x.id}? This cannot be undone.`)) &&
                            act('decide', { kind: 'expense', id: x.id, to: 'rejected' })
                          }
                        >
                          Reject
                        </button>
                      </span>
                    ) : (
                      <button
                        className="btn xs line"
                        onClick={() =>
                          act('decide', { kind: 'expense', id: x.id, to: 'sent to President' })
                        }
                      >
                        Pass up for a second decision
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {expMore}
    </section>
  );
}

/** Money in and out per month, as paired bars with month labels and a legend. */
export function FlowChart({ flow }: { flow: { month: string; in: number; out: number }[] }) {
  const max = Math.max(1, ...flow.flatMap((m) => [m.in, m.out]));
  return (
    <>
      <div className="px-2 pt-5 pb-0 flex h-55 gap-7 max-[640px]:gap-3 items-end border-b border-b-line2">
        {flow.map((m, i) => (
          <div
            style={{ '--d': `${i * 0.08}s` } as React.CSSProperties}
            className="flex flex-1 flex-col justify-end h-full min-w-0 gap-2.5 text-center [&>div]:flex [&>div]:h-full [&>div]:items-end [&>div]:justify-center [&>div]:gap-1.5 [&_i]:block [&_i]:w-[min(46px,40%)] [&_i]:min-h-[3px] [&_i]:[background:var(--acc)] [&_i.out]:[background:var(--ink)] [&_small]:[font:11px_var(--f-label)] [&_small]:text-dim"
            key={m.month}
          >
            <div>
              <i style={{ height: `${(m.in / max) * 100}%` }} title={`In: ${tk(m.in)}`} />
              <i
                className="out"
                style={{ height: `${(m.out / max) * 100}%` }}
                title={`Out: ${tk(m.out)}`}
              />
            </div>
            <small>{fmtDate(m.month + '-01', { month: 'short' })}</small>
          </div>
        ))}
      </div>
      <div className="flex gap-4.5 mt-3.5 text-[12px] [&_span]:inline-flex [&_span]:gap-2 [&_span]:items-center [&_i]:w-3 [&_i]:h-3 [&_i]:bg-acc [&_span:last-child_i]:bg-ink">
        <span>
          <i />
          Money in
        </span>
        <span>
          <i />
          Money out
        </span>
      </div>
    </>
  );
}

function ClubFund() {
  const sure = useConfirm();
  const { s, act, office, fundTotal, term } = useStore();
  const ask = usePrompt();
  const edit = canFully(s.roles, 'payments.verify');
  const { accounts = [], budgets = [], ledger = [] } = office.fund ?? {};
  const [ledgerShown, ledgerMore] = useMore(ledger, 30);
  const hot = budgets.filter((g) => g.spent / g.plan >= 0.8).length;
  return (
    <div className="stack">
      <div className="finance-stats">
        <div>
          <small>Balance</small>
          <b>{tk(fundTotal)}</b>
          <small>
            across {accounts.length} account{accounts.length === 1 ? '' : 's'}
          </small>
        </div>
        <div>
          <small>In this term</small>
          <b className="green">+{tk(term.incoming)}</b>
          <small>verified payments</small>
        </div>
        <div>
          <small>Out this term</small>
          <b className="text-bad">−{tk(term.spent)}</b>
          <small>
            {hot ? `${hot} budget${hot === 1 ? '' : 's'} past 80%` : 'all budgets under 80%'}
          </small>
        </div>
      </div>
      <div className="[display:grid] grid-cols-[minmax(280px,380px)_1fr] gap-6 max-[901px]:grid-cols-[1fr]">
        <section className={financePanel}>
          <header>
            <span>Accounts</span>
            <small>opening figures are samples</small>
          </header>
          <ul className="list">
            {accounts.map(([n, v]) => (
              <li key={n}>
                <span>{n}</span>
                <span className="num">{tk(v)}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className={financePanel}>
          <header>
            <span>Money in vs. money out</span>
            <small>last 6 months</small>
          </header>
          <FlowChart flow={term.flow} />
        </section>
      </div>
      <div className="[display:grid] grid-cols-2 gap-6 max-[901px]:grid-cols-[1fr]">
        <section className={financePanel}>
          <header>
            <span>Event budgets</span>
            <small>spent = approved expenses filed under the name</small>
          </header>
          {budgets.length === 0 && <p className="py-6 text-center text-mut">No budgets yet.</p>}
          <ul className="list">
            {budgets.map((g) => {
              const pct = g.spent / g.plan,
                over = pct >= 0.8;
              return (
                <li key={g.id} className="flex-col items-stretch! gap-2!">
                  <span className="flex justify-between gap-3 flex-wrap">
                    <strong>{g.name}</strong>
                    <span className="num">
                      {tk(g.spent)} <span className="text-mut">/ {tk(g.plan)}</span>
                    </span>
                  </span>
                  <span className="dues-meter mt-0!" aria-hidden>
                    <i
                      style={{
                        width: `${Math.min(100, pct * 100)}%`,
                        background: over ? 'var(--tone-urgent)' : undefined,
                      }}
                    />
                  </span>
                  <span className="flex justify-between items-center gap-2 flex-wrap">
                    {over ? (
                      <Tag tone="rejected">{Math.round(pct * 100)}% used</Tag>
                    ) : (
                      <Tag tone="ok">{Math.round(pct * 100)}% used</Tag>
                    )}
                    {edit && (
                      <span className="inline-flex gap-1.5">
                        <button
                          className="btn xs line"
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
                  </span>
                </li>
              );
            })}
          </ul>
          {edit && (
            <SaveForm
              className="flex gap-2 flex-wrap mt-4"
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
              <button type="submit" className="btn sm">
                Add budget
              </button>
            </SaveForm>
          )}
        </section>
        <section className={financePanel}>
          <header>
            <span>Ledger</span>
            <small>{ledger.length} entries</small>
          </header>
          {ledger.length === 0 ? (
            <p className="py-6 text-center text-mut">Nothing recorded yet.</p>
          ) : (
            <table className="finance-table fin-rows w-full border-collapse">
              <tbody>
                {ledgerShown.map((l, i) => (
                  <tr key={l.date + l.what + i}>
                    <td className="finance-mono text-mut whitespace-nowrap">{fmtDate(l.date)}</td>
                    <td className="main">{l.what}</td>
                    <td className="amt right num whitespace-nowrap">
                      <span className={l.amt < 0 ? 'text-bad' : 'text-(--tone-good)'}>
                        {l.amt < 0 ? '−' : '+'}
                        {tk(l.amt)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {ledgerMore}
        </section>
      </div>
    </div>
  );
}

/** One verified payment's receipt, in a modal. Printing prints only the receipt (see `.receipt-modal` print rules). */
export function Receipt({
  id,
  label,
  amount,
  date,
  via,
  onClose,
}: {
  id: string;
  label: string;
  amount: number;
  date: string;
  via: string;
  onClose: () => void;
}) {
  const { me } = useStore();
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex justify-center [align-items:safe_center] overflow-y-auto p-[4vh_20px] [background:rgba(0,0,0,0.62)] [backdrop-filter:blur(2px)] max-[721px]:p-0 receipt-modal print:[body:has(.receipt-modal)_&]:visible print:[body:has(.receipt-modal)_&_*]:visible print:absolute print:inset-[0_auto_auto_0] print:w-full print:block print:p-0 print:[background:none] print:[backdrop-filter:none]"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        className="finance-modal receipt"
        role="dialog"
        aria-modal="true"
        aria-labelledby="receipt-title"
      >
        <button
          className="absolute z-3 top-3.5 right-3.5 w-[40px] h-[40px] p-0 [border:1px_solid_var(--line2)] [background:var(--panel)] text-[22px] t-b:[border:2px_solid_var(--ink)] no-print"
          type="button"
          onClick={onClose}
          aria-label="Close"
        >
          ×
        </button>
        <div className="row between">
          <div>
            <p className="label">FECPC · Payment receipt</p>
            <p id="receipt-title" className="mono text-[22px]">
              {id}
            </p>
          </div>
        </div>
        <dl>
          {[
            ['Received from', me.name],
            ['For', label],
            ['Amount', `৳${amount.toLocaleString('en-US')}`],
            ['Paid via', via],
            ['Date', fmtDate(date, { day: 'numeric', month: 'long', year: 'numeric' })],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="label">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="row between">
          <QR text={`FECPC ${id} | ${label} | BDT ${amount} | ${via} | ${date}`} size={128} />
          <button className="btn sm no-print" onClick={() => print()}>
            Print or save as PDF
          </button>
        </div>
      </div>
    </div>
  );
}
