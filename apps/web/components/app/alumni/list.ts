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
