'use client';
import { ViewsPage } from '../shared/ViewsPage';

const VIEWS = [
  ['/train/learn', 'Roadmap'],
  ['/train/learn/courses', 'Courses'],
  ['/train/learn/quiz', 'Quiz'],
  ['/train/learn/interview-prep', 'Interview prep'],
] as const;

/** The Learn page frame: one title and a switch over its four routes. */
export function LearnPage({
  at,
  children,
}: {
  at: (typeof VIEWS)[number][0];
  children: React.ReactNode;
}) {
  return (
    <ViewsPage title="Learn" views={VIEWS} at={at} className="learn">
      {children}
    </ViewsPage>
  );
}
