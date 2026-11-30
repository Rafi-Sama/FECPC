'use client';
import { useState } from 'react';
import { useTab } from '@/lib/useTab';
import { Denied, Page, Seg } from '@/components/app/Shell';
import { useStore } from '@/components/app/Store';
import { can, canFully, matrix, roleName, roles, type Cap, type Role } from '@fecpc/contracts';
import { AdminExtra } from '@/components/app/admin/AdminExtra';
import { Recruit } from '@/components/app/admin/Recruit';
import { ProfileRequests } from '@/components/app/admin/ProfileRequests';
import { AuditLog } from '@/components/app/admin/AuditLog';
import { Dashboard } from '@/components/app/admin/Dashboard';
import { XpRates } from '@/components/app/admin/XpRates';

import { CAP_GROUPS, permissionMatrix } from '@/components/app/admin/ui';

const SLUGS: Record<string, string> = {
  Dashboard: '',
  Recruit: 'recruit',
  Members: 'members',
  Requests: 'requests',
  Permissions: 'permissions',
  'Audit log': 'audit-log',
  XP: 'xp',
};

/** One matrix cell: a green tick for full authority, a word for a partial grant, a faint dash for none. */
function Grant({ v }: { v: unknown }) {
  if (v === true)
    return (
      <b className="pm-yes" aria-label="full">
        ✓
      </b>
    );
  if (v) return <span className="pm-part">{String(v)}</span>;
  return (
    <span className="pm-no" aria-label="none">
      –
    </span>
  );
}

export default function Admin() {
  const { s } = useStore();
  const caps = {
    apps: can(s.roles, 'application.approve'),
    roles: can(s.roles, 'roles.assign'),
    audit: can(s.roles, 'audit.view'),
    exp: can(s.roles, 'data.export'),
    edit: canFully(s.roles, 'member.editDetails'),
  };
  const tabs = [
    'Dashboard',
    ...(caps.apps ? ['Recruit'] : []),
    ...(caps.apps || caps.roles ? ['Members'] : []),
    ...(caps.edit ? ['Requests'] : []),
    'Permissions',
    ...(caps.audit ? ['Audit log'] : []),
    ...(s.role === 'super_admin' ? ['XP'] : []),
  ];
  const [tab, setTab] = useTab('/run/admin', SLUGS);
  const [focus, setFocus] = useState<Role>(s.role);
  if (!Object.values(caps).some(Boolean))
    return (
      <Page title="Admin panel">
        <Denied need="an executive role (Secretary, Treasurer, President or Super Admin)" />
      </Page>
    );
  const cur = tabs.includes(tab) ? tab : 'Dashboard';
  return (
    <Page
      title={
        <>
          {cur}
          <span className="acc">.</span>
        </>
      }
      aside={<Seg tabs={tabs} value={cur} onChange={setTab} label="Admin sections" />}
    >
      {cur === 'Dashboard' && <Dashboard go={setTab} exp={!!caps.exp} />}
      {cur === 'Recruit' && <Recruit />}
      {cur === 'XP' && <XpRates />}
      {cur === 'Requests' && <ProfileRequests />}
      {cur === 'Permissions' && (
        <div className="stack">
          <div className="pm-legend" aria-label="Legend">
            <span>
              <Grant v /> full
            </span>
            <span>
              <Grant v="scope" /> only their own items
            </span>
            <span>
              <Grant v="view" /> read only
            </span>
            <span>
              <Grant v="propose" /> starts a decision a second officer finishes
            </span>
          </div>
          {/* Phones show one role's column at a time. */}
          <label className="field hidden max-[640px]:flex">
            <span className="label">Role</span>
            <select
              className="input"
              value={focus}
              onChange={(e) => setFocus(e.target.value as Role)}
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {roleName[r]}
                </option>
              ))}
            </select>
          </label>
          <div className="scroll-x">
            <table className={permissionMatrix}>
              <thead>
                <tr>
                  <th>Capability</th>
                  {roles.map((r) => (
                    <th
                      key={r}
                      className={`${r === s.role ? 'me' : ''} ${r === focus ? '' : 'max-[640px]:hidden'}`}
                    >
                      {roleName[r]}
                    </th>
                  ))}
                </tr>
              </thead>
              {CAP_GROUPS.map(([group, prefixes]) => (
                <tbody key={group}>
                  <tr className="pm-group">
                    <th colSpan={roles.length + 1}>{group}</th>
                  </tr>
                  {(Object.keys(matrix) as Cap[])
                    .filter((c) => prefixes.includes(c.split('.')[0]!))
                    .map((c) => (
                      <tr key={c}>
                        <td>{matrix[c].label}</td>
                        {roles.map((r) => (
                          <td
                            key={r}
                            className={`${r === s.role ? 'me' : ''} ${r === focus ? '' : 'max-[640px]:hidden'}`}
                          >
                            <Grant v={can(r, c)} />
                          </td>
                        ))}
                      </tr>
                    ))}
                </tbody>
              ))}
            </table>
          </div>
          <p className="body text-mut">Posts are assigned from a member&apos;s ⋯ menu.</p>
        </div>
      )}
      {cur === 'Audit log' && <AuditLog />}
      <AdminExtra tab={cur} />
    </Page>
  );
}
