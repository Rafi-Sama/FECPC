'use client';
import { useState } from 'react';
import { canFully } from '@fecpc/contracts';
import { useStore } from '@/components/app/Store';
import { QuizPlay } from '@/components/app/learning/QuizPlay';
import { QuizAdmin } from '@/components/app/learning/QuizAdmin';
import { LearnPage } from '@/components/app/learning/Head';
import '@/components/app/learning/learning.layer.css';

export default function QuizPage() {
  const { s, me, quizBank } = useStore();
  // Cosmetic: the server only sends the bank, and only accepts bank edits, for full `learning.curate`.
  const isStaff = !me.system && !!canFully(s.roles, 'learning.curate');
  const [bank, setBank] = useState(false);
  return (
    <LearnPage at="/train/learn/quiz">
      {isStaff && (
        <div className="ln-bar">
          <div className="flex gap-1">
            <button
              className={`shx-chip${bank ? '' : ' on'}`}
              aria-pressed={!bank}
              onClick={() => setBank(false)}
            >
              Today&apos;s quiz
            </button>
            <button
              className={`shx-chip${bank ? ' on' : ''}`}
              aria-pressed={bank}
              onClick={() => setBank(true)}
            >
              Question bank <span className="opacity-60">{quizBank?.length ?? 0}</span>
            </button>
          </div>
          <span className="shx-mono">Members get five a day</span>
        </div>
      )}
      {isStaff && bank ? <QuizAdmin /> : <QuizPlay />}
    </LearnPage>
  );
}
