'use client';
// Run → Desk: what waits on this officer. The tabs and who sees them are the old Admin page's, unchanged.
import '@/components/app/ops.css';
import { can, canFully, type Applicant } from '@fecpc/contracts';
import { useTab } from '@/lib/useTab';
import { Denied, Page } from '@/components/app/Shell';
import { useStore } from '@/components/app/Store';
import { DeskInbox, useInbox } from '@/components/app/admin/DeskInbox';
import { Recruit } from '@/components/app/admin/Recruit';
import { ProfileRequests } from '@/components/app/admin/ProfileRequests';
import { XpRates } from '@/components/app/admin/XpRates';
import { OpsTabs } from '@/components/app/admin/parts';

const SLUGS = { Inbox: '', Recruit: 'recruit', 'Profile changes': 'profile-changes', XP: 'xp' };
type Tab = keyof typeof SLUGS;

export default function Desk({ applicants }: { applicants?: Applicant[] }) {
  const { s, office } = useStore();
  const inbox = useInbox();
  const caps = {
    apps: can(s.roles, 'application.approve'),
    roles: can(s.roles, 'roles.assign'),
    audit: can(s.roles, 'audit.view'),
    exp: can(s.roles, 'data.export'),
    edit: canFully(s.roles, 'member.editDetails'),
  };
  const [tab, setTab] = useTab('/run/desk', SLUGS);
  if (!Object.values(caps).some(Boolean))
    return (
      <Page title="Desk">
        <Denied need="an executive role (Secretary, Treasurer, President or Super Admin)" />
      </Page>
    );
  const tabs: [Tab, number, boolean?][] = [
    ['Inbox', inbox.total, inbox.total > 0],
    ...(caps.apps ? [['Recruit', inbox.appsN] as [Tab, number]] : []),
    ...(caps.edit
      ? [['Profile changes', office.profileRequests?.length ?? 0] as [Tab, number]]
      : []),
    ...(s.role === 'super_admin' ? [['XP', 0] as [Tab, number]] : []),
  ];
  const cur = (tabs.some(([t]) => t === tab) ? tab : 'Inbox') as Tab;
  return (
    <Page
      title={
        cur === 'Inbox' ? (
          <>
            {inbox.total
              ? `${inbox.total} decision${inbox.total === 1 ? ' waits' : 's wait'}`
              : 'All caught up'}
            <span className="acc">.</span>
          </>
        ) : (
          <>
            {cur}
            <span className="acc">.</span>
          </>
        )
      }
    >
      <div className="ws">
        <OpsTabs tabs={tabs} value={cur} onChange={(t) => setTab(t)} label="Desk sections" />
        {cur === 'Inbox' && <DeskInbox go={(t) => setTab(t as Tab)} exp={!!caps.exp} />}
        {cur === 'Recruit' && <Recruit initial={applicants} />}
        {cur === 'Profile changes' && <ProfileRequests />}
        {cur === 'XP' && <XpRates />}
      </div>
    </Page>
  );
}
