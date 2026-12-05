import type { ClubEvent } from '@fecpc/contracts';
import { serverQuery } from '@/lib/api.ts';
import EventsPage from '../client';
import { firstUpcoming } from '../first';

/** Mine, Past and Calendar read every event: rendered on the server with the page, not fetched after it. */
export default async function Events() {
  const [upcoming, all] = await Promise.all([
    firstUpcoming(),
    serverQuery<ClubEvent[]>('events', { action: 'list' }),
  ]);
  return <EventsPage upcoming={upcoming} all={all ?? undefined} />;
}
