'use client';
// Run → People: accounts, who can do what, and the audit log. The tabs and who sees them are the old Admin page's.
import '@/components/app/ops.css';
import { can, canFully, roles } from '@fecpc/contracts';
import { useTab } from '@/lib/useTab';
import { Denied, Page } from '@/components/app/Shell';
import { useStore } from '@/components/app/Store';
import { Members, Permissions } from '@/components/app/admin/People';
import { AuditLog } from '@/components/app/admin/AuditLog';
import { OpsTabs } from '@/components/app/admin/parts';

const SLUGS = { Members: '', Permissions: 'permissions', 'Audit log': 'audit-log' };
type Tab = keyof typeof SLUGS;

export default function People() {
  const { s, members } = useStore();
  const caps = {
    apps: can(s.roles, 'application.approve'),
    roles: can(s.roles, 'roles.assign'),
    audit: can(s.roles, 'audit.view'),
    exp: can(s.roles, 'data.export'),
    edit: canFully(s.roles, 'member.editDetails'),
  };
  const [tab, setTab] = useTab('/run/people', SLUGS);
  if (!Object.values(caps).some(Boolean))
    return (
      <Page title="People">
        <Denied need="an executive role (Secretary, Treasurer, President or Super Admin)" />
      </Page>
    );
  const tabs: [Tab, number][] = [
    ...(caps.apps || caps.roles ? [['Members', members.length] as [Tab, number]] : []),
    ['Permissions', roles.filter((r) => r !== 'super_admin').length],
    ...(caps.audit ? [['Audit log', 0] as [Tab, number]] : []),
  ];
  const cur = (tabs.some(([t]) => t === tab) ? tab : tabs[0]![0]) as Tab;
  const active = members.filter((m) => !m.suspended && !m.is_alumni).length;
  return (
    <Page
      title={
        <>
          {cur === 'Members'
            ? `${active} members`
            : cur === 'Permissions'
              ? 'Who can do what'
              : 'Audit log'}
          <span className="acc">.</span>
        </>
      }
    >
      <div className="ws">
        <OpsTabs tabs={tabs} value={cur} onChange={(t) => setTab(t)} label="People sections" />
        {cur === 'Members' && <Members />}
        {cur === 'Permissions' && <Permissions />}
        {cur === 'Audit log' && <AuditLog />}
      </div>
    </Page>
  );
}
