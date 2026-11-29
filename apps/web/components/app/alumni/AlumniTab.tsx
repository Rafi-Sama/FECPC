'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlumniCard } from './AlumniCard';
import type { AlumniSummary } from '@fecpc/contracts';
import { useStore } from '@/components/app/Store';
import { ALUMNI_FIRST, ALUMNI_PAGE, type AlumniList } from './list';

import { emptyPanel, listKicker } from '@/components/app/alumni/ui';

// The last first-page answer, by its request: coming back to the tab shows it at once while it refreshes.
const seen = new Map<string, AlumniList>();

export function AlumniTab({
  searchQuery,
  onOpenProfile,
  onCountChange,
  initial,
}: {
  searchQuery?: string;
  onOpenProfile: (id: string) => void;
  onCountChange?: (total: number) => void;
  initial?: AlumniList | null;
}) {
  const { me } = useStore();
  const [q, setQ] = useState(searchQuery ?? '');
  const [batch, setBatch] = useState('all');
  const [location, setLocation] = useState('all');
  const [availableOnly, setAvailableOnly] = useState(false);

  const body = (targetPage: number) => ({
    action: 'listAlumni',
    q: q.trim() || undefined,
    batch: batch !== 'all' ? batch : undefined,
    location: location !== 'all' ? location : undefined,
    availableOnly: availableOnly ? true : undefined,
    page: targetPage,
    pageSize: ALUMNI_PAGE,
  });
  const first = useRef(
    searchQuery ? null : (initial ?? seen.get(JSON.stringify(ALUMNI_FIRST)) ?? null),
  );
  const [alumni, setAlumni] = useState<AlumniSummary[]>(first.current?.alumni ?? []);
  const [total, setTotal] = useState(first.current?.total ?? 0);
  const [hasMore, setHasMore] = useState(first.current?.hasMore ?? false);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(!first.current);
  const [loadingMore, setLoadingMore] = useState(false);
  const [batchOptions, setBatchOptions] = useState<number[]>(first.current?.batchOptions ?? []);
  const [locationOptions, setLocationOptions] = useState<string[]>(
    first.current?.locationOptions ?? [],
  );

  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Only the latest request may fill the list: an older, slower answer arriving later is dropped.
  const reqSeq = useRef(0);
  const onCountChangeRef = useRef(onCountChange);

  useEffect(() => {
    onCountChangeRef.current = onCountChange;
  }, [onCountChange]);

  // Sync external search query
  useEffect(() => {
    if (searchQuery !== undefined && searchQuery !== q) {
      setQ(searchQuery);
    }
  }, [searchQuery]);

  const fetchAlumni = useCallback(
    async (targetPage = 0, append = false) => {
      const mine = ++reqSeq.current;
      if (append) setLoadingMore(true);
      else setLoading(true);

      try {
        const req = JSON.stringify(body(targetPage));
        const res = await fetch('/api/alumni', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: req,
        });

        if (res.ok && mine === reqSeq.current) {
          const data = (await res.json()) as AlumniList;
          if (!append) seen.set(req, data);

          if (append) {
            setAlumni((prev) => [...prev, ...data.alumni]);
          } else {
            setAlumni(data.alumni);
          }
          setTotal(data.total);
          setHasMore(data.hasMore);
          setPage(targetPage);
          if (data.batchOptions?.length) setBatchOptions(data.batchOptions);
          if (data.locationOptions?.length) setLocationOptions(data.locationOptions);
          onCountChangeRef.current?.(data.total);
        }
      } catch {
        // network error
      } finally {
        if (mine === reqSeq.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [q, batch, location, availableOnly],
  );

  // Filters apply at once; only typing in the search box waits for a pause. The server's first page (or the one
  // kept from the last visit) is shown without waiting, and a kept one is refreshed in the background.
  const typed = useRef(q);
  useEffect(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    const wait = typed.current !== q;
    typed.current = q;
    if (first.current) {
      const fresh = first.current === initial;
      first.current = null;
      onCountChangeRef.current?.(total);
      if (fresh) return;
    }
    if (!wait) return void fetchAlumni(0, false);
    searchDebounceRef.current = setTimeout(() => void fetchAlumni(0, false), 250);
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, [fetchAlumni]);

  const handleToggleSave = async (alumniId: string): Promise<boolean | void> => {
    try {
      const res = await fetch('/api/alumni', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'saveAlumni', alumniId }),
      });
      if (res.ok) {
        const data = (await res.json()) as { saved: boolean };
        setAlumni((prev) => prev.map((a) => (a.id === alumniId ? { ...a, saved: data.saved } : a)));
        return data.saved;
      }
    } catch {
      // ignore
    }
  };

  const handleResetFilters = () => {
    setQ('');
    setBatch('all');
    setLocation('all');
    setAvailableOnly(false);
  };

  const isFiltered = Boolean(q.trim()) || batch !== 'all' || location !== 'all' || availableOnly;

  return (
    <div className="alumni-tab-view">
      <div
        className="[display:grid] gap-3 grid-cols-[1fr] mb-6 items-center min-[760px]:grid-cols-2 min-[1100px]:flex min-[1100px]:flex-wrap min-[1100px]:gap-3 min-[1100px]:items-center"
        role="search"
        aria-label="Filter alumni"
      >
        <div className="min-[1100px]:flex-[1_1_260px] min-[1100px]:min-w-50">
          <label className="mf-search">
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
              className="member-filter-ctrl"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, batch, location, role or company"
              aria-label="Search alumni by name, batch, location, role or company"
            />
          </label>
        </div>
        <div className="min-[1100px]:flex-[0_1_168px] min-[1100px]:min-w-37">
          <select
            className="member-filter-ctrl"
            aria-label="Batch"
            value={batch}
            onChange={(e) => setBatch(e.target.value)}
          >
            <option value="all">All batches</option>
            {batchOptions.map((b) => (
              <option key={b} value={b}>
                Batch {b}
              </option>
            ))}
          </select>
        </div>
        <div className="min-[1100px]:flex-[0_1_168px] min-[1100px]:min-w-37">
          <select
            className="member-filter-ctrl"
            aria-label="Location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          >
            <option value="all">All locations</option>
            {locationOptions.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>
        </div>
        <div
          className="col-span-full min-[1100px]:basis-full flex flex-wrap gap-1.5"
          role="group"
          aria-label="Availability"
        >
          {([false, true] as const).map((on) => (
            <button
              key={String(on)}
              type="button"
              className="chip mf-chip"
              aria-pressed={availableOnly === on}
              onClick={() => setAvailableOnly(on)}
            >
              {on ? 'Available only' : 'All'}
            </button>
          ))}
          {isFiltered && (
            <button type="button" className="btn xs line" onClick={handleResetFilters}>
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Grid (.gr) */}
      {loading && alumni.length === 0 ? (
        <ul
          className="gr [display:grid] grid-cols-[repeat(auto-fill,_minmax(320px,_1fr))] gap-6 list-none m-0 p-0"
          aria-busy="true"
          aria-label="Loading alumni"
        >
          {[0, 1, 2, 3].map((i) => (
            <li key={i} className="alumni-skeleton">
              <i className="alumni-skeleton__hero" />
              <div>
                <i className="members-skeleton__bar w-[55%]" />
                <i className="members-skeleton__bar w-[35%]" />
                <i className="members-skeleton__bar w-[85%]" />
                <i className="members-skeleton__bar w-[70%]" />
              </div>
            </li>
          ))}
        </ul>
      ) : alumni.length === 0 ? (
        <div className={emptyPanel}>
          <p className={listKicker}>
            {isFiltered ? 'NO ALUMNI MATCH THESE FILTERS.' : 'NO ALUMNI REGISTERED YET.'}
          </p>
          {isFiltered && (
            <button
              type="button"
              className="btn sm py-0 px-4 [font:500_13px_Inter,_Arial,_sans-serif] [border:2px_solid_var(--line2)] [background:var(--panel)] min-h-[36px] cursor-pointer"
              onClick={handleResetFilters}
            >
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="gr [display:grid] grid-cols-[repeat(auto-fill,_minmax(320px,_1fr))] gap-6">
            {alumni.map((a) => (
              <AlumniCard
                key={a.id}
                alumnus={a}
                isOwnCard={a.id === me.id}
                onOpenProfile={onOpenProfile}
                onToggleSave={handleToggleSave}
                highlightQuery={q}
              />
            ))}
          </div>

          {/* Footer showing count + Load more button */}
          <div className="mt-10 mb-6 text-center">
            <div className="m mb-3 [font:11px_ui-monospace,_Menlo,_monospace] tracking-[.06em] uppercase text-dim">
              Showing {alumni.length} of {total}
            </div>
            {hasMore && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void fetchAlumni(page + 1, true)}
                className="py-0 px-6 [font:500_13px_Inter,_Arial,_sans-serif] [border:2px_solid_var(--line2)] [background:var(--panel)] min-h-[44px] text-ink cursor-pointer tracking-[.04em] uppercase"
              >
                {loadingMore ? 'Loading more…' : 'Load more'}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default AlumniTab;
