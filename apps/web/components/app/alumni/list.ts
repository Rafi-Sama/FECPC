import type { AlumniSummary } from '@fecpc/contracts';

/** One page of the alumni list, as /api/alumni `listAlumni` answers it. */
export type AlumniList = {
  alumni: AlumniSummary[];
  total: number;
  hasMore: boolean;
  batchOptions: number[];
  locationOptions: string[];
};
export const ALUMNI_PAGE = 16;
/** The first page for the default filters: what the Alumni route renders on the server. */
export const ALUMNI_FIRST = { action: 'listAlumni', page: 0, pageSize: ALUMNI_PAGE } as const;

/** The first page of Jobs and of Blogs for their default filters: what their tabs and routes start from. */
export const JOBS_FIRST = { action: 'listAlumniJobs', sort: 'soon', offset: 0 } as const;
export const BLOGS_FIRST = { action: 'listBlogPosts', sort: 'best', pageSize: 20 } as const;

/** The last first-page answer of a list, by its request body: its tab shows it at once while it refreshes. */
export const seen = new Map<string, unknown>();

/** Loads a first page into `seen` in the background, so its tab opens without waiting. */
export function prefetch(body: object) {
  const req = JSON.stringify(body);
  if (seen.has(req)) return;
  void fetch('/api/alumni', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: req,
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => d && !seen.has(req) && seen.set(req, d))
    .catch(() => {});
}
