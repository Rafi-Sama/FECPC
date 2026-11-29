'use client';

import { useEffect, useMemo, useState } from 'react';
import { Page, Seg } from '@/components/app/Shell';
import QR from '@/components/app/QR';
import { financePanel, OfficerPanel, officerTabs, Receipt } from '@/components/app/finance/officer';
import { useStore } from '@/components/app/Store';
import { MemberFace } from '@/components/app/shared/MemberFace';
import { useOpenProfile } from '@/components/app/shared/ProfileProvider';
import { TreasurerChat } from '@/components/app/finance/Chat';
import {
  canFully,
  cleanWallets,
  feesOf,
  WALLET_PROVIDERS,
  walletsOf,
  type PayMethod,
  type WalletProvider,
} from '@fecpc/contracts';
import { SaveForm } from '@/components/app/SaveBar';
import { useTab } from '@/lib/useTab';
import { CONTRIBUTION, owes } from '@fecpc/content/member-area';
import { fmtDate } from '@fecpc/content/site';

const financeInvoiceActionCls =
  'flex items-center gap-3.5 justify-end flex-wrap [&_strong]:[font:500_32px/1_var(--f-num)] [&_strong]:tracking-[-1px] max-[721px]:justify-start';

const SLUGS: Record<string, string> = {
  dues: '',
  Payments: 'payments',
  Messages: 'messages',
  'Member dues': 'member-dues',
  'My requests': 'my-requests',
  Expenses: 'expenses',
  'Club fund': 'club-fund',
  transparency: 'transparency',
};
const tk = (n: number) => '৳' + Math.round(Math.abs(n)).toLocaleString('en-US');

const dateLabel = (value: string, year = false) =>
  new Date(`${value}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(year ? { year: 'numeric' } : {}),
  });
const daysUntil = (value: string) =>
  Math.round(
    (new Date(`${value}T00:00:00`).getTime() - new Date(new Date().toDateString()).getTime()) /
      86_400_000,
  );

function StatusTag({ status, due }: { status: string; due?: string }) {
  if (status === 'verified')
    return (
      <span className="finance-tag ok">
        <i />
        Paid
      </span>
    );
  if (status === 'pending')
    return (
      <span className="finance-tag pending">
        <i />
        Awaiting verification
      </span>
    );
  if (status === 'waived')
    return (
      <span className="finance-tag ok">
        <i />
        Waived
      </span>
    );
  if (status === 'rejected')
    return (
      <span className="finance-tag rejected">
        <i />
        Rejected
      </span>
    );
  const days = due ? daysUntil(due) : 0;
  return days < 0 ? (
    <span className="finance-tag rejected">
      <i />
      Overdue · {-days}d
    </span>
  ) : (
    <span className="finance-tag due">
      <i />
      Due
    </span>
  );
}

function PaymentModal({
  invoice,
  onClose,
}: {
  invoice: { id: string; label: string; amount: number; due: string };
  onClose: () => void;
}) {
  const { act, s } = useStore();
  const wallets = walletsOf(s.kv).filter((w) => w.active);
  const [step, setStep] = useState(1);
  const [method, setMethod] = useState<string | null>(null);
  const [sender, setSender] = useState('');
  const [trx, setTrx] = useState('');
  const gift = invoice.id === 'GIFT'; // an alumni contribution: any amount, no invoice, no receipt
  const [amount, setAmount] = useState(gift ? '' : String(invoice.amount));
  const [error, setError] = useState('');
  const wallet = wallets.find((w) => w.id === method) ?? null;
  const sum = gift ? 'any amount' : tk(invoice.amount);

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

  const submit = async () => {
    const cleanSender = sender.replace(/[\s-]/g, '').replace(/^\+?88/, '');
    const cleanTrx = trx.trim().toUpperCase();
    const numericAmount = Number(amount.replace(/\D/g, ''));
    if (!/^01[3-9]\d{8}$/.test(cleanSender))
      return setError('Enter the 11-digit number the money was sent from.');
    if (!/^[A-Z0-9]{8,12}$/.test(cleanTrx))
      return setError('Transaction ID must be 8 to 12 letters and digits.');
    if (!Number.isInteger(numericAmount) || numericAmount < 1)
      return setError('Enter the amount you sent.');
    if (!wallet) return;
    setError('');
    const paid = { wallet: wallet.id, trx: cleanTrx, sender: cleanSender };
    const ok = gift
      ? await act('contribute', { ...paid, amount: numericAmount })
      : await act('pay', { ...paid, invoice: invoice.id });
    if (ok) setStep(3);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-center [align-items:safe_center] overflow-y-auto p-[4vh_20px] [background:rgba(0,0,0,0.62)] [backdrop-filter:blur(2px)] max-[721px]:p-0"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        className="finance-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-title"
      >
        <button
          className="absolute z-3 top-3.5 right-3.5 w-[40px] h-[40px] p-0 [border:1px_solid_var(--line2)] [background:var(--panel)] text-[22px] t-b:[border:2px_solid_var(--ink)]"
          type="button"
          onClick={onClose}
          aria-label="Close"
        >
          ×
        </button>
        <header className="p-[22px_28px] [border-bottom:1px_solid_var(--line2)] pr-17.5 t-b:[border-bottom:2px_solid_var(--ink)] [&_h2]:m-[0_0_4px] [&_h2]:text-[30px] [&_em]:text-acc [&_em]:not-italic max-[721px]:p-[22px_20px]">
          <h2 id="payment-title">
            {gift ? (
              <>
                Contribute<em>.</em>
              </>
            ) : (
              <>
                Pay <em>{tk(invoice.amount)}.</em>
              </>
            )}
          </h2>
          <span className="finance-mono">
            {gift ? invoice.label : `${invoice.id} · ${invoice.label}`}
          </span>
        </header>
        <Tracker
          steps={[
            [gift ? 'Started' : 'Invoiced', gift ? 'any amount' : `due ${dateLabel(invoice.due)}`],
            [
              'Paid',
              step === 3
                ? `sent · ${wallet?.provider ?? ''}`
                : wallet
                  ? `send via ${wallet.provider}`
                  : 'waiting for you',
            ],
            ['Verified', 'by the treasurer'],
          ]}
          done={step === 3 ? 2 : 1}
        />
        {step === 3 && wallet ? (
          <div className="pay-done">
            <div aria-hidden>✓</div>
            <h3>{gift ? 'Thank you' : 'Payment submitted'}</h3>
            <p>
              The treasurer checks it against the {wallet.provider} statement, usually within 24
              hours.
              {!gift && ' Your receipt appears in Payment history once it is verified.'}
            </p>
            <button type="button" className="btn sm" onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <form
            className="pay-grid"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="pay-send">
              <p className="pay-k">1 · Send {sum}</p>
              <div className="pay-wallets" role="radiogroup" aria-label="Payment method">
                {wallets.map((w) => (
                  <label key={w.id} data-on={method === w.id || undefined}>
                    <input
                      type="radio"
                      name="wallet"
                      checked={method === w.id}
                      onChange={() => {
                        setMethod(w.id);
                        setError('');
                      }}
                    />
                    <span className="pay-dot" aria-hidden />
                    <strong>{w.provider}</strong>
                    {wallets.filter((x) => x.provider === w.provider).length > 1 && (
                      <small>…{w.number.slice(-4)}</small>
                    )}
                  </label>
                ))}
              </div>
              <div className="pay-to" aria-live="polite">
                <div className={wallet ? 'pay-qr' : 'pay-qr locked'}>
                  <QR text={wallet ? wallet.number : 'locked-preview'} size={132} />
                  {wallet ? <small>Scan in {wallet.provider}</small> : <b>Pick a wallet</b>}
                </div>
                <div className="pay-rows">
                  <div className="pay-row">
                    <span>
                      <small>
                        {wallet ? `${wallet.provider} · ${wallet.account}` : 'Wallet number'}
                      </small>
                      <strong>
                        {wallet
                          ? wallet.number.replace(/^(\d{5})(\d{6})$/, '$1-$2')
                          : '••••• ••••••'}
                      </strong>
                    </span>
                    <button
                      type="button"
                      disabled={!wallet}
                      onClick={() => wallet && navigator.clipboard.writeText(wallet.number)}
                    >
                      Copy
                    </button>
                  </div>
                  <div className="pay-row">
                    <span>
                      <small>Amount</small>
                      <strong>{sum}</strong>
                    </span>
                    {!gift && (
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText(String(invoice.amount))}
                      >
                        Copy
                      </button>
                    )}
                  </div>
                  <p className="pay-tip">
                    Use <b>Send Money</b> from your own number. A different amount or number needs a
                    manual check.
                  </p>
                </div>
              </div>
            </div>
            <fieldset className="pay-confirm" disabled={!wallet}>
              <p className="pay-k">2 · Confirm what you sent</p>
              <label>
                <span>Your {wallet?.provider ?? 'wallet'} number</span>
                <input
                  className="input mono"
                  value={sender}
                  onChange={(event) => setSender(event.target.value)}
                  inputMode="numeric"
                  autoComplete="tel"
                  placeholder="01XXXXXXXXX"
                />
              </label>
              <label>
                <span>Transaction ID</span>
                <input
                  className="input mono"
                  value={trx}
                  onChange={(event) => setTrx(event.target.value.toUpperCase())}
                  autoCapitalize="characters"
                  placeholder="From the SMS, e.g. BK3L9T5RP2"
                />
              </label>
              <label>
                <span>Amount sent</span>
                <div className="finance-amount">
                  <span>৳</span>
                  <input
                    className="input mono"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value.replace(/\D/g, ''))}
                    inputMode="numeric"
                  />
                </div>
              </label>
              {error && (
                <p className="pay-err" role="alert">
                  {error}
                </p>
              )}
              <div className="pay-foot">
                <button type="button" className="btn sm line" onClick={onClose}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn sm"
                  disabled={!wallet || !sender.trim() || !trx.trim() || !amount}
                >
                  {gift ? 'Send contribution' : 'Submit payment'}
                </button>
              </div>
              {!wallet && <p className="pay-lock">Pick a wallet on the left first.</p>}
            </fieldset>
          </form>
        )}
      </div>
    </div>
  );
}

/** Treasurer and President keep the wallets members pay into. A switched-off one is hidden from members. */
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
      className={financePanel}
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
      <header>
        <span>Payment methods</span>
        <small>members see the active ones when they pay</small>
      </header>
      {list.map((w, i) => (
        <article
          className="finance-invoice flex-wrap"
          key={w.id + i}
          style={{ opacity: w.active ? 1 : 0.6 }}
        >
          <div className="row [--g:8px] flex-wrap grow">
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
          </div>
          <div className="row [--g:8px]">
            <label className="row [--g:6px] cursor-pointer text-[14px]">
              <input
                type="checkbox"
                checked={w.active}
                onChange={(e) => set(i, { active: e.target.checked })}
              />
              Active
            </label>
            <button
              type="button"
              className="btn xs line"
              disabled={list.length === 1}
              onClick={() => setList((l) => l.filter((_, j) => j !== i))}
            >
              Remove
            </button>
          </div>
        </article>
      ))}
      <div className="row [--g:8px] pt-3">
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

/** President and Secretary set what each invoice costs; payments submitted afterwards use the new amount. */
function Fees() {
  const { s, act } = useStore();
  const fees = feesOf(s.kv);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const rows = [
    ['term', 'Member dues', 'Every 3 months from the month a member joined'],
    ['post', 'Post dues', 'Every 3 months from the month a member took a post'],
  ] as const;
  return (
    <section className={financePanel}>
      <header>
        <span>Dues amounts</span>
        <small>0 means no fee · event fees are set on each event</small>
      </header>
      {rows.map(([kind, label, hint]) => {
        const v = draft[kind] ?? String(fees[kind]);
        return (
          <article className="finance-invoice" key={kind}>
            <div>
              <h3>{label}</h3>
              <p className="finance-mono">{hint}</p>
            </div>
            <div className={financeInvoiceActionCls}>
              <div className="finance-amount">
                <span>৳</span>
                <input
                  className="input mono"
                  aria-label={`${label} per 3 months`}
                  value={v}
                  inputMode="numeric"
                  onChange={(e) =>
                    setDraft({ ...draft, [kind]: e.target.value.replace(/\D/g, '') })
                  }
                />
              </div>
              <button
                className="btn sm"
                disabled={v === '' || +v === fees[kind]}
                onClick={() => void act('setFee', { kind, amount: +v })}
              >
                Save
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}

// The redesign's category colours; any other category gets a steady colour from its name.
const CAT_COL: Record<string, string> = {
  Printing: '#7B93FF',
  Food: '#F2A33A',
  Prizes: '#FF6FA5',
  Other: '#A8A8A8',
  General: '#A8A8A8',
};
const CAT_MORE = ['#6FD39A', '#C9A8FF', '#5CC8E0', '#E8D44D', '#FF8A6B'];
const catColour = (c: string) =>
  CAT_COL[c] ?? CAT_MORE[[...c].reduce((a, ch) => a + ch.charCodeAt(0), 0) % CAT_MORE.length]!;
function CatTag({ cat }: { cat: string }) {
  return (
    <span className="exp-tag" style={{ background: catColour(cat) }}>
      {cat}
    </span>
  );
}

type Period = { start: string; count: number; total: number; cats: Record<string, number> };
const periodCache = new Map<string, Period[]>();
/** Every approved expense ever, totalled per week, month or year; a bar per period split by category. */
function ExpensePeriods({ by, cat }: { by: 'week' | 'month' | 'year'; cat: string }) {
  const [rows, setRows] = useState<Period[] | null | undefined>(periodCache.get(by));
  useEffect(() => {
    if (periodCache.has(by)) return setRows(periodCache.get(by));
    setRows(undefined);
    let live = true;
    fetch('/api/members', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'expenseHistory', by }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<Period[]>) : null))
      .catch(() => null)
      .then((d) => {
        if (d) periodCache.set(by, d);
        if (live) setRows(d);
      });
    return () => {
      live = false;
    };
  }, [by]);
  if (rows === undefined) return <p className="exp-note">Loading…</p>;
  if (rows === null)
    return <p className="exp-note">Could not load the totals. Try again in a moment.</p>;
  const shown = rows
    .map((r) => ({ ...r, sum: cat === 'all' ? r.total : (r.cats[cat] ?? 0) }))
    .filter((r) => r.sum > 0);
  if (!shown.length)
    return (
      <p className="exp-note">
        {rows.length ? 'No expenses in this category.' : 'No approved expenses yet.'}
      </p>
    );
  const max = Math.max(...shown.map((r) => r.sum));
  const label = (iso: string) =>
    by === 'year'
      ? iso.slice(0, 4)
      : by === 'month'
        ? fmtDate(iso, { month: 'short', year: 'numeric' })
        : `Week of ${fmtDate(iso, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  return (
    <div className="overflow-x-auto">
      <table className="finance-table exp-periods w-full border-collapse min-w-[560px]">
        <thead>
          <tr>
            <th>{by === 'week' ? 'Week' : by === 'month' ? 'Month' : 'Year'}</th>
            <th className="right">Expenses</th>
            <th>Split</th>
            <th className="right">Total</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr
              key={r.start}
              style={{ '--d': `${Math.min(i, 12) * 0.03}s` } as React.CSSProperties}
            >
              <td className="finance-mono">{label(r.start)}</td>
              <td className="right finance-mono">{cat === 'all' ? r.count : '—'}</td>
              <td>
                <span
                  className="exp-split"
                  style={{ width: `${Math.max(2, (r.sum / max) * 100)}%` }}
                >
                  {Object.entries(r.cats)
                    .filter(([c]) => cat === 'all' || c === cat)
                    .sort((a, b) => b[1] - a[1])
                    .map(([c, v]) => (
                      <i
                        key={c}
                        title={`${c}: ${tk(v)}`}
                        style={{ flex: v, background: catColour(c) }}
                      />
                    ))}
                </span>
              </td>
              <td className="right finance-mono">
                <b>{tk(r.sum)}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A number that counts up from zero once, easing out over about a second. */
function CountUp({ to }: { to: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setV(to);
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 1100);
      setV(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{(to < 0 ? '−' : '') + tk(v)}</>;
}

/** Invoiced → Paid → Verified: the steps done so far filled, the one waiting on someone ringed and turning. */
function Tracker({ steps, done }: { steps: [string, string][]; done: number }) {
  return (
    <ol className="trk" aria-label="Payment progress">
      <span className="trk-line" aria-hidden>
        <i style={{ transform: `scaleX(${(done - 1) / (steps.length - 1)})` }} />
      </span>
      {steps.map(([label, sub], i) => (
        <li key={label} aria-current={i === done ? 'step' : undefined}>
          <span className={i < done ? 'trk-node done' : i === done ? 'trk-node wait' : 'trk-node'}>
            {i < done ? '✓' : i + 1}
          </span>
          <b>{label}</b>
          <small>{sub}</small>
        </li>
      ))}
    </ol>
  );
}

const DUES_CARD = 'p-[14px_16px]! [&>header]:pb-2! [&>header]:mb-2.5!';
/** Beside the invoices: this year's dues at a glance, and who to ask. */
function DuesAside({ invoices }: { invoices: { id: string; due: string }[] }) {
  const { s, members } = useStore();
  const openProfile = useOpenProfile();
  // An inbox link to /club/finance#chat opens the conversation.
  const [chat, setChat] = useState(false);
  useEffect(() => {
    const on = () => location.hash === '#chat' && setChat(true);
    on();
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  const year = String(new Date().getFullYear());
  const terms = invoices
    .filter((i) => i.due.startsWith(year))
    .sort((a, b) => a.due.localeCompare(b.due))
    .map((i) => {
      const st = s.pay[i.id]?.status;
      const [mark, tone, word] =
        st === 'verified' || st === 'waived'
          ? ['✓', 'good', 'paid']
          : st === 'pending'
            ? ['•••', 'action', 'being checked']
            : daysUntil(i.due) < 0
              ? ['!', 'urgent', 'overdue']
              : ['—', 'info', 'due'];
      return { id: i.id, month: fmtDate(i.due, { month: 'short' }), mark, tone, word };
    });
  // shortcut: members' roster hides role keys, so the treasurer is found by post, then by title; a roster flag would be sturdier
  const treasurer =
    members.find((m) => m.post === 'treasurer') ??
    members.find((m) => m.role?.trim().toLowerCase() === 'treasurer');
  return (
    <aside className="dues-aside">
      <section className={`${financePanel} ${DUES_CARD}`}>
        <header>
          <span>Dues this year</span>
          <small>{terms.length}</small>
        </header>
        {terms.length ? (
          <div
            className="dues-terms"
            style={{ '--n': Math.min(4, terms.length) } as React.CSSProperties}
          >
            {terms.map((t, i) => (
              <div
                key={t.id}
                data-tone={t.tone}
                title={`${t.month}: ${t.word}`}
                style={{ animationDelay: `${i * 0.06}s` }}
              >
                <small>{t.month}</small>
                <b aria-label={t.word}>{t.mark}</b>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-mut leading-[1.6]">No dues this year.</p>
        )}
        <p className="dues-note">Paying on time keeps the Zero Dues badge</p>
      </section>
      {treasurer && (
        <section className={`${financePanel} ${DUES_CARD} dues-ask`}>
          <header>
            <span>Questions?</span>
          </header>
          <button type="button" className="dues-who" onClick={() => openProfile(treasurer.id)}>
            <MemberFace id={treasurer.id} name={treasurer.name} size={32} />
            <span>
              <b>{treasurer.name}</b>
              <small>Treasurer · verifies payments</small>
            </span>
          </button>
          <button type="button" className="btn sm dues-msg" onClick={() => setChat(true)}>
            Message the treasurer
          </button>
          {chat && <TreasurerChat treasurer={treasurer} onClose={() => setChat(false)} />}
        </section>
      )}
    </aside>
  );
}

export default function Finance() {
  const { s, me, fundTotal, term } = useStore();
  // 'dues' and 'transparency' are for everyone; officer tabs depend on the role's capabilities.
  const officer = officerTabs(s.roles);
  const [asked, changeTab] = useTab('/club/finance', SLUGS);
  // An officer tab this role cannot open, reached by its URL, shows the member's own dues.
  const tab = asked === 'transparency' || officer.includes(asked) ? asked : 'dues';
  // Links sent before tabs had routes carry the tab as a hash (#Payments).
  useEffect(() => {
    const h = decodeURIComponent(location.hash.slice(1));
    if (h !== 'chat' && SLUGS[h]) changeTab(h);
    // Once, on arrival.
  }, []);
  const [paymentInvoice, setPaymentInvoice] = useState<{
    id: string;
    label: string;
    amount: number;
    due: string;
  } | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('all');
  const [view, setView] = useState<'list' | 'week' | 'month' | 'year'>('list');
  const invoices = me.system ? [] : s.dues;
  const alumni = s.roles.includes('alumni'),
    setsFee = canFully(s.roles, 'finance.fee');
  const payments = Object.values(s.pay)
    .filter((p) => p.status !== 'waived')
    .sort((a, b) => b.at.localeCompare(a.at));
  const owed = invoices.filter((invoice) => owes(s.pay, invoice.id));
  const pending = payments.filter((payment) => payment.status === 'pending');
  const verified = payments.filter((payment) => payment.status === 'verified');
  const next = invoices
    .filter((invoice) => owes(s.pay, invoice.id))
    .sort((a, b) => a.due.localeCompare(b.due))[0];
  const ledger = term.expenses;
  const categories = useMemo(() => {
    const total = term.categories.reduce((sum, c) => sum + c.amount, 0) || 1;
    return term.categories.map((c) => ({
      name: c.cat,
      value: c.amount,
      percent: Math.round((c.amount / total) * 100),
    }));
  }, [term.categories]);
  const flowMax = Math.max(1, ...term.flow.flatMap((m) => [m.in, m.out]));
  const filteredLedger = ledger.filter(
    (item) =>
      (cat === 'all' || item.cat === cat) &&
      `${item.what} ${item.date} ${item.by ?? ''}`.toLowerCase().includes(query.toLowerCase()),
  );
  const hero = officer.includes(tab) ? (
    <>
      {tab}
      <span className="accent">.</span>
    </>
  ) : tab === 'transparency' ? (
    <>
      Where the money goes<span className="accent">.</span>
    </>
  ) : owed.length ? (
    <>
      You owe{' '}
      <span className="accent">{tk(owed.reduce((sum, invoice) => sum + invoice.amount, 0))}.</span>
    </>
  ) : pending.length ? (
    <>
      Payment sent<span className="accent">.</span> <small>Awaiting verification.</small>
    </>
  ) : alumni ? (
    <>
      Back the club<span className="accent">.</span>
    </>
  ) : (
    <>
      You’re all paid up<span className="accent">.</span>
    </>
  );
  const receiptPayment = receipt
    ? payments.find((payment) => String(payment.id) === receipt)
    : null;

  return (
    <Page
      title={hero}
      aside={
        <Seg
          tabs={['dues', ...officer, 'transparency']}
          value={tab}
          onChange={changeTab}
          label="Finance sections"
          names={{ dues: 'My dues', transparency: 'Transparency' }}
        />
      }
    >
      <div className="text-ink [&_.accent]:text-acc">
        {tab === 'dues' ? (
          <div className="[display:grid] gap-6">
            <div className="finance-stats">
              <div>
                <small>Outstanding</small>
                <b className={owed.length ? 'text-acc' : 'green'}>
                  {tk(owed.reduce((sum, invoice) => sum + invoice.amount, 0))}
                </b>
                <small>
                  {pending.length
                    ? `${pending.length} payment${pending.length === 1 ? '' : 's'} awaiting verification`
                    : owed.length
                      ? `${owed.length} invoice${owed.length === 1 ? '' : 's'} open`
                      : 'Nothing due'}
                </small>
              </div>
              <div>
                <small>{alumni ? 'Given so far' : 'Paid so far'}</small>
                <b>{tk(verified.reduce((sum, payment) => sum + payment.amount, 0))}</b>
                <small>
                  {verified.length} verified payment{verified.length === 1 ? '' : 's'}
                </small>
              </div>
              <div>
                <small>Next deadline</small>
                <b>{next ? dateLabel(next.due) : '—'}</b>
                <small
                  className={
                    next && daysUntil(next.due) < 0
                      ? '[.finance-stats_small&]:text-bad [.finance-balance_b&]:text-bad'
                      : ''
                  }
                >
                  {next
                    ? daysUntil(next.due) < 0
                      ? `Overdue by ${-daysUntil(next.due)} days`
                      : `${daysUntil(next.due)} days left`
                    : 'All clear'}
                </small>
              </div>
            </div>
            {alumni && (
              <section className={financePanel}>
                <header>
                  <span>Contribute</span>
                  <small>Any amount</small>
                </header>
                <article className="finance-invoice">
                  <div>
                    <h3>Support the club</h3>
                    <p className="finance-mono">No fixed amount, no invoice.</p>
                  </div>
                  <div className={financeInvoiceActionCls}>
                    <button
                      className="btn sm finance-pay-btn"
                      onClick={() =>
                        setPaymentInvoice({ id: 'GIFT', label: CONTRIBUTION, amount: 0, due: '' })
                      }
                    >
                      <span>Contribute</span>
                      <b aria-hidden="true">→</b>
                    </button>
                  </div>
                </article>
              </section>
            )}
            {setsFee && <Fees />}
            {canFully(s.roles, 'finance.wallets') && <PaymentMethods />}
            <div className="dues-row">
              <section className={financePanel}>
                <header>
                  <span>Invoices</span>
                  <small>
                    {invoices.length} invoice{invoices.length === 1 ? '' : 's'}
                  </small>
                </header>
                {invoices.length ? (
                  invoices.map((invoice) => {
                    const payment = s.pay[invoice.id];
                    const canPay = owes(s.pay, invoice.id);
                    const invoiceState =
                      payment?.status === 'verified' || payment?.status === 'waived'
                        ? 'paid'
                        : payment?.status === 'pending'
                          ? 'pending'
                          : daysUntil(invoice.due) < 0
                            ? 'over'
                            : '';
                    return (
                      <article className={`finance-invoice ${invoiceState}`} key={invoice.id}>
                        <div>
                          <h3>{invoice.label}</h3>
                          <p>
                            <StatusTag status={payment?.status ?? 'due'} due={invoice.due} />{' '}
                            <span className="finance-mono">
                              {invoice.id} · Due {dateLabel(invoice.due)}
                            </span>
                          </p>
                        </div>
                        <div className={financeInvoiceActionCls}>
                          <strong>{tk(invoice.amount)}</strong>
                          {canPay ? (
                            <button
                              className="btn sm finance-pay-btn"
                              onClick={() => setPaymentInvoice(invoice)}
                            >
                              <span>Pay {tk(invoice.amount)}</span>
                              <b aria-hidden="true">→</b>
                            </button>
                          ) : (
                            <small>
                              {payment?.status === 'pending' ? 'Being checked' : 'Settled'}
                            </small>
                          )}
                        </div>
                      </article>
                    );
                  })
                ) : (
                  <p className="text-mut leading-[1.6]">No invoices right now.</p>
                )}
              </section>
              {!alumni && !me.system && <DuesAside invoices={invoices} />}
            </div>
            <section className={financePanel}>
              <header>
                <span>Payment history</span>
                <small>
                  {payments.length} payment{payments.length === 1 ? '' : 's'}
                </small>
              </header>
              {payments.length ? (
                <div className="overflow-x-auto max-[721px]:[&_table]:min-w-170">
                  <table className="finance-table w-full border-collapse min-w-[680px] max-[721px]:min-w-[680px]">
                    <thead>
                      <tr>
                        <th>No.</th>
                        <th>For</th>
                        <th>Date</th>
                        <th>Via</th>
                        <th>Trx ID</th>
                        <th className="right">Amount</th>
                        <th className="right">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((payment) => (
                        <tr key={payment.id}>
                          <td className="finance-mono">RCP-{payment.id}</td>
                          <td>{payment.label}</td>
                          <td>
                            {new Date(payment.at).toLocaleDateString('en-GB', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </td>
                          <td>{payment.via}</td>
                          <td className="finance-mono">{payment.trx}</td>
                          <td className="right finance-mono">{tk(payment.amount)}</td>
                          <td className="right">
                            {payment.status === 'verified' && payment.label !== CONTRIBUTION ? (
                              <button
                                className="[all:unset] [border-bottom:1px_solid_var(--line2)] [&&]:cursor-pointer [font:600_11px_var(--f-label)] [&&]:uppercase hover:text-acc hover:border-acc"
                                onClick={() => setReceipt(String(payment.id))}
                              >
                                Receipt ↗
                              </button>
                            ) : (
                              <StatusTag status={payment.status} />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-mut leading-[1.6]">
                  No payments yet. Your receipts will appear here once the Treasurer verifies a
                  payment.
                </p>
              )}
              {receiptPayment && (
                <Receipt
                  id={`RCP-${receiptPayment.id}`}
                  label={receiptPayment.label}
                  amount={receiptPayment.amount}
                  date={receiptPayment.at.slice(0, 10)}
                  via={receiptPayment.via}
                  onClose={() => setReceipt(null)}
                />
              )}
            </section>
          </div>
        ) : officer.includes(tab) ? (
          <OfficerPanel tab={tab} />
        ) : (
          <div className="fin-tr [display:grid] gap-6">
            <div className="py-2.5 px-3.5 flex items-center gap-2.5 border border-dashed border-line2 bg-panel [&_span:last-child]:text-mut [&_span:last-child]:[font:11px_var(--f-label)] [&_span:last-child]:tracking-[0.06em] [&_span:last-child]:uppercase">
              <span className="tag">Partly sample</span>
              <span>
                Everything here is real except the fund's opening balance, which is sample data
              </span>
            </div>
            <div className="[display:grid] grid-cols-[minmax(300px,420px)_1fr] gap-6 max-[901px]:grid-cols-[1fr]">
              <section className="finance-balance">
                <small>Club fund balance</small>
                <strong>
                  <CountUp to={fundTotal} />
                </strong>
                <div>
                  <span>Incoming this term</span>
                  <b className="green">+{tk(term.incoming)}</b>
                </div>
                <div>
                  <span>Spent this term</span>
                  <b className="[.finance-stats_small&]:text-bad [.finance-balance_b&]:text-bad">
                    −{tk(term.spent)}
                  </b>
                </div>
                <i aria-hidden>৳</i>
              </section>
              <section className={financePanel}>
                <header>
                  <span>Money in vs. money out</span>
                  <small>Last 6 months</small>
                </header>
                <div className="px-2 pt-5 pb-0 flex h-55 gap-7 items-end border-b border-b-line2">
                  {term.flow.map((m, i) => (
                    <div
                      style={{ '--d': `${i * 0.08}s` } as React.CSSProperties}
                      className="flex flex-1 flex-col justify-end h-full min-w-0 gap-2.5 text-center [&>div]:flex [&>div]:h-full [&>div]:items-end [&>div]:justify-center [&>div]:gap-1.5 [&_i]:block [&_i]:w-[min(46px,40%)] [&_i]:min-h-[3px] [&_i]:[background:var(--acc)] [&_i.out]:[background:var(--ink)] [&_small]:[font:11px_var(--f-label)] [&_small]:text-dim"
                      key={m.month}
                    >
                      <div>
                        <i
                          style={{ height: `${(m.in / flowMax) * 100}%` }}
                          title={`In: ${tk(m.in)}`}
                        />
                        <i
                          className="out"
                          style={{ height: `${(m.out / flowMax) * 100}%` }}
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
              </section>
            </div>
            <section className={financePanel}>
              <header>
                <span>Spending this term, by category</span>
                <small>{tk(categories.reduce((sum, item) => sum + item.value, 0))}</small>
              </header>
              <div className="finance-categories">
                {categories.length ? (
                  categories.map((item, i) => (
                    <button
                      type="button"
                      style={{ '--d': `${i * 0.08}s` } as React.CSSProperties}
                      className={cat === item.name ? 'selected' : ''}
                      key={item.name}
                      aria-pressed={cat === item.name}
                      onClick={() => setCat(cat === item.name ? 'all' : item.name)}
                    >
                      <span>{item.name}</span>
                      <i>
                        <b style={{ width: `${item.percent}%` }} />
                      </i>
                      <small>{item.value ? tk(item.value) : ''}</small>
                      <small>{item.percent}%</small>
                    </button>
                  ))
                ) : (
                  <p className="text-mut leading-[1.6]">No approved expenses this term.</p>
                )}
              </div>
              <p className="mx-2.5 mt-2.5 mb-0 text-dim [font:11px_var(--f-label)] tracking-[0.04em] uppercase">
                Select a category to filter the ledger below.
              </p>
            </section>
            <section className={financePanel}>
              <div className="exp-head">
                <span className="exp-title">
                  {view === 'list'
                    ? `All expenses · ${filteredLedger.length} shown`
                    : `Expenses by ${view}`}
                </span>
                <div className="exp-view" role="group" aria-label="View">
                  {(['list', 'week', 'month', 'year'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={view === v}
                      onClick={() => setView(v)}
                    >
                      {v === 'list'
                        ? 'List'
                        : v === 'week'
                          ? 'Weekly'
                          : v === 'month'
                            ? 'Monthly'
                            : 'Yearly'}
                    </button>
                  ))}
                </div>
                {view === 'list' && (
                  <label className="exp-search">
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
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      type="search"
                      placeholder="Search expenses"
                      aria-label="Search expenses"
                    />
                  </label>
                )}
                <select
                  className="exp-cat"
                  aria-label="Category"
                  value={cat}
                  onChange={(e) => setCat(e.target.value)}
                >
                  <option value="all">All categories</option>
                  {[
                    ...new Set([...categories.map((c) => c.name), ...(cat === 'all' ? [] : [cat])]),
                  ].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              {view === 'list' ? (
                <div className="overflow-x-auto max-[721px]:[&_table]:min-w-170">
                  <table className="finance-table w-full border-collapse min-w-[680px] max-[721px]:min-w-[680px]">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Description</th>
                        <th>Category</th>
                        <th>Approved by</th>
                        <th className="right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLedger.map((item, i) => (
                        <tr
                          key={i}
                          style={{ '--d': `${Math.min(i, 12) * 0.03}s` } as React.CSSProperties}
                        >
                          <td className="finance-mono">{fmtDate(item.date)}</td>
                          <td>
                            <b>{item.what}</b>
                          </td>
                          <td>
                            <CatTag cat={item.cat} />
                          </td>
                          <td>{item.by ?? '—'}</td>
                          <td className="right finance-mono">{tk(item.amount)}</td>
                        </tr>
                      ))}
                      {!filteredLedger.length && (
                        <tr>
                          <td colSpan={5} className="text-mut leading-[1.6]">
                            {ledger.length
                              ? 'No expenses match.'
                              : 'No approved expenses this term.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <ExpensePeriods by={view} cat={cat} />
              )}
            </section>
          </div>
        )}
      </div>
      {paymentInvoice && (
        <PaymentModal invoice={paymentInvoice} onClose={() => setPaymentInvoice(null)} />
      )}
    </Page>
  );
}
