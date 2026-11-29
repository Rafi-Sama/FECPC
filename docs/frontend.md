# Frontend

`apps/web`: Next.js 16 with the App Router, React 19 and Turbopack. Next.js 16 differs from older versions.
Before using a Next API, read the bundled guide in `apps/web/node_modules/next/dist/docs/` (see
`apps/web/AGENTS.md`).

## Routes

| Group               | Folder                                                                       | Notes                                                                                                                                                                                                                                                                  |
| ------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public site         | `app/(site)/`                                                                | The `(site)` route group adds no URL segment. Shared `layout.tsx` (Nav, Footer) and `site.css`. Content comes from `@fecpc/content/site`.                                                                                                                              |
| Member area         | `app/(member)/`                                                              | Every signed-in page (`/today`, `/train/…`, `/play/…`, `/club/…`, `/run/…`, `/inbox`, `/profile`, `/xp`). `layout.tsx` loads `AppState` on the server (`serverState()`) and redirects to `/login` without a session. Then `StoreProvider` and `Shell` wrap every page. |
| Admin and ops gates | `app/(member)/run/admin/layout.tsx`, `app/(member)/run/workspace/layout.tsx` | Answer 404 unless `isAdmin` / `isCommittee`. They hide pages only; the API enforces each action.                                                                                                                                                                       |
| Route handlers      | `app/api/`                                                                   | One-line `proxy()` calls to the API, plus the read-only `/api/cf/[handle]` and `/api/vjudge`. See [API reference](api-reference.md).                                                                                                                                   |

### Member URLs and tabs

- A sidebar page lives under its group: `/train/sheets`, `/play/arena`, `/club/alumni`, `/run/admin`. Today, Inbox,
  Profile and XP are `/today`, `/inbox`, `/profile`, `/xp`.
- Every tab is a path segment under its page, named after the tab (`/club/alumni/jobs`, `/run/admin/audit-log`). The
  first tab is the page's own path. Read and switch it with `useTab(base, { Label: 'slug', … })` (`lib/useTab.ts`).
  Switching uses `history.pushState`, so nothing reloads. Each tab also has a folder whose `page.tsx` re-exports the
  page (`export { default } from '../page'`), so its URL loads directly. A new tab needs both.
- A tab a role can't open falls back to the first tab when reached by URL. The API still refuses the action.
- Things with their own page get an id route: `/club/events/[id]`, `/club/wiki/[page]`, `/club/alumni/jobs/[id]`,
  `/club/alumni/blogs/[slug]`. Pop-ups (profiles, posts, announcements) stay query parameters.
- `proxy.ts` runs first. It redirects old `/app/...` links (`lib/routes.ts`, `legacyPath`) and sends a signed-in
  visitor from `/` to `/today`. A visitor without a session cookie who asks for any non-public path goes to `/login`,
  whether the path exists or not, so member routes can't be found from outside. Public paths are listed in
  `lib/routes.ts` (`isPublic`); a new public page must be added there.

Most member pages are client components (`'use client'`) that read the store. `contests/page.tsx` is a server
component that fetches the Codeforces contest list (`lib/cf.ts`) and passes it to `contests/client.tsx`.

## The client store

`components/app/Store.tsx` holds the member's `AppState` for the whole member area.

```tsx
const { s, me, members, office, counts, inbox, act, who, xp } = useStore();

// a change: resolves true when done; a refusal is shown as a toast automatically
const ok = await act('decide', { kind: 'payment', id: q.id, to: 'verified' });
```

- **`act(type, args)`** posts to `/api/act` and replaces the state with the server's answer. It shows a toast
  for gained XP, for a level-up, and for the server's refusal message. It shows `info` notices (such as invite
  links) in a dismissible notice. A `401` sends the browser to `/login`.
- **Out-of-order answers are dropped.** Each request gets a sequence number, and only the newest may replace
  the state.
- **Refresh when the tab is looked at again** (`visibilitychange`), to pick up other people's changes such as
  a verified payment.
- **`giveKudos(milestoneId)`** updates optimistically, with rollback.
- **The roster loads on its own.** It grows with the club, so it is not in the page HTML or in any state answer:
  the store fetches `/api/roster` after the page has loaded and revalidates it (ETag, usually a `304`) whenever
  new state arrives. `members` is empty until then, so a first screen must not depend on it: totals come from
  `counts.peopleCount`, the admin dashboard from `office.people`, top helpers from `counts.topHelpers`.
- **`who(id)`** looks up a member in the roster, falling back to the id for people who have left.
- **`toggle(list, id)`** (exported) is a small helper to flip an id in a list.

Paged lists (feed, ideas, members, alumni, jobs, prep, blog) call `fetch('/api/community' | '/api/members' |
'/api/alumni', { action, … })` directly from their components, because they are not part of `AppState`.
Pages whose main content is such a list render its first page on the server: `page.tsx` calls
`serverQuery(area, body)` (`lib/api.ts`) and hands the result to `client.tsx`, which shows it at once and skips
its first fetch (directory, community feed, events, one event, ICPC team, contests). Long lists render 24–100 rows at a
time with `useMore` (`components/site/More.tsx`). See [Performance audit](performance-audit.md).

## Components

```
components/
├── site/            public site: Nav, Footer, FootTheme, ApplyForm, LoginForm, Board, EventRow, Faq,
│                    ProjectGrid, Roadmap, VerifyBox
├── app/
│   ├── Shell.tsx    member-area frame and primitives: default Shell, Page (title + body), Tabs, Denied
│   ├── Store.tsx    the store (above)
│   ├── Charts.tsx   Heatmap, Line, Radar, Bars (SVG, no chart library)
│   ├── Judge.tsx    useJudge(): the member's live Codeforces data; HandleBox to link a handle
│   ├── QR.tsx       QR code (qrcode-generator)
│   ├── admin/ arena/ community/ events/ home/ sheets/   page sections used by one page each
│   ├── finance/officer.tsx   officer tabs of Finance (payments, requests, expenses, fund) and Receipt
│   ├── alumni/ feed/ ideas/ members/ announcements/  feature components and modals
│   └── shared/      MarkdownEditor (+ safe markdown rendering), RatingBadge (Codeforces tier), SolvedTier, PersonPicker (searchable people dropdown), DatePicker (calendar + clock), usePopover
└── pixel/           pixel-art sprites (Sprites.tsx), canvas effects (Life, Rain, Sphere), useTicker
```

## Styling

- Tailwind CSS v4 (`@tailwindcss/postcss`), being adopted step by step; see [Tailwind migration](tailwind-migration.md).
  Each section builds its own utilities: `app/(site)/site.utilities.css` from what the public pages render, and
  `app/(member)/app.layer.css` from the rest, so a public page never downloads the member area's utilities and a member
  page gets each utility once. Both import `app/_styles/tailwind.css` (theme, custom variants and the token mapping,
  so `text-dim`, `bg-panel`, `border-line`, `font-label`, … follow the active theme). `app/globals.css`, on every
  page, holds only the layer order and `base.css`; no Preflight. Utilities override all legacy CSS.
- Legacy CSS sits in `@layer components`. `app/_styles/base.css` is the design system: tokens and primitives
  (`.btn`, `.panel`, `.tbl`, `.list`, `.pill`, `.bento`, `.stack`, `.row`, `.meter`, …). Five theme classes (`t-a`
  Phosphor Terminal, `t-b` Monolith Dither, `t-c` Insert Coin, `t-d` Signal / Life, `t-e` Blueprint) set the
  tokens, and the primitives read them. The member area uses `b` (light) and `d` (dark); Arena keeps its arcade skin.
- `app/(site)/site.css` styles the public site, and `app/(member)/app.css` the member area. Both load through
  `*.layer.css` wrappers that put them in `@layer components`.
- Fonts come from `next/font/google`: Space Grotesk (text), JetBrains Mono (numbers, code), and VT323,
  Silkscreen and Press Start 2P (pixel display). Pixel fonts are for display only. Body text is never set
  in a pixel font below 14px.
- A member's light or dark choice is a personal flag (`act('flag', { key: 'dark', on })`), stored on the server
  so it follows them across devices.

## Conventions

- Keep the app frame (`Shell`) the same on every member page. Pages render inside `<Page title=…>`.
- Copy is short and specific. No filler paragraphs.
- Money is shown as `৳` with `toLocaleString('en-US')`. Dates use `en-GB`, as in `fmtDate`.
- Buttons that change money or accounts ask for confirmation (`confirm(...)`) and say what will happen.
- Accessibility: tabs use `role="tab"` and `aria-selected`; icon buttons have `aria-label`; modals trap
  focus.

## Building a new screen or tab

A new screen is built from the section it lives in, not from generic boxes. Before writing markup, open the
neighbouring screen and reuse its pieces:

| Section            | Stat row                                           | Section box                            | Table             | Status                                              | Filters / search                  |
| ------------------ | -------------------------------------------------- | -------------------------------------- | ----------------- | --------------------------------------------------- | --------------------------------- |
| Finance            | `.finance-stats` (one strip, cells split by rules) | `financePanel` (`finance/officer.tsx`) | `.finance-table`  | `.finance-tag` (`ok`, `pending`, `rejected`, `due`) | `.finance-tabs`, `.finance-tools` |
| Other member pages | `.bento` with `.panel` cells                       | `.panel`                               | `.tbl` or `.list` | `.pill` (`ok`, `warn`, `bad`)                       | `Tabs` from `Shell`               |

- **One stat row, not a grid of boxes.** Stats sit in the section's strip; each cell is label, number, one short
  line of context. Never five separate bordered boxes that wrap 3 + 2.
- **Status is a word plus a colour, never a colour alone.** Every coloured mark carries its own text ("Paid",
  "3 months overdue"). A legend sentence that explains unlabeled squares means the marks need labels instead.
- **Status colours are the shared tones** (`--tone-urgent`, `--tone-action`, `--tone-good`, `--tone-info`,
  set per theme in `base.css`). Theme accents (`--acc2`, `--acc3`) change hue between light and dark, so they
  never carry a status. Red means late, green means done, blue means waiting on someone, grey means not yet.
- **Answer the officer's question in the first columns.** Who, what state, how much. Rows sort worst first.
  Dates and amounts are written out ("since 1 Dec 2026", "৳300"), numbers use tabular figures.
- **Every filter shows its count** ("Overdue · 3") and every filter has its own empty sentence ("Nobody is
  overdue."), not one generic "Nothing here".
- **Phones get rows, not sideways scroll, for the key numbers.** If the amount or status would hide behind a
  horizontal scroll under 640px, the table stacks each row (name and amount on top).
- **Check it rendered, in both themes and at 390px wide**, before calling it done. Read the screenshot at full
  size: wrapped labels, clipped columns and theme-dependent colours only show up there.

## Create and edit forms: the save bar

Every form that creates or changes something is a `<SaveForm>` (`components/app/SaveBar.tsx`), not a
`<form>` with its own Save button.

- The form has no submit button. While it differs from its starting values, a bar at the top shows
  **Discard** and **Save** (`saveLabel`). Save calls `requestSubmit()`, so `required`, `minLength`,
  `pattern` and the rest still run in the browser before `onSubmit`.
- `onSubmit` returns `true` once saved. Anything else keeps the bar, so a refused save never loses input.
- Changes are read from the form's fields. State that has no field (chips, tree nodes, uploaded images)
  goes in `extraDirty`. Fields that only mirror a selection take `data-save-ignore`.
- Controlled forms pass `onDiscard` to restore their state; uncontrolled forms are reset.
- While the bar shows, leaving is refused with a shake (and a vibration on phones): links, `role="tab"`,
  `[data-nav]`, close buttons (`aria-label="Close…"` or `[data-close]`), modal backdrops, Escape and page
  reload. Mark any other section switcher `data-nav`.
- One-shot actions (search, sign-in, check-in codes, password change) keep their own button.
- Trim text before sending; the API validates every field again and its message is shown as is.
