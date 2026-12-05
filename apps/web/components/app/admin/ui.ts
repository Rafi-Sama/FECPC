/** Capabilities grouped by area, by their key's prefix, so the matrix reads in sections. */
export const CAP_GROUPS: [string, string[]][] = [
  ['Everyone', ['profile', 'directory', 'feed', 'idea']],
  ['Training', ['teams', 'sheet', 'learning', 'contest', 'interview']],
  ['Money', ['payments', 'finance', 'expense']],
  ['Events and community', ['event', 'announce', 'poll', 'wiki']],
  ['Alumni', ['alumni', 'blog']],
  ['Members and admin', ['application', 'member', 'roles', 'audit', 'data']],
];
