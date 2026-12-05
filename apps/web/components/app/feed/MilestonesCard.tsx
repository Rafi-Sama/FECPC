'use client';
import './feed.styles.css';
import { useState } from 'react';
import { useStore } from '@/components/app/Store';
import { MilestoneRow } from './MilestoneRow';

export function MilestonesCard({
  onOpenMember,
}: {
  onOpenMember: (userId: string, trigger?: HTMLElement | null) => void;
}) {
  const { me, recentMilestones, giveKudos } = useStore();
  const [pendingIds, setPendingIds] = useState<Set<number>>(() => new Set());

  const rows = recentMilestones.slice(0, 5);

  const handleGiveKudos = async (milestoneId: number) => {
    if (pendingIds.has(milestoneId)) return;
    setPendingIds((prev) => new Set(prev).add(milestoneId));
    try {
      await giveKudos(milestoneId);
    } finally {
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(milestoneId);
        return next;
      });
    }
  };

  // Your own milestones first, highlighted; then everyone else's, newest first.
  const ordered = [
    ...rows.filter((m) => m.user_id === me.id),
    ...rows.filter((m) => m.user_id !== me.id),
  ];
  return (
    <section className="shx-card ms-card" aria-label="Milestones">
      <p className="label">Milestones</p>
      {ordered.length === 0 ? (
        <p className="shx-mono ms-empty">Nothing new this week.</p>
      ) : (
        ordered.map((m) => (
          <MilestoneRow
            key={m.id}
            milestone={m}
            isOwner={m.user_id === me.id}
            isSystem={me.system}
            pending={pendingIds.has(m.id)}
            onGiveKudos={handleGiveKudos}
            onOpenMember={onOpenMember}
          />
        ))
      )}
    </section>
  );
}

export default MilestonesCard;
