'use client';
// Run → Treasury: payments, expenses, member dues, members' messages and the club fund, for the Treasurer and the
// President. The tabs and their pieces are in components/app/finance/treasury.tsx.
import '@/components/app/ops.css';
import { useState } from 'react';
import { can, isCommittee } from '@fecpc/contracts';
import { fmtDate } from '@fecpc/content/site';
import { useTab } from '@/lib/useTab';
import { Page } from '@/components/app/Shell';
import { useStore } from '@/components/app/Store';
import { OpsTabs } from '@/components/app/admin/parts';
import { MessagesTab, useThreads } from '@/components/app/finance/Chat';
import {
  AboutMember,
  ClubFund,
  Expenses,
  MemberDues,
  Payments,
  RequestExpense,
  tk,
  useExpenseRules,
  usePayState,
  type Go,
  type XF,
} from '@/components/app/finance/treasury';

const SLUGS = {
  Payments: '',
  Expenses: 'expenses',
  'Member dues': 'member-dues',
  Messages: 'messages',
  'Club fund': 'club-fund',
};
type Tab = keyof typeof SLUGS;
const QUICK = ['Checking it now', 'Verified, see My dues', 'Please send the transaction ID'];

export default function Treasury() {
  const { s, office, fundTotal } = useStore();
  const [asked, setTab] = useTab('/run/treasury', SLUGS);
  const verify = can(s.roles, 'payments.verify');
  const approve = can(s.roles, 'expense.approve');
  const stateOf = usePayState();
  const { canAct } = useExpenseRules();
  const threads = useThreads();
  const [thread, setThread] = useState<{ id: string; name: string } | null>(null);
  const [xf, setXf] = useState<XF | undefined>();
  const [asking, setAsking] = useState(false);

  const waiting = (office.queue ?? []).filter((q) => stateOf(q) === 'waiting' && !q.mine);
  const forMe = (office.expenses ?? []).filter(canAct);
  const dues = office.dues?.members ?? [];
  const overdue = dues.filter((m) => m.overdue > 0);
  const unread = (threads.rows ?? []).filter((r) => r.unread > 0).length;
  const accounts = office.fund?.accounts.length ?? 0;

  const tabs: [Tab, number, boolean?][] = [
    ...(verify ? [['Payments', waiting.length, true] as [Tab, number, boolean]] : []),
    ...(approve ? [['Expenses', forMe.length, true] as [Tab, number, boolean]] : []),
    ['Member dues', overdue.length],
    ...(verify ? [['Messages', unread, true] as [Tab, number, boolean]] : []),
    ['Club fund', 0],
  ];
  const cur = (tabs.some(([t]) => t === asked) ? asked : tabs[0]![0]) as Tab;
  const go: Go = (t, o) => {
    if (o?.thread) setThread(o.thread);
    if (o?.xf) setXf(o.xf);
    setTab(t as Tab);
  };
  const oldest = waiting
    .map((q) => q.at)
    .sort()[0]
    ?.slice(0, 10);
  const since = overdue
    .map((m) => m.since)
    .filter(Boolean)
    .sort()[0];

  return (
    <Page
      title={
        <>
          Treasury<span className="acc">.</span>
        </>
      }
      aside={
        isCommittee(s.roles) && (
          <button className="btn sm b" onClick={() => setAsking(true)}>
            + Request an expense
          </button>
        )
      }
    >
      <div className="ws">
        <div className="ws-strip">
          {verify && (
            <button onClick={() => go('Payments')}>
              <span className="label">Payments to check</span>
              <span className="v">{waiting.length}</span>
              <span className="ws-help">
                {oldest ? `oldest ${fmtDate(oldest)}` : 'none waiting'}
              </span>
            </button>
          )}
          {approve && (
            <button onClick={() => go('Expenses', { xf: 'decide' })}>
              <span className="label">Expenses for you</span>
              <span className="v">{forMe.length}</span>
              <span className="ws-help">{tk(forMe.reduce((a, x) => a + x.amount, 0))} total</span>
            </button>
          )}
          <button onClick={() => go('Member dues')}>
            <span className="label">Owed to the club</span>
            <span className="v" style={overdue.length ? { color: 'var(--ws-bad)' } : undefined}>
              {tk(dues.reduce((a, m) => a + m.owed, 0))}
            </span>
            <span
              className="ws-help"
              style={overdue.length ? { color: 'var(--ws-bad)' } : undefined}
            >
              {overdue.length
                ? `${overdue.length} overdue${since ? ` since ${fmtDate(since)}` : ''}`
                : 'nobody overdue'}
            </span>
          </button>
          <button onClick={() => go('Club fund')}>
            <span className="label">Fund balance</span>
            <span className="v">{tk(fundTotal)}</span>
            <span className="ws-help">
              across {accounts} account{accounts === 1 ? '' : 's'}
            </span>
          </button>
        </div>

        <OpsTabs tabs={tabs} value={cur} onChange={(t) => go(t)} label="Treasury sections" />
        {cur === 'Payments' && <Payments go={go} />}
        {cur === 'Expenses' && <Expenses initial={xf} />}
        {cur === 'Member dues' && <MemberDues />}
        {cur === 'Messages' && (
          <MessagesTab
            threads={threads}
            start={thread}
            quick={QUICK}
            about={(id, name) => <AboutMember id={id} name={name} />}
          />
        )}
        {cur === 'Club fund' && <ClubFund />}
      </div>
      {asking && (
        <RequestExpense
          onClose={() => setAsking(false)}
          onSent={() => {
            setAsking(false);
            if (approve) go('Expenses', { xf: 'mine' });
          }}
        />
      )}
    </Page>
  );
}
