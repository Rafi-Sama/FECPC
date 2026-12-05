'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { AlumniJob, BlogPost } from '@fecpc/contracts';
import { useTab } from '@/lib/useTab';
import { Page, Seg } from '@/components/app/Shell';
import { useStore } from '@/components/app/Store';
import { AlumniTab } from './AlumniTab';
import { BLOGS_FIRST, JOBS_FIRST, prefetch, seen, type AlumniList, type Seed } from './list';
import { JobsTab } from './JobsTab';
import { BlogsTab } from './BlogsTab';

// Opened on demand: the dialog's code loads when it is first shown.
const AlumniProfileModal = dynamic(() =>
  import('./AlumniProfileModal').then((m) => m.AlumniProfileModal),
);

export type AlumniSubTab = 'alumni' | 'jobs' | 'blogs';

const SUB_TABS: { key: AlumniSubTab; label: string }[] = [
  { key: 'alumni', label: 'Alumni' },
  { key: 'jobs', label: 'Jobs' },
  { key: 'blogs', label: 'Blogs' },
];

const BASE = '/club/alumni';
const SLUGS: Record<AlumniSubTab, string> = { alumni: '', jobs: 'jobs', blogs: 'blogs' };

type Props = {
  initial?: AlumniList | null;
  seed?: Seed;
  post?: BlogPost | null;
  job?: AlumniJob | null;
};

function AlumniPageInner({ initial, seed, post, job }: Props) {
  // The route's first page from the server, kept where its tab looks first.
  if (seed?.[1] && typeof window !== 'undefined') seen.set(JSON.stringify(seed[0]), seed[1]);
  // Jobs and Blogs load in the background, so switching to them shows a list at once.
  useEffect(() => {
    prefetch(JOBS_FIRST);
    prefetch(BLOGS_FIRST);
  }, []);

  const router = useRouter();
  const searchParams = useSearchParams();
  const { counts } = useStore();

  const [activeTab, handleTabChange] = useTab(BASE, SLUGS);
  // A job or a blog post is its own route under its tab: /club/alumni/jobs/12, /club/alumni/blogs/<slug>.
  const item = decodeURIComponent(usePathname().split('/')[4] ?? '') || null;
  const openItem = (tab: AlumniSubTab, id: string | null) =>
    history.pushState(
      null,
      '',
      `${BASE}/${SLUGS[tab]}${id ? `/${encodeURIComponent(id)}` : ''}${location.search}`,
    );

  // Tab-specific counts
  const [tabCounts, setTabCounts] = useState<{
    alumni: number;
    jobs: number;
    blogs: number;
  }>({
    alumni: counts.alumniCount ?? 0,
    jobs: counts.jobsCount ?? 0,
    blogs: counts.blogsCount ?? 0,
  });

  const handleAlumniCountChange = useCallback((cnt: number) => {
    setTabCounts((prev) => (prev.alumni === cnt ? prev : { ...prev, alumni: cnt }));
  }, []);

  const handleJobsCountChange = useCallback((cnt: number) => {
    setTabCounts((prev) => (prev.jobs === cnt ? prev : { ...prev, jobs: cnt }));
  }, []);

  const handleBlogsCountChange = useCallback((cnt: number) => {
    setTabCounts((prev) => (prev.blogs === cnt ? prev : { ...prev, blogs: cnt }));
  }, []);

  // Query params state
  const searchQuery = searchParams.get('q') || undefined;
  const activeJobId = activeTab === 'jobs' && item ? Number(item) || null : null;
  const activeReadSlug = activeTab === 'blogs' ? item : null;
  const [activeProfileId, setActiveProfileId] = useState<string | null>(
    () => searchParams.get('profile') || null,
  );

  // Toast notifications
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToastMessage(msg);
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  }, []);

  // Sync tab with URL
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam && /^(prep|interview|interview-prep)$/i.test(tabParam)) {
      router.replace('/train/learn/interview-prep');
      return;
    }
    const profParam = searchParams.get('profile');
    if (profParam) {
      setActiveProfileId(profParam);
    }
  }, [router, searchParams]);

  const updateUrlParam = useCallback(
    (key: string, value: string | null) => {
      const sp = new URLSearchParams(searchParams.toString());
      if (value) {
        sp.set(key, value);
      } else {
        sp.delete(key);
      }
      router.replace(`?${sp.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );

  const handleOpenProfile = (id: string) => {
    setActiveProfileId(id);
    updateUrlParam('profile', id);
  };

  const handleCloseProfile = () => {
    setActiveProfileId(null);
    updateUrlParam('profile', null);
  };

  // Header copy matching the mockup {#} {suffix}. pattern
  let headerContent: ReactNode;
  if (activeTab === 'alumni') {
    const n = tabCounts.alumni;
    headerContent = (
      <>
        <strong>{n}</strong> {n === 1 ? 'alumnus' : 'alumni'}{' '}
        <span className="acc">open to questions.</span>
      </>
    );
  } else if (activeTab === 'jobs') {
    const n = tabCounts.jobs;
    headerContent = (
      <>
        <strong>{n}</strong> open <span className="acc">roles.</span>
      </>
    );
  } else {
    const n = tabCounts.blogs;
    headerContent = (
      <>
        <strong>{n}</strong> blog <span className="acc">posts.</span>
      </>
    );
  }

  return (
    <Page
      title={headerContent}
      aside={
        <Seg
          tabs={SUB_TABS.map((t) => t.key)}
          value={activeTab}
          onChange={handleTabChange}
          label="Alumni sections"
          names={Object.fromEntries(SUB_TABS.map((t) => [t.key, t.label]))}
        />
      }
    >
      {/* Active Sub-Tab View */}
      {activeTab === 'alumni' && (
        <AlumniTab
          searchQuery={searchQuery}
          onOpenProfile={handleOpenProfile}
          onCountChange={handleAlumniCountChange}
          initial={initial}
        />
      )}

      {activeTab === 'jobs' && (
        <JobsTab
          seed={seed}
          job={job}
          searchQuery={searchQuery}
          activeJobId={activeJobId}
          onSelectJob={(id) => openItem('jobs', id ? String(id) : null)}
          onCountChange={handleJobsCountChange}
          onShowToast={showToast}
        />
      )}

      {activeTab === 'blogs' && (
        <BlogsTab
          seed={seed}
          post={post}
          searchQuery={searchQuery}
          activeReadSlug={activeReadSlug}
          onSelectReadSlug={(slug) => openItem('blogs', slug)}
          onOpenProfile={handleOpenProfile}
          onCountChange={handleBlogsCountChange}
          onShowToast={showToast}
        />
      )}

      {/* Global Alumni Profile Modal */}
      {activeProfileId && (
        <AlumniProfileModal
          userId={activeProfileId}
          onClose={handleCloseProfile}
          onMutated={() => {}}
        />
      )}

      {/* Toast Notification Container */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="right-6 bottom-6 py-3 px-5 fixed [background:var(--ink)] text-on [border-left:4px_solid_var(--acc)] [box-shadow:4px_4px_0_rgba(0,_0,_0,_0.3)] [font-family:var(--mono)] text-[12px] font-bold uppercase tracking-[0.06em] z-[10000] [animation:slideIn_0.2s_ease-out]"
        >
          {toastMessage}
        </div>
      )}
    </Page>
  );
}

// No Suspense boundary: member pages render per request, where useSearchParams does not suspend. A boundary only
// streamed the page behind a fallback and React's ~300 ms reveal throttle (docs/performance-audit.md).
export function AlumniPage(props: Props) {
  return <AlumniPageInner {...props} />;
}

export default AlumniPage;
