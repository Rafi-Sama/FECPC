'use client';
import './members.styles.css';
import { RANKS, RANK_TITLES, UNRATED_RANK } from '@fecpc/contracts';

export type MemberFilterState = {
  q: string;
  rating: string;
  skill: string;
  batch: string;
  sort: string;
};

const SORTS = [
  ['', 'Rating, high to low'],
  ['solved', 'Most solved'],
  ['streak', 'Longest streak'],
  ['name', 'Name A–Z'],
] as const;

const rankColor = (title: string) => (RANKS.find((r) => r.title === title) ?? UNRATED_RANK).color;

export function MemberFilters({
  value,
  skills,
  batches,
  rankCounts,
  hasActive,
  onChange,
  onReset,
}: {
  value: MemberFilterState;
  skills: string[];
  batches: number[];
  rankCounts: Record<string, number>;
  hasActive: boolean;
  onChange: (patch: Partial<MemberFilterState>) => void;
  onReset: () => void;
}) {
  return (
    <div
      className="[display:grid] gap-3 grid-cols-2 mb-6 items-center min-[1100px]:flex min-[1100px]:flex-wrap min-[1100px]:gap-3 min-[1100px]:items-center"
      role="search"
      aria-label="Filter members"
    >
      <div className="max-[759px]:col-span-full min-[1100px]:flex-[1_1_260px] min-[1100px]:min-w-50">
        <label className="mf-search">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          <input
            type="search"
            className="member-filter-ctrl"
            value={value.q}
            onChange={(e) => onChange({ q: e.target.value })}
            placeholder="Name, handle or skill"
            aria-label="Search members by name, handle or skill"
          />
        </label>
      </div>

      <div className="min-[1100px]:flex-[0_1_168px] min-[1100px]:min-w-37">
        <select
          className="member-filter-ctrl"
          aria-label="Any skill"
          value={value.skill}
          onChange={(e) => onChange({ skill: e.target.value })}
        >
          <option value="">Any skill</option>
          {skills.map((sk) => (
            <option key={sk} value={sk}>
              {sk}
            </option>
          ))}
        </select>
      </div>

      <div className="min-[1100px]:flex-[0_1_168px] min-[1100px]:min-w-37">
        <select
          className="member-filter-ctrl"
          aria-label="All batches"
          value={value.batch}
          onChange={(e) => onChange({ batch: e.target.value })}
        >
          <option value="">All batches</option>
          {batches.map((b) => (
            <option key={b} value={String(b)}>
              Batch {b}
            </option>
          ))}
        </select>
      </div>

      <div className="max-[759px]:col-span-full min-[1100px]:flex-[0_1_200px] min-[1100px]:min-w-37">
        <select
          className="member-filter-ctrl"
          aria-label="Sort"
          value={value.sort}
          onChange={(e) => onChange({ sort: e.target.value })}
        >
          {SORTS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>

      <div
        className="col-span-full min-[1100px]:basis-full flex flex-wrap gap-1.5 max-[640px]:flex-nowrap max-[640px]:overflow-x-auto [scrollbar-width:none] [&>*]:shrink-0"
        role="group"
        aria-label="Rank"
      >
        {['', ...RANK_TITLES]
          .filter((t) => !t || rankCounts[t] || value.rating === t)
          .map((t) => (
            <button
              key={t || 'all'}
              type="button"
              className="chip mf-chip"
              aria-pressed={value.rating === t}
              onClick={() => onChange({ rating: t })}
            >
              <i style={{ background: t ? rankColor(t) : 'var(--hi)' }} aria-hidden />
              {t || 'All'}
              <span className="mf-chip__n">
                {t ? (rankCounts[t] ?? 0) : Object.values(rankCounts).reduce((a, n) => a + n, 0)}
              </span>
            </button>
          ))}
        {hasActive && (
          <button type="button" className="btn xs line" onClick={onReset}>
            Reset
          </button>
        )}
      </div>
    </div>
  );
}

export default MemberFilters;
