import { serverQuery } from '@/lib/api.ts';
import Community, { type FeedFirst } from './client';

/** Community's Feed tab, with the feed's first page rendered on the server. The other tabs' routes skip it. */
export default async function CommunityPage() {
  // The same request client.tsx sends for its default filters.
  const initialFeed = await serverQuery<FeedFirst>('community', {
    action: 'listFeedPosts',
    q: '',
    category: 'all',
    sort: 'hot',
    mine: false,
    cursor: null,
    limit: 20,
  });
  return <Community initialFeed={initialFeed} />;
}
