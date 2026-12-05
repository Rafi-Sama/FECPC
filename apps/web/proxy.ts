import { NextResponse, type NextRequest } from 'next/server';
import { adminPath, isPublic, legacyPath, treasuryPath } from '@/lib/routes';

// Routing before render: old /app links move to their new paths, a signed-in member opening the home page goes to
// Today, and a visitor asking for any non-public path (real or not) goes to /login, so the member area's routes
// can't be probed from outside. Only the cookie's presence is checked here; the member layout validates the session.
export function proxy(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  const moved =
    legacyPath(pathname, new URLSearchParams(searchParams)) ??
    (adminPath(pathname) && `${adminPath(pathname)}${req.nextUrl.search}`) ??
    (treasuryPath(pathname) && `${treasuryPath(pathname)}${req.nextUrl.search}`);
  if (moved) return NextResponse.redirect(new URL(moved, req.url), 308);
  const signedIn = req.cookies.has('fecpc_session') || req.cookies.has('__Host-fecpc_session');
  if (signedIn && pathname === '/') return NextResponse.redirect(new URL('/today', req.url));
  if (!signedIn && !isPublic(pathname)) return NextResponse.redirect(new URL('/login', req.url));
  return NextResponse.next();
}

export const config = {
  // Not the API, Next's own files, or anything with a file extension (public/ assets, icon.svg, the manifest).
  matcher: ['/((?!api/|_next/|.*\\.[^/]+$).*)'],
};
