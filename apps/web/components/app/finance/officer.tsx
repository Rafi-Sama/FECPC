'use client';
import './finance.styles.css';
import { useMore } from '@/components/site/More';
// Finance pieces shared with Run → Treasury: the panel style, CSV export, bill labels, the money-flow chart, the
// receipt, and a committee member's own expense requests. The officer work itself lives in Treasury.
import { useEffect } from 'react';
import { SaveForm } from '@/components/app/SaveBar';
import QR from '@/components/app/QR';
import { useStore } from '@/components/app/Store';
import { APPROVAL_THRESHOLD } from '@fecpc/content/member-area';
import { fmtDate } from '@fecpc/content/site';
import { can, isCommittee, type Expense, type Who } from '@fecpc/contracts';

const tk = (n: number) => '৳' + Math.round(Math.abs(n)).toLocaleString('en-US');
const css = (o: Record<string, string | number>) => o as React.CSSProperties;
/** A Finance section: a bordered panel with a small uppercase header row. */
export const financePanel =
  '[background:var(--panel)] [border:1px_solid_var(--line)] p-6 min-w-0 t-b:[border:2px_solid_var(--ink)] t-b:[background:var(--panel)] [&>header]:flex [&>header]:justify-between [&>header]:gap-3 [&>header]:items-center [&>header]:pb-3 [&>header]:[border-bottom:1px_solid_var(--line)] [&>header]:mb-2 [&>header]:[font:11px_var(--f-label)] [&>header]:tracking-[0.06em] [&>header]:uppercase [&>header]:text-hi [&>header_small]:[color:var(--dim)] max-[640px]:p-4 max-[640px]:[&>header]:flex-col max-[640px]:[&>header]:items-start max-[640px]:[&>header]:gap-1';

/** Finance keeps one officer tab: a committee member's own expense requests, for those who cannot open Treasury. */
export function officerTabs(role: Who): string[] {
  const treasury = can(role, 'payments.verify') || can(role, 'expense.approve');
  return isCommittee(role) && !treasury ? ['My requests'] : [];
}

// For reconciling against wallet statements. A leading = + - @ would run as a formula in a spreadsheet.
export function download(name: string, rows: unknown[][]) {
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
  return tab === 'My requests' ? <MyRequests /> : null;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** `TERM-2026-11` → "Nov ’26"; post dues say so. */
export const billLabel = (id: string) => {
  const [kind, y, m] = id.split('-');
  return `${kind === 'POST' ? 'Post · ' : ''}${MON[Number(m) - 1]} ’${y!.slice(2)}`;
};
type Tone = 'ok' | 'pending' | 'rejected' | 'due' | '';
/** A status as a word plus its tone colour. */
const Tag = ({ tone, children }: { tone: Tone; children: React.ReactNode }) => (
  <span className={`finance-tag ${tone}`}>
    <i aria-hidden />
    {children}
  </span>
);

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
