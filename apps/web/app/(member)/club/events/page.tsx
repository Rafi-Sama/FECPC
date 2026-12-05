import EventsPage from './client';
import { firstUpcoming } from './first';

/** The events page, with the first screen of upcoming events rendered on the server. */
export default async function Events() {
  return <EventsPage upcoming={await firstUpcoming()} />;
}
