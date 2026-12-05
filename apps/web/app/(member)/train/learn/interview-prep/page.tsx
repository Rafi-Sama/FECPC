'use client';
import './interview-prep.styles.css';
import { useOpenProfile } from '@/components/app/shared/ProfileProvider';
import Link from 'next/link';
import { useState } from 'react';
import { PrepTab } from '@/components/app/alumni/PrepTab';
import { LearnPage } from '@/components/app/learning/Head';
import { useStore } from '@/components/app/Store';
import { MemberFace } from '@/components/app/shared/MemberFace';

/** Beside the roadmap list: find a mock-interview partner, and the alumni who answer questions. */
function PrepAside() {
  const { s, me, act, mockers, who, counts } = useStore();
  const on = !!s.flags.mock;
  const others = mockers.filter((id) => id !== me.id);
  const openProfile = useOpenProfile();
  return (
    <aside className="ln-aside">
      <section className="shx-card strong">
        <p className="label">Mock interviews</p>
        <p className="ln-aside-t">Pair with a member for a 45-minute mock</p>
        <p className="shx-mono mb-3.5">
          {others.length
            ? `${others.length} member${others.length === 1 ? '' : 's'} looking`
            : 'Nobody else is looking yet'}
        </p>
        {others.length > 0 && (
          <div className="shx-faces ln-faces mb-3.5">
            {others.slice(0, 6).map((id) => (
              <button
                key={id}
                className="ln-face"
                title={who(id).name}
                aria-label={`Open ${who(id).name}'s profile`}
                onClick={(e) => openProfile(id, e.currentTarget)}
              >
                <MemberFace id={id} name={who(id).name} size={28} />
              </button>
            ))}
          </div>
        )}
        {!me.system && (
          <label className="ln-toggle">
            I&apos;m looking for a partner
            <button
              className={`shx-switch${on ? ' on' : ''}`}
              aria-pressed={on}
              aria-label="Looking for a mock partner"
              onClick={() => act('flag', { key: 'mock', on: !on })}
            />
          </label>
        )}
      </section>
      <section className="shx-card">
        <p className="label mb-2.5">Ask an alumnus</p>
        <p className="body mb-3">
          {counts.alumniCount
            ? `${counts.alumniCount} alumni in the club answer questions about interviews and careers.`
            : 'Alumni answer questions about interviews and careers.'}
        </p>
        <Link className="btn xs line" href="/club/alumni">
          Browse alumni →
        </Link>
      </section>
    </aside>
  );
}

export default function Prep() {
  const [note, setNote] = useState<string | null>(null);
  return (
    <LearnPage at="/train/learn/interview-prep">
      {note && (
        <p className="label mb-3" role="status">
          {note}
        </p>
      )}
      <PrepTab onShowToast={setNote} aside={<PrepAside />} />
    </LearnPage>
  );
}
