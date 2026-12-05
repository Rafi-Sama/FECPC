# Performance audit

State as of 2026-12-05. Branch `tail`, uncommitted work included. `pnpm verify` passes (151 tests).

## How it was measured

- **Data:** `fecpc_perf`, filled by `apps/api/scripts/perf-seed.sql` (about 10× a large club: 5,027 members,
  500k solves, 20k posts, 200k audit rows). Run `pnpm db:migrate` against it before measuring.
- **Server:** production build (`next build`, `next start -p 3100`), API in-process as on Vercel
  (`API_INTERNAL_URL` empty), `DATABASE_URL` pointing at `fecpc_perf`, `CORS_ORIGINS`/`APP_PUBLIC_URL` set to
  `http://localhost:3100`.
- **Lighthouse 12:** mobile, default throttling, CPU slowdown 4 on mains power (2 on battery). One page at a time,
  with no builds or tests running alongside.
- **Accounts:** a member (`tasnim`) for member pages, the president (`tanvir`) for `/run/*`. Never `admin`: it is the
  system operator account, and the shell redirects most pages to `/run/desk`.
- **Noise:** identical builds of the same page score 89, 95, 89 on this laptop, from CPU timing, not bytes. Quote
  medians, and treat ±4 points as noise.

## Lighthouse results

The performance, best-practices and SEO columns come from the full sweep. The accessibility column is the latest
re-audit, taken after the fixes below.

### Public pages (logged out)

| Page              | Perf | A11y | BP  | SEO | LCP   |
| ----------------- | ---- | ---- | --- | --- | ----- |
| `/` (median of 3) | 96   | 100  | 100 | 100 | 2.8 s |
| `/login`          | 99   | 100  | 100 | 100 | 2.0 s |
| `/about`          | 96   | 100  | 100 | 100 | 2.7 s |
| `/alumni`         | 97   | 100  | 100 | 100 | 2.5 s |
| `/blog`           | 96   | 100  | 100 | 100 | 2.7 s |
| `/contact`        | 99   | 100  | 100 | 100 | 2.0 s |
| `/contests`       | 99   | 100  | 100 | 100 | 2.1 s |
| `/events`         | 99   | 100  | 100 | 100 | 2.1 s |
| `/leaderboard`    | 98   | 100  | 100 | 100 | 2.3 s |
| `/projects`       | 97   | 98   | 100 | 100 | 2.5 s |
| `/verify`         | 99   | 100  | 100 | 100 | 2.0 s |

`/gallery` is 404 by design until `public/gallery` has photos.

### Member pages (as `tasnim`)

Performance is a single run, so ±4 applies. Pages marked * were re-audited after their fix.

| Page                                   | Perf | A11y | LCP   | TBT    | CLS   |
| -------------------------------------- | ---- | ---- | ----- | ------ | ----- |
| `/today`                               | 91   | 100  | 3.4 s | 32 ms  | 0     |
| `/profile`                             | 95   | 95   | 2.9 s | 45 ms  | 0.008 |
| `/inbox`                               | 92   | 100  | 3.3 s | 84 ms  | 0     |
| `/xp`                                  | 95   | 100  | 2.9 s | 43 ms  | 0.013 |
| `/club/alumni`                         | 95   | 100  | 2.9 s | 43 ms  | 0     |
| `/club/alumni/blogs`                   | 90   | 96   | 3.5 s | 74 ms  | 0     |
| `/club/alumni/blogs/[slug]`            | 89   | 97   | 3.6 s | 77 ms  | 0     |
| `/club/alumni/jobs`                    | 92   | 100  | 3.3 s | 34 ms  | 0     |
| `/club/alumni/jobs/[id]`               | 90   | 100  | 3.6 s | 40 ms  | 0     |
| `/club/community`                      | 94   | 100  | 3.0 s | 59 ms  | 0     |
| `/club/community/announcements`        | 87   | 100  | 3.7 s | 36 ms  | 0.074 |
| `/club/community/ideas`                | 94   | 100  | 3.0 s | 52 ms  | 0     |
| `/club/community/polls`                | 94   | 100  | 3.0 s | 39 ms  | 0     |
| `/club/events`                         | 91   | 100  | 3.4 s | 53 ms  | 0     |
| `/club/events/calendar`                | 89   | 100  | 3.0 s | 216 ms | 0     |
| `/club/events/[id]`                    | 94   | 100  | 3.0 s | 37 ms  | 0     |
| `/club/events/mine`                    | 93   | 100  | 3.0 s | 50 ms  | 0     |
| `/club/events/new`                     | 94   | 100  | 3.0 s | 38 ms  | 0     |
| `/club/events/past`                    | 92   | 100  | 2.9 s | 177 ms | 0     |
| `/club/finance`                        | 89   | 100  | 3.6 s | 92 ms  | 0     |
| `/club/finance/my-requests`            | 94   | 100  | 2.9 s | 91 ms  | 0     |
| `/club/finance/transparency`*          | 89   | 100  | 3.6 s | —      | 0     |
| `/club/members`                        | 95   | 100  | 2.9 s | 36 ms  | 0     |
| `/club/wiki`                           | 95   | 100  | 2.9 s | 48 ms  | 0     |
| `/club/wiki/[page]`                    | 95   | 100  | 2.9 s | 43 ms  | 0     |
| `/play/arena`                          | 95   | 96   | 2.9 s | 53 ms  | 0     |
| `/play/arena/challenges`*              | 95   | 100  | 2.9 s | 44 ms  | 0     |
| `/play/arena/fantasy`                  | 95   | 100  | 2.9 s | 44 ms  | 0.001 |
| `/play/arena/ranks`                    | 95   | 100  | 2.9 s | 43 ms  | 0.026 |
| `/play/arena/trophies`*                | 91   | 100  | 2.9 s | 48 ms  | —     |
| `/train/contests`                      | 91   | 100  | 3.4 s | 40 ms  | 0     |
| `/train/contests/contest-day`          | 95   | 100  | 2.9 s | 43 ms  | 0     |
| `/train/contests/contest-day/balloons` | 95   | 100  | 2.9 s | 41 ms  | 0     |
| `/train/contests/contest-day/previous` | 91   | 100  | 3.5 s | 45 ms  | 0     |
| `/train/contests/contest-day/setup`    | 91   | 100  | 3.5 s | 46 ms  | 0     |
| `/train/icpc-teams`                    | 95   | 100  | 2.9 s | 38 ms  | 0     |
| `/train/icpc-teams/invites`            | 91   | 100  | 3.4 s | 35 ms  | 0     |
| `/train/icpc-teams/strength`           | 91   | 100  | 3.4 s | 37 ms  | 0     |
| `/train/learn`                         | 91   | 100  | 3.5 s | 43 ms  | 0.001 |
| `/train/learn/courses`                 | 92   | 98   | 3.3 s | 47 ms  | 0     |
| `/train/learn/interview-prep`          | 91   | 100  | 3.5 s | 43 ms  | 0.038 |
| `/train/learn/quiz`                    | 91   | 100  | 3.4 s | 44 ms  | 0.003 |
| `/train/sheets`*                       | 91   | 100  | 2.9 s | 44 ms  | 0     |
| `/train/sheets/core`                   | 95   | 96   | 2.9 s | 50 ms  | 0     |
| `/train/sheets/curated`*               | 95   | 100  | 2.9 s | 43 ms  | 0     |

### Officer pages (as `tanvir`)

| Page                        | Perf | A11y | LCP   | TBT    |
| --------------------------- | ---- | ---- | ----- | ------ |
| `/run/desk`                 | 89   | 98   | 3.6 s | 52 ms  |
| `/run/desk/profile-changes` | 88   | 100  | 3.8 s | 53 ms  |
| `/run/desk/recruit`         | 88   | 100  | 3.7 s | 67 ms  |
| `/run/desk/xp`              | 88   | 98   | 3.8 s | 46 ms  |
| `/run/people`               | 92   | 100  | 3.3 s | 41 ms  |
| `/run/people/audit-log`*    | 94   | 100  | 2.9 s | 56 ms  |
| `/run/people/permissions`   | 89   | 98   | 3.6 s | 47 ms  |
| `/run/treasury`             | 88   | 100  | 3.8 s | 52 ms  |
| `/run/treasury/club-fund`   | 89   | 100  | 3.6 s | 41 ms  |
| `/run/treasury/expenses`    | 90   | 100  | 3.5 s | 43 ms  |
| `/run/treasury/member-dues` | 88   | 100  | 3.8 s | 54 ms  |
| `/run/treasury/messages`    | 88   | 100  | 3.8 s | 48 ms  |
| `/run/workspace`            | 90   | 96   | 3.6 s | 52 ms  |
| `/run/workspace/documents`  | 94   | 100  | 3.0 s | 57 ms  |
| `/run/workspace/inventory`  | 90   | 100  | 3.6 s | 45 ms  |
| `/run/workspace/reports`    | 90   | 96   | 3.0 s | 110 ms |

SEO is 100 on every page. Best practices is 96 on member pages only because the demo accounts' Codeforces handles do
not exist, so `/api/cf/<handle>` answers 404 and the browser logs it. Real handles do not trigger this.

Not audited: `/alumni-desk/*` (404 unless the account is alumni) and desktop width.

## Why member pages sit at 89–95

Lighthouse charges every byte requested before the page's main content appears:

| Before the first paint                       | Compressed                      |
| -------------------------------------------- | ------------------------------- |
| React + Next.js runtime                      | ~120 KB                         |
| Fonts (5 families, 6 files)                  | 75 KB                           |
| Member CSS (components + Tailwind utilities) | ~60 KB                          |
| App JS (Store, Shell, page)                  | ~45–60 KB                       |
| Page HTML with the state                     | 23 KB (member), 45 KB (officer) |

Public pages carry about 250–310 KB and score 96–99; member pages carry 540–640 KB. Getting member pages to 95
every time would mean dropping fonts or splitting the CSS much further.

## Fixed in this audit

| Problem                                                                                                     | Fix                                                                         | Effect                                                 |
| ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------ |
| Transparency ledger animated all 100 rows at once, restyling the table every frame (~40 ms per frame)       | Only the first 24 rows (and period bars) animate (`finance.styles.css`)     | Document main-thread time 1,950 → 830 ms, perf 81 → 89 |
| Trophies "Club champion" box appeared only after the roster loaded and pushed the page down                 | The box is drawn from the start, with a placeholder name (`ArenaExtra.tsx`) | Layout shift removed                                   |
| One `θ` on the home page downloaded JetBrains Mono's 8 KB Greek subset                                      | The glyph uses the system monospace font                                    | 8 KB less before first paint                           |
| Low-contrast text: tier and rank ratings, chip counts, audit-log area labels, locked arena badges and notes | Mixed with ink to at least 4.5:1, in light and dark                         | A11y 93–96 → 100 on those pages                        |
| Headings h1 → h3 on the audit log and interview prep                                                        | Promoted to h2; their classes set the size, so they look the same           | —                                                      |
| Curated sheets: buttons inside a `tablist`                                                                  | Toggle-button group (`aria-pressed`)                                        | —                                                      |
| "Top" faces on sheets overlapped below the 24 px tap target                                                 | Spaced side by side                                                         | —                                                      |
| Arena text at 11–11.5 px (85% of the challenges page counted as illegible)                                  | 12 px                                                                       | Best-practices font-size audit passes                  |

Tried and reverted: not preloading the pixel fonts. Member pages gained 1–2 points, but the home page draws with those
fonts and its layout shift rose to 0.12.

## Backend under load

Same server, one Node process, 30 logged-in perf members, 20 concurrent clients, closed loop, 10–15 s per run. Start
the server with `RATE_LIMIT_GLOBAL_PER_MIN=1000000`, or one IP is capped at 300 requests a minute. No errors in
any run.

| Endpoint                                  | Requests/s | p50    | p95    | p99    | Unloaded                  |
| ----------------------------------------- | ---------- | ------ | ------ | ------ | ------------------------- |
| `GET /api/state`                          | 167        | 118 ms | 141 ms | 157 ms | 30 ms (president: 155 ms) |
| `GET /today` (SSR)                        | 58         | 330 ms | 421 ms | 880 ms | 43 ms                     |
| `GET /api/roster` (5,000 members, 114 KB) | 108        | 178 ms | 211 ms | 608 ms | —                         |
| `POST /api/members` `listMembers`         | 296        | 66 ms  | 83 ms  | 95 ms  | 13 ms                     |
| `POST /api/community` `listFeedPosts`     | 91         | 222 ms | 306 ms | 349 ms | 64 ms                     |
| `POST /api/act` `flag` (write)            | 92         | 218 ms | 240 ms | 262 ms | 117 ms                    |
| `GET /` (logged out)                      | 560        | 35 ms  | 42 ms  | 50 ms  | —                         |
| `GET /events` (logged out)                | 595        | 34 ms  | 40 ms  | 47 ms  | —                         |
| `GET /leaderboard` (logged out)           | 919        | 21 ms  | 28 ms  | 35 ms  | —                         |
| `GET /api/events`                         | 733        | 27 ms  | 34 ms  | 43 ms  | —                         |

Other unloaded times: `listBlogPosts` 26 ms, `listAlumniJobs` 10 ms, audit log 67 ms.

## Open

| Issue                                                                             | Where                                                                                                                                                                                                                   | Note                                                                                                                         |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Officers' state carries the last 500 payments (140 KB uncompressed) on every page | `OFFICE` query in `state.ts`, used by `treasury.tsx`, `DeskInbox.tsx`, `Shell.tsx`                                                                                                                                      | Worth about 1–2 points on officer pages. Fix: keep pending payments in the state and load the history only on treasury pages |
| Announcements page shifts (0.074) when the roster arrives                         | Seed announcements in `@fecpc/content` look up authors through the roster                                                                                                                                               | Goes away when the seed data is removed before production                                                                    |
| Interview prep shifts (0.038) when the roadmap list loads                         | `PrepTab.tsx` fetches the list after mount                                                                                                                                                                              | Under the 0.1 "good" line                                                                                                    |
| Contrast below 4.5:1                                                              | `/profile` (`.pf-badges span`), alumni blogs (author name `b.text-[15px]`), `/play/arena` (`.a-row .a-mono`), `/train/sheets/core` (`.row span.acc`), `/run/workspace` (`.ws-due`), `/run/workspace/reports` (`.rp-dl`) | Same fix as above: mix the colour with ink                                                                                   |
| Heading order                                                                     | `/train/learn/courses` (`h3.ln-title`), `/run/desk` and `/run/desk/xp` (`.ws-dsec h3`), `/run/people/permissions` (`.ws-card-strong h3.label`)                                                                          | h3 directly under the page's h1                                                                                              |
| Calendar and past events TBT 177–216 ms                                           | Hydration of the event lists                                                                                                                                                                                            | Within noise in a re-run; watch it                                                                                           |
