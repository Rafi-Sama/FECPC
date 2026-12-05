import { serverQuery } from '@/lib/api.ts';
import Community, { type IdeasFirst } from '../client';
import { IDEAS_FIRST } from '../first';

/** Community's Ideas tab, with the first page of ideas rendered on the server. */
export default async function Tab() {
  return (
    <Community
      initialFeed={null}
      initialIdeas={await serverQuery<IdeasFirst>('community', IDEAS_FIRST)}
    />
  );
}
