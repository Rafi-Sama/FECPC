import type { ClubEvent } from '@fecpc/contracts';
import { serverQuery } from '@/lib/api.ts';

/** The first 24 upcoming events (one screen of cards), rendered with the page. */
export const firstUpcoming = async () =>
  (await serverQuery<ClubEvent[]>('events', { action: 'list', upcoming: true, limit: 24 })) ??
  undefined;
