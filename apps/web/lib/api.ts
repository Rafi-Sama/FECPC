// Next.js API routes are a thin proxy to the NestJS API, which owns sessions, permissions and validation.
import { headers } from 'next/headers';
import { unstable_cache } from 'next/cache';
import type { AppState, PublicEvent } from '@fecpc/contracts';

/**
 * One call to the API. With API_INTERNAL_URL (local development, a self-hosted API) it goes over HTTP; without it
 * the API runs inside this process (`@fecpc/api/inprocess`): one Vercel project, one function per request, and
 * an API with no address of its own. Either way the request passes the API's own guards unchanged.
 */
export async function apiFetch(
  path: string,
  init: { method?: string; headers?: Headers; body?: string } = {},
): Promise<Response> {
  const headers = init.headers ?? new Headers();
  const remote = process.env.API_INTERNAL_URL;
  if (remote)
    return fetch(remote + path, {
      ...init,
      headers,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    });
  const { inject } = await import('@fecpc/api/inprocess');
  const r = await inject({
    method: (init.method ?? 'GET') as 'GET',
    url: path,
    headers: Object.fromEntries(headers),
    payload: init.body,
  });
  const out = new Headers();
  for (const [k, v] of Object.entries(r.headers))
    for (const x of [v].flat()) if (x !== undefined) out.append(k, String(x));
  const empty = r.statusCode === 204 || r.statusCode === 304;
  return new Response(empty ? null : new Uint8Array(r.rawPayload), {
    status: r.statusCode,
    headers: out,
  });
}

/** The API's session cookie: `__Host-` prefixed over HTTPS, plain in local development. */
export const SESSION_COOKIES = ['__Host-fecpc_session', 'fecpc_session'];

// The API checks these to tell a same-site request from a cross-site one (CSRF), so they must reach it unchanged.
const FORWARD = [
  'cookie',
  'content-type',
  'origin',
  'referer',
  'sec-fetch-site',
  'user-agent',
  'if-none-match',
];

/**
 * The browser's address, when a trusted reverse proxy in front of this app reports it. Vercel always does, and
 * overwrites any X-Forwarded-For the visitor sent. Without it every visitor is one address to the API, sharing one
 * rate limit and one failed-sign-in budget.
 */
export function clientIp(h: { get(name: string): string | null }): string {
  return process.env.TRUST_PROXY === '1' || !!process.env.VERCEL
    ? (h.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? '')
    : '';
}

/**
 * Headers for any call to the API: the visitor's address, and the shared secret that proves the call comes from
 * this app (required where the API has a public address, e.g. Vercel, which also rewrites X-Forwarded-For; hence
 * X-Client-Ip).
 */
export function toApi(ip = '', init?: HeadersInit): Headers {
  const h = new Headers(init);
  if (ip) {
    h.set('x-forwarded-for', ip);
    h.set('x-client-ip', ip);
  }
  if (process.env.API_PROXY_SECRET) h.set('x-proxy-secret', process.env.API_PROXY_SECRET);
  return h;
}

/**
 * Forwards the request to the API as-is (method, raw body, the headers above) and returns its answer.
 * API errors arrive as problem+json; they are reshaped to `{ error }`, which is what the pages read.
 */
export async function proxy(req: Request, path: string): Promise<Response> {
  const headers = toApi(clientIp(req.headers));
  for (const h of FORWARD) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }

  let res: Response;
  try {
    res = await apiFetch(path, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.text(),
    });
  } catch {
    return Response.json({ error: 'The server is not answering. Try again.' }, { status: 502 });
  }

  const out = new Headers();
  for (const h of ['content-type', 'content-disposition', 'cache-control', 'etag', 'retry-after']) {
    const v = res.headers.get(h);
    if (v) out.set(h, v);
  }
  for (const c of res.headers.getSetCookie()) out.append('set-cookie', c);

  if (!res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    out.set('content-type', 'application/json');
    return Response.json(
      { ...body, error: body.error ?? body.detail ?? body.message ?? 'That did not work.' },
      { status: res.status, headers: out },
    );
  }
  return new Response(res.status === 304 ? null : res.body, { status: res.status, headers: out });
}

/**
 * Headers for a server component's call to the API: the session cookie and, behind a trusted proxy, the visitor's
 * address. Without the address every page render would count against the web server's own address in the API's
 * per-address rate limit, and one busy minute would sign everyone out. Null when there is no session.
 */
async function asVisitor(): Promise<Headers | null> {
  const h = await headers();
  const cookie = h.get('cookie');
  return cookie ? toApi(clientIp(h), { cookie }) : null;
}

/**
 * True when the request carries a live session. For web routes that call third parties themselves (Codeforces,
 * VJudge): without it anyone could use this server to hammer them, or fill its cache.
 */
export async function signedIn(req: Request): Promise<boolean> {
  const cookie = req.headers.get('cookie');
  if (!cookie) return false;
  const res = await apiFetch('/v1/auth/session', {
    headers: toApi(clientIp(req.headers), { cookie }),
  }).catch(() => null);
  return !!res?.ok;
}

/** The signed-in member's state for a server component, or null when there is no valid session. */
export async function serverState(): Promise<AppState | null> {
  const who = await asVisitor();
  if (!who) return null;
  const res = await apiFetch('/v1/me/state', { headers: who }).catch(() => null);
  if (!res?.ok) return null;
  return ((await res.json()) as { state: AppState | null }).state;
}

/**
 * A read from `POST /v1/queries/{area}` for a server component, as the signed-in member; null when it failed.
 * Pages use it to render their first screen of data with the HTML instead of fetching it after hydration.
 */
export async function serverQuery<T>(
  area: string,
  body: Record<string, unknown>,
): Promise<T | null> {
  const who = await asVisitor();
  if (!who) return null;
  who.set('content-type', 'application/json');
  const res = await apiFetch(`/v1/queries/${area}`, {
    method: 'POST',
    headers: who,
    body: JSON.stringify(body),
  }).catch(() => null);
  return res?.ok ? ((await res.json()) as T) : null;
}

/**
 * Upcoming events for the public site; empty when the API is down. Kept for a minute, so the home and events pages
 * are served from cache instead of rendering per visitor (seat counts may lag by up to a minute there).
 */
const events = unstable_cache(
  async () => {
    const res = await apiFetch('/v1/events', { headers: toApi() });
    if (!res.ok) throw new Error(`events: ${res.status}`); // a failure is not cached
    return (await res.json()) as PublicEvent[];
  },
  ['public-events'],
  { revalidate: 60 },
);
export const publicEvents = (): Promise<PublicEvent[]> => events().catch(() => []);
