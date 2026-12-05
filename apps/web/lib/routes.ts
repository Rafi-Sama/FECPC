// Member-area URLs. Each sidebar page lives under its group (/train, /play, /club, /run) and each of its tabs is a
// path segment under it; the default tab is the page's own path.

/** Old `/app/...` paths (bookmarks, links already sent in notifications) and where they live now. */
const LEGACY: Record<string, string> = {
  '': '/today',
  ops: '/run/workspace',
  admin: '/run/desk',
  sheets: '/train/sheets',
  contests: '/train/contests',
  'contest-day': '/train/contests/contest-day',
  learn: '/train/learn',
  courses: '/train/learn/courses',
  quiz: '/train/learn/quiz',
  prep: '/train/learn/interview-prep',
  teams: '/train/icpc-teams',
  arena: '/play/arena',
  events: '/club/events',
  community: '/club/community',
  directory: '/club/members',
  members: '/club/members',
  career: '/club/alumni',
  alumni: '/club/alumni',
  wiki: '/club/wiki',
  finance: '/club/finance',
  notifications: '/inbox',
  profile: '/profile',
  xp: '/xp',
};

/** The current URL for an old `/app/...` one, or null when it is not one. `?tab=` becomes a path segment. */
export function legacyPath(path: string, search: URLSearchParams): string | null {
  const m = /^\/app(?:\/([^/]+)(\/.*)?)?\/?$/.exec(path);
  if (!m) return null;
  const base = LEGACY[m[1] ?? ''];
  if (!base) return '/today';
  const tab = search.get('tab')?.toLowerCase();
  search.delete('tab');
  if (tab && /^(prep|interview|interview-prep)$/.test(tab)) return '/train/learn/interview-prep';
  let rest = m[2] ?? (tab && tab !== 'feed' && tab !== 'alumni' ? `/${tab}` : '');
  // A job or a blog post opened by query is its own route now.
  for (const [k, sub] of [
    ['job', '/jobs'],
    ['read', '/blogs'],
  ] as const) {
    const id = search.get(k);
    if (base !== '/club/alumni' || !id) continue;
    search.delete(k);
    rest = `${sub}/${encodeURIComponent(id)}`;
  }
  const q = search.toString();
  return `${base}${rest}${q ? `?${q}` : ''}`;
}

/** The old Admin page was split into Desk and People: where each of its tabs lives now. */
const ADMIN: Record<string, string> = {
  '': '/run/desk',
  recruit: '/run/desk/recruit',
  requests: '/run/desk/profile-changes',
  xp: '/run/desk/xp',
  members: '/run/people',
  permissions: '/run/people/permissions',
  'audit-log': '/run/people/audit-log',
};
/** The current URL for an old /run/admin one, or null when it is not one. */
export function adminPath(path: string): string | null {
  const m = /^\/run\/admin(?:\/([^/]+))?\/?$/.exec(path);
  return m ? (ADMIN[m[1] ?? ''] ?? '/run/desk') : null;
}

/** Finance's officer tabs moved to Run → Treasury: where each lives now. */
const TREASURY: Record<string, string> = {
  payments: '/run/treasury',
  expenses: '/run/treasury/expenses',
  'member-dues': '/run/treasury/member-dues',
  messages: '/run/treasury/messages',
  'club-fund': '/run/treasury/club-fund',
};
/** The current URL for an old /club/finance officer tab, or null when it is not one. */
export function treasuryPath(path: string): string | null {
  const m = /^\/club\/finance\/([^/]+)\/?$/.exec(path);
  return (m && TREASURY[m[1]!]) ?? null;
}

/** Public pages: everything else is for signed-in members, and a visitor is sent to /login instead. */
const PUBLIC = [
  '/',
  '/about',
  '/alumni',
  '/apply',
  '/blog',
  '/contact',
  '/contests',
  '/events',
  '/gallery',
  '/leaderboard',
  '/login',
  '/projects',
  '/verify',
];
export const isPublic = (path: string) =>
  PUBLIC.some((p) => path === p || (p !== '/' && path.startsWith(`${p}/`)));
