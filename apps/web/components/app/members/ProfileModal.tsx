'use client';
import { KudosButton } from '@/components/app/shared/Kudos';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { AvatarRing } from '@/components/app/shared/RatingBadge';
import { useStore } from '@/components/app/Store';
import { RANKS, rankFor, canFully } from '@fecpc/contracts';
import type { MemberContestRow, MemberProfile, Rank } from '@fecpc/contracts';
import { AdminMenu } from './AdminMenu';
import { AlumniSection } from './AlumniSection';
import { ProfileForm } from './ProfileForm';

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ProfileModal({
  userId,
  onClose,
  onMutated,
}: {
  userId: string;
  onClose: () => void;
  onMutated: () => Promise<void> | void;
}) {
  const { s, me, act, counts, members } = useStore();
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);

  const modalRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/members', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'getMemberProfile', userId }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(j.error ?? 'Could not load member profile.');
        setProfile(null);
        return;
      }
      const data = (await res.json()) as MemberProfile;
      setProfile(data);
    } catch {
      setError('Network error while loading profile.');
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    setEditing(false);
    setCopied(false);
    void loadProfile();
  }, [loadProfile]);

  // Body scroll lock while open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Initial focus to close button (×) and focus trap + Esc close
  useEffect(() => {
    if (editing) return; // the form on top handles its own keys
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !modalRef.current) return;

      const nodes = Array.from(modalRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null && !el.classList.contains('sr'),
      );
      if (nodes.length === 0) return;

      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!active || active === first || !modalRef.current.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (active === last || !modalRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, editing]);

  const isOwner = me.id === userId;
  // Officers edit others; the President's and Super Admin's accounts are the Super Admin's (the API checks).
  const targetRole = members.find((m) => m.id === userId)?.roleKey;
  const canEdit =
    !isOwner &&
    !!canFully(s.roles, 'member.editDetails') &&
    (!['president', 'super_admin'].includes(targetRole ?? '') || s.role === 'super_admin');
  const kudosId = `member:${userId}`;
  const hasKudos = s.kudos.includes(kudosId);
  const kudosTotal = counts.kudos?.[kudosId] ?? 0;

  const rating = profile ? profile.cf_rating || profile.rating : 0;
  const rank = rankFor(rating);
  const roleLabel = profile ? profile.role || (profile.is_alumni ? 'Alumni' : 'Member') : '';

  const handleShare = () => {
    const url = window.location.href;
    navigator.clipboard?.writeText(url).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      },
      () => {},
    );
  };

  const contests = profile ? [...profile.contest_history].slice(0, 24).reverse() : [];
  const toContests =
    contests.length > 0
      ? () =>
          document
            .getElementById('pm-contests')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      : undefined;

  return (
    <div
      className="profile-modal-backdrop pm-scrim"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        className="pm"
        role="dialog"
        aria-modal="true"
        aria-label={profile ? `${profile.name} profile` : 'Member profile'}
        style={
          {
            '--rank-color': rank.unrated ? 'var(--dim)' : rank.color,
            '--rank-text': rank.unrated ? 'var(--dim)' : rank.textColor,
          } as CSSProperties
        }
      >
        <header className="pm-top">
          <span className="pm-label">
            {editing
              ? 'Edit profile'
              : profile
                ? `FEC-${String(profile.no).padStart(4, '0')} · Joined ${new Date(profile.joined).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}`
                : 'Member profile'}
          </span>
          <button
            ref={closeBtnRef}
            type="button"
            className="pm-close"
            aria-label="Close"
            onClick={onClose}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" />
            </svg>
          </button>
        </header>

        <div className="pm-scroll">
          {loading && !profile ? (
            <div className="pm-sec">
              <span className="pm-skel w-[60%]" />
              <span className="pm-skel w-[35%]" />
              <span className="pm-skel w-[80%]" />
            </div>
          ) : error || !profile ? (
            <div className="pm-sec">
              <p className="body bad">{error || 'Member not found.'}</p>
            </div>
          ) : (
            <>
              <section className="pm-hero">
                <AvatarRing
                  name={profile.name}
                  avatarUrl={profile.avatar_url}
                  size={84}
                  ringWidth={3}
                  ringOffset={4}
                  notched
                  rank={rank}
                />
                <div className="pm-hero__who">
                  <h2 className="pm-name">{profile.name}</h2>
                  <p className="pm-meta">
                    {roleLabel} · {profile.dept} · Batch {profile.batch}
                    {profile.is_alumni && <span className="alumni-tag">Alumni</span>}
                  </p>
                  {(profile.cf_handle || profile.github_url || profile.linkedin_url) && (
                    <div className="pm-links">
                      {profile.cf_handle && (
                        <ExtLink
                          href={`https://codeforces.com/profile/${encodeURIComponent(profile.cf_handle)}`}
                        >
                          @{profile.cf_handle}
                        </ExtLink>
                      )}
                      {profile.github_url && <ExtLink href={profile.github_url}>GitHub</ExtLink>}
                      {profile.linkedin_url && (
                        <ExtLink href={profile.linkedin_url}>LinkedIn</ExtLink>
                      )}
                    </div>
                  )}
                </div>
                <RatingBig rating={rating} rank={rank} />
              </section>

              <RankBand rating={rating} rank={rank} />

              <div className="pm-stats" aria-label="Member statistics">
                <StatTile
                  label="Solved"
                  value={profile.problems_solved > 0 ? profile.problems_solved : null}
                />
                <StatTile
                  label="Streak"
                  value={profile.current_streak > 0 ? profile.current_streak : null}
                  suffix="d"
                />
                <StatTile
                  label="Contests"
                  value={profile.contests_participated > 0 ? profile.contests_participated : null}
                  onClick={toContests}
                />
                <StatTile label="Kudos" value={kudosTotal > 0 ? kudosTotal : null} />
              </div>

              <section className="pm-sec" aria-label="About">
                <h3 className="pm-label">About</h3>
                {profile.bio ? (
                  <p className="pm-bio">{profile.bio}</p>
                ) : (
                  <p className="pm-bio is-empty">
                    {isOwner ? 'Add a bio from Request a change.' : 'No bio yet.'}
                  </p>
                )}
                {profile.skills.length > 0 && (
                  <div className="pm-tags">
                    {profile.skills.map((sk) => (
                      <Link
                        key={sk}
                        href={`/club/members?skill=${encodeURIComponent(sk)}`}
                        className="pm-tag"
                        title={`Members with ${sk}`}
                      >
                        {sk}
                      </Link>
                    ))}
                  </div>
                )}
                {profile.is_alumni && (
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="pm-label">
                      {profile.available_for_questions
                        ? 'Available for questions'
                        : 'Not taking questions'}
                    </span>
                    {(isOwner || canFully(s.roles, 'alumni.toggleQuestions')) && (
                      <button
                        type="button"
                        className="btn xs line"
                        onClick={async () => {
                          const next = !profile.available_for_questions;
                          const res = await fetch('/api/alumni', {
                            method: 'POST',
                            headers: { 'content-type': 'application/json' },
                            body: JSON.stringify({
                              action: 'setAvailableForQuestions',
                              userId: profile.id,
                              value: next,
                            }),
                          });
                          if (res.ok) {
                            setProfile((p) => (p ? { ...p, available_for_questions: next } : p));
                            await onMutated();
                          }
                        }}
                      >
                        {profile.available_for_questions
                          ? 'Stop taking questions'
                          : 'Make available'}
                      </button>
                    )}
                  </div>
                )}
              </section>

              {contests.length > 0 && (
                <section className="pm-sec" id="pm-contests" aria-label="Rating changes">
                  <h3 className="pm-label">Rating changes</h3>
                  <ContestChart rows={contests} />
                </section>
              )}

              {profile.experience.length > 0 && (
                <section className="pm-sec" aria-label="Experience">
                  <h3 className="pm-label">Experience</h3>
                  <ol className="pm-journey">
                    {profile.experience.map((exp, idx) => (
                      <li
                        key={`${exp.period}-${exp.role}-${idx}`}
                        style={{ '--i': idx } as CSSProperties}
                      >
                        <span className="pm-label">{exp.period}</span>
                        <strong>{exp.role}</strong>
                        {exp.summary && <p>{exp.summary}</p>}
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              {profile.recent_activity.length > 0 && (
                <section className="pm-sec" aria-label="Recent activity">
                  <h3 className="pm-label">Recent activity</h3>
                  <ul className="pm-activity">
                    {profile.recent_activity.slice(0, 5).map((item) => (
                      <li key={`${item.kind}-${item.id}`}>
                        <Link
                          href={
                            item.kind === 'feed'
                              ? `/club/community?post=${item.id}`
                              : `/club/community/ideas?idea=${item.id}`
                          }
                        >
                          <span className="pm-label">{item.kind === 'feed' ? 'Post' : 'Idea'}</span>
                          <span className="pm-activity__t">{item.title}</span>
                          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                            <path
                              d="M5 11l6-6M6 5h5v5"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.6"
                            />
                          </svg>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {profile.is_alumni && (
                <section className="pm-sec">
                  <AlumniSection profile={profile} onReload={loadProfile} />
                </section>
              )}
            </>
          )}
        </div>

        {profile && (
          <footer className="pm-foot">
            {isOwner ? (
              <button type="button" className="btn sm" onClick={() => setEditing(true)}>
                Request a change
              </button>
            ) : (
              <KudosButton
                size="sm"
                given={hasKudos}
                label={`Give kudos to ${profile.name}`}
                onGive={() => act('toggle', { list: 'kudos', id: kudosId, on: true })}
              />
            )}
            {canEdit && (
              <button type="button" className="btn sm line" onClick={() => setEditing(true)}>
                Edit profile
              </button>
            )}
            <AdminMenu
              userId={profile.id}
              memberName={profile.name}
              isAlumni={profile.is_alumni}
              onDone={async () => {
                await onMutated();
                await loadProfile();
              }}
            />
            <span className="flex-1" />
            <button type="button" className="btn sm line" onClick={handleShare}>
              {copied ? 'Link copied' : 'Share'}
            </button>
          </footer>
        )}
      </div>
      {editing && profile && (
        <ProfileForm
          profile={profile}
          mode={isOwner ? 'request' : 'edit'}
          onClose={async (saved) => {
            setEditing(false);
            if (!saved) return;
            await loadProfile();
            await onMutated();
          }}
        />
      )}
    </div>
  );
}

const EASE = (t: number) => 1 - Math.pow(2, -10 * t);

/** Counts from 0 to `to` once on mount; jumps straight there under reduced motion. */
function useCountUp(to: number, ms = 900) {
  const [v, setV] = useState(to);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setV(to);
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      setV(Math.round(to * EASE(p)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return v;
}

function StatTile({
  label,
  value,
  suffix = '',
  onClick,
}: {
  label: string;
  value: number | null;
  suffix?: string;
  onClick?: () => void;
}) {
  const n = useCountUp(value ?? 0);
  const body = (
    <>
      <span className={`pm-stat__v${value === null ? ' is-empty' : ''}`}>
        {value === null ? '—' : `${n}${suffix}`}
      </span>
      <span className="pm-label">{label}</span>
    </>
  );
  return onClick ? (
    <button type="button" className="pm-stat is-link" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="pm-stat">{body}</div>
  );
}

/** The rating, counted up, in the rank's own colour. */
function RatingBig({ rating, rank }: { rating: number; rank: Rank }) {
  const n = useCountUp(rank.unrated ? 0 : rating);
  return (
    <div className="pm-rating">
      <span className="pm-rating__v">{rank.unrated ? '—' : n}</span>
      <span className="pm-label pm-rating__t">{rank.title}</span>
    </div>
  );
}

/** Every rank as one segment, lit up to the member's; hover or focus a segment to read its range. */
function RankBand({ rating, rank }: { rating: number; rank: Rank }) {
  const [hover, setHover] = useState<number | null>(null);
  const idx = RANKS.findIndex((r) => r.title === rank.title);
  const next = idx >= 0 ? RANKS[idx + 1] : RANKS[0];
  const focus = hover !== null ? RANKS[hover]! : null;
  return (
    <div className="pm-band">
      <div className="pm-band__segs" onPointerLeave={() => setHover(null)}>
        {RANKS.map((r, i) => (
          <button
            key={r.title}
            type="button"
            className={`pm-band__seg${i <= idx ? ' is-on' : ''}${i === idx ? ' is-here' : ''}`}
            style={{ '--c': r.color, '--i': i } as CSSProperties}
            aria-label={`${r.title}: ${r.min}${Number.isFinite(r.max) ? ` to ${r.max}` : ' or more'} rating`}
            onPointerEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
          />
        ))}
      </div>
      <p className="pm-band__txt">
        {focus
          ? `${focus.title} · ${focus.min}${Number.isFinite(focus.max) ? `–${focus.max}` : '+'}`
          : rank.unrated
            ? 'Link a Codeforces handle to get ranked'
            : next
              ? `${next.min - rating} to ${next.title.toLowerCase()}`
              : 'Top rank'}
      </p>
    </div>
  );
}

/** Rating change per contest, oldest to newest; hover or arrow keys to read one. */
function ContestChart({ rows }: { rows: MemberContestRow[] }) {
  const [sel, setSel] = useState(rows.length - 1);
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.delta)));
  const cur = rows[sel];
  const net = rows.reduce((a, r) => a + r.delta, 0);
  const fmt = (d: number) => (d >= 0 ? `+${d}` : `−${Math.abs(d)}`);
  return (
    <div className="pm-chart">
      {cur && (
        <div className="pm-chart__head" aria-live="polite">
          <div className="min-w-0">
            <strong>{cur.name}</strong>
            <span className="pm-label">
              Rank #{cur.rank}
              {cur.date ? ` · ${cur.date}` : ''}
            </span>
          </div>
          <span className={`pm-chart__d ${cur.delta >= 0 ? 'is-up' : 'is-down'}`}>
            {fmt(cur.delta)}
          </span>
        </div>
      )}
      <div
        className={`pm-chart__bars${rows.some((r) => r.delta < 0) ? '' : ' no-down'}`}
        role="listbox"
        aria-label={`Rating changes, net ${fmt(net)}`}
        tabIndex={0}
        aria-activedescendant={`chart-bar-${sel}`}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (!d) return;
          e.preventDefault();
          setSel((v) => Math.max(0, Math.min(rows.length - 1, v + d)));
        }}
      >
        {rows.map((r, i) => (
          <div
            key={`${r.name}-${i}`}
            id={`chart-bar-${i}`}
            role="option"
            aria-selected={i === sel}
            aria-label={`${r.name}: rank ${r.rank}, ${fmt(r.delta)}`}
            className={`pm-chart__col${i === sel ? ' is-sel' : ''}`}
            onPointerEnter={() => setSel(i)}
            onClick={() => setSel(i)}
            style={{ '--h': Math.abs(r.delta) / max, '--i': i } as CSSProperties}
          >
            <i className={r.delta >= 0 ? 'is-up' : 'is-down'} />
          </div>
        ))}
      </div>
      <p className="pm-label">
        Net over {rows.length} contest{rows.length === 1 ? '' : 's'}{' '}
        <b className={net >= 0 ? 'is-up' : 'is-down'}>{fmt(net)}</b>
      </p>
    </div>
  );
}

function ExtLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="pm-link">
      {children}
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
        <path d="M5 11l6-6M6 5h5v5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    </a>
  );
}

export default ProfileModal;
