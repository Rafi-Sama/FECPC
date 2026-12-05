'use client';
// Run → People → Members and Permissions. What each officer may do to an account follows the same rank rules
// the API enforces; the controls only hide what would be refused.
import { useState } from 'react';
import {
  can,
  canFully,
  matrix,
  postName,
  postableRoles,
  posts,
  roleName,
  roles,
  type Cap,
  type Post,
  type Role,
  type Roster,
} from '@fecpc/contracts';
import { useStore } from '../Store';
import { SaveForm } from '../SaveBar';
import { MemberFace } from '../shared/MemberFace';
import { useOpenProfile } from '../shared/ProfileProvider';
import { useConfirm, usePrompt } from '../shared/PromptDialog';
import { AddMemberModal } from '../members/AddMemberModal';
import { CAP_GROUPS } from './ui';
import { ago, Cbx, Drawer } from './parts';
import { useMore } from '@/components/site/More';

const ST = [
  ['All', ''],
  ['Active', 'good'],
  ['Invited', 'action'],
  ['Suspended', 'urgent'],
  ['Alumni', 'info'],
] as const;
type St = (typeof ST)[number][0];
const statusOf = (m: Roster): Exclude<St, 'All'> =>
  m.suspended ? 'Suspended' : m.pending ? 'Invited' : m.is_alumni ? 'Alumni' : 'Active';
const TONE = Object.fromEntries(ST) as Record<St, string>;

/** What this officer may do to one account: the API's rank rules, mirrored. */
function useRights() {
  const { s, me, postRoles } = useStore();
  const sa = s.role === 'super_admin',
    assign = canFully(s.roles, 'roles.assign'),
    approve = !!can(s.roles, 'application.approve');
  return (m: Roster) => {
    const role = m.roleKey ?? 'member',
      top = role === 'president' || role === 'super_admin',
      self = m.id === me.id,
      eff: Role[] = [role, ...((m.post && postRoles[m.post]) || [])];
    return {
      role,
      self,
      eff,
      setRole: sa && !self && role !== 'president',
      setPost: assign && !self && !top,
      link:
        !self &&
        !m.suspended &&
        (eff.every((r) => r === 'member')
          ? approve || assign
          : role === 'super_admin'
            ? sa
            : assign),
      suspend: !self && canFully(s.roles, 'member.deactivate') && (!top || sa),
      alumni: !self && !m.is_alumni && canFully(s.roles, 'member.makeAlumni') && (!top || sa),
      edit: !self && canFully(s.roles, 'member.editDetails') && (!top || sa),
    };
  };
}

export function Members() {
  const { s, members, act, toast } = useStore();
  const sure = useConfirm();
  const rights = useRights();
  const [q, setQ] = useState('');
  const [st, setSt] = useState<St>('All');
  const [roleF, setRoleF] = useState<Role | ''>('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  // The picked members as CSV, through the API so the download is in the audit log.
  const exportCsv = async (ids: string[]) => {
    setBusy(true);
    const res = await fetch('/api/export/members', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids }),
    }).finally(() => setBusy(false));
    if (!res.ok)
      return toast((await res.json().catch(() => ({}))).error ?? 'The export failed.', 'bad');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = 'members.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const needle = q.trim().toLowerCase();
  const base = members.filter(
    (m) =>
      (!roleF || (m.roleKey ?? 'member') === roleF) &&
      (!needle ||
        [m.name, m.handle, m.email ?? '', m.dept].some((v) => v.toLowerCase().includes(needle))),
  );
  const rows = base.filter((m) => st === 'All' || statusOf(m) === st);
  const picked = rows.filter((m) => sel.has(m.id));
  const toAlumni = picked.filter((m) => rights(m).alumni);
  // A club has thousands of accounts: 100 rows at a time keeps the page responsive.
  const [shown, more] = useMore(rows, 100);
  const allOn = shown.length > 0 && shown.every((m) => sel.has(m.id));
  const cur = members.find((m) => m.id === open);
  const toggle = (id: string) =>
    setSel((p) => {
      const n = new Set(p);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  return (
    <div className="ws-fade">
      <div className="flex gap-2.5 items-center flex-wrap mb-3">
        <label className="ws-search relative m-0 flex-[1_1_220px]">
          <span className="sr-only">Search members</span>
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
            placeholder={
              s.role === 'super_admin'
                ? 'Name, handle, email or department'
                : 'Name, handle or department'
            }
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <select
          className="input sm w-auto"
          aria-label="Filter by role"
          value={roleF}
          onChange={(e) => setRoleF(e.target.value as Role | '')}
        >
          <option value="">Every role</option>
          {roles
            .filter((r) => r !== 'super_admin')
            .map((r) => (
              <option key={r} value={r}>
                {roleName[r]}
              </option>
            ))}
        </select>
        {canFully(s.roles, 'roles.assign') && (
          <button className="btn sm" onClick={() => setAdding(true)}>
            Add member
          </button>
        )}
      </div>
      <div className="ws-chips" role="group" aria-label="Status">
        {ST.map(([k, tone]) => (
          <button
            key={k}
            className="ws-chip"
            aria-pressed={st === k}
            onClick={() => {
              setSt(k);
              setSel(new Set());
            }}
          >
            {tone && <i style={{ background: `var(--tone-${tone}, var(--dim))` }} />}
            {k}
            <span>{k === 'All' ? base.length : base.filter((m) => statusOf(m) === k).length}</span>
          </button>
        ))}
      </div>

      <div className="ws-card-strong">
        <div className="ws-mrow hd">
          <Cbx
            on={allOn}
            label="Select all shown"
            onClick={() => setSel(allOn ? new Set() : new Set(shown.map((m) => m.id)))}
          />
          <span>Member</span>
          <span className="hx">Role · post</span>
          <span className="hx">Last seen</span>
          <span>Status</span>
          <span />
        </div>
        {shown.map((m) => {
          const r = rights(m),
            stat = statusOf(m);
          return (
            <div
              key={m.id}
              className={`ws-mrow${sel.has(m.id) ? ' sel' : ''}`}
              onClick={() => setOpen(m.id)}
            >
              <Cbx on={sel.has(m.id)} label={`Select ${m.name}`} onClick={() => toggle(m.id)} />
              <span className="who">
                <MemberFace url={m.avatar_url} name={m.name} size={32} />
                <span className="min-w-0">
                  <b>{m.name}</b>
                  {r.self && <span className="ws-you">you</span>}
                  <small>
                    @{m.handle} · B{m.batch}
                  </small>
                </span>
              </span>
              <span className="role hx">
                <b>{roleName[r.role]}</b>
                <span>{m.post ? postName[m.post] : 'No post'}</span>
              </span>
              <span className="seen hx">{m.seen ? ago(m.seen) : m.pending ? 'never' : '—'}</span>
              <span>
                <span className={`ws-tag ${TONE[stat]}`}>{stat}</span>
              </span>
              <button
                className="ws-ibtn"
                aria-label={`Open ${m.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(m.id);
                }}
              >
                ›
              </button>
            </div>
          );
        })}
        {rows.length === 0 && (
          <p className="ws-help p-[28px_16px] text-center">
            {needle || roleF ? 'Nobody matches these filters' : `Nobody is ${st.toLowerCase()}`}
          </p>
        )}
      </div>
      {more && <div className="flex justify-center">{more}</div>}

      {picked.length > 0 && (
        <div className="ws-bulk" role="region" aria-label="Bulk actions">
          <span>{picked.length} selected</span>
          {toAlumni.length > 0 && (
            <button
              disabled={busy}
              onClick={async () => {
                if (
                  !(await sure(
                    `Move ${toAlumni.length} to alumni?`,
                    'They keep their profile and lose any officer role.' +
                      (toAlumni.length < picked.length
                        ? ` ${picked.length - toAlumni.length} of those picked stay as they are: you cannot move them.`
                        : ''),
                    'Move to alumni',
                  ))
                )
                  return;
                setBusy(true);
                for (const m of toAlumni) await act('makeAlumni', { userId: m.id });
                setBusy(false);
                setSel(new Set());
              }}
            >
              Make alumni{toAlumni.length < picked.length ? ` · ${toAlumni.length}` : ''}
            </button>
          )}
          {can(s.roles, 'data.export') && (
            <button disabled={busy} onClick={() => exportCsv(picked.map((m) => m.id))}>
              Export
            </button>
          )}
          <button onClick={() => setSel(new Set())}>Clear</button>
        </div>
      )}

      {cur && <MemberDrawer key={cur.id} m={cur} onClose={() => setOpen(null)} />}
      {adding && <AddMemberModal onClose={() => setAdding(false)} onAdded={() => {}} />}
    </div>
  );
}

function MemberDrawer({ m, onClose }: { m: Roster; onClose: () => void }) {
  const { act, postRoles } = useStore();
  const sure = useConfirm(),
    ask = usePrompt();
  const openProfile = useOpenProfile();
  const r = useRights()(m);
  const stat = statusOf(m);
  const start = {
    name: m.name,
    dept: m.dept,
    batch: String(m.batch),
    role: r.role,
    post: m.post ?? '',
  };
  const [d, setD] = useState(start);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof start) => (e: { target: { value: string } }) =>
    setD({ ...d, [k]: e.target.value });
  const details = d.name !== m.name || d.dept !== m.dept || d.batch !== String(m.batch);
  const dirty = details || d.role !== r.role || d.post !== (m.post ?? '');
  // The roles the post grants as it would be after saving.
  const acts = [...new Set([d.role, ...((d.post && postRoles[d.post as Post]) || [])])].filter(
    (x) => x !== 'member',
  ) as Role[];

  const save = async () => {
    setBusy(true);
    let ok = true;
    if (details && r.edit)
      ok = await act('profile', {
        user: m.id,
        name: d.name.trim(),
        dept: d.dept.trim(),
        batch: Number(d.batch),
      });
    if (ok && d.role !== r.role && r.setRole) {
      const why = await ask({
        title: `Make ${m.name} ${roleName[d.role]}`,
        label: 'Why? This goes in the audit log.',
        minLength: 3,
        confirmLabel: 'Change role',
      });
      ok = !!why && (await act('role', { user: m.id, role: d.role, reason: why }));
    }
    if (ok && d.post !== (m.post ?? '') && r.setPost)
      ok = await act('post', { user: m.id, post: d.post || null });
    setBusy(false);
  };

  return (
    <Drawer
      label={m.name}
      onClose={onClose}
      head={
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <MemberFace url={m.avatar_url} name={m.name} size={40} />
          <div className="min-w-0 flex-1">
            <button
              className="ws-dname"
              onClick={(e) => openProfile(m.id, e.currentTarget)}
              title="Open profile"
            >
              {m.name}
            </button>
            <div className="ws-help truncate">
              @{m.handle}
              {m.email ? ` · ${m.email}` : ''}
            </div>
          </div>
          <span className={`ws-tag ${TONE[stat]}`}>{stat}</span>
        </div>
      }
      foot={
        <>
          <span className="ws-help flex-1">
            {dirty ? 'Unsaved changes' : 'Changes are logged in the audit log'}
          </span>
          <button className="btn sm ghost" onClick={onClose}>
            Close
          </button>
          <button className="btn sm" disabled={!dirty || busy} onClick={save}>
            Save changes
          </button>
        </>
      }
    >
      <div className="ws-dform">
        {r.self && (
          <p className="ws-note">
            This is you. Another officer or the Super Admin changes your role.
          </p>
        )}

        <section>
          <h3 className="ws-dlbl">Details</h3>
          <label className="ws-flabel">
            Name
            <input
              className="ws-field"
              value={d.name}
              disabled={!r.edit}
              minLength={2}
              maxLength={80}
              onChange={set('name')}
            />
          </label>
          <div className="ws-g2 mt-2.5">
            <label className="ws-flabel">
              Department
              <input
                className="ws-field"
                value={d.dept}
                disabled={!r.edit}
                maxLength={40}
                onChange={set('dept')}
              />
            </label>
            <label className="ws-flabel">
              Batch
              <input
                className="ws-field"
                inputMode="numeric"
                value={d.batch}
                disabled={!r.edit}
                onChange={set('batch')}
              />
            </label>
          </div>
        </section>

        <section>
          <h3 className="ws-dlbl">Role &amp; post</h3>
          <div className="ws-g2">
            <label className="ws-flabel">
              Role
              <select
                className="ws-field"
                value={d.role}
                disabled={!r.setRole}
                onChange={set('role')}
              >
                {/* The President changes only by appointment (Permissions), never here. */}
                {roles
                  .filter((x) => x !== 'president' || r.role === 'president')
                  .map((x) => (
                    <option key={x} value={x}>
                      {roleName[x]}
                    </option>
                  ))}
              </select>
            </label>
            <label className="ws-flabel">
              Post
              <select
                className="ws-field"
                value={d.post}
                disabled={!r.setPost}
                onChange={set('post')}
              >
                <option value="">No post</option>
                {posts.map((p) => (
                  <option key={p} value={p}>
                    {postName[p]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="ws-acts-as">
            Acts as
            {acts.length ? (
              acts.map((x) => (
                <span key={x} className="ws-grant">
                  {roleName[x]}
                </span>
              ))
            ) : (
              <span>a member only</span>
            )}
          </div>
        </section>

        <section>
          <h3 className="ws-dlbl">Sign-in</h3>
          <div className="ws-line">
            <span>
              {m.pending
                ? 'Invited · has not set a password yet'
                : 'Signs in with email and password'}
              {m.seen && <span className="ws-help"> · last seen {ago(m.seen)}</span>}
            </span>
            {r.link && (
              <button
                className="btn sm line"
                onClick={async () =>
                  (await sure(
                    `Create a new one-time ${m.pending ? 'invite' : 'password reset'} link for ${m.name}?`,
                  )) && act('invite', { user: m.id })
                }
              >
                {m.pending ? 'Send invite link' : 'Send reset link'}
              </button>
            )}
          </div>
        </section>

        {(r.alumni || r.suspend) && (
          <section className="ws-danger">
            <h3 className="ws-dlbl m-0">Careful</h3>
            {r.alumni && (
              <div className="ws-line">
                <span>Move to alumni · keeps the profile, drops officer roles</span>
                <button
                  className="btn sm line"
                  onClick={async () =>
                    (await sure(`Move ${m.name} to alumni?`, undefined, 'Move to alumni')) &&
                    act('makeAlumni', { userId: m.id })
                  }
                >
                  Make alumni
                </button>
              </div>
            )}
            {r.suspend && m.suspended && (
              <div className="ws-line">
                <span>Suspended · cannot sign in</span>
                <button
                  className="btn sm line"
                  onClick={async () =>
                    (await sure(`Reinstate ${m.name}?`)) &&
                    act('suspend', { user: m.id, on: false })
                  }
                >
                  Reinstate
                </button>
              </div>
            )}
            {r.suspend && !m.suspended && (
              <div className="flex flex-col gap-2">
                <div className="flex gap-2">
                  <input
                    className="ws-field flex-1 min-w-0"
                    placeholder="Reason for suspending (logged)"
                    aria-label="Reason for suspending"
                    maxLength={200}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <button
                    className="btn sm line danger"
                    disabled={reason.trim().length < 3}
                    onClick={async () =>
                      (await sure(
                        `Suspend ${m.name}?`,
                        'They are signed out everywhere at once.',
                        'Suspend',
                        true,
                      )) &&
                      (await act('suspend', { user: m.id, on: true, reason: reason.trim() })) &&
                      setReason('')
                    }
                  >
                    Suspend
                  </button>
                </div>
                <span className="ws-help">
                  They are signed out and can&apos;t sign in until reinstated
                </span>
              </div>
            )}
          </section>
        )}
      </div>
    </Drawer>
  );
}

const capsIn = (prefixes: string[]) =>
  (Object.keys(matrix) as Cap[]).filter((k) => prefixes.includes(k.split('.')[0]!));

/** One grant, as a word: full, a partial grant's own word, or none. */
function Grant({ v }: { v: unknown }) {
  if (v === true)
    return (
      <span className="ws-cap" style={{ color: 'var(--tone-good, var(--ink))' }}>
        <i>✓</i>Full
      </span>
    );
  if (v)
    return (
      <span className="ws-cap" style={{ color: 'var(--tone-action, var(--ink))' }}>
        <i>~</i>
        {String(v)}
      </span>
    );
  return (
    <span className="ws-cap" style={{ color: 'var(--dim)' }}>
      <i>–</i>None
    </span>
  );
}

export function Permissions() {
  const { s, act, members, postRoles } = useStore();
  const sure = useConfirm();
  // The Super Admin is the operator account, not a club role, so it is not offered here.
  const shown = roles.filter((r) => r !== 'super_admin');
  const [focus, setFocus] = useState<Role>(s.role === 'super_admin' ? 'president' : s.role);
  const [compare, setCompare] = useState(false);
  const [email, setEmail] = useState('');
  const sa = s.role === 'super_admin';
  const cell = (k: Cap, r: Role) => (matrix[k] as Partial<Record<Role, unknown>>)[r] ?? false;
  const president = members.filter((m) => m.roleKey === 'president').map((m) => m.name),
    match = members.find((m) => m.email && m.email.toLowerCase() === email.trim().toLowerCase());

  return (
    <div className="ws-fade flex flex-col gap-6">
      <div className="flex gap-3 items-center flex-wrap">
        <label className="flex items-center gap-2.5 text-[18px] font-semibold">
          What can a
          <select
            className="input sm w-auto"
            value={focus}
            onChange={(e) => setFocus(e.target.value as Role)}
          >
            {shown.map((r) => (
              <option key={r} value={r}>
                {roleName[r]}
              </option>
            ))}
          </select>
          do?
        </label>
        <span className="flex-1" />
        <div className="ws-seg" role="group" aria-label="View">
          <button aria-pressed={!compare} onClick={() => setCompare(false)}>
            One role
          </button>
          <button aria-pressed={compare} onClick={() => setCompare(true)}>
            Compare all roles
          </button>
        </div>
      </div>

      {compare ? (
        <div className="ws-card-strong ws-tblwrap">
          <table className="ws-cmp">
            <thead>
              <tr>
                <th>Can…</th>
                {shown.map((r) => (
                  <th key={r} className={r === focus ? 'f' : ''}>
                    {roleName[r]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CAP_GROUPS.map(([g, pre]) => [
                <tr key={g} className="grp">
                  <td colSpan={shown.length + 1}>{g}</td>
                </tr>,
                ...capsIn(pre).map((k) => (
                  <tr key={k}>
                    <td>{matrix[k].label}</td>
                    {shown.map((r) => {
                      const v = cell(k, r);
                      return (
                        <td key={r} className={r === focus ? 'f' : ''}>
                          {v === true ? (
                            <b style={{ color: 'var(--tone-good, var(--ink))' }} aria-label="full">
                              ✓
                            </b>
                          ) : v ? (
                            <span
                              className="ws-help"
                              style={{ color: 'var(--tone-action, var(--ink))' }}
                            >
                              {String(v)}
                            </span>
                          ) : (
                            <span className="ws-help" aria-label="none">
                              –
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="ws-perms">
          {CAP_GROUPS.map(([g, pre]) => {
            const ks = capsIn(pre);
            const n = ks.filter((k) => cell(k, focus)).length;
            return (
              <section key={g} className="ws-card-strong">
                <header>
                  <h3 className="label">{g}</h3>
                  <small>
                    {n} of {ks.length}
                  </small>
                </header>
                {ks.map((k) => (
                  <div key={k} className={`ws-prow${cell(k, focus) ? '' : ' off'}`}>
                    <span>{matrix[k].label}</span>
                    <Grant v={cell(k, focus)} />
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      )}

      <section className="ws-card-strong">
        <header className="flex justify-between items-center gap-3 flex-wrap p-[12px_16px]">
          <h3 className="label m-0">
            Posts · each grants these roles on top of the member&apos;s own
          </h3>
          {!sa && <small className="ws-help">Only the Super Admin changes this</small>}
        </header>
        <div className="ws-postgrid">
          {posts.map((p: Post) => (
            <div key={p}>
              <b className="font-semibold">{postName[p]}</b>
              <span className="flex gap-2 flex-wrap justify-end">
                {sa
                  ? postableRoles.map((r) => {
                      const on = !!postRoles[p]?.includes(r);
                      return (
                        <label key={r} className="ws-help">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() => act('postRole', { post: p, role: r, on: !on })}
                          />
                          {roleName[r]}
                        </label>
                      );
                    })
                  : (postRoles[p] ?? []).map((r) => (
                      <span key={r} className="ws-grant">
                        {roleName[r]}
                      </span>
                    ))}
                {!sa && !postRoles[p]?.length && <span className="ws-help">grants nothing</span>}
              </span>
            </div>
          ))}
        </div>
      </section>

      {sa && (
        <SaveForm
          className="ws-card-strong p-[14px_16px] flex gap-3 items-end flex-wrap"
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
            <span className="label">Appoint President · now {president.join(', ') || 'none'}</span>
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
              {members.map((m) => m.email && <option key={m.id} value={m.email} label={m.name} />)}
            </datalist>
          </label>
          <span className="ws-help" role="status">
            {match
              ? `${match.name} · ${roleName[match.roleKey ?? 'member']}`
              : email && 'No member with that email'}
          </span>
          <button type="submit" className="btn sm" disabled={!match}>
            Appoint
          </button>
        </SaveForm>
      )}
    </div>
  );
}
