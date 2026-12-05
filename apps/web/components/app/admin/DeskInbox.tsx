'use client';
// Run → Desk → Inbox: every decision waiting on this officer, from the live state. Each section shows only when
// the server sent its data, which it does only to roles that may act on it.
import Link from 'next/link';
import { APPROVAL_THRESHOLD } from '@fecpc/content/member-area';
import { can, PROFILE_FIELDS, rankFor } from '@fecpc/contracts';
import { useStore } from '@/components/app/Store';
import { MemberFace } from '@/components/app/shared/MemberFace';
import { useOpenProfile } from '@/components/app/shared/ProfileProvider';
import { useConfirm } from '@/components/app/shared/PromptDialog';
import { fmtDate } from '@fecpc/content/site';
import { useDecideApplicants } from './Recruit';
import { useDecideRequest } from './ProfileRequests';
import { ago } from './parts';

const tk = (n: number) => '৳' + Math.round(Math.abs(n)).toLocaleString('en-US');
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const fieldName = Object.fromEntries(PROFILE_FIELDS) as Record<string, string>;

/** How many decisions wait on this officer, for the page title and the tab count. */
export function useInbox() {
  const { s, me, office } = useStore();
  const today = new Date().toLocaleDateString('en-CA');
  const approve = can(s.roles, 'expense.approve');
  // The newest three pending; how many wait in all is `appsN`.
  const apps = office.recruit?.latest ?? [];
  const appsN = office.recruit?.pending ?? 0;
  const reqs = office.profileRequests ?? [];
  // The same rule as Finance → Expenses: pending ones, and passed-up ones for a full approver.
  const exps = approve
    ? (office.expenses ?? []).filter(
        (x) => x.status === 'pending' || (x.status === 'sent to President' && approve === true),
      )
    : [];
  const pays = (office.queue ?? []).filter((q) => q.status === 'pending' && !q.mine);
  const late = (office.ops?.tasks ?? []).filter((t) => t.due && t.due < today && t.col !== 'Done');
  const failed = office.mail?.failed ?? [];
  const total =
    appsN +
    reqs.length +
    exps.filter((x) => x.by !== me.id).length +
    pays.length +
    late.length +
    failed.length;
  return { apps, appsN, reqs, exps, pays, late, failed, total, approve };
}

export function DeskInbox({ go, exp }: { go: (tab: string) => void; exp: boolean }) {
  const { me, act, office, who, term, fundTotal, counts } = useStore();
  const sure = useConfirm();
  const openProfile = useOpenProfile();
  const decideApps = useDecideApplicants();
  const decideReq = useDecideRequest();
  const { apps, appsN, reqs, exps, pays, late, failed, total } = useInbox();
  const p = office.people;
  const dues = office.dues;

  return (
    <div className="ws-dgrid ws-fade">
      <div>
        {total === 0 && (
          <div className="ws-card ws-allclear">
            <svg
              width="56"
              height="56"
              viewBox="0 0 64 64"
              fill="none"
              stroke="var(--ws-good)"
              strokeWidth="3"
              aria-hidden="true"
            >
              <circle cx="32" cy="32" r="25" />
              <path d="M21 33l7 7 15-16" />
            </svg>
            <b>Nothing waits on you</b>
            <span className="ws-help">New decisions land here first</span>
          </div>
        )}

        {apps.length > 0 && (
          <Sect
            dot="var(--acc)"
            title="Applications"
            n={appsN}
            side={<GoBtn onClick={() => go('Recruit')}>Review all →</GoBtn>}
          >
            {apps.slice(0, 3).map((a) => (
              <div key={a.id} className="ws-qrow">
                <MemberFace
                  name={a.name}
                  size={32}
                  url={a.photo ? `/api/recruit/photo/${a.id}` : null}
                />
                <div className="min-w-0">
                  <b>{a.name}</b>{' '}
                  <span className="ws-help">
                    · {a.dept} · B{a.batch}
                  </span>
                  {a.why && <div className="quote">“{a.why}”</div>}
                </div>
                <div className="ws-acts">
                  <button className="btn xs" onClick={() => decideApps([a], 'accepted')}>
                    Accept
                  </button>
                  <button className="btn xs line" onClick={() => decideApps([a], 'declined')}>
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </Sect>
        )}

        {reqs.length > 0 && (
          <Sect
            dot="#8F1A8F"
            title="Profile changes"
            n={reqs.length}
            side={<GoBtn onClick={() => go('Profile changes')}>Details →</GoBtn>}
          >
            {reqs.map((r) => (
              <div key={r.id} className="ws-qrow">
                <MemberFace id={r.user} name={r.name} size={32} />
                <div className="min-w-0">
                  <b>{r.name}</b> <span className="ws-help">· {ago(r.at)}</span>
                  <div className="meta">
                    changes{' '}
                    {Object.keys(r.changes)
                      .map((k) => fieldName[k] ?? k)
                      .join(', ')}
                  </div>
                </div>
                <div className="ws-acts">
                  <button className="btn xs" onClick={() => decideReq(r, 'approved')}>
                    Approve
                  </button>
                  <button className="btn xs line" onClick={() => go('Profile changes')}>
                    Review
                  </button>
                </div>
              </div>
            ))}
          </Sect>
        )}

        {exps.length > 0 && (
          <Sect
            dot="var(--ws-good)"
            title="Expenses"
            n={exps.filter((x) => x.by !== me.id).length}
            side={
              <small>
                ≤ {tk(APPROVAL_THRESHOLD)} one officer · above needs the President · never your own
              </small>
            }
          >
            {exps.map((x) => {
              const big = x.amount > APPROVAL_THRESHOLD,
                mine = !big || x.status === 'sent to President';
              return (
                <div key={x.id} className="ws-qrow">
                  <span className="ws-qico" style={{ color: 'var(--ws-good)' }}>
                    ৳
                  </span>
                  <div className="min-w-0">
                    <b>{x.what}</b> <span className="mono">· {tk(x.amount)}</span>
                    <div className="meta">
                      {x.id} · {x.name}
                      {x.event ? ` · ${x.event}` : ''}
                      {x.status === 'sent to President' && (
                        <span style={{ color: 'var(--ws-good)' }}>
                          {' '}
                          · passed up for a second decision
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="ws-acts">
                    {x.by === me.id ? (
                      <span className="ws-tag info">Yours · another officer decides</span>
                    ) : mine ? (
                      <>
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
                      </>
                    ) : (
                      <button
                        className="btn xs line"
                        onClick={() =>
                          act('decide', { kind: 'expense', id: x.id, to: 'sent to President' })
                        }
                      >
                        Approve · needs 2nd
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </Sect>
        )}

        {pays.length > 0 && (
          <Sect
            dot="var(--tone-info, var(--dim))"
            title="Payments"
            n={pays.length}
            side={<GoLink href="/run/treasury">Treasury →</GoLink>}
          >
            <div className="ws-qrow">
              <span className="ws-qico" style={{ color: 'var(--tone-info, var(--dim))' }}>
                <Clock />
              </span>
              <div>
                <b>
                  {pays.length} payment{pays.length === 1 ? '' : 's'} to verify
                </b>
                <div className="meta">
                  oldest sent{' '}
                  {fmtDate(
                    pays
                      .map((q) => q.at)
                      .sort()[0]!
                      .slice(0, 10),
                  )}{' '}
                  · {tk(pays.reduce((n, q) => n + q.amount, 0))} in all
                </div>
              </div>
              <div className="ws-acts">
                <Link className="btn xs" href="/run/treasury">
                  Verify
                </Link>
              </div>
            </div>
          </Sect>
        )}

        {failed.length > 0 && (
          <Sect
            dot="var(--ws-bad)"
            title="Emails failed"
            n={failed.length}
            side={<GoBtn onClick={() => go('Recruit')}>Retry →</GoBtn>}
          >
            {failed.slice(0, 3).map((m) => (
              <div key={m.id} className="ws-qrow">
                <span className="ws-qico" style={{ color: 'var(--ws-bad)' }}>
                  @
                </span>
                <div className="min-w-0">
                  <b>{m.subject}</b>
                  <div className="meta">
                    to {m.to}
                    {m.error ? ` · ${m.error}` : ''}
                  </div>
                </div>
                <span />
              </div>
            ))}
          </Sect>
        )}

        {late.length > 0 && (
          <Sect
            dot="var(--ws-bad)"
            title="Overdue tasks"
            n={late.length}
            side={<GoLink href="/run/workspace">Board →</GoLink>}
          >
            {late.map((t) => (
              <div key={t.id} className="ws-qrow">
                <span className="ws-qico" style={{ color: 'var(--ws-bad)' }}>
                  !
                </span>
                <div className="min-w-0">
                  <b>{t.title}</b>
                  <div className="meta">
                    <span style={{ color: 'var(--ws-bad)' }}>due {fmtDate(t.due!)}</span> ·{' '}
                    {t.who ? who(t.who).name : 'nobody on it'}
                  </div>
                </div>
                <div className="ws-acts">
                  <Link className="btn xs line" href="/run/workspace">
                    Open
                  </Link>
                </div>
              </div>
            ))}
          </Sect>
        )}
      </div>

      <aside className="ws-aside">
        {p && (
          <section className="ws-card p-[16px_18px]">
            <h2 className="label m-0 mb-3">Club pulse</h2>
            <div className="ws-pulse">
              {(
                [
                  ['Active', p.active, `${p.invited} invited · ${counts.alumniCount} alumni`],
                  ['CF linked', `${pct(p.linked, p.active)}%`, `${p.linked} of ${p.active}`],
                  ['Solving daily', p.daily, 'on a streak'],
                  ['Median', p.median || '—', p.median ? rankFor(p.median).title : 'nobody rated'],
                ] as const
              ).map(([k, v, sub]) => (
                <div key={k}>
                  <div className="k">{k}</div>
                  <div className="v">{v}</div>
                  <div className="s">{sub}</div>
                </div>
              ))}
            </div>
            {p.unlinked.length > 0 && (
              <div className="mt-3.5 pt-3 [border-top:1px_solid_var(--line)] text-[14px]">
                No Codeforces handle:{' '}
                {p.unlinked.slice(0, 4).map((m, i) => (
                  <span key={m.id}>
                    {i > 0 && ', '}
                    <button
                      className="link [background:none] [border:0] p-0 cursor-pointer"
                      onClick={(e) => openProfile(m.id, e.currentTarget)}
                    >
                      {m.name}
                    </button>
                  </span>
                ))}
                {p.unlinked.length > 4 && ` and ${p.unlinked.length - 4} more`}
              </div>
            )}
          </section>
        )}

        {dues && (
          <section className="ws-card p-[16px_18px]">
            <h2 className="label m-0 mb-3">Money · this term</h2>
            <div className="ws-pulse">
              {(
                [
                  [
                    'Dues paid',
                    `${dues.term.paid}/${dues.term.of}`,
                    `${dues.term.waiting} to verify`,
                  ],
                  [
                    'Post dues',
                    `${dues.post.paid}/${dues.post.of}`,
                    `${dues.post.waiting} to verify`,
                  ],
                  ['In / out', tk(term.incoming), `−${tk(term.spent)} spent`],
                  ['Fund', tk(fundTotal), `${tk(dues.gifts.amount)} from alumni`],
                ] as const
              ).map(([k, v, sub]) => (
                <div key={k}>
                  <div className="k">{k}</div>
                  <div className="v">{v}</div>
                  <div className="s">{sub}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        {office.suggestions && (
          <section className="ws-card">
            <h2 className="label m-0 p-[14px_16px_6px]">
              Anonymous suggestions · {office.suggestions.length}
            </h2>
            {office.suggestions.slice(0, 8).map((m, i) => (
              <div key={i} className="ws-sugg">
                {m.body}
                <small>{fmtDate(m.at.slice(0, 10))}</small>
              </div>
            ))}
            {office.suggestions.length === 0 && (
              <p className="ws-help p-[8px_16px_16px]">No suggestions yet</p>
            )}
          </section>
        )}

        {exp && <ExportTile />}
      </aside>
    </div>
  );
}

function Sect({
  dot,
  title,
  n,
  side,
  children,
}: {
  dot: string;
  title: string;
  n: number;
  side?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="ws-dsec" aria-label={title}>
      <header>
        <span className="ws-dot" style={{ background: dot }} />
        <h3>
          {title} <span>· {n}</span>
        </h3>
        {side}
      </header>
      {children}
    </section>
  );
}
const GoBtn = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
  <button className="btn xs ghost" onClick={onClick}>
    {children}
  </button>
);
const GoLink = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link className="btn xs ghost" href={href}>
    {children}
  </Link>
);
const Clock = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
);

function ExportTile() {
  const { toast } = useStore();
  const download = async () => {
    const res = await fetch('/api/export/members');
    if (!res.ok) return toast((await res.json()).error ?? 'The export failed.', 'bad');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = 'members.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <section className="ws-card p-[14px_16px] flex flex-row items-center gap-2.5">
      <div className="flex-1">
        <div className="font-semibold text-[14px]">Member list</div>
        <div className="ws-help">CSV · logged in the audit log</div>
      </div>
      <button className="btn xs line" onClick={download}>
        Export
      </button>
    </section>
  );
}
