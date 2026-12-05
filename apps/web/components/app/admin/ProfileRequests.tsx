'use client';
// Run → Desk → Profile changes: members' profile change requests. Approving applies the new values; rejecting tells
// the member why. Each card shows what is there now next to what was asked for.
import {
  PROFILE_FIELDS,
  type ProfileField,
  type ProfileRequestReview,
  type ProfileValue,
} from '@fecpc/contracts';
import { useState } from 'react';
import { useStore } from '../Store';
import { MemberFace } from '../shared/MemberFace';
import { useConfirm } from '../shared/PromptDialog';
import { ago } from './parts';

const REASONS = [
  'Needs a valid phone number',
  'Please use your official department',
  'The photo must show your face clearly',
];
const empty = (v: ProfileValue | undefined) =>
  v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
const text = (v: ProfileValue | undefined) => (Array.isArray(v) ? v.join(', ') : String(v));

/** Approve (after a confirm) or reject (with the reason the member sees). */
export function useDecideRequest() {
  const { act } = useStore();
  const sure = useConfirm();
  return async (r: ProfileRequestReview, to: 'approved' | 'rejected', reason?: string) => {
    if (
      to === 'approved' &&
      !(await sure(`Apply ${r.name}'s changes?`, 'Their profile updates now.', 'Approve'))
    )
      return false;
    return act('profileRequestDecide', { id: r.id, to, ...(reason ? { reason } : {}) });
  };
}

export function ProfileRequests() {
  const { office } = useStore();
  const list = office.profileRequests ?? [];
  return (
    <div className="ws-fade max-w-[860px]">
      {list.map((r) => (
        <Request key={r.id} r={r} />
      ))}
      {list.length === 0 && (
        <div className="ws-card ws-allclear">
          <b>No profile changes waiting</b>
        </div>
      )}
    </div>
  );
}

function Request({ r }: { r: ProfileRequestReview }) {
  const { members } = useStore();
  const decide = useDecideRequest();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const fields = PROFILE_FIELDS.filter(([k]) => k in r.changes) as (readonly [
    ProfileField,
    string,
  ])[];
  const face = members.find((m) => m.id === r.user)?.avatar_url;
  const run = async (to: 'approved' | 'rejected') => {
    setBusy(true);
    await decide(r, to, to === 'rejected' ? reason.trim() : undefined);
    setBusy(false);
  };
  return (
    <article className="ws-ccard">
      <header>
        <MemberFace url={face} name={r.name} size={36} />
        <div className="flex-1">
          <b>{r.name}</b>
          <div className="ws-help">
            asked {ago(r.at)} · {fields.length} field{fields.length === 1 ? '' : 's'}
          </div>
        </div>
      </header>
      {r.note && <p className="note">“{r.note}”</p>}
      <table className="ws-dtbl">
        <thead>
          <tr>
            <th>Field</th>
            <th>Now</th>
            <th>Requested</th>
          </tr>
        </thead>
        <tbody>
          {fields.map(([k, label]) => (
            <tr key={k}>
              <td>{label}</td>
              {k === 'avatar_url' ? (
                <>
                  <td>
                    {face ? (
                      <img className="face" src={face} alt="Current" width={64} height={64} />
                    ) : (
                      <span className="ws-help">empty</span>
                    )}
                  </td>
                  <td>
                    {r.changes.avatar_url ? (
                      <img
                        className="face"
                        src={`/api/profile-requests/${r.id}/photo`}
                        alt="Requested"
                        width={64}
                        height={64}
                      />
                    ) : (
                      <span className="ws-old">remove the photo</span>
                    )}
                  </td>
                </>
              ) : (
                <>
                  <td>
                    {empty(r.current[k]) ? (
                      <span className="ws-help">empty</span>
                    ) : (
                      <span className="ws-old">{text(r.current[k])}</span>
                    )}
                  </td>
                  <td>
                    {empty(r.changes[k]) ? (
                      <span className="ws-help">empty</span>
                    ) : (
                      <span className="ws-new">{text(r.changes[k])}</span>
                    )}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <footer>
        {rejecting ? (
          <div className="flex flex-col gap-2 w-full">
            <div className="ws-chips m-0">
              {REASONS.map((t) => (
                <button key={t} className="ws-chip" onClick={() => setReason(t)}>
                  {t}
                </button>
              ))}
            </div>
            <div className="flex gap-2 flex-wrap">
              <input
                className="input sm flex-1 min-w-[200px]"
                placeholder="Reason they will see (required)"
                aria-label="Reason for rejecting"
                maxLength={300}
                value={reason}
                autoFocus
                onChange={(e) => setReason(e.target.value)}
              />
              <button
                className="btn xs line danger"
                disabled={busy || reason.trim().length < 3}
                onClick={() => run('rejected')}
              >
                Reject
              </button>
              <button className="btn xs ghost" onClick={() => setRejecting(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <button className="btn xs" disabled={busy} onClick={() => run('approved')}>
              Approve all
            </button>
            <button className="btn xs line" disabled={busy} onClick={() => setRejecting(true)}>
              Reject…
            </button>
            <small>applies at once · {r.name.split(' ')[0]} is notified</small>
          </>
        )}
      </footer>
    </article>
  );
}
