export const permissionMatrix =
  'tbl matrix [&_th]:text-center [&_th]:whitespace-nowrap [&_td]:text-center [&_td]:whitespace-nowrap [&_th:first-child]:text-left [&_th:first-child]:whitespace-normal [&_th:first-child]:min-w-[220px] [&_td:first-child]:text-left [&_td:first-child]:whitespace-normal [&_td:first-child]:min-w-[220px] max-[640px]:[&_td:first-child]:min-w-[150px] max-[640px]:[&_td:first-child]:sticky max-[640px]:[&_td:first-child]:left-0 max-[640px]:[&_td:first-child]:z-1 max-[640px]:[&_td:first-child]:bg-bg max-[640px]:[&_th:first-child]:min-w-[150px] max-[640px]:[&_th:first-child]:sticky max-[640px]:[&_th:first-child]:left-0 max-[640px]:[&_th:first-child]:z-1 max-[640px]:[&_th:first-child]:bg-bg';

/** Capabilities grouped by area, by their key's prefix, so the matrix reads in sections. */
export const CAP_GROUPS: [string, string[]][] = [
  ['Everyone', ['profile', 'directory', 'feed', 'idea']],
  ['Training', ['teams', 'sheet', 'learning', 'contest', 'interview']],
  ['Money', ['payments', 'finance', 'expense']],
  ['Events and community', ['event', 'announce', 'poll', 'wiki']],
  ['Alumni', ['alumni', 'blog']],
  ['Members and admin', ['application', 'member', 'roles', 'audit', 'data']],
];
