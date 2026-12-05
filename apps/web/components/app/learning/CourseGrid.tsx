'use client';
import './learning.styles.css';
import { useState } from 'react';
import type { Course } from '@fecpc/contracts';
import { Avatar } from '@/components/pixel/Sprites';
import { useConfirm } from '@/components/app/shared/PromptDialog';
import { useStore } from '@/components/app/Store';

// A stable cover colour and a topic glyph per course, so the grid reads at a glance.
const COVERS = ['#FFD23F', '#2CC8DB', '#FF8FB1', '#9DB0FF', '#6FD99A', '#F7B05B'];
const GLYPHS: [RegExp, string][] = [
  [
    /graph|tree|dfs|bfs/i,
    'M5 6a2 2 0 100-4 2 2 0 000 4zM19 6a2 2 0 100-4 2 2 0 000 4zM12 22a2 2 0 100-4 2 2 0 000 4zM7 4h10M6 6l5 12M18 6l-5 12',
  ],
  [/dp|dynamic/i, 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'],
  [/math|number|combinator/i, 'M5 5l14 14M19 5L5 19M4 12h16'],
  [/string|text/i, 'M4 7h16M4 12h10M4 17h13'],
  [
    /algorithm|cp|competitive|contest/i,
    'M8 4h8v5a4 4 0 01-8 0zM8 6H4v1a3 3 0 004 3M16 6h4v1a3 3 0 01-4 3M12 13v4M8 21h8',
  ],
];
const BOOK =
  'M4 5a1 1 0 011-1h5a2 2 0 012 2v14a2 2 0 00-2-2H4zM20 5a1 1 0 00-1-1h-5a2 2 0 00-2 2v14a2 2 0 012-2h6z';
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

export function CourseGrid({ courses, isStaff }: { courses: Course[]; isStaff: boolean }) {
  const { act } = useStore();
  const confirm = useConfirm();
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDelete = async (course: Course) => {
    const ok = await confirm(
      'Delete course?',
      `Members will no longer see “${course.title}”.`,
      'Delete',
      true,
    );
    if (!ok) return;
    setDeletingId(course.id);
    await act('courseDelete', { id: course.id });
    setDeletingId(null);
  };

  if (courses.length === 0)
    return (
      <section className="shx-card">
        <p className="body dim">No courses have been added yet.</p>
      </section>
    );

  return (
    <div className="ln-courses">
      {courses.map((c, i) => {
        const fresh = !!c.at && Date.now() - Date.parse(c.at) < 14 * 864e5;
        const glyph = GLYPHS.find(([re]) => re.test(`${c.title} ${c.description}`))?.[1] ?? BOOK;
        return (
          <article key={c.id} className="ln-course" style={{ animationDelay: `${i * 0.05}s` }}>
            <div className="ln-cv" style={{ background: COVERS[hash(c.title) % COVERS.length] }}>
              <span className="ln-cv-tags">
                <span className="ln-tag dark">
                  {c.weeks} week{c.weeks === 1 ? '' : 's'}
                </span>
                {fresh && <span className="ln-tag light">New</span>}
              </span>
              <svg
                width="70"
                height="70"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#0B0B0B"
                strokeWidth="1.4"
                aria-hidden
              >
                <path d={glyph} />
              </svg>
            </div>
            <div className="ln-body">
              <div>
                <span className="label ln-by-l">by</span>
                <span className="ln-by">
                  <Avatar name={c.instructor} size={22} />
                  {c.instructor}
                </span>
              </div>
              <h3 className="ln-title">{c.title}</h3>
              {c.description && <p className="ln-desc">{c.description}</p>}
              <div className="ln-actions">
                <a
                  className="btn xs ln-open"
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open course
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="square"
                    aria-hidden
                  >
                    <path d="M7 17L17 7M9 7h8v8" />
                  </svg>
                </a>
                {isStaff && (
                  <button
                    type="button"
                    className="btn xs line"
                    disabled={deletingId === c.id}
                    onClick={() => handleDelete(c)}
                  >
                    {deletingId === c.id ? 'Deleting…' : 'Delete'}
                  </button>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
