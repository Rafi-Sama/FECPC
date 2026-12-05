'use client';
import './feed.styles.css';
import { useState } from 'react';
import { KudosButton } from '@/components/app/shared/Kudos';
import { MemberFace } from '@/components/app/shared/MemberFace';
import { formatMilestoneTarget } from '@fecpc/contracts';
import type { MilestoneDTO } from '@fecpc/contracts';

/** One milestone: yours is highlighted with who cheered you and a Share; anyone else's gets a kudos heart. */
export function MilestoneRow({
  milestone,
  isOwner,
  isSystem,
  pending = false,
  onGiveKudos,
  onOpenMember,
}: {
  milestone: MilestoneDTO;
  isOwner: boolean;
  isSystem: boolean;
  pending?: boolean;
  onGiveKudos: (milestoneId: number) => Promise<void> | void;
  onOpenMember: (userId: string, trigger?: HTMLElement | null) => void;
}) {
  const [shared, setShared] = useState(false);
  const target = formatMilestoneTarget(milestone.type, milestone.to_value);
  const givers = milestone.recent_givers ?? [];
  // Who cheered the owner, by name; no counts (kudos are a gesture, not a score).
  const cheered =
    milestone.kudos_count <= 0
      ? 'No cheers yet'
      : givers.length
        ? `${givers.slice(0, 2).join(' and ')}${milestone.kudos_count > Math.min(2, givers.length) ? ' and others' : ''} cheered you`
        : 'Members cheered you';
  const face = (
    <button
      type="button"
      className="ms-face"
      onClick={(e) => onOpenMember(milestone.user_id, e.currentTarget)}
      aria-label={`Open ${milestone.member_name}'s profile`}
    >
      <MemberFace url={milestone.member_avatar} name={milestone.member_name} size={32} />
    </button>
  );

  if (isOwner)
    return (
      <div className="ms-row mine">
        {face}
        <div className="grow min-w-0">
          <p className="ms-n">You reached {target}</p>
          <p className="shx-mono">{cheered}</p>
        </div>
        <button
          type="button"
          className="btn xs line"
          onClick={async () => {
            const text = `I reached ${target} on Codeforces with the FECPC club.`;
            if (navigator.share) await navigator.share({ text }).catch(() => {});
            else await navigator.clipboard?.writeText(text);
            setShared(true);
            setTimeout(() => setShared(false), 1400);
          }}
        >
          {shared ? 'Copied' : 'Share'}
        </button>
      </div>
    );

  return (
    <div className="ms-row">
      {face}
      <div className="grow min-w-0">
        <button
          type="button"
          className="ms-n ms-name"
          onClick={(e) => onOpenMember(milestone.user_id, e.currentTarget)}
        >
          {milestone.member_name}
        </button>
        <p className="shx-mono">reached {target}</p>
      </div>
      <KudosButton
        icon
        given={milestone.has_kudos}
        disabled={pending || isSystem}
        title={isSystem ? 'Operator accounts cannot give kudos' : undefined}
        label={`Give kudos to ${milestone.member_name} for reaching ${target}`}
        onGive={() => onGiveKudos(milestone.id)}
      />
    </div>
  );
}

export default MilestoneRow;
