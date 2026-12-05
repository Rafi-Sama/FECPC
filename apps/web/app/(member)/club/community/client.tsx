'use client';
import './community.styles.css';
import { useMore } from '@/components/site/More';
import { SaveForm } from '@/components/app/SaveBar';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTab } from '@/lib/useTab';
import { IDEAS_FIRST } from './first';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Page } from '@/components/app/Shell';
import { useStore } from '@/components/app/Store';
import type { UnifiedAnnouncement } from '@/components/app/announcements/AnnouncementModal';
import { MilestonesCard } from '@/components/app/feed/MilestonesCard';
import { ReportsPanel } from '@/components/app/feed/ReportsPanel';
import type { JoinIdeaTarget } from '@/components/app/ideas/JoinIdeaModal';
import {
  excerptFromMarkdown,
  MarkdownEditor,
  relTime,
} from '@/components/app/shared/MarkdownEditor';
import { TierAvatar, TierName } from '@/components/app/shared/SolvedTier';
import { AvatarRing } from '@/components/app/shared/RatingBadge';
import { HighlightMatch } from '@/components/app/alumni/HighlightMatch';
import { MemberFace } from '@/components/app/shared/MemberFace';
import { ProfileLink, useOpenProfile } from '@/components/app/shared/ProfileProvider';
import { fmtDate } from '@fecpc/content/site';
import { announcements } from '@fecpc/content/member-area';
import { can, canFully, isCommittee, rankFor } from '@fecpc/contracts';
import { useConfirm } from '@/components/app/shared/PromptDialog';
import type {
  FeedCategory,
  FeedPostSummary,
  IdeaStatus,
  IdeaSummary,
  IdeaType,
} from '@fecpc/contracts';
import { feedCategoryChip } from '@/components/app/feed/ui';
import { ideaTypeLabel } from '@/components/app/ideas/ui';
import {
  annModalBackdrop,
  annModal,
  annModalHeader,
  annCloseBtn,
  annModalBody,
  annBackdrop,
} from '@/components/app/announcements/ui';

// Dialogs render nothing until opened: their code loads on demand instead of with the page.
const NewPostModal = dynamic(() =>
  import('@/components/app/feed/NewPostModal').then((m) => m.NewPostModal),
);
const PostModal = dynamic(() => import('@/components/app/feed/PostModal').then((m) => m.PostModal));
const AnnouncementModal = dynamic(() =>
  import('@/components/app/announcements/AnnouncementModal').then((m) => m.AnnouncementModal),
);
const NewIdeaModal = dynamic(() =>
  import('@/components/app/ideas/NewIdeaModal').then((m) => m.NewIdeaModal),
);
const ManageInterestedModal = dynamic(() =>
  import('@/components/app/ideas/ManageInterestedModal').then((m) => m.ManageInterestedModal),
);
const JoinIdeaModal = dynamic(() =>
  import('@/components/app/ideas/JoinIdeaModal').then((m) => m.JoinIdeaModal),
);
const IdeaModal = dynamic(() =>
  import('@/components/app/ideas/IdeaModal').then((m) => m.IdeaModal),
);

const annField =
  '[&>label]:block [&>label]:[font-family:var(--ann-font-mono)] [&>label]:[font-size:0.8rem] [&>label]:mb-[0.5rem] [&>label]:uppercase [&>label]:[color:var(--ann-muted)] mb-[1.25rem]';

const annBtnPrimary =
  '[box-shadow:4px_4px_0_rgba(0,_0,_0,_0.6)] hover:[box-shadow:6px_6px_0_rgba(0,_0,_0,_0.6)] [.t-b_&]:[box-shadow:4px_4px_0_rgba(0,_0,_0,_0.2)] [.t-b_&:hover]:[box-shadow:6px_6px_0_rgba(0,_0,_0,_0.2)] [.t-d_&]:[box-shadow:4px_4px_0_#000000] [.t-d_&:hover]:[box-shadow:6px_6px_0_#000000]'; // was .ann-btn-primary
const annCheckboxGroup = 'mb-[1rem]'; // was .ann-checkbox-group

const tabs = ['Feed', 'Announcements', 'Ideas', 'Polls'] as const;
type Tab = (typeof tabs)[number];

const FEED_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'wins', label: 'Wins' },
  { key: 'help', label: 'Help' },
  { key: 'contests', label: 'Contests' },
] as const;

const IDEA_TYPE_FILTERS: { key: 'all' | IdeaType; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'idea', label: 'Idea' },
  { key: 'teammate', label: 'Teammate' },
  { key: 'study', label: 'Study' },
];

const IDEA_STATUS_FILTERS: { key: 'all' | Exclude<IdeaStatus, 'closed'>; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'planned', label: 'Planned' },
  { key: 'shipped', label: 'Shipped' },
];

const SLUGS: Record<Tab, string> = {
  Feed: '',
  Announcements: 'announcements',
  Ideas: 'ideas',
  Polls: 'polls',
};

/** The feed's first page for the default filters, rendered with the HTML by page.tsx. */
export type FeedFirst = { items: FeedPostSummary[]; nextCursor: string | null };
export type IdeasFirst = { items: IdeaSummary[]; nextCursor: string | null };

function CommunityContent({
  initialFeed,
  initialIdeas,
}: {
  initialFeed: FeedFirst | null;
  initialIdeas?: IdeasFirst | null;
}) {
  const sure = useConfirm();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { s, me, act, counts, news, polls, who } = useStore();
  const [pollsShown, pollsMore] = useMore(polls, 10, true);
  const [tab, handleTabChange] = useTab('/club/community', SLUGS);
  // Profiles open in the app-wide pop-up (Shell's ProfileProvider), as everywhere else.
  const handleOpenProfile = useOpenProfile();

  useEffect(() => {
    const prof = searchParams.get('profile');
    if (prof) handleOpenProfile(prof);
    const post = Number(searchParams.get('post'));
    if (post > 0) setActivePostId(post);
  }, [searchParams, handleOpenProfile]);

  /* ────────── FEED STATE ────────── */
  const [feedQ, setFeedQ] = useState('');
  const [feedDebouncedQ, setFeedDebouncedQ] = useState('');
  const [feedCat, setFeedCat] = useState<(typeof FEED_FILTERS)[number]['key']>('all');
  const [feedSort, setFeedSort] = useState<'hot' | 'new'>('hot');
  const [feedMine, setFeedMine] = useState(false);
  const [feedItems, setFeedItems] = useState<FeedPostSummary[]>(initialFeed?.items ?? []);
  const [feedCursor, setFeedCursor] = useState<string | null>(initialFeed?.nextCursor ?? null);
  const [feedLoading, setFeedLoading] = useState(!initialFeed);
  const [feedInitialized, setFeedInitialized] = useState(!!initialFeed);
  const feedServed = useRef(!!initialFeed); // the server sent the first page for the default filters
  const [newPostOpen, setNewPostOpen] = useState(false);
  const [sharedId, setSharedId] = useState<number | null>(null);
  const [activePostId, setActivePostId] = useState<number | null>(null);
  const feedSentinelRef = useRef<HTMLDivElement>(null);
  const feedReqSeq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setFeedDebouncedQ(feedQ.trim()), 240);
    return () => clearTimeout(t);
  }, [feedQ]);

  const fetchFeed = useCallback(
    async (cursor: string | null, append: boolean) => {
      const seq = ++feedReqSeq.current;
      setFeedLoading(true);
      try {
        const res = await fetch('/api/community', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            action: 'listFeedPosts',
            q: feedDebouncedQ,
            category: feedCat,
            sort: feedSort,
            mine: feedMine,
            cursor,
            limit: 20,
          }),
        });
        if (!res.ok || seq !== feedReqSeq.current) return;
        const data = (await res.json()) as { items: FeedPostSummary[]; nextCursor: string | null };
        setFeedItems((prev) => {
          if (!append) return data.items;
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...data.items.filter((x) => !seen.has(x.id))];
        });
        setFeedCursor(data.nextCursor);
        setFeedInitialized(true);
      } finally {
        if (seq === feedReqSeq.current) setFeedLoading(false);
      }
    },
    [feedDebouncedQ, feedCat, feedSort, feedMine],
  );

  useEffect(() => {
    if (tab !== 'Feed') return;
    if (feedServed.current) return void (feedServed.current = false);
    fetchFeed(null, false);
  }, [tab, fetchFeed]);

  useEffect(() => {
    if (tab !== 'Feed' || !feedCursor || feedLoading) return;
    const el = feedSentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchFeed(feedCursor, true);
        }
      },
      { rootMargin: '200px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [tab, feedCursor, feedLoading, fetchFeed]);

  const visibleFeedItems = useMemo(() => {
    const needle = feedQ.trim().toLowerCase();
    if (!needle) return feedItems;
    return feedItems.filter(
      (p) => p.title.toLowerCase().includes(needle) || p.body_md.toLowerCase().includes(needle),
    );
  }, [feedItems, feedQ]);

  const handlePublishFeed = async (data: {
    title: string;
    body_md: string;
    category: FeedCategory;
  }) => {
    const ok = await act('createFeedPost', data);
    if (ok) {
      const optimistic: FeedPostSummary = {
        id: Date.now(),
        user_id: me.id,
        author_name: me.name,
        author_solved: me.problems_solved ?? me.solved,
        author_rating: me.rating,
        author_role: me.role ?? null,
        author_avatar: me.avatar_url ?? null,
        title: data.title,
        body_md: data.body_md,
        category: data.category,
        score: 0,
        my_vote: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      setFeedItems((prev) => [optimistic, ...prev]);
      await fetchFeed(null, false);
    }
    return ok;
  };

  const handleVoteFeed = async (postId: number, value: 1 | -1) => {
    setFeedItems((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        const next: -1 | 0 | 1 = p.my_vote === value ? 0 : value;
        return { ...p, my_vote: next, score: p.score + (next - p.my_vote) };
      }),
    );
    const ok = await act('voteFeed', { postId, value });
    if (!ok) await fetchFeed(null, false);
  };

  /* ────────── ANNOUNCEMENTS STATE ────────── */
  const [annFilter, setAnnFilter] = useState<'all' | 'unread' | 'must'>('all');
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPinned, setAnnPinned] = useState(false);
  const [annRequiresAck, setAnnRequiresAck] = useState(false);
  const [activeAnn, setActiveAnn] = useState<UnifiedAnnouncement | null>(null);
  const canAnnounce = !!can(s.roles, 'announce.post');
  const [composeOpen, setComposeOpen] = useState(false);
  const [optimisticReadIds, setOptimisticReadIds] = useState<string[]>([]);

  useEffect(() => {
    if (!composeOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        resetAnnouncement();
        setComposeOpen(false);
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [composeOpen]);

  const allAnnouncements = useMemo<UnifiedAnnouncement[]>(() => {
    const dbItems: UnifiedAnnouncement[] = news.map((n) => ({
      id: n.id,
      user_id: n.user_id,
      title: n.title,
      body_md: n.body_md || '',
      by: n.by,
      by_role: n.by_role,
      by_solved: n.by_solved,
      by_avatar: n.by_avatar,
      scope: 'Everyone',
      at: n.at,
      edited_at: n.edited_at,
      pinned: n.pinned,
      requires_ack: n.requires_ack,
      read_count: counts.annReads?.[n.id] ?? n.read_count ?? 0,
    }));

    const seedItems: UnifiedAnnouncement[] = announcements.map((a) => {
      const author = who(a.from);
      const solved =
        'problems_solved' in author
          ? Number(author.problems_solved)
          : 'solved' in author
            ? Number(author.solved)
            : 0;
      const role = 'role' in author ? (author.role ?? null) : null;
      const avatar = 'avatar_url' in author ? (author.avatar_url ?? null) : null;
      return {
        id: a.id,
        // only a real roster member gets a profile link; who() falls back to a stub for unknown ids
        user_id: 'role' in author ? author.id : undefined,
        title: a.title,
        body_md: a.body_md || a.body,
        by: author.name,
        by_role: role,
        by_solved: solved,
        by_avatar: avatar,
        scope: a.scope,
        at: a.at,
        edited_at: a.edited_at,
        pinned: Boolean(a.pinned),
        requires_ack: Boolean(a.requires_ack ?? a.must),
        read_count: counts.annReads?.[a.id] ?? 0,
      };
    });

    return [...dbItems, ...seedItems].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.at).getTime() - new Date(a.at).getTime();
    });
  }, [news, counts.annReads, who]);

  // `?tab=announcements&open=<id>` (from Today and the inbox) opens that announcement.
  const openParam = searchParams.get('open');
  useEffect(() => {
    if (!openParam) return;
    const hit = allAnnouncements.find((a) => a.id === openParam);
    if (hit) setActiveAnn(hit);
  }, [openParam, allAnnouncements]);

  const isAnnRead = useCallback(
    (id: string) => s.read.includes(id) || optimisticReadIds.includes(id),
    [s.read, optimisticReadIds],
  );

  const unreadAnnCount = useMemo(
    () => allAnnouncements.filter((a) => !isAnnRead(a.id)).length,
    [allAnnouncements, isAnnRead],
  );

  const filteredAnnouncements = useMemo(() => {
    return allAnnouncements.filter((a) => {
      if (annFilter === 'unread') return !isAnnRead(a.id);
      if (annFilter === 'must') return a.requires_ack;
      return true;
    });
  }, [allAnnouncements, annFilter, isAnnRead]);

  const handleMarkAnnRead = useCallback(
    (id: string) => {
      setOptimisticReadIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      act('markAnnouncementRead', { id });
    },
    [act],
  );

  const resetAnnouncement = () => {
    setAnnTitle('');
    setAnnBody('');
    setAnnPinned(false);
    setAnnRequiresAck(false);
  };
  const handlePublishAnnouncement = async () => {
    const ok = await act('announce', {
      title: annTitle.trim(),
      body_md: annBody.trim(),
      pinned: annPinned,
      requires_ack: annRequiresAck,
    });
    if (ok) resetAnnouncement();
    return ok;
  };

  /* ────────── IDEAS STATE ────────── */
  const [ideaQ, setIdeaQ] = useState('');
  const [ideaDebouncedQ, setIdeaDebouncedQ] = useState('');
  const [ideaSort, setIdeaSort] = useState<'top' | 'new'>('top');
  const [ideaStatus, setIdeaStatus] = useState<'all' | Exclude<IdeaStatus, 'closed'>>('all');
  const [ideaType, setIdeaType] = useState<'all' | IdeaType>('all');
  const [ideaMine, setIdeaMine] = useState(false);
  const [ideaItems, setIdeaItems] = useState<IdeaSummary[]>(initialIdeas?.items ?? []);
  const [ideaCursor, setIdeaCursor] = useState<string | null>(initialIdeas?.nextCursor ?? null);
  const [ideaLoading, setIdeaLoading] = useState(!initialIdeas);
  const [ideaInitialized, setIdeaInitialized] = useState(!!initialIdeas);
  const ideasServed = useRef(!!initialIdeas); // the server sent the first page for the default filters
  const [newIdeaOpen, setNewIdeaOpen] = useState(false);
  const [activeIdeaId, setActiveIdeaId] = useState<number | null>(null);
  const [manageIdeaId, setManageIdeaId] = useState<number | null>(null);
  const [joinIdea, setJoinIdea] = useState<JoinIdeaTarget | null>(null);
  const [joiningIdeaId, setJoiningIdeaId] = useState<number | null>(null);
  const ideaSentinelRef = useRef<HTMLDivElement>(null);
  const ideaReqSeq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setIdeaDebouncedQ(ideaQ.trim()), 240);
    return () => clearTimeout(t);
  }, [ideaQ]);

  const fetchIdeas = useCallback(
    async (cursor: string | null, append: boolean) => {
      const seq = ++ideaReqSeq.current;
      setIdeaLoading(true);
      try {
        const res = await fetch('/api/community', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            ...IDEAS_FIRST,
            q: ideaDebouncedQ,
            type: ideaType === 'all' ? undefined : ideaType,
            status: ideaStatus === 'all' ? undefined : ideaStatus,
            sort: ideaSort,
            mine: ideaMine,
            cursor,
            limit: 20,
          }),
        });
        if (!res.ok || seq !== ideaReqSeq.current) return;
        const data = (await res.json()) as { items: IdeaSummary[]; nextCursor: string | null };
        setIdeaItems((prev) => {
          if (!append) return data.items;
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...data.items.filter((x) => !seen.has(x.id))];
        });
        setIdeaCursor(data.nextCursor);
        setIdeaInitialized(true);
      } finally {
        if (seq === ideaReqSeq.current) setIdeaLoading(false);
      }
    },
    [ideaDebouncedQ, ideaType, ideaStatus, ideaSort, ideaMine],
  );

  useEffect(() => {
    if (tab !== 'Ideas') return;
    if (ideasServed.current) return void (ideasServed.current = false);
    fetchIdeas(null, false);
  }, [tab, fetchIdeas]);

  useEffect(() => {
    if (tab !== 'Ideas' || !ideaCursor || ideaLoading) return;
    const el = ideaSentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchIdeas(ideaCursor, true);
        }
      },
      { rootMargin: '200px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [tab, ideaCursor, ideaLoading, fetchIdeas]);

  const handleCreateIdea = async (data: {
    title: string;
    body_md: string;
    type: IdeaType;
    roles: string[];
  }) => {
    const ok = await act('createIdea', {
      title: data.title,
      body_md: data.body_md,
      ideaType: data.type,
      roles: data.roles,
    });
    if (ok) await fetchIdeas(null, false);
    return ok;
  };

  const handleIdeaUpvote = async (ideaId: number) => {
    const key = `idea:${ideaId}`;
    if (s.kudos.includes(key)) return; // kudos are permanent
    setIdeaItems((prev) =>
      prev.map((it) => (it.id === ideaId ? { ...it, upvotes: it.upvotes + 1 } : it)),
    );
    const ok = await act('toggle', { list: 'kudos', id: key, on: true });
    if (!ok) await fetchIdeas(null, false);
  };

  const handleCardJoin = async (idea: IdeaSummary) => {
    if (joiningIdeaId !== null || idea.my_interest || idea.status === 'closed' || me.system) return;
    if (idea.roles.length > 0) {
      setJoinIdea({
        id: idea.id,
        title: idea.title,
        author_name: idea.author_name,
        roles: idea.roles,
      });
      return;
    }
    setJoiningIdeaId(idea.id);
    const ok = await act('expressInterest', { ideaId: idea.id, response: {} });
    setJoiningIdeaId(null);
    if (ok) await fetchIdeas(null, false);
  };

  /* ────────── POLLS STATE ────────── */
  const canPoll = canFully(s.roles, 'poll.create');
  const openPolls = polls.filter((p) => !s.votes[p.id]).length;
  const [pollQ, setPollQ] = useState('');
  const [pollOpts, setPollOpts] = useState('');
  const resetPoll = () => {
    setPollQ('');
    setPollOpts('');
  };
  const handleCreatePoll = async () => {
    const options = pollOpts
      .split('\n')
      .map((o) => o.trim())
      .filter(Boolean);
    const ok = await act('createPoll', { question: pollQ.trim(), options });
    if (ok) resetPoll();
    return ok;
  };

  /* ────────── DERIVED SIDEBAR DATA ────────── */
  const topHelpers = counts.topHelpers; // from the server, so the panel does not wait for the roster
  const activeMemberTotal = Math.max(1, counts.peopleCount);
  const isOfficer = !!can(s.roles, 'announce.post') || isCommittee(s.roles);

  const TAB_LABEL: Record<Tab, string> = {
    Feed: 'Feed',
    Announcements: unreadAnnCount ? `Notice · ${unreadAnnCount}` : 'Notice',
    Ideas: 'Ideas',
    Polls: openPolls ? `Polls · ${openPolls}` : 'Polls',
  };
  const ti = tabs.indexOf(tab);
  // The newest must-read announcement, for the feed's side column; once acknowledged it says so.
  const mustRead = allAnnouncements.find((n) => n.requires_ack);
  const hero =
    allAnnouncements.find((n) => n.pinned) ?? allAnnouncements.find((n) => n.requires_ack);
  // Club announcements carry their author's id; seeded ones do not.
  const heroBy = hero?.user_id;
  const topHelp = Math.max(1, ...topHelpers.map((h) => h.helper));

  return (
    <Page
      title={
        <>
          {tab === 'Announcements' ? 'Notice' : tab}
          <span className="acc">.</span>
        </>
      }
      aside={
        <div className="cm-actions">
          <div className="shx-seg" role="tablist" aria-label="Community sections">
            <span
              className="shx-seg-ind"
              style={{
                width: `calc((100% - 6px) / ${tabs.length})`,
                transform: `translateX(${ti * 100}%)`,
              }}
              aria-hidden
            />
            {tabs.map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                className={tab === t ? 'on' : ''}
                onClick={() => handleTabChange(t)}
              >
                {TAB_LABEL[t]}
              </button>
            ))}
          </div>
          {tab === 'Announcements' && canAnnounce && (
            <button type="button" className="btn sm b" onClick={() => setComposeOpen(true)}>
              + Publish
            </button>
          )}
        </div>
      }
    >
      <div className="cm">
        {/* ────────── FEED ────────── */}
        {tab === 'Feed' && (
          <div className="cm-grid">
            <div className="cm-main">
              {!me.system && (
                <section className="shx-card strong cm-compose">
                  <MemberFace url={me.avatar_url} name={me.name} size={40} />
                  <button
                    type="button"
                    className="input cm-compose-in"
                    onClick={() => setNewPostOpen(true)}
                  >
                    Share a win, ask for help, recap a contest…
                  </button>
                </section>
              )}

              <div className="shx-tools">
                <label className="shx-search">
                  <span className="sr">Search posts</span>
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    aria-hidden
                  >
                    <circle cx="11" cy="11" r="7" />
                    <path d="M20 20l-4-4" />
                  </svg>
                  <input
                    type="search"
                    className="input"
                    value={feedQ}
                    onChange={(e) => setFeedQ(e.target.value)}
                    placeholder="Search posts"
                    data-save-ignore
                  />
                </label>
                <div className="flex gap-1 flex-wrap" role="group" aria-label="Category">
                  {FEED_FILTERS.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      className={`shx-chip${feedCat === f.key ? ' on' : ''}`}
                      aria-pressed={feedCat === f.key}
                      onClick={() => setFeedCat(f.key)}
                    >
                      {f.key !== 'all' && <i className="cm-dot" data-cat={f.key} />}
                      {f.label}
                    </button>
                  ))}
                  {!me.system && (
                    <button
                      type="button"
                      className={`shx-chip${feedMine ? ' on' : ''}`}
                      aria-pressed={feedMine}
                      onClick={() => setFeedMine(!feedMine)}
                    >
                      Mine
                    </button>
                  )}
                </div>
                <div className="cm-sort" role="group" aria-label="Sort">
                  {(['hot', 'new'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={`shx-chip${feedSort === k ? ' on' : ''}`}
                      aria-pressed={feedSort === k}
                      onClick={() => setFeedSort(k)}
                    >
                      {k === 'hot' ? 'Best' : 'New'}
                    </button>
                  ))}
                </div>
              </div>

              <section className="shx-card strong flush" aria-label="Posts">
                {!feedInitialized && feedLoading ? (
                  <p className="cm-empty">Loading posts…</p>
                ) : visibleFeedItems.length === 0 ? (
                  <div className="shx-empty">
                    <p>
                      {feedQ.trim()
                        ? `No post matches “${feedQ.trim()}”.`
                        : feedMine
                          ? 'You have not posted yet.'
                          : 'No posts here yet.'}
                    </p>
                    {!me.system && (
                      <button className="btn xs line" onClick={() => setNewPostOpen(true)}>
                        Write the first one
                      </button>
                    )}
                  </div>
                ) : (
                  visibleFeedItems.map((p, i) => (
                    <article
                      key={p.id}
                      className="cm-post"
                      style={{ animationDelay: `${Math.min(i, 12) * 0.04}s` }}
                    >
                      <div className="cm-vote">
                        <button
                          className={`cm-vbtn${p.my_vote === 1 ? ' on' : ''}`}
                          aria-label="Upvote"
                          aria-pressed={p.my_vote === 1}
                          disabled={me.system}
                          onClick={() => handleVoteFeed(p.id, 1)}
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            aria-hidden
                          >
                            <path d="M12 5l8 10H4z" />
                          </svg>
                        </button>
                        <span key={p.score} className={`cm-vcount${p.my_vote ? ' on' : ''}`}>
                          {p.score}
                        </span>
                        <button
                          className={`cm-vbtn down${p.my_vote === -1 ? ' on' : ''}`}
                          aria-label="Downvote"
                          aria-pressed={p.my_vote === -1}
                          disabled={me.system}
                          onClick={() => handleVoteFeed(p.id, -1)}
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            aria-hidden
                          >
                            <path d="M12 19l8-10H4z" />
                          </svg>
                        </button>
                      </div>
                      <div className="min-w-0">
                        <div className="cm-meta">
                          <ProfileLink id={p.user_id} name={p.author_name}>
                            <TierAvatar
                              name={p.author_name}
                              solved={p.author_solved}
                              avatarUrl={p.author_avatar}
                              size={22}
                            />
                          </ProfileLink>
                          <button
                            className="cm-who"
                            onClick={(e) => handleOpenProfile(p.user_id, e.currentTarget)}
                          >
                            <TierName name={p.author_name} solved={p.author_solved} />
                          </button>
                          <span className="shx-mono">{relTime(p.created_at)}</span>
                          <span className="cm-cat" data-cat={p.category}>
                            {feedCategoryChip(p.category)}
                          </span>
                          <button
                            className="cm-fbtn cm-share"
                            onClick={() => {
                              void navigator.clipboard?.writeText(
                                `${location.origin}/club/community?post=${p.id}`,
                              );
                              setSharedId(p.id);
                              setTimeout(() => setSharedId(null), 1400);
                            }}
                          >
                            <svg
                              width="15"
                              height="15"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              aria-hidden
                            >
                              <path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />
                            </svg>
                            {sharedId === p.id ? 'Link copied' : 'Share'}
                          </button>
                        </div>
                        <button className="cm-ptitle" onClick={() => setActivePostId(p.id)}>
                          <HighlightMatch text={p.title} query={feedQ} />
                        </button>
                        <p className="cm-clamp">
                          <HighlightMatch text={excerptFromMarkdown(p.body_md)} query={feedQ} />
                        </p>
                      </div>
                    </article>
                  ))
                )}
                <div ref={feedSentinelRef} className="cm-sentinel" aria-live="polite">
                  {feedLoading && feedInitialized
                    ? 'Loading more posts…'
                    : feedCursor
                      ? 'Scroll for more posts'
                      : ''}
                </div>
              </section>
            </div>

            <aside className="cm-side">
              {can(s.roles, 'feed.moderate') && (
                <ReportsPanel onOpen={setActivePostId} onChange={() => fetchFeed(null, false)} />
              )}
              {mustRead && (
                <section className="shx-card strong cm-must">
                  <div className="flex items-center gap-2">
                    <span className="shx-st today">Must read</span>
                    <span className="shx-mono">
                      {relTime(mustRead.at)} · {mustRead.by}
                    </span>
                  </div>
                  <button className="cm-must-t" onClick={() => setActiveAnn(mustRead)}>
                    {mustRead.title}
                  </button>
                  <p className="cm-clamp">{excerptFromMarkdown(mustRead.body_md)}</p>
                  {isAnnRead(mustRead.id) ? (
                    <p className="shx-mono good cm-ackd">✓ Acknowledged</p>
                  ) : (
                    <button
                      className="btn xs w-full justify-center"
                      onClick={() => handleMarkAnnRead(mustRead.id)}
                    >
                      Got it
                    </button>
                  )}
                </section>
              )}

              <section className="shx-card">
                <p className="label mb-2.5">Top helpers · this week</p>
                {topHelpers.length === 0 && (
                  <p className="shx-mono">Nobody has helped yet this week.</p>
                )}
                {topHelpers.map((m, i) => (
                  <button
                    key={m.id}
                    className="cm-helper"
                    onClick={(e) => handleOpenProfile(m.id, e.currentTarget)}
                  >
                    <span className="shx-mono">{i + 1}</span>
                    <TierAvatar
                      name={m.name}
                      solved={m.solved}
                      avatarUrl={m.avatar_url}
                      size={28}
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">
                        <TierName name={m.name} solved={m.solved} />
                      </span>
                      <span className="shx-bar block cm-hbar">
                        <i
                          style={{
                            width: `${(m.helper / topHelp) * 100}%`,
                            background: 'var(--acc)',
                          }}
                        />
                      </span>
                    </span>
                    <span className="shx-mono text-right">{m.helper}</span>
                  </button>
                ))}
              </section>

              <MilestonesCard onOpenMember={handleOpenProfile} />
            </aside>
          </div>
        )}

        {/* ────────── NOTICE (announcements) ────────── */}
        {tab === 'Announcements' && (
          <div>
            <div className="cm-newsbar">
              {(
                [
                  ['all', 'All', allAnnouncements.length],
                  ['unread', 'Unread', unreadAnnCount],
                  ['must', 'Must read', allAnnouncements.filter((n) => n.requires_ack).length],
                ] as const
              ).map(([k, l, n]) => (
                <button
                  key={k}
                  type="button"
                  className={`shx-chip${annFilter === k ? ' on' : ''}`}
                  aria-pressed={annFilter === k}
                  onClick={() => setAnnFilter(k)}
                >
                  {l} <span className="opacity-80">{n}</span>
                </button>
              ))}
              {unreadAnnCount > 0 && (
                <button
                  className="btn xs ghost ml-auto"
                  onClick={() =>
                    allAnnouncements
                      .filter((n) => !isAnnRead(n.id))
                      .forEach((n) => handleMarkAnnRead(n.id))
                  }
                >
                  Mark all read
                </button>
              )}
            </div>

            {hero && annFilter === 'all' && (
              <section className="shx-card strong cm-hero">
                <div className="flex gap-2 items-center flex-wrap">
                  {hero.pinned && (
                    <span className="shx-st" data-tone="urgent">
                      Pinned
                    </span>
                  )}
                  {hero.requires_ack && <span className="shx-st today">Must read</span>}
                  <span className="shx-mono">{relTime(hero.at)}</span>
                </div>
                <button className="cm-hero-t" onClick={() => setActiveAnn(hero)}>
                  {hero.title}
                </button>
                <p className="cm-hero-b">{excerptFromMarkdown(hero.body_md)}</p>
                <div className="cm-hero-foot">
                  {heroBy ? (
                    <ProfileLink id={heroBy} name={hero.by} className="plink-row">
                      <MemberFace url={hero.by_avatar} name={hero.by} size={28} />
                      <span className="font-semibold">{hero.by}</span>
                    </ProfileLink>
                  ) : (
                    <>
                      <MemberFace url={hero.by_avatar} name={hero.by} size={28} />
                      <span className="font-semibold">{hero.by}</span>
                    </>
                  )}
                  <span className="shx-mono">
                    {hero.by_role ? `${hero.by_role} · ` : ''}
                    {isOfficer ? `${hero.read_count} of ${activeMemberTotal} read` : 'to everyone'}
                  </span>
                  <span className="grow" />
                  {isAnnRead(hero.id) ? (
                    <span className="shx-mono good">
                      ✓ {hero.requires_ack ? 'Acknowledged' : 'Read'}
                    </span>
                  ) : (
                    <button className="btn xs" onClick={() => handleMarkAnnRead(hero.id)}>
                      {hero.requires_ack ? 'Acknowledge' : 'Mark read'}
                    </button>
                  )}
                </div>
              </section>
            )}

            <section className="shx-card strong flush">
              {filteredAnnouncements.length === 0 ? (
                <div className="shx-empty">
                  <p>
                    {annFilter === 'unread'
                      ? 'All caught up.'
                      : annFilter === 'must'
                        ? 'No must-read announcements.'
                        : 'No announcements yet.'}
                  </p>
                </div>
              ) : (
                filteredAnnouncements
                  .filter((n) => !(annFilter === 'all' && hero && n.id === hero.id))
                  .map((n) => {
                    const unread = !isAnnRead(n.id);
                    return (
                      // The title stretches over the row (opens the announcement); the author opens their profile.
                      <div key={n.id} className="cm-ann">
                        <span className="shx-mono">{fmtDate(n.at.slice(0, 10))}</span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-2">
                            {unread && <i className="cm-unread" role="img" aria-label="Unread" />}
                            <button
                              className={`cm-ann-t cm-ann-open${unread ? ' unread' : ''}`}
                              onClick={() => setActiveAnn(n)}
                            >
                              {n.title}
                            </button>
                            {n.requires_ack && <span className="shx-st today">Must read</span>}
                          </span>
                          <span className="cm-ann-by">
                            {n.user_id ? (
                              <ProfileLink id={n.user_id} name={n.by} className="plink-row">
                                <MemberFace url={n.by_avatar} name={n.by} size={20} />
                                <span>{n.by}</span>
                              </ProfileLink>
                            ) : (
                              <span className="plink-row inline-flex items-center">
                                <MemberFace url={n.by_avatar} name={n.by} size={20} />
                                <span>{n.by}</span>
                              </span>
                            )}
                            <span className="shx-mono">
                              {n.by_role ? ` · ${n.by_role}` : ''}
                              {isOfficer ? ` · ${n.read_count} read` : ''}
                            </span>
                          </span>
                        </span>
                        <span aria-hidden>→</span>
                      </div>
                    );
                  })
              )}
            </section>

            {composeOpen && (
              <div
                className={`${annBackdrop} ${annModalBackdrop}`}
                role="dialog"
                aria-modal="true"
                aria-label="Publish Announcement"
                onClick={(e) => {
                  if (e.target === e.currentTarget) {
                    resetAnnouncement();
                    setComposeOpen(false);
                  }
                }}
              >
                <div className={`ann-modal ${annModal} publish-modal`}>
                  <div
                    className={`ann-modal-header flex justify-between items-center p-[1.25rem_1.5rem] ${annModalHeader}`}
                  >
                    <div className="mono [color:var(--ann-muted)] font-bold">
                      Publish · Everyone sees this
                    </div>
                    <button
                      type="button"
                      className={`ann-close-btn [border:var(--ann-border-thick)] ${annCloseBtn}`}
                      aria-label="Close"
                      onClick={() => {
                        resetAnnouncement();
                        setComposeOpen(false);
                      }}
                    >
                      &times;
                    </button>
                  </div>
                  <div
                    className={`ann-modal-body p-[1.5rem] max-[601px]:p-[1.25rem] ${annModalBody}`}
                  >
                    <SaveForm
                      label="Unpublished announcement"
                      saveLabel="Publish"
                      onDiscard={() => {
                        resetAnnouncement();
                        setComposeOpen(false);
                      }}
                      onSubmit={async () => {
                        const ok = await handlePublishAnnouncement();
                        if (ok) setComposeOpen(false);
                      }}
                    >
                      <div className={annField}>
                        <label htmlFor="ann-title">Title</label>
                        <input
                          id="ann-title"
                          type="text"
                          className="ann-form-control p-[0.75rem] w-full [font-family:var(--ann-font-main)] text-[1rem] [border-radius:0] focus:[outline:2px_solid_var(--ann-blue)] focus:[outline-offset:-2px] [.t-d_&:focus]:[outline:2px_solid_var(--acc)] [.t-d_&:focus]:[outline-offset:-2px]"
                          value={annTitle}
                          onChange={(e) => setAnnTitle(e.target.value)}
                          required
                          minLength={3}
                          maxLength={140}
                          placeholder="e.g., Codeforces Round #800 Div 2"
                        />
                      </div>

                      <div className={annField}>
                        <MarkdownEditor
                          id="ann-body-md"
                          label="Message (Markdown Supported)"
                          value={annBody}
                          onChange={setAnnBody}
                          rows={5}
                          maxLength={6000}
                          placeholder="Supports @mentions and > Date / Time / Venue lines"
                        />
                      </div>

                      <div className="mb-[2rem]">
                        <div className={`ann-checkbox-group ${annCheckboxGroup}`}>
                          <input
                            type="checkbox"
                            id="pin-top"
                            checked={annPinned}
                            onChange={(e) => setAnnPinned(e.target.checked)}
                          />
                          <label htmlFor="pin-top">Pin to top of feed</label>
                        </div>
                        <div className={`ann-checkbox-group ${annCheckboxGroup}`}>
                          <input
                            type="checkbox"
                            id="req-ack"
                            checked={annRequiresAck}
                            onChange={(e) => setAnnRequiresAck(e.target.checked)}
                          />
                          <label htmlFor="req-ack">Require acknowledgement (Must Read)</label>
                        </div>
                      </div>

                      <button type="submit" className={`ann-btn-primary ${annBtnPrimary} w-full`}>
                        Publish Announcement
                      </button>
                    </SaveForm>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ────────── IDEAS ────────── */}
        {tab === 'Ideas' && (
          <div>
            <div className="shx-tools cm-ideas-tools">
              <label className="shx-search">
                <span className="sr">Search ideas</span>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  aria-hidden
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-4-4" />
                </svg>
                <input
                  type="search"
                  className="input"
                  value={ideaQ}
                  onChange={(e) => setIdeaQ(e.target.value)}
                  placeholder="Ideas, teammate requests, study groups"
                  data-save-ignore
                />
              </label>
              {!me.system && (
                <button type="button" className="btn xs" onClick={() => setNewIdeaOpen(true)}>
                  + Submit idea
                </button>
              )}
            </div>
            <div className="cm-ifilters">
              <div className="flex gap-1 flex-wrap" role="group" aria-label="Sort ideas">
                {(
                  [
                    ['top', 'Best'],
                    ['new', 'New'],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    className={`shx-chip${ideaSort === k ? ' on' : ''}`}
                    aria-pressed={ideaSort === k}
                    onClick={() => setIdeaSort(k)}
                  >
                    {l}
                  </button>
                ))}
                {!me.system && (
                  <button
                    type="button"
                    className={`shx-chip${ideaMine ? ' on' : ''}`}
                    aria-pressed={ideaMine}
                    onClick={() => setIdeaMine(!ideaMine)}
                  >
                    Mine
                  </button>
                )}
              </div>
              <div className="flex gap-1 flex-wrap justify-center" role="group" aria-label="Type">
                {IDEA_TYPE_FILTERS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    className={`shx-chip${ideaType === f.key ? ' on' : ''}`}
                    aria-pressed={ideaType === f.key}
                    onClick={() => setIdeaType(f.key)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="flex gap-1 flex-wrap justify-end" role="group" aria-label="Status">
                {IDEA_STATUS_FILTERS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    className={`shx-chip${ideaStatus === f.key ? ' on' : ''}`}
                    aria-pressed={ideaStatus === f.key}
                    onClick={() => setIdeaStatus(f.key)}
                  >
                    {f.key !== 'all' && <i className="cm-dot" data-status={f.key} />}
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {!ideaInitialized && ideaLoading ? (
              <p className="cm-empty">Loading ideas…</p>
            ) : ideaItems.length === 0 ? (
              <section className="shx-card">
                <div className="shx-empty">
                  <p>
                    {ideaQ.trim()
                      ? `No idea matches “${ideaQ.trim()}”.`
                      : 'No ideas match those filters yet.'}
                  </p>
                  {!me.system && (
                    <button className="btn xs line" onClick={() => setNewIdeaOpen(true)}>
                      Submit one
                    </button>
                  )}
                </div>
              </section>
            ) : (
              <div className="cm-ideas">
                {ideaItems.map((it, i) => {
                  const mine = it.user_id === me.id;
                  const upOn = s.kudos.includes(`idea:${it.id}`);
                  return (
                    <article
                      key={it.id}
                      className={`cm-idea${mine ? ' mine' : ''}`}
                      style={{ animationDelay: `${Math.min(i, 12) * 0.04}s` }}
                      onClick={() => setActiveIdeaId(it.id)}
                    >
                      <button
                        type="button"
                        className={`cm-upbox${upOn ? ' on' : ''}`}
                        aria-pressed={upOn}
                        aria-label={upOn ? 'Upvoted' : 'Upvote idea'}
                        disabled={mine || me.system || upOn}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleIdeaUpvote(it.id);
                        }}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          aria-hidden
                        >
                          <path d="M12 5l8 10H4z" />
                        </svg>
                        {it.upvotes}
                      </button>
                      <div className="min-w-0">
                        <button
                          type="button"
                          className="cm-idea-t"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveIdeaId(it.id);
                          }}
                        >
                          <HighlightMatch text={it.title} query={ideaQ} />
                        </button>
                        <p className="cm-clamp">
                          <HighlightMatch text={excerptFromMarkdown(it.body_md)} query={ideaQ} />
                        </p>
                        <div className="cm-meta">
                          <ProfileLink id={it.user_id} name={it.author_name} className="plink-row">
                            <AvatarRing
                              name={it.author_name}
                              avatarUrl={it.author_avatar}
                              size={22}
                              ringWidth={2}
                              ringOffset={1}
                              rank={rankFor(it.author_rating)}
                            />
                            <TierName name={it.author_name} solved={it.author_solved} />
                          </ProfileLink>
                          <span className="shx-mono">{relTime(it.created_at)}</span>
                          <span className="td-tag">{ideaTypeLabel(it.type)}</span>
                          <span
                            className="shx-st"
                            data-tone={
                              it.status === 'closed'
                                ? 'urgent'
                                : it.status === 'shipped'
                                  ? 'good'
                                  : it.status === 'planned'
                                    ? 'action'
                                    : 'info'
                            }
                          >
                            {it.status}
                          </span>
                          {mine && <span className="shx-st today">You</span>}
                        </div>
                      </div>
                      <div className="cm-ix" onClick={(e) => e.stopPropagation()}>
                        <span className="cm-in">
                          {(it.accepted_ids ?? []).length > 0 && (
                            <span className="shx-faces cm-in-faces">
                              {(it.accepted_ids ?? []).map((id) => (
                                <ProfileLink key={id} id={id} name={who(id).name}>
                                  <MemberFace id={id} name={who(id).name} size={20} />
                                </ProfileLink>
                              ))}
                            </span>
                          )}
                          <span className="shx-mono">
                            {mine
                              ? `${it.interested_count} applicant${it.interested_count === 1 ? '' : 's'}`
                              : `${it.accepted_count} in`}
                          </span>
                        </span>
                        {mine ? (
                          <button
                            type="button"
                            className="btn xs"
                            onClick={() => setManageIdeaId(it.id)}
                          >
                            Manage ({it.interested_count})
                          </button>
                        ) : it.my_interest === 'accepted' ? (
                          <span className="shx-st" data-tone="good">
                            ✓ You&apos;re in
                          </span>
                        ) : it.my_interest === 'pending' ? (
                          <span className="shx-st" data-tone="action">
                            Applied · pending
                          </span>
                        ) : it.my_interest === 'declined' ? (
                          <span className="shx-st" data-tone="urgent">
                            Declined
                          </span>
                        ) : it.status === 'closed' ? (
                          <span className="shx-mono">closed</span>
                        ) : (
                          !me.system && (
                            <button
                              type="button"
                              className="btn xs"
                              disabled={joiningIdeaId === it.id}
                              onClick={() => void handleCardJoin(it)}
                            >
                              {joiningIdeaId === it.id
                                ? 'Joining…'
                                : it.roles.length > 0
                                  ? 'Apply to join'
                                  : "I'm in"}
                            </button>
                          )
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            <div ref={ideaSentinelRef} className="cm-sentinel" aria-live="polite">
              {ideaLoading && ideaInitialized
                ? 'Loading more ideas…'
                : ideaCursor
                  ? 'Scroll for more ideas'
                  : ''}
            </div>
          </div>
        )}

        {/* ────────── POLLS ────────── */}
        {tab === 'Polls' && (
          <div className="cm-polls">
            {canPoll && (
              <SaveForm
                className="shx-card strong cm-poll cm-poll-new"
                label="Unpublished poll"
                saveLabel="Publish"
                onDiscard={resetPoll}
                onSubmit={handleCreatePoll}
              >
                <p className="label">New poll</p>
                <label className="tm-l">
                  <span className="label">Question</span>
                  <input
                    className="input"
                    value={pollQ}
                    onChange={(e) => setPollQ(e.target.value)}
                    required
                    minLength={3}
                    maxLength={160}
                  />
                </label>
                <label className="tm-l">
                  <span className="label">Options, one per line (2 to 8)</span>
                  <textarea
                    className="input"
                    rows={4}
                    value={pollOpts}
                    onChange={(e) => setPollOpts(e.target.value)}
                    required
                  />
                </label>
                <button className="btn xs self-start">Publish poll</button>
              </SaveForm>
            )}
            {polls.length === 0 && (
              <section className="shx-card">
                <p className="body dim">No polls yet.</p>
              </section>
            )}
            {pollsShown.map((p, pi) => {
              const mine = s.votes[p.id];
              const live = counts.votes[p.id] ?? {};
              const total = p.opts.reduce((a, o) => a + (live[o] ?? 0), 0);
              return (
                <section
                  key={p.id}
                  className="shx-card strong cm-poll"
                  style={{ animationDelay: `${Math.min(pi, 8) * 0.05}s` }}
                >
                  <div className="flex justify-between items-center gap-2">
                    <span className="shx-st" data-tone={mine ? 'good' : 'action'}>
                      {mine ? 'Voted' : 'Open'}
                    </span>
                    <span className="shx-mono">
                      {p.by} · {relTime(p.at)}
                    </span>
                  </div>
                  <h2 className="cm-poll-q">{p.q}</h2>
                  {p.opts.map((o, oi) => {
                    const pct = total ? Math.round(((live[o] ?? 0) / total) * 100) : 0;
                    return (
                      <button
                        key={o}
                        className={`cm-popt${mine === o ? ' mine' : ''}`}
                        aria-pressed={mine === o}
                        disabled={me.system}
                        onClick={() => act('vote', { poll: p.id, option: o })}
                      >
                        {mine && (
                          <i
                            className="cm-fill"
                            style={{ width: `${pct}%`, animationDelay: `${oi * 0.08}s` }}
                          />
                        )}
                        <span className="grow">{o}</span>
                        {mine === o && <span className="cm-yours">Your vote</span>}
                        {mine && <span className="cm-pct">{pct}%</span>}
                      </button>
                    );
                  })}
                  <div className="flex justify-between items-center gap-2">
                    <span className="shx-mono">
                      {total} vote{total === 1 ? '' : 's'}
                      {mine ? '' : ' · vote to see results'}
                    </span>
                    {(canPoll || p.user_id === me.id) && (
                      <button
                        type="button"
                        className="btn xs ghost"
                        onClick={async () =>
                          (await sure(`Delete the poll "${p.q}" and its votes?`)) &&
                          act('deletePoll', { id: p.id })
                        }
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
            {pollsMore}
          </div>
        )}
      </div>

      {/* ────────── MODALS ────────── */}
      <NewPostModal
        open={newPostOpen}
        onClose={() => setNewPostOpen(false)}
        onPublish={handlePublishFeed}
      />

      <PostModal
        postId={activePostId}
        onClose={() => setActivePostId(null)}
        onSelectPost={(id) => setActivePostId(id)}
        onVote={handleVoteFeed}
        onMutated={() => fetchFeed(null, false)}
      />

      <AnnouncementModal
        item={activeAnn}
        alreadyRead={activeAnn ? isAnnRead(activeAnn.id) : false}
        onMarkRead={handleMarkAnnRead}
        onClose={() => {
          setActiveAnn(null);
          // Drop `open` so the effect above does not reopen it.
          if (openParam) router.replace('/club/community/announcements', { scroll: false });
        }}
        onDelete={
          activeAnn?.id.startsWith('an:') &&
          (can(s.roles, 'announce.post') === true ||
            news.some((n) => n.id === activeAnn.id && n.user_id === me.id))
            ? async () => {
                const target = activeAnn;
                setActiveAnn(null);
                const confirmed = await sure(
                  'Delete this announcement for everyone?',
                  'This cannot be undone.',
                  'Delete',
                  true,
                );
                if (!confirmed) return;
                await act('deleteAnnouncement', { id: target.id });
              }
            : undefined
        }
      />

      <NewIdeaModal
        open={newIdeaOpen}
        onClose={() => setNewIdeaOpen(false)}
        onSubmit={handleCreateIdea}
      />

      <ManageInterestedModal
        ideaId={manageIdeaId}
        onClose={() => setManageIdeaId(null)}
        onMutated={() => fetchIdeas(null, false)}
        onOpenProfile={handleOpenProfile}
      />

      <JoinIdeaModal
        idea={joinIdea}
        onClose={() => setJoinIdea(null)}
        onSubmitted={() => fetchIdeas(null, false)}
      />

      <IdeaModal
        ideaId={activeIdeaId}
        onClose={() => setActiveIdeaId(null)}
        onMutated={() => fetchIdeas(null, false)}
        onManage={() => {
          if (activeIdeaId == null) return;
          setManageIdeaId(activeIdeaId);
          setActiveIdeaId(null);
        }}
      />
    </Page>
  );
}

// No Suspense boundary: see components/app/alumni/AlumniPage.tsx.
export default function Community({
  initialFeed,
  initialIdeas,
}: {
  initialFeed: FeedFirst | null;
  initialIdeas?: IdeasFirst | null;
}) {
  return <CommunityContent initialFeed={initialFeed} initialIdeas={initialIdeas} />;
}
