'use client';
import { ViewsPage } from '../shared/ViewsPage';

const VIEWS = [
  ['/train/contests', 'Club board'],
  ['/train/contests/contest-day', 'Contest day'],
] as const;

/** The Contests page frame: title and the Club board / Contest day switch (two routes, one page). */
export function ContestsPage({
  at,
  children,
}: {
  at: (typeof VIEWS)[number][0];
  children: React.ReactNode;
}) {
  return (
    <ViewsPage title="Contests" views={VIEWS} at={at} className="contests">
      {children}
    </ViewsPage>
  );
}
