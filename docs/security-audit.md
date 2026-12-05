# Security audit

December 2026, before the first Vercel production deploy. The code was read end to end, then attacked live: a
production build (`next start`, API in-process, as on Vercel) against the perf database, with members, officers
and the Super Admin signed in.

## Live attacks, all refused

| Area          | Tried                                                                                                                                            | Result                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| CSRF          | foreign Origin, `null` Origin, look-alike origin, foreign Referer, `Sec-Fetch-Site: cross-site`, `text/plain` and form bodies                    | 403 / 415                                                     |
| Sessions      | no cookie, forged token, token after logout, session of a member suspended mid-session                                                           | 401                                                           |
| Escalation    | as a member: role, post, post grants, appoint President, suspend, cash payment, mail retry, delete others' content, edit another profile, export | 403 from the handler                                          |
| Officer reads | dues, applicants, annual report, feed reports, applicant and profile-request photos as a member                                                  | 403                                                           |
| Data exposure | other members' email, phone, student ID in profile, roster and state; hashes or tokens anywhere                                                  | none; contact details only to the member and records officers |
| Dispatcher    | `constructor`, `__proto__`, `toString`, empty type, array body, malformed JSON, 2 MB body                                                        | 400 / 413                                                     |
| Injection     | SQL-shaped ids and filters; path traversal through avatar ids                                                                                    | 400 / 404, no database errors leaked                          |
| Stored XSS    | `<script>`, `<img onerror>`, `javascript:` and `//host` links in a post, rendered in Chromium                                                    | shown as text, nothing runs                                   |
| Brute force   | 7 wrong passwords; then the right one; case and space variants of the email                                                                      | 429 from the 6th, shared counter                              |
| Flood         | 330 requests in one burst from one address                                                                                                       | 429 past 300 a minute                                         |
| Headers       | CSP, X-Frame-Options, nosniff, HSTS, Referrer-Policy, no X-Powered-By                                                                            | all present                                                   |

## Fixed in this audit

- **Every visitor was one address on Vercel.** Without `TRUST_PROXY=1` the web app sent no client address, so the
  in-process API saw `127.0.0.1` for everyone. That would have meant one 300-a-minute limit for the whole site,
  one 50-failure sign-in budget that a single attacker could use up to lock everyone out, and 10 applications an
  hour for all applicants together. `clientIp` now trusts `X-Forwarded-For` on Vercel automatically (Vercel
  overwrites it). The apply page and the OAuth callback now pass the visitor's address too. A visitor's own
  `X-Forwarded-For` is still ignored when not behind a trusted proxy.
- **Applications from a shared campus address:** 10 an hour without the human check, 60 with Turnstile on.
- **`APP_ENV` left at `local` on Vercel** would have dropped `Secure` from the session cookie and skipped every
  production check. Startup now refuses it.
- **Protocol-relative markdown links** (`//host`) passed as site paths; they are now refused like `javascript:`.
- **`cross-spawn` advisories** (1 critical, 2 high) via `@vercel/functions`: overridden to 7.1.x. `pnpm audit
--prod` is clean; one low-severity dev-only advisory remains.
- **Applicant photos were kept forever**, declined ones included. They are now dropped when the application is
  decided (an accepted photo lives on as the member's own), and the schema clears the ones already kept.
- **Event banners** were stored as uploaded, up to 500 KB. Like avatars, they are now cropped and scaled in the
  browser (1200×630 WebP), so any photo fits.
- **The email cleaner's `data:text/html` rule never matched.** It is fixed and covered by a test.

## Reviewed and sound

- Passwords: scrypt, 10 to 128 characters, a dummy hash for unknown accounts, rehash on sign-in. Sessions:
  32 random bytes, stored as SHA-256, httpOnly, SameSite Lax, `__Host-` and Secure outside local. Expiry is
  idle and absolute, with at most 10 per member. Changing a password or accepting an invite signs out every
  other session.
- OAuth: random `state` in a path-scoped cookie; the code is redeemed by the API with the secret; only verified
  emails of existing, active, non-system members; a linked account cannot be taken over.
- Every member action runs in one transaction with a row lock on the actor. Suspended members are refused, writes
  are capped at 120 a minute and 3,000 a day, and each handler checks its own capability.
- SQL is parameterised; the few interpolated `order by` clauses come from fixed lists.
- Uploads: data URLs must be PNG, JPEG or WebP with matching magic bytes and a size cap. Link fields must be
  http(s) and are checked on the server. Banners are JSON-quoted inside CSS `url()`.
- Officer-written HTML (emails, certificates) is previewed in `sandbox=""` iframes. Printed documents escape
  every value. Template variables are HTML-escaped. CSV export neutralises formulas.
- Outbound requests go only to fixed hosts (Codeforces, VJudge, Google, GitHub, Greenhouse, Lever, Turnstile),
  with user parts validated and encoded, so there is no SSRF.
- Cron and the proxy secret use constant-time comparison.
- Email: one queue in Postgres, sent after the action commits. Each account stays within its own rolling 24-hour
  limit (default 400) and pace (20 a minute). Several free accounts add up. A quota or login failure pauses the
  account and keeps its mail queued. Officers' custom templates are cleaned, their variables are escaped, and a
  plain-text part is added. Checked end to end through Mailpit.
- Images: data URLs in Postgres (avatars ~20–40 KB, banners under 700 KB), served at versioned URLs with
  `s-maxage` for a year, so the CDN serves them after the first view.

## Before going live

- Set `APP_ENV=production`, `APP_PUBLIC_URL` and `CORS_ORIGINS` (the https site), `CRON_SECRET`, and the
  Supabase `DATABASE_URL`. Startup refuses to run without them.
- Turn on Turnstile (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`) before opening a recruitment link.
- Known trade-off: 20 wrong passwords for one email within 15 minutes lock that email's password sign-in for
  15 minutes from every address. Google and GitHub sign-in still work.
- Email (free): a Gmail account with 2-step verification and an app password, as
  `SMTP_URL=smtps://club%40gmail.com:<app-password>@smtp.gmail.com:465`. `MAIL_FROM` must be that address
  (Gmail rewrites any other). Add more accounts, separated by spaces, for more than about 400 a day. Send a test
  from the template editor after deploying.
- One Vercel project holds every variable, the web app's and the API's: `GOOGLE_CLIENT_ID`/`SECRET`,
  `GITHUB_CLIENT_ID`/`SECRET`, `TURNSTILE_SITE_KEY`/`SECRET_KEY`, `SMTP_URL`, `MAIL_FROM`. Leave
  `API_INTERNAL_URL` and `API_PROXY_SECRET` empty, and register the callback URLs
  `https://<site>/api/auth/{google,github}/callback` with Google and GitHub.
- First sign-in: set `SUPER_ADMIN_EMAIL` to your Google or GitHub address. The production build's migration
  creates that Super Admin while none exists; sign in with Google or GitHub, then appoint the President.
- GitHub → Settings → Environments → `production`: secret `VERCEL_TOKEN`, variables `VERCEL_ORG_ID`,
  `VERCEL_PROJECT_ID` and `APP_PUBLIC_URL` (the deploy job stops at once, naming any that are missing). Protect
  `main` so a pull request needs the "Verify" check to pass before it can be merged. In Vercel, set the project's
  Root Directory to `apps/web` and its Node.js version to the one in `ci.yml`.
