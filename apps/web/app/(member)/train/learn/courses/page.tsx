'use client';
import { useState } from 'react';
import { canFully } from '@fecpc/contracts';
import { useStore } from '@/components/app/Store';
import { CourseGrid } from '@/components/app/learning/CourseGrid';
import { CourseForm } from '@/components/app/learning/CourseForm';
import { LearnPage } from '@/components/app/learning/Head';
import '@/components/app/learning/learning.layer.css';

export default function Courses() {
  const { s, me, courses } = useStore();
  const [adding, setAdding] = useState(false);
  // Cosmetic: the server refuses courseAdd/courseDelete without full `learning.curate`.
  const isStaff = !me.system && !!canFully(s.roles, 'learning.curate');
  return (
    <LearnPage at="/train/learn/courses">
      {isStaff &&
        (adding ? (
          <div className="mb-4">
            <CourseForm onDone={() => setAdding(false)} onCancel={() => setAdding(false)} />
          </div>
        ) : (
          <div className="ln-bar">
            <span className="label">
              {courses.length} course{courses.length === 1 ? '' : 's'}
            </span>
            <button type="button" className="btn xs" onClick={() => setAdding(true)}>
              + Add a course
            </button>
          </div>
        ))}
      <CourseGrid courses={courses} isStaff={isStaff} />
    </LearnPage>
  );
}
