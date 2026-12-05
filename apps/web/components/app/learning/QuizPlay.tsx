'use client';
import './learning.styles.css';
import { ProfileLink } from '@/components/app/shared/ProfileProvider';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { InterviewRoadmap } from '@fecpc/contracts';
import { useStore } from '@/components/app/Store';
import { MemberFace } from '@/components/app/shared/MemberFace';

const KEYS = ['A', 'B', 'C', 'D'];
// The quiz day is the club's (Asia/Dhaka) calendar day.
const dhaka = (d = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(d);
const daysAgo = (n: number) => dhaka(new Date(Date.now() - n * 864e5));
const hoursToReset = () => {
  const h = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(new Date()),
  );
  return Math.max(1, 24 - h);
};

/** Consecutive quiz days ending today, or yesterday when today is not played yet. */
function streakOf(days: string[]) {
  const set = new Set(days);
  let n = 0,
    k = set.has(dhaka()) ? 0 : 1;
  while (set.has(daysAgo(k))) {
    n++;
    k++;
  }
  return n;
}

function Aside() {
  const { me, quizDays, quizBoard, who } = useStore();
  const [road, setRoad] = useState<InterviewRoadmap | null>(null);
  useEffect(() => {
    fetch('/api/alumni', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'listInterviewRoadmaps', kind: 'learn' }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (j) => setRoad(j?.roadmaps?.[0] ?? null),
        () => {},
      );
  }, []);
  const days = new Set(quizDays);
  const week = Array.from({ length: 7 }, (_, i) => daysAgo(6 - i));
  const streak = streakOf(quizDays);
  return (
    <aside className="ln-aside">
      <section className="shx-card">
        <p className="label">Quiz streak</p>
        <p className="ln-streak">
          {streak}
          <span> day{streak === 1 ? '' : 's'}</span>
        </p>
        <div
          className="ln-week"
          role="img"
          aria-label={`Played on ${week.filter((d) => days.has(d)).length} of the last 7 days`}
        >
          {week.map((d) => (
            <span
              key={d}
              className={days.has(d) ? 'on' : ''}
              title={`${d}${days.has(d) ? ' · played' : ''}`}
            />
          ))}
        </div>
      </section>
      <section className="shx-card">
        <p className="label mb-2.5">
          Today · {quizBoard.length} member{quizBoard.length === 1 ? '' : 's'} played
        </p>
        {quizBoard.length === 0 && <p className="body dim">Nobody has played yet.</p>}
        {quizBoard.slice(0, 5).map((b, i) => (
          <div key={b.id} className={`ln-board${b.id === me.id ? ' me' : ''}`}>
            <span className="shx-mono">{i + 1}</span>
            <ProfileLink id={b.id} name={who(b.id).name} className="plink-row grow">
              <MemberFace id={b.id} name={who(b.id).name} size={22} />
              <span>{who(b.id).name}</span>
            </ProfileLink>
            <span className="shx-mono">{b.right}/5</span>
          </div>
        ))}
      </section>
      {road && (
        <section className="shx-card">
          <p className="label mb-3">Continue roadmap</p>
          <Link href="/train/learn" className="ln-cont">
            <span className="ln-cont-i" aria-hidden>
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <circle cx="5" cy="6" r="2" />
                <circle cx="19" cy="6" r="2" />
                <circle cx="12" cy="18" r="2" />
                <path d="M7 6h10M6 8l5 8M18 8l-5 8" />
              </svg>
            </span>
            <span className="grow min-w-0">
              <span className="block font-semibold">{road.name}</span>
              <span className="shx-mono block">
                {road.solvedCount} of {road.totalCount} problems · {road.topicCount} topics
              </span>
            </span>
            <span aria-hidden>→</span>
          </Link>
        </section>
      )}
    </aside>
  );
}

export function QuizPlay() {
  const { me, quiz, quizBoard, act } = useStore();
  const firstOpen = quiz.findIndex((q) => q.picked === null);
  // The question on screen; it stays after an answer until "Next" so the reveal can be read.
  const [at, setAt] = useState(firstOpen < 0 ? quiz.length : firstOpen);
  const [busy, setBusy] = useState(false);
  if (quiz.length === 0)
    return (
      <div className="ln-quiz">
        <section className="shx-card strong ln-main">
          <h2 className="ln-q">No quiz today</h2>
          <p className="body dim">The question bank is empty.</p>
        </section>
        <Aside />
      </div>
    );
  const q = quiz[at];
  const answered = quiz.filter((x) => x.picked !== null).length;
  const right = quiz.filter((x) => x.picked !== null && x.picked === x.answer).length;
  const next = quiz.findIndex((x, i) => i > at && x.picked === null);
  const others = quizBoard.filter((b) => b.id !== me.id);
  const beat = others.length
    ? Math.round((others.filter((b) => b.right < right).length / others.length) * 100)
    : null;
  return (
    <div className="ln-quiz">
      <section className="ln-main" aria-label="Quiz">
        <div className="ln-steps-row">
          <div
            className="ln-steps"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={quiz.length}
            aria-valuenow={answered}
            aria-label="Quiz progress"
          >
            {quiz.map((x, i) => (
              <span
                key={x.id}
                className={
                  x.picked === null ? (i === at ? 'cur' : '') : x.picked === x.answer ? 'ok' : 'no'
                }
              />
            ))}
          </div>
          <span className="shx-mono">
            {Math.min(at + 1, quiz.length)} / {quiz.length}
          </span>
        </div>
        {q ? (
          <div key={q.id} className="shx-card strong ln-card ln-slide">
            <h2 className="ln-q">{q.question}</h2>
            <div className="ln-opts">
              {q.options.map((o, k) => {
                const done = q.picked !== null;
                const isRight = done && k === q.answer,
                  isWrong = done && k === q.picked && k !== q.answer;
                return (
                  <button
                    key={k}
                    className={`ln-opt${isRight ? ' right' : isWrong ? ' wrong' : done ? ' dim' : ''}`}
                    disabled={done || busy}
                    onClick={async () => {
                      setBusy(true);
                      await act('quizAnswer', { id: q.id, pick: k });
                      setBusy(false);
                    }}
                  >
                    {(isRight || isWrong) && <i className="ln-sweep" />}
                    <b className="ln-key">{KEYS[k]}</b>
                    <span className="grow">{o}</span>
                    {isRight && <span className="ln-mark ok">Correct</span>}
                    {isWrong && <span className="ln-mark no">Your pick</span>}
                  </button>
                );
              })}
            </div>
            {q.picked !== null && (
              <>
                {q.why && (
                  <div className="ln-why">
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="var(--acc)"
                      strokeWidth="2"
                      aria-hidden
                    >
                      <path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9V16h7v-2.1A6 6 0 0012 3z" />
                    </svg>
                    <p>{q.why}</p>
                  </div>
                )}
                <div className="ln-next">
                  <span className="shx-mono">{q.clubRight ?? 0}% of the club got this right</span>
                  <button className="btn sm" onClick={() => setAt(next < 0 ? quiz.length : next)}>
                    {next < 0 ? 'See results' : 'Next'} →
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="shx-card strong ln-card ln-done">
            <svg
              className="ln-trophy"
              width="64"
              height="64"
              viewBox="0 0 24 24"
              fill="none"
              stroke="var(--acc)"
              strokeWidth="1.6"
              aria-hidden
            >
              <path d="M8 4h8v5a4 4 0 01-8 0zM8 6H4v1a3 3 0 004 3M16 6h4v1a3 3 0 01-4 3M12 13v4M8 21h8M9 17h6" />
            </svg>
            <p className="ln-score">
              {right}
              <span>/{quiz.length}</span>
            </p>
            {beat !== null && (
              <p className="shx-mono good">better than {beat}% of the club today</p>
            )}
            <p className="shx-mono mt-2">next quiz in {hoursToReset()}h</p>
            <div className="ln-review">
              {quiz.map((x) => {
                const ok = x.picked === x.answer;
                return (
                  <div key={x.id} className="ln-rvw">
                    <span
                      className={`ln-rvw-m ${ok ? 'ok' : 'no'}`}
                      aria-label={ok ? 'Right' : 'Wrong'}
                    >
                      {ok ? '✓' : '✗'}
                    </span>
                    <div>
                      <p className="font-semibold">{x.question}</p>
                      <p className="shx-mono mt-1">
                        {ok
                          ? `You: ${x.options[x.picked!]}`
                          : `You: ${x.picked === null ? '—' : x.options[x.picked]} · Answer: ${x.answer === null ? '—' : x.options[x.answer]}`}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex justify-center mt-5">
              <Link href="/train/learn/interview-prep" className="btn sm">
                Do prep →
              </Link>
            </div>
          </div>
        )}
      </section>
      <Aside />
    </div>
  );
}
