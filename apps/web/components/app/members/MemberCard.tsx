'use client';
import './members.styles.css';
import { type CSSProperties } from 'react';
import { AvatarRing, TierBadge } from '@/components/app/shared/RatingBadge';
import { useStore } from '@/components/app/Store';
import { rankFor } from '@fecpc/contracts';
import type { MemberSummary } from '@fecpc/contracts';
import { HighlightMatch } from '@/components/app/alumni/HighlightMatch';
import { KudosButton } from '@/components/app/shared/Kudos';

export function MemberCard({
  member,
  index = 0,
  onOpen,
  highlightQuery,
}: {
  member: MemberSummary;
  /** Position in its page, for the staggered entry. */
  index?: number;
  onOpen: (id: string, trigger?: HTMLElement | null) => void;
  highlightQuery?: string;
}) {
  const { s, me, act } = useStore();

  const isSelf = member.id === me.id;
  const kudosId = `member:${member.id}`;
  const hasKudos = s.kudos.includes(kudosId);
  const rank = rankFor(member.cf_rating || member.rating);
  const roleLabel = member.role || (member.is_alumni ? 'Alumni' : 'Member');

  return (
    <li
      className="panel box flex flex-col gap-2.5 p-4! [&_.one]:whitespace-nowrap [&_.one]:overflow-hidden [&_.one]:text-ellipsis [&_.one]:block [&_.row]:flex-nowrap [&_.row]:overflow-hidden c4 member-card"
      style={
        {
          '--rank-color': rank.color,
          '--rank-hover-color': rank.hoverColor,
          '--i': index,
        } as CSSProperties
      }
      // The whole card opens the profile for a mouse; keyboards and screen readers use the name's button.
      onClick={(e) => onOpen(member.id, e.currentTarget)}
    >
      <i className="member-card__edge" aria-hidden />

      <div className="[display:grid] grid-cols-[auto_minmax(0,1fr)_auto] gap-3 items-center">
        <AvatarRing
          name={member.name}
          avatarUrl={member.avatar_url}
          size={40}
          ringWidth={2}
          ringOffset={2}
          rank={rank}
        />

        <div className="min-w-0">
          <strong className="block text-[17px] font-medium text-hi whitespace-nowrap overflow-hidden text-ellipsis">
            <button
              type="button"
              className="member-card__open block w-full p-0 border-0 bg-transparent text-left cursor-pointer truncate"
              aria-label={`${member.name}, ${roleLabel}, ${rank.title}, ${member.problems_solved} problems solved. Open profile.`}
              onClick={(e) => {
                e.stopPropagation();
                onOpen(member.id, e.currentTarget.closest('li')!);
              }}
            >
              <HighlightMatch text={member.name} query={highlightQuery} />
            </button>
          </strong>
          <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
            <span className="font-label text-[12px] tracking-[0.05em] uppercase text-dim whitespace-nowrap overflow-hidden text-ellipsis min-w-0">
              <HighlightMatch
                text={`${roleLabel} · ${member.dept} · Batch ${member.batch}`}
                query={highlightQuery}
              />
            </span>
            {member.is_alumni && <span className="alumni-tag">ALUMNI</span>}
          </div>
        </div>

        <div className="inline-flex items-center gap-1.5 flex-none">
          {isSelf ? (
            <span
              className="pill"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
            >
              YOU
            </span>
          ) : (
            <span
              className="inline-flex [&_.btn:focus-visible]:[outline:2px_solid_var(--acc)] [&_.btn:focus-visible]:outline-offset-[2px]"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
            >
              <KudosButton
                given={hasKudos}
                label={`Give kudos to ${member.name}`}
                onGive={() => act('toggle', { list: 'kudos', id: kudosId, on: true })}
              />
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap min-h-6">
        <TierBadge rating={member.cf_rating} size="sm" rank={rank} />
        <span className="[font:13px_var(--mono),monospace] text-mut whitespace-nowrap">
          {member.problems_solved} solved · {member.current_streak}d streak
        </span>
      </div>

      {member.skills.length > 0 && (
        <div
          className="member-card__tags [&_.tag]:py-[3px] [&_.tag]:px-[7px] [&_.tag]:cursor-default [&_.tag]:text-[12px]"
          title={member.skills.join(', ')}
        >
          {member.skills.slice(0, 3).map((skill) => (
            // longer skills give up more room, so short ones like "C++20" stay whole
            <span key={skill} className="tag" style={{ flexShrink: skill.length }}>
              <HighlightMatch text={skill} query={highlightQuery} />
            </span>
          ))}
          {member.skills.length > 3 && (
            <span className="tag member-card__more">+{member.skills.length - 3}</span>
          )}
        </div>
      )}
    </li>
  );
}

export default MemberCard;
