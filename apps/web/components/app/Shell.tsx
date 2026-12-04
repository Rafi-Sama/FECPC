'use client';
import { SaveBarProvider } from './SaveBar';
import { PromptProvider } from './shared/PromptDialog';
import { ProfileProvider, useOpenProfile } from './shared/ProfileProvider';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { MemberFace } from './shared/MemberFace';
import { owes } from '@fecpc/content/member-area';
import {
  can,
  canFully,
  isAdmin,
  isCommittee,
  roleName,
  LEVEL,
  level,
  xpRates,
} from '@fecpc/contracts';
import { InboxActions, TONES, sortInbox } from './Inbox';
import { relTime } from './shared/MarkdownEditor';
import { site } from '@/lib/site';
import { useStore } from './Store';
import { useSolved } from './Judge';

type Item = readonly [href: string, label: string];
const groups: { g: string; items: Item[] }[] = [
  {
    g: 'Home',
    items: [
      ['/today', 'Today'],
      ['/alumni-desk', 'Alumni desk'],
    ],
  },
  {
    g: 'Run',
    items: [
      ['/run/workspace', 'Workspace'],
      ['/run/desk', 'Desk'],
      ['/run/treasury', 'Treasury'],
      ['/run/people', 'People'],
    ],
  },
  {
    g: 'Train',
    items: [
      ['/train/sheets', 'Sheets'],
      ['/train/contests', 'Contests'],
      ['/train/learn', 'Learn'],
      ['/train/icpc-teams', 'ICPC teams'],
    ],
  },
  { g: 'Play', items: [['/play/arena', 'Arena']] },
  {
    g: 'Club',
    items: [
      ['/club/events', 'Events'],
      ['/club/community', 'Community'],
      ['/club/members', 'Members'],
      ['/club/alumni', 'Alumni & jobs'],
      ['/club/wiki', 'Wiki'],
      ['/club/finance', 'Finance'],
    ],
  },
];
// Pages folded under one sidebar link; they show as a link row on that link's pages.
// `bar: false`: the pages switch between themselves (Contests has its own Club board / Contest day switch).
const subs: Record<string, { self: string; items: Item[]; bar?: false }> = {
  '/train/learn': {
    bar: false,
    self: 'Roadmap',
    items: [
      ['/train/learn/courses', 'Courses'],
      ['/train/learn/quiz', 'Quiz'],
      ['/train/learn/interview-prep', 'Interview prep'],
    ],
  },
  '/train/contests': {
    self: 'Contests',
    items: [['/train/contests/contest-day', 'Contest day']],
    bar: false,
  },
};
const mine: Item[] = [
  ['/inbox', 'Inbox'],
  ['/profile', 'Profile'],
  ['/xp', 'XP history'],
]; // live in the top bar; on phones, in the More sheet
const all = [
  ...groups.flatMap((g) => g.items),
  ...Object.values(subs).flatMap((x) => x.items),
  ...mine,
].map(([href, label]) => ({ href, label }));

// Hand-drawn 24px line icons, one per module (no icon dependency for ~20 glyphs).
const icons: Record<string, string> = {
  '/today': 'M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6',
  '/inbox': 'M6 9a6 6 0 0112 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 004 0',
  '/train/sheets': 'M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M12 6h8M12 12h8M12 18h8',
  '/train/contests':
    'M8 4h8v5a4 4 0 01-8 0V4zM8 6H4v1a3 3 0 004 3M16 6h4v1a3 3 0 01-4 3M12 13v4M8 20h8',
  '/train/learn': 'M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14',
  '/train/icpc-teams':
    'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 6.5M18 14.5a6.5 6.5 0 013.5 5.5',
  '/play/arena':
    'M7 8h10a5 5 0 015 5v1a3 3 0 01-5.5 1.7L15.5 14h-7l-1 1.7A3 3 0 012 14v-1a5 5 0 015-5zM7 10v3M5.5 11.5h3M16 10.5h.01M18 12h.01',
  '/club/events': 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  '/club/community': 'M4 5h16v11H9l-5 4V5z',
  '/club/members':
    'M3 5h18v14H3zM8.5 12a2 2 0 100-4 2 2 0 000 4zM5.5 16a3 3 0 016 0M14 9h4M14 13h4',
  '/club/alumni': 'M3 8h18v11H3zM9 8V5h6v3M3 13h18',
  '/club/wiki': 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  '/run/workspace': 'M4 4h16v16H4zM8 8v8M12 8v4M16 8v6',
  '/run/desk': 'M3 13h5l2 3h4l2-3h5M3 13l3-8h12l3 8v6H3z',
  '/run/treasury': 'M3 10l9-6 9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 21h18',
  '/alumni-desk': 'M4 20V8l8-5 8 5v12M9 20v-6h6v6',
  '/run/people':
    'M9 11a3 3 0 100-6 3 3 0 000 6zM3 20a6 6 0 0112 0M16 11a3 3 0 100-6M21 20a6 6 0 00-4-5.6',
  '/profile': 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  '/xp': 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  '/club/finance': 'M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H3V7zM3 7V5h14v2M16 13.5h2',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  rail: 'M3 4h18v16H3zM9 4v16',
  out: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
  sun: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z',
  flame: 'M12 2c1 4 5 5.5 5 11a5 5 0 01-10 0c0-2.5 1.2-4 2.5-5 .2 2 1.2 3 2.5 3-1-3 0-6 0-9z',
};
const Icon = ({ k }: { k: string }) => (
  <svg
    className="flex-none [.side_nav_a_&]:text-mut [.side_nav_a_&]:[transition:transform_0.2s_ease,color_0.18s_ease] [.side_nav_a:hover_&]:[color:var(--hue)] [.side_nav_a:hover_&]:[transform:translateX(2px)_scale(1.08)] [.side_nav_a[aria-current='page']_&]:[color:var(--hue)] [.me-menu_&]:text-mut"
    viewBox="0 0 24 24"
    width="20"
    height="20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d={icons[k]} />
  </svg>
);

type Hit = {
  g: 'Recent' | 'Actions' | 'Pages' | 'Problems' | 'People';
  k: string;
  label: string;
  meta: string;
  icon?: string;
  col?: string;
  href?: string;
  profile?: string;
  run?: () => void;
};
const PAL = {
  check: 'M4 12l5 5L20 6',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  pen: 'M4 20h4L19 9l-4-4L4 16z',
  pay: 'M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H3zM16 13h2',
  page: 'M6 3h9l4 4v14H6zM14 3v5h5',
  code: 'M8 8l-4 4 4 4M16 8l4 4-4 4M13 5l-2 14',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  clock: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
};
const SCOPES = [
  ['All', null],
  ['Actions', 'Actions'],
  ['Pages', 'Pages'],
  ['Problems', 'Problems'],
  ['People', 'People'],
] as const;
const RECENT = 'fecpc.palette.recent';
const recentRead = (): Hit[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT) ?? '[]') as Hit[];
  } catch {
    return [];
  }
};

function Palette({
  th,
  pages,
  meta,
  dark,
}: {
  th: string;
  pages: typeof all;
  meta: Record<string, string>;
  dark: boolean;
}) {
  const { s, me, members, sheets, act } = useStore();
  const { isSolved } = useSolved();
  const ref = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<(typeof SCOPES)[number][1]>(null);
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<Hit[]>([]);
  const router = useRouter();
  const openProfile = useOpenProfile();
  const open = () => {
    setQ('');
    setScope(null);
    setActive(0);
    setRecent(recentRead());
    ref.current?.showModal();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open();
      }
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  });
  const owed = s.dues.filter((d) => owes(s.pay, d.id)).length;
  const rates = xpRates(s.kv);
  const pool: Hit[] = [
    ...(!s.checkin && !me.system
      ? [
          {
            g: 'Actions' as const,
            k: 'checkin',
            label: 'Daily check-in',
            meta: `+${rates.checkin} XP`,
            icon: PAL.bolt,
            col: 'var(--tone-action)',
            run: () => void act('checkin'),
          },
        ]
      : []),
    {
      g: 'Actions',
      k: 'post',
      label: 'Write a post',
      meta: 'Community',
      icon: PAL.pen,
      col: 'var(--acc)',
      href: '/club/community',
    },
    ...(owed
      ? [
          {
            g: 'Actions' as const,
            k: 'pay',
            label: owed > 1 ? `Pay ${owed} dues` : 'Pay your due',
            meta: 'Finance',
            icon: PAL.pay,
            col: 'var(--tone-urgent)',
            href: '/club/finance',
          },
        ]
      : []),
    {
      g: 'Actions',
      k: 'theme',
      label: dark ? 'Switch to light theme' : 'Switch to dark theme',
      meta: 'theme',
      icon: PAL.moon,
      col: 'var(--ink)',
      run: () => void act('flag', { key: 'dark', on: !dark }),
    },
    ...pages.map((i) => ({
      g: 'Pages' as const,
      k: i.href,
      label: i.label,
      meta: meta[i.href] ?? '',
      icon: PAL.page,
      col: 'var(--dim)',
      href: i.href,
    })),
    ...sheets.flatMap((sh) =>
      sh.problems.map((p) => ({
        g: 'Problems' as const,
        k: `${sh.id}:${p.id}`,
        label: p.name,
        meta: [p.id, p.rating].filter(Boolean).join(' · '),
        icon: PAL.code,
        col: isSolved(p.id) ? 'var(--tone-good)' : 'var(--acc)',
        href: '/train/sheets',
      })),
    ),
    ...members.map((m) => ({
      g: 'People' as const,
      k: m.id,
      label: m.name,
      meta: [m.rating || null, m.role?.split(' · ')[0] ?? `@${m.handle}`]
        .filter(Boolean)
        .join(' · '),
      profile: m.id,
    })),
  ];
  const needle = q.trim().toLowerCase();
  const match = (h: Hit) => !needle || `${h.label} ${h.meta}`.toLowerCase().includes(needle);
  // Empty box: recent picks, actions and people; pages and problems wait for a query or their scope.
  const vis = [
    ...(!needle && !scope
      ? recent.map((h) => ({ ...h, g: 'Recent' as const, icon: PAL.clock, col: 'var(--dim)' }))
      : []),
    ...pool.filter(
      (h) =>
        (scope ? h.g === scope : needle || (h.g !== 'Pages' && h.g !== 'Problems')) && match(h),
    ),
  ];
  // shortcut: each group shows its first 8, typing narrows the rest
  const groups = (['Recent', 'Actions', 'Pages', 'Problems', 'People'] as const)
    .map((g) => ({ g, items: vis.filter((h) => h.g === g).slice(0, g === 'Pages' ? 40 : 8) }))
    .filter((x) => x.items.length);
  const flat = groups.flatMap((x) => x.items);
  const on = Math.min(active, Math.max(0, flat.length - 1));
  let y = 4,
    ind = 0,
    n = 0;
  for (const x of groups) {
    y += 30;
    for (const _ of x.items) {
      if (n++ === on) ind = y;
      y += 44;
    }
  }
  const go = (h: Hit) => {
    ref.current?.close();
    if (h.g !== 'Recent' && !h.run) {
      const next = [{ ...h }, ...recentRead().filter((r) => r.k !== h.k)].slice(0, 3);
      try {
        localStorage.setItem(RECENT, JSON.stringify(next));
      } catch {}
    }
    if (h.run) h.run();
    else if (h.profile) openProfile(h.profile);
    else if (h.href) router.push(h.href);
  };
  const move = (i: number) => {
    setActive(i);
    requestAnimationFrame(() =>
      list.current?.querySelector('.pi.on')?.scrollIntoView({ block: 'nearest' }),
    );
  };
  const mark = (label: string) => {
    const at = needle ? label.toLowerCase().indexOf(needle) : -1;
    return at < 0 ? (
      label
    ) : (
      <>
        {label.slice(0, at)}
        <mark>{label.slice(at, at + needle.length)}</mark>
        {label.slice(at + needle.length)}
      </>
    );
  };
  return (
    <>
      <button className="search" aria-label="Search" title="Search (Ctrl K)" onClick={open}>
        <Icon k="search" />
        <span>Jump to a page, problem or member</span>
        <kbd>Ctrl K</kbd>
      </button>
      <dialog
        ref={ref}
        className={`pal t-${th}`}
        aria-label="Command palette"
        onClick={(e) => e.target === ref.current && ref.current.close()}
      >
        <div className="pal-head">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          <input
            autoFocus
            aria-label="Search"
            placeholder="Search pages, problems, people or actions"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                move(Math.min(flat.length - 1, on + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                move(Math.max(0, on - 1));
              } else if (e.key === 'Enter' && flat[on]) {
                e.preventDefault();
                go(flat[on]);
              }
            }}
          />
          {q && (
            <button className="pal-clear" aria-label="Clear" onClick={() => setQ('')}>
              ✕
            </button>
          )}
          <button className="kbd" onClick={() => ref.current?.close()} aria-label="Close">
            esc
          </button>
        </div>
        <div className="pal-scopes" role="group" aria-label="Search in">
          {SCOPES.map(([label, g]) => (
            <button
              key={label}
              aria-pressed={scope === g}
              onClick={() => {
                setScope(g);
                setActive(0);
              }}
            >
              {label} <span>{pool.filter((h) => (!g || h.g === g) && match(h)).length}</span>
            </button>
          ))}
        </div>
        <div className="pal-list" ref={list}>
          {flat.length > 0 && (
            <span className="pind" style={{ transform: `translateY(${ind}px)` }} />
          )}
          {groups.map((x) => (
            <div key={x.g} role="group" aria-label={x.g}>
              <p className="pal-g">{x.g}</p>
              {x.items.map((h) => {
                const i = flat.indexOf(h);
                return (
                  <button
                    key={x.g + h.k}
                    className={i === on ? 'pi on' : 'pi'}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(h)}
                  >
                    {h.profile && h.g === 'People' ? (
                      <MemberFace id={h.profile} name={h.label} size={24} />
                    ) : (
                      <span className="pi-ico" style={{ color: h.col }}>
                        <svg
                          width="18"
                          height="18"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden
                        >
                          <path d={h.icon ?? PAL.page} />
                        </svg>
                      </span>
                    )}
                    <span className="pi-t">{mark(h.label)}</span>
                    <span className="pi-m">{h.meta}</span>
                    <span className="go kbd">↵</span>
                  </button>
                );
              })}
            </div>
          ))}
          {!flat.length && (
            <div className="pal-empty">
              <p>No match for “{q}”</p>
              <small>try a handle, a problem ID like 1872E, or a page</small>
            </div>
          )}
        </div>
        <div className="pal-foot">
          <span>
            <span className="kbd">↑</span>
            <span className="kbd">↓</span>move
          </span>
          <span>
            <span className="kbd">↵</span>open
          </span>
          <span>
            <span className="kbd">esc</span>close
          </span>
          <span className="ml-auto">{flat.length} results</span>
        </div>
      </dialog>
    </>
  );
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [path]);
  const { s, me, xp, act, inbox, office, sheets, quiz } = useStore();
  const { isSolved } = useSolved();
  const normPath =
    path === '/club/members' || path.startsWith('/club/members/') ? '/club/members' : path;
  const cur =
    [...all].reverse().find((i) => normPath === i.href || normPath.startsWith(i.href + '/')) ??
    all[0];
  const top =
    Object.keys(subs).find((k) => subs[k].items.some((i) => i[0] === cur.href)) ?? cur.href;
  const fam = subs[top] &&
    subs[top].bar !== false && [[top, subs[top].self] as const, ...subs[top].items];
  const lv = level(xp),
    streak = s.run;
  // Officer screens are not listed for roles that cannot open them (the server refuses those routes as well).
  // An operator account is not a member: it gets the officer screens, the directory and its own account, nothing personal.
  const show = (href: string) =>
    href === '/run/workspace'
      ? isCommittee(s.roles)
      : href === '/run/desk' || href === '/run/people'
        ? isAdmin(s.roles)
        : href === '/run/treasury'
          ? !!(can(s.roles, 'payments.verify') || can(s.roles, 'expense.approve'))
          : href === '/alumni-desk'
            ? s.role === 'alumni'
            : !me.system ||
              [
                '/club/members',
                '/club/finance',
                '/profile',
                '/inbox',
                '/club/community',
                '/club/events',
                ...(can(s.roles, 'contest.run')
                  ? ['/train/contests', '/train/contests/contest-day']
                  : []),
                ...(canFully(s.roles, 'teams.oversee') ? ['/train/icpc-teams'] : []),
              ].includes(href);
  const router = useRouter();
  useEffect(() => {
    if (me.system && !show(cur.href)) router.replace('/run/desk');
  });
  const signOut = () =>
    fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }).finally(() => {
      location.href = '/';
    });
  const badge: Record<string, number> = {
    '/inbox': inbox.filter((n) => !s.read.includes(n.id)).length,
    '/club/finance': me.system ? 0 : s.dues.filter((i) => owes(s.pay, i.id)).length,
    '/run/treasury': canFully(s.roles, 'payments.verify')
      ? (office.queue ?? []).filter((q) => q.status === 'pending' && !q.mine).length
      : 0,
    '/run/desk': Object.values(s.apps).filter((x) => x === 'pending').length,
  };
  const unread = badge['/inbox'];
  // Sidebar tags: [text, hot]. Hot ones stay visible as a dot when the sidebar is a rail.
  const weekly = sheets.find((x) => x.kind === 'weekly'); // newest weekly sheet
  const tag: Record<string, readonly [string, boolean]> = {};
  for (const h of ['/inbox', '/club/finance', '/run/desk', '/run/treasury'])
    if (badge[h] > 0) tag[h] = [String(badge[h]), true];
  if (weekly?.problems.length && !me.system)
    tag['/train/sheets'] = [
      `${weekly.problems.filter((p) => isSolved(p.id)).length}/${weekly.problems.length}`,
      false,
    ];
  if (!me.system && quiz.some((q) => q.picked === null)) tag['/train/learn'] = ['quiz', false];
  const paletteMeta: Record<string, string> = {
    ...(badge['/inbox'] ? { '/inbox': `${badge['/inbox']} unread` } : {}),
    ...(badge['/club/finance'] ? { '/club/finance': `${badge['/club/finance']} due` } : {}),
    ...(badge['/run/desk'] ? { '/run/desk': `${badge['/run/desk']} pending` } : {}),
    ...(badge['/run/treasury'] ? { '/run/treasury': `${badge['/run/treasury']} to check` } : {}),
    ...(tag['/train/sheets'] ? { '/train/sheets': tag['/train/sheets'][0] } : {}),
    ...(tag['/train/learn'] ? { '/train/learn': 'quiz waiting' } : {}),
    '/xp': `LV ${lv.lv}`,
    '/profile': 'you',
  };
  useEffect(() => {
    document.title = `${cur.label} — ${site.short}`;
  }, [cur.label]);
  // Topbar menus are <details>: close them on a click outside or Escape.
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      document.querySelectorAll<HTMLDetailsElement>('.topbar details[open]').forEach((d) => {
        if (e instanceof KeyboardEvent || !d.contains(e.target as Node)) d.open = false;
      });
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  const rail = !!s.flags.rail,
    dark = !!s.flags.dark;
  const th = dark ? 'd' : 'b'; // light = the paper skin, dark = the charcoal one; Arena keeps its arcade skin, the sidebar stays dark
  const link = ([href, label]: Item) => (
    <Link
      key={href}
      href={href}
      title={rail ? label : undefined}
      aria-current={href === top ? 'page' : undefined}
    >
      <Icon k={href} />
      <span className="t">{label}</span>
      {tag[href] && <b className={`nav-tag${tag[href][1] ? ' hot' : ''}`}>{tag[href][0]}</b>}
    </Link>
  );
  const section = groups.find((g) => g.items.some((i) => i[0] === top))?.g ?? 'Me';
  return (
    // Prompts and the profile pop-up serve the whole frame: the top bar's search opens profiles too.
    <PromptProvider>
      <ProfileProvider>
        <div className="shell" data-more={more} data-rail={rail}>
          <aside className="side t-d">
            <div className="side-top flex items-center gap-[4px] min-[861px]:[[data-rail='true']_&]:flex-col max-[861px]:contents">
              <div className="brand">
                <i aria-hidden />
                <span className="t">{site.short}</span>
              </div>
              <button
                className="rail-btn"
                aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'}
                title={rail ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-expanded={!rail}
                onClick={() => act('flag', { key: 'rail', on: !rail })}
              >
                <Icon k="rail" />
              </button>
              <button
                className="rail-btn max-[861px]:[&.rail-btn]:[display:grid] hidden! max-[861px]:[display:grid]!"
                aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
                title={dark ? 'Light theme' : 'Dark theme'}
                onClick={() => act('flag', { key: 'dark', on: !dark })}
              >
                <Icon k={dark ? 'sun' : 'moon'} />
              </button>
            </div>
            {!me.system && (
              <>
                <Link
                  href="/xp"
                  className="xphud"
                  aria-label={`Level ${lv.lv}, ${LEVEL - lv.into} XP to level ${lv.lv + 1}, ${streak} day streak${s.checkin ? '' : ', at risk today'}. Open XP log`}
                >
                  <div className="xphud-top">
                    <span className="xphud-lv">LV {lv.lv}</span>
                    <span className="xphud-xp">{xp.toLocaleString('en-US')} xp</span>
                  </div>
                  <div className="xphud-bar">
                    <i style={{ width: `${(lv.into / LEVEL) * 100}%` }} />
                  </div>
                  <div className="xphud-sub">
                    <span>
                      {LEVEL - lv.into} to LV {lv.lv + 1}
                    </span>
                    <span className={`xphud-st${s.checkin ? '' : ' risk'}`}>
                      <svg
                        viewBox="0 0 24 24"
                        width="12"
                        height="12"
                        fill="currentColor"
                        aria-hidden
                      >
                        <path d={icons.flame} />
                      </svg>
                      {streak}d{s.checkin ? '' : ' · at risk'}
                    </span>
                  </div>
                </Link>
              </>
            )}
            <nav aria-label="Modules">
              {groups
                .map((g) => ({ ...g, items: g.items.filter((i) => show(i[0])) }))
                .filter((g) => g.items.length)
                .map((g) => (
                  <div key={g.g} className="nav-g" data-g={g.g}>
                    <p className="label">
                      <i className="nav-dot" aria-hidden />
                      {g.g}
                    </p>
                    {g.items.map(link)}
                  </div>
                ))}
              <div className="nav-g me">
                <p className="label">Me</p>
                {mine.map(link)}
                <button className="out" onClick={signOut}>
                  Sign out
                </button>
              </div>
            </nav>
          </aside>
          <div className="body">
            <header className="topbar [position:sticky] top-0 z-15 flex items-center gap-4 min-h-[60px] p-[0_clamp(16px,3vw,40px)] [border-bottom:1px_solid_var(--line)] max-[861px]:hidden print:hidden t-d">
              <div className="crumb">
                <span>{section}</span>
                <span aria-hidden>/</span>
                <span className="here">{cur.label}</span>
              </div>
              <Palette
                th={th}
                dark={dark}
                pages={all.filter((i) => show(i.href))}
                meta={paletteMeta}
              />
              <div className="flex flex-1 items-center justify-end gap-1">
                <button
                  className="rail-btn"
                  aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
                  title={dark ? 'Light theme' : 'Dark theme'}
                  onClick={() => act('flag', { key: 'dark', on: !dark })}
                >
                  <span key={th} className={dark ? 'sw' : 'sw sw2'}>
                    <Icon k={dark ? 'sun' : 'moon'} />
                  </span>
                </button>
                <details className="relative" key={'n' + path}>
                  <summary
                    className="rail-btn"
                    aria-label={`Notifications, ${unread} unread`}
                    title="Notifications"
                  >
                    <span className={unread ? 'ring' : ''}>
                      <Icon k="/inbox" />
                    </span>
                    {unread > 0 && <b className="bell-n">{unread}</b>}
                  </summary>
                  <div className={`tb-pop t-${th}`} role="dialog" aria-label="Latest notifications">
                    <div className="tb-pop-head">
                      <span>Latest</span>
                      {unread > 0 && <button onClick={() => act('readAll')}>Mark all read</button>}
                    </div>
                    {inbox.length === 0 ? (
                      <p className="body">Nothing yet.</p>
                    ) : (
                      <div className="notif-list">
                        {sortInbox(inbox, s.read)
                          .slice(0, 6)
                          .map((n) => {
                            const read = s.read.includes(n.id);
                            return (
                              <div key={n.id}>
                                <Link
                                  href={n.href}
                                  data-tone={n.tone}
                                  data-read={read || undefined}
                                  onClick={() =>
                                    !read &&
                                    void act('toggle', { list: 'read', id: n.id, on: true })
                                  }
                                >
                                  <i aria-hidden />
                                  <span>
                                    <span className="t">{n.text}</span>
                                    <span className="m">
                                      {TONES[n.tone].label} · {n.cat}
                                      {n.at ? ` · ${relTime(n.at)}` : ''}
                                    </span>
                                  </span>
                                </Link>
                                {n.actions?.length ? (
                                  <div className="tb-pop-act">
                                    <InboxActions n={n} />
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
                      </div>
                    )}
                    <Link href="/inbox" className="tb-pop-all">
                      See all notifications →
                    </Link>
                  </div>
                </details>
                <details className="me" key={path}>
                  <summary aria-label="Account menu">
                    <MemberFace url={me.avatar_url} name={me.name} size={32} />
                    <span>
                      <strong>{me.name}</strong>
                      <span className="label">
                        {me.role || roleName[s.role]}
                        {me.batch && !me.system ? ` · B${me.batch}` : ''}
                      </span>
                    </span>
                  </summary>
                  <div className={`tb-pop me-menu t-${th}`} role="menu">
                    {(
                      [
                        ['/profile', 'Profile'],
                        ['/xp', 'XP & level'],
                        ['/club/finance', 'My dues'],
                        ['/inbox', 'Notifications'],
                      ] as const
                    )
                      .filter(([href]) => show(href) && !(me.system && href === '/xp'))
                      .map(([href, label]) => (
                        <Link
                          key={href}
                          href={href}
                          role="menuitem"
                          aria-current={href === cur.href ? 'page' : undefined}
                        >
                          {label}
                        </Link>
                      ))}
                    <button role="menuitem" className="out" onClick={signOut}>
                      Sign out
                    </button>
                  </div>
                </details>
              </div>
            </header>
            <main id="main" className={`main t-${cur.href === '/play/arena' ? 'c' : th}`}>
              {fam && (
                <nav className="subnav" aria-label="Section">
                  {fam.map(([href, label]) => (
                    <Link
                      key={href}
                      href={href}
                      aria-current={href === cur.href ? 'page' : undefined}
                    >
                      {label}
                    </Link>
                  ))}
                </nav>
              )}
              <SaveBarProvider>{children}</SaveBarProvider>
            </main>
          </div>
          <nav className="tabbar t-d" aria-label="Quick navigation">
            {[
              ['/today', 'Today', 'Home'],
              ['/train/sheets', 'Train', 'Train'],
              ['/play/arena', 'Arena', 'Play'],
              ['/club/events', 'Club', 'Club'],
            ].map(([href, l, g]) => (
              <Link
                key={href}
                href={href}
                aria-current={
                  !more && groups.find((x) => x.g === g)!.items.some((i) => i[0] === top)
                    ? 'page'
                    : undefined
                }
              >
                {l}
              </Link>
            ))}
            <button aria-expanded={more} onClick={() => setMore(!more)}>
              More
            </button>
          </nav>
        </div>
      </ProfileProvider>
    </PromptProvider>
  );
}

export function Page({
  title,
  children,
  aside,
}: {
  title: React.ReactNode;
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <div className="page">
      <header className="head row between max-w-none flex-row items-end">
        <h1 className="h2">{title}</h1>
        {aside}
      </header>
      {children}
    </div>
  );
}
export function Denied({ need }: { need: string }) {
  return (
    <div className="panel">
      <p className="label bad">Permission denied</p>
      <h2 className="h3 my-2">Your role cannot open this.</h2>
      <p className="body">Needs: {need}.</p>
    </div>
  );
}
/**
 * Where a section switch stops fitting and becomes a dropdown: [dropdown classes, switch classes], or null when
 * it always fits. Columns are as wide as the longest label (measured: 6.75px a character plus 28px padding).
 * From 861px the sidebar takes about 310px of the width; below that the page padding takes about 50px. The
 * marker cannot follow a scrolled row, so folding is the only honest option.
 */
export function foldAt(labels: string[]): readonly [string, string] | null {
  const est = labels.length * (Math.max(...labels.map((l) => l.length)) * 6.75 + 28) + 6;
  if (est <= 340) return null;
  if (est <= 549) return ['hidden max-[641px]:block', 'max-[641px]:hidden!'];
  if (est <= 788) return ['hidden max-[1100px]:block', 'max-[1100px]:hidden!'];
  if (est <= 900) return ['hidden max-[1212px]:block', 'max-[1212px]:hidden!'];
  return ['block', 'hidden!'];
}

/** A page's sections as one switch in the page head, as on the feed: a sliding marker under the current one. */
export function Seg<T extends string>({
  tabs,
  value,
  onChange,
  label,
  names,
}: {
  tabs: readonly T[];
  value: T;
  onChange: (t: T) => void;
  label: string;
  /** Display text per tab, when it differs from the value. */
  names?: Partial<Record<T, string>>;
}) {
  const fold = foldAt(tabs.map((t) => String(names?.[t] ?? t)));
  return (
    <>
      {fold && (
        <select
          className={`input sm ${fold[0]}`}
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value as T)}
        >
          {tabs.map((t) => (
            <option key={t} value={t}>
              {names?.[t] ?? t}
            </option>
          ))}
        </select>
      )}
      <div className={`shx-seg ${fold?.[1] ?? ''}`} role="tablist" aria-label={label}>
        <span
          className="shx-seg-ind"
          style={{
            width: `calc((100% - 6px) / ${tabs.length})`,
            transform: `translateX(${Math.max(0, tabs.indexOf(value)) * 100}%)`,
          }}
          aria-hidden
        />
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={t === value}
            className={t === value ? 'on' : ''}
            onClick={() => onChange(t)}
          >
            {names?.[t] ?? t}
          </button>
        ))}
      </div>
    </>
  );
}
