'use client';
import { ProfileLink } from '@/components/app/shared/ProfileProvider';
import { usePrompt, useConfirm } from '@/components/app/shared/PromptDialog';
import { SaveForm } from '@/components/app/SaveBar';
import { useState } from 'react';
import { useStore } from '../Store';
import { MemberFace } from '../shared/MemberFace';
import { useMore } from '@/components/site/More';
import {
  can,
  canFully,
  postName,
  postableRoles,
  posts,
  roleName,
  roles,
  type Post,
  type Role,
} from '@fecpc/contracts';

import { permissionMatrix } from '@/components/app/admin/ui';

const statuses = ['All', 'Active', 'Invited', 'Suspended'] as const;

// Every account and what this officer may do to it. The same rank rules are enforced by the API.
function Accounts() {
  const sure = useConfirm();
  const { s, me, act, members, postRoles } = useStore();
  const ask = usePrompt();
  const [q, setQ] = useState('');
  const [st, setSt] = useState<(typeof statuses)[number]>('All');
  const sa = s.role === 'super_admin',
    assign = canFully(s.roles, 'roles.assign'),
    approve = !!can(s.roles, 'application.approve');
  const status = (m: (typeof members)[number]) =>
    m.suspended ? 'Suspended' : m.pending ? 'Invited' : 'Active';
  const rows = members.filter(
    (m) =>
      (st === 'All' || status(m) === st) &&
      (m.name + m.handle + (m.email ?? '')).toLowerCase().includes(q.trim().toLowerCase()),
  );
  const [shown, more] = useMore(rows, 50);
  return (
    <div className="stack">
      <div className="row [--g:8px]">
        <input
          className="input flex-[1_1_220px] max-w-[360px]"

          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Name, handle or email"
          aria-label="Search accounts"
        />
        <div className="row [--g:8px] flex-nowrap overflow-x-auto max-w-full [scrollbar-width:none]">
          {statuses.map((x) => (
            <button
              key={x}
              className={`tag tab ${x === st ? 'on' : ''}`}
              aria-pressed={x === st}
              onClick={() => setSt(x)}
            >
              {x} · {x === 'All' ? members.length : members.filter((m) => status(m) === x).length}
            </button>
          ))}
        </div>
      </div>
      <div className="scroll-x">
        <table className="tbl cards max-[900px]:[&_thead]:hidden max-[900px]:block max-[900px]:w-full max-[900px]:[&_tbody]:block max-[900px]:[&_tbody]:w-full max-[900px]:[&_td]:block max-[900px]:[&_tr]:p-[14px_0] max-[900px]:[&_tr]:[border-bottom:1px_solid_var(--line2)] max-[900px]:[&_td]:p-[3px_0] max-[900px]:[&_td]:[border:0] max-[900px]:[&_td]:text-left max-[900px]:[&_td]:wrap-anywhere accounts">
          <thead>
            <tr>
              <th>Member</th>
              <th>Role · post</th>
              <th>Status</th>
              <th className="r">Actions</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((m) => {
              const role = m.roleKey ?? 'member',
                top = role === 'president' || role === 'super_admin',
                self = m.id === me.id,
                eff: Role[] = [role, ...((m.post && postRoles[m.post]) || [])],
                link =
                  !self &&
                  !m.suspended &&
                  (eff.every((r) => r === 'member')
                    ? approve || assign
                    : role === 'super_admin'
                      ? sa
                      : assign),
                suspend = !self && canFully(s.roles, 'member.deactivate') && (!top || sa),
                stat = status(m);
              return (
                <tr key={m.id}>
                  <td>
                    <span className="row [--g:10px] flex-nowrap">
                      <ProfileLink id={m.id} name={m.name}>
                        <MemberFace url={m.avatar_url} name={m.name} size={28} />
                      </ProfileLink>
                      <span>
                        <ProfileLink id={m.id} name={m.name}>
                          <strong>{m.name}</strong>
                        </ProfileLink>
                        <br />
                        <span className="label">
                          @{m.handle}
                          {m.email ? ` · ${m.email}` : ''}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td>
                    <span className="row [--g:6px]">
                      {sa && !self && role !== 'president' ? (
                        <select
                          className="input sm"
                          aria-label={`Role of ${m.name}`}
                          value={role}
                          onChange={async (e) => {
                            const to = e.target.value as Role;
                            const reason = await ask({
                              title: `Make ${m.name} ${roleName[to]}`,
                              label: 'Why? This goes in the audit log.',
                              minLength: 3,
                              confirmLabel: 'Change role',
                            });
                            if (reason) act('role', { user: m.id, role: to, reason });
                          }}
                        >
                          {/* The President changes only by appointment (below), never here. */}
                          {roles
                            .filter((r) => r !== 'president')
                            .map((r) => (
                              <option key={r} value={r}>
                                {roleName[r]}
                              </option>
                            ))}
                        </select>
                      ) : (
                        <span className="pill">{roleName[role]}</span>
                      )}
                      {assign && !self && !top ? (
                        <select
                          className="input sm"
                          aria-label={`Post of ${m.name}`}
                          value={m.post ?? ''}
                          onChange={(e) =>
                            act('post', { user: m.id, post: e.target.value || null })
                          }
                        >
                          <option value="">No post</option>
                          {posts.map((p) => (
                            <option key={p} value={p}>
                              {postName[p]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        m.post && <span className="label">{postName[m.post]}</span>
                      )}
                    </span>
                  </td>
                  <td>
                    <span
                      className={`pill ${stat === 'Active' ? 'ok' : stat === 'Suspended' ? 'bad' : 'warn'}`}
                    >
                      {stat}
                    </span>
                  </td>
                  <td className="r">
                    <span className="row [--g:6px] justify-end flex-nowrap">
                      {link && (
                        <button
                          className="btn xs line"
                          onClick={async () =>
                            (await sure(
                              `Create a new one-time ${m.pending ? 'invite' : 'password reset'} link for ${m.name}?`,
                            )) && act('invite', { user: m.id })
                          }
                        >
                          {m.pending ? 'Invite link' : 'Reset link'}
                        </button>
                      )}
                      {suspend && (
                        <button
                          className={`btn xs ${m.suspended ? '' : 'line danger'}`}
                          onClick={async () =>
                            (await sure(
                              m.suspended
                                ? `Reinstate ${m.name}?`
                                : `Suspend ${m.name}? They are signed out everywhere at once.`,
                            )) && act('suspend', { user: m.id, on: !m.suspended })
                          }
                        >
                          {m.suspended ? 'Reinstate' : 'Suspend'}
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {more}
      {rows.length === 0 && <p className="body">Nobody matches.</p>}
    </div>
  );
}

export function AdminExtra({ tab }: { tab: string }) {
  if (tab === 'Members') return <Accounts />;
  return <Permissions tab={tab} />;
}

function Permissions({ tab }: { tab: string }) {
  const sure = useConfirm();
  const { s, act, members, postRoles } = useStore();
  const [email, setEmail] = useState('');
  const superAdmin = s.role === 'super_admin';
  const president = members.filter((m) => m.roleKey === 'president').map((m) => m.name),
    match = members.find((m) => m.email && m.email.toLowerCase() === email.trim().toLowerCase());
  if (tab === 'Permissions')
    return (
      <div className="stack">
        {superAdmin && (
          <SaveForm
            className="row [--g:10px] items-end"
            label="President not appointed yet"
            saveLabel="Appoint"
            onDiscard={() => setEmail('')}
            onSubmit={async () => {
              if (!match) return false; // the status line already says no member has that email
              const ok =
                (await sure(
                  `Make ${match.name} (${match.email}) President?` +
                    (president.length ? ` ${president.join(', ')} becomes a Member.` : ''),
                )) && (await act('appointPresident', { user: match.id, email: match.email }));
              if (ok) setEmail('');
              return ok;
            }}
          >
            <label className="field flex-[0_1_320px]">
              <span className="label">
                Appoint President · now {president.join(', ') || 'none'}
              </span>
              <input
                className="input"
                type="email"
                list="member-emails"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="member@email"
                required
              />
              <datalist id="member-emails">
                {members.map(
                  (m) => m.email && <option key={m.id} value={m.email} label={m.name} />,
                )}
              </datalist>
            </label>
            <span className="body" role="status">
              {match
                ? `${match.name} · ${roleName[match.roleKey ?? 'member']}`
                : email && 'No member with that email'}
            </span>
            <button type="submit" className="btn sm" disabled={!match}>
              Appoint
            </button>
          </SaveForm>
        )}
        <h2 className="h3 mt-8">Posts</h2>
        <p className="body max-w-[70ch]">
          Each post grants the roles ticked here, on top of the member&apos;s own role.
          {superAdmin ? '' : ' Only the Super Admin changes this.'}
        </p>
        <div className="scroll-x">
          <table className={permissionMatrix}>
            <thead>
              <tr>
                <th>Post</th>
                {postableRoles.map((r) => (
                  <th key={r}>{roleName[r]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {posts.map((p: Post) => (
                <tr key={p}>
                  <td>{postName[p]}</td>
                  {postableRoles.map((r) => {
                    const on = !!postRoles[p]?.includes(r);
                    return (
                      <td key={r}>
                        {superAdmin ? (
                          <input
                            type="checkbox"
                            aria-label={`${postName[p]} grants ${roleName[r]}`}
                            checked={on}
                            onChange={() => act('postRole', { post: p, role: r, on: !on })}
                          />
                        ) : (
                          <b className={on ? 'pm-yes' : 'pm-no'} aria-label={on ? 'grants' : 'no'}>
                            {on ? '✓' : '–'}
                          </b>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  return null;
}
