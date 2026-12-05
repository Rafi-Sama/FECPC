'use client';
import './alumni.styles.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RoadmapTreeCanvas } from './RoadmapTreeCanvas';
import { TopicDrawer } from './TopicDrawer';
import { RoadmapEditor, type RoadmapProblem } from './RoadmapEditor';
import { HighlightMatch } from './HighlightMatch';
import type {
  InterviewProblem,
  InterviewRoadmap,
  InterviewTopic,
  RoadmapKind,
} from '@fecpc/contracts';
import { useStore } from '@/components/app/Store';
import { canFully } from '@fecpc/contracts';
import { useConfirm } from '@/components/app/shared/PromptDialog';

async function query<T>(body: Record<string, unknown>): Promise<T | null> {
  try {
    const res = await fetch('/api/alumni', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

function Progress({ solved, total }: Readonly<{ solved: number; total: number }>) {
  const pct = total > 0 ? Math.round((solved / total) * 100) : 0;
  return (
    <div className="ln-prog">
      <div className="ln-prog-t">
        <span>
          {solved}/{total} solved
        </span>
        <span className="dim">{pct}%</span>
      </div>
      <span className="shx-bar block">
        <i style={{ width: `${pct}%`, background: 'var(--acc)' }} />
      </span>
    </div>
  );
}

function PrepSearchInput({
  value,
  onChange,
  label = 'Search interview prep',
  placeholder = 'Roadmaps, topics and problems',
}: Readonly<{
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
}>) {
  return (
    <label className="shx-search prep-search">
      <span className="sr">{label}</span>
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
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        data-save-ignore
      />
    </label>
  );
}

/** Interview prep: many roadmaps. `kind="learn"`: the club's one learning roadmap, opened directly. */
export function PrepTab({
  searchQuery,
  onSelectTopicParam,
  onCountChange,
  onShowToast,
  kind = 'prep',
  aside,
}: {
  readonly kind?: RoadmapKind;
  /** Shown beside the roadmap list (not inside an open roadmap). */
  readonly aside?: React.ReactNode;
  readonly searchQuery?: string;
  readonly onSelectTopicParam?: (id: number | null) => void;
  readonly onCountChange?: (count: number) => void;
  readonly onShowToast?: (msg: string) => void;
}) {
  const sure = useConfirm();
  const { s } = useStore();
  // Page gates are cosmetic; the API checks both capabilities again.
  const canManageRoadmaps = canFully(s.roles, 'interview.roadmap.manage');
  const canManageProblems = canFully(s.roles, 'interview.problem.create');

  const [roadmaps, setRoadmaps] = useState<InterviewRoadmap[]>([]);
  const [openId, setOpenId] = useState<number | null>(null);
  const [topics, setTopics] = useState<InterviewTopic[]>([]);
  // Which roadmap `topics` belongs to; editing waits for it so a save never starts from an empty tree.
  const [topicsFor, setTopicsFor] = useState<number | null>(null);
  // undefined = not editing, null = creating a new roadmap.
  const [editing, setEditing] = useState<InterviewRoadmap | null | undefined>(undefined);
  const [editProblems, setEditProblems] = useState<RoadmapProblem[]>([]);
  const [opening, setOpening] = useState(false);
  // The editor starts from the full roadmap (problems included), so it opens only once they load.
  const openEditor = async (r: InterviewRoadmap) => {
    setOpening(true);
    const data = await query<{ problems: RoadmapProblem[] }>({
      action: 'listInterviewProblems',
      roadmapId: r.id,
    });
    setOpening(false);
    if (!data) return onShowToast?.('Could not load the roadmap’s problems. Try again.');
    setEditProblems(data.problems);
    setEditing(r);
  };
  const [prepSearch, setPrepSearch] = useState(searchQuery ?? '');
  const [loaded, setLoaded] = useState(false);
  const learn = kind === 'learn';
  const search = (
    <PrepSearchInput
      value={prepSearch}
      onChange={setPrepSearch}
      {...(learn && { label: 'Find a topic', placeholder: 'Find a topic or problem' })}
    />
  );
  const [drawerTopic, setDrawerTopic] = useState<InterviewTopic | null>(null);
  const [topicProblems, setTopicProblems] = useState<InterviewProblem[]>([]);

  useEffect(() => {
    if (searchQuery !== undefined) setPrepSearch(searchQuery);
  }, [searchQuery]);

  const onCountChangeRef = useRef(onCountChange);
  useEffect(() => {
    onCountChangeRef.current = onCountChange;
  }, [onCountChange]);

  const fetchRoadmaps = useCallback(async () => {
    const data = await query<{ roadmaps: InterviewRoadmap[] }>({
      action: 'listInterviewRoadmaps',
      kind,
    });
    if (!data) return;
    setRoadmaps(data.roadmaps);
    if (kind === 'learn') setOpenId(data.roadmaps[0]?.id ?? null);
    setLoaded(true);
    onCountChangeRef.current?.(data.roadmaps.reduce((n, r) => n + r.topicCount, 0));
  }, [kind]);

  const fetchTopics = useCallback(async (roadmapId: number) => {
    const data = await query<{ topics: InterviewTopic[] }>({
      action: 'listInterviewTopics',
      roadmapId,
    });
    if (data) {
      setTopics(data.topics);
      setTopicsFor(roadmapId);
    }
  }, []);

  useEffect(() => {
    void fetchRoadmaps();
  }, [fetchRoadmaps]);

  useEffect(() => {
    setTopics([]);
    setTopicsFor(null);
    if (openId !== null) void fetchTopics(openId);
  }, [openId, fetchTopics]);

  const fetchTopicProblems = useCallback(async (topicId: number) => {
    const data = await query<{ problems: InterviewProblem[] }>({
      action: 'getInterviewTopicDetail',
      topicId,
    });
    if (data) setTopicProblems(data.problems);
  }, []);

  const refresh = () => {
    void fetchRoadmaps();
    if (openId !== null) void fetchTopics(openId);
  };

  const handleSelectTopicNode = (topic: InterviewTopic) => {
    setDrawerTopic(topic);
    onSelectTopicParam?.(topic.id);
    setTopicProblems([]);
    void fetchTopicProblems(topic.id);
  };

  const handleToggleProblem = async (problemId: number, currentlySolved: boolean) => {
    if (topicProblems.find((p) => p.id === problemId)?.synced) return; // Codeforces decides those
    const diff = currentlySolved ? -1 : 1;
    setTopicProblems((prev) =>
      prev.map((p) => (p.id === problemId ? { ...p, solved: !currentlySolved } : p)),
    );
    if (drawerTopic)
      setTopics((prev) =>
        prev.map((t) =>
          t.id === drawerTopic.id ? { ...t, solvedCount: Math.max(0, t.solvedCount + diff) } : t,
        ),
      );
    if (!(await query({ action: 'toggleInterviewProblem', problemId }))) refresh();
    else void fetchRoadmaps();
  };

  const handleDeleteProblem = async (problemId: number) => {
    if (!(await sure('Delete this problem?'))) return;
    if (await query({ action: 'deleteInterviewProblem', problemId })) {
      setTopicProblems((prev) => prev.filter((p) => p.id !== problemId));
      onShowToast?.('Problem deleted');
      refresh();
    } else onShowToast?.('Could not delete the problem.');
  };

  const handleAddProblem = async (data: { title: string; url: string; difficulty: string }) => {
    if (!drawerTopic) return false;
    const res = await fetch('/api/alumni', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'createInterviewProblem', topicId: drawerTopic.id, ...data }),
    }).catch(() => null);
    if (!res?.ok) {
      const j = await res?.json().catch(() => null);
      return String(j?.error ?? 'You seem to be offline. The problem was not added.');
    }
    onShowToast?.('Problem added');
    void fetchTopicProblems(drawerTopic.id);
    refresh();
    return true;
  };

  const handleSaveLink = async (link: string) => {
    if (!drawerTopic) return false;
    const res = await fetch('/api/alumni', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'setInterviewTopicLink', topicId: drawerTopic.id, link }),
    }).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (!res?.ok) return String(j?.error ?? 'You seem to be offline. The link was not saved.');
    const next = { ...drawerTopic, link: j?.link ?? null };
    setDrawerTopic(next);
    setTopics((prev) => prev.map((t) => (t.id === next.id ? next : t)));
    onShowToast?.(next.link ? 'Editorial link saved' : 'Editorial link removed');
    return true;
  };

  const open = roadmaps.find((r) => r.id === openId) ?? null;
  const needle = prepSearch.trim().toLowerCase();
  const visibleTopics = needle
    ? topics.filter((t) =>
        `${t.name} ${t.description ?? ''} ${(t.problemTitles ?? []).join(' ')}`
          .toLowerCase()
          .includes(needle),
      )
    : topics;
  const visibleRoadmaps = needle
    ? roadmaps.filter((r) =>
        `${r.name} ${r.description ?? ''} ${r.topicNames.join(' ')}`.toLowerCase().includes(needle),
      )
    : roadmaps;

  if (editing !== undefined) {
    return (
      <RoadmapEditor
        kind={kind}
        roadmap={editing}
        topics={editing ? topics : []}
        problems={editing ? editProblems : []}
        onCancel={() => setEditing(undefined)}
        onSaved={(id) => {
          onShowToast?.('Roadmap saved');
          setEditing(undefined);
          void fetchRoadmaps();
          if (id === openId) void fetchTopics(id);
          else setOpenId(id);
        }}
        onDeleted={() => {
          onShowToast?.('Roadmap deleted');
          setEditing(undefined);
          setOpenId(null);
          void fetchRoadmaps();
        }}
      />
    );
  }

  return (
    <div className="prep-tab-view">
      {open ? (
        <div>
          {!learn && (
            <button
              type="button"
              className="ln-back"
              onClick={() => {
                setOpenId(null);
                setDrawerTopic(null);
              }}
            >
              ← All interview prep
            </button>
          )}
          <div className="shx-tools ln-tools">
            {learn && roadmaps.length > 1 && (
              <select
                className="input shx-select ln-pick"
                aria-label="Roadmap"
                value={open.id}
                onChange={(e) => {
                  setOpenId(Number(e.target.value));
                  setDrawerTopic(null);
                }}
                data-save-ignore
              >
                {roadmaps.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            )}
            {search}
            {canManageRoadmaps && (
              <button
                type="button"
                onClick={() => void openEditor(open)}
                disabled={topicsFor !== open.id || opening}
                className="btn xs line"
              >
                {opening ? 'Opening…' : 'Edit roadmap'}
              </button>
            )}
          </div>
          <div className="ln-road">
            <h2 className="ln-road-h">{open.name}</h2>
            <Progress solved={open.solvedCount} total={open.totalCount} />
          </div>

          {visibleTopics.length === 0 ? (
            <div className="shx-card strong text-center">
              <p className="body dim">
                {topicsFor !== open.id
                  ? 'Loading…'
                  : needle
                    ? `No topics match “${prepSearch}”.`
                    : 'No topics yet.'}
              </p>
            </div>
          ) : (
            <RoadmapTreeCanvas
              horizontal={learn}
              topics={visibleTopics}
              activeTopicId={drawerTopic?.id ?? null}
              onSelectTopic={handleSelectTopicNode}
              highlightQuery={prepSearch}
            />
          )}
        </div>
      ) : learn ? (
        <div className="shx-card strong text-center">
          <p className="body dim mb-4">{!loaded ? 'Loading…' : 'No roadmap yet.'}</p>
          {loaded && canManageRoadmaps && (
            <button type="button" onClick={() => setEditing(null)} className="btn sm">
              + Create the roadmap
            </button>
          )}
        </div>
      ) : (
        <div className={aside ? 'ln-quiz' : undefined}>
          <div className="ln-main">
            <div className="shx-tools ln-tools">
              {search}
              {canManageRoadmaps && (
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="btn xs whitespace-nowrap"
                >
                  + Create roadmap
                </button>
              )}
            </div>
            <section className="shx-card strong flush">
              {visibleRoadmaps.map((r, i) => (
                <div key={r.id} className="ln-prep" style={{ animationDelay: `${i * 0.05}s` }}>
                  <div className="min-w-0">
                    <h2 className="ln-prep-t">
                      <HighlightMatch text={r.name} query={prepSearch} />
                    </h2>
                    <p className="shx-mono mt-1">
                      <HighlightMatch
                        text={`${r.description ? `${r.description} · ` : ''}${r.topicCount} topics`}
                        query={prepSearch}
                      />
                    </p>
                  </div>
                  <Progress solved={r.solvedCount} total={r.totalCount} />
                  <button type="button" onClick={() => setOpenId(r.id)} className="btn xs line">
                    Open roadmap →
                  </button>
                </div>
              ))}
              {visibleRoadmaps.length === 0 && (
                <div className="shx-empty">
                  <p>
                    {!loaded
                      ? 'Loading…'
                      : needle
                        ? `No roadmaps match “${prepSearch}”.`
                        : 'No roadmaps yet.'}
                  </p>
                </div>
              )}
            </section>
          </div>
          {aside}
        </div>
      )}

      {drawerTopic && open && (
        <TopicDrawer
          roadmapName={open.name}
          topic={drawerTopic}
          builtOn={topics.filter((t) => t.id === drawerTopic.parent_id).map((t) => t.name)}
          problems={topicProblems}
          canManage={canManageProblems}
          canEditLink={canManageRoadmaps}
          onSaveLink={handleSaveLink}
          onClose={() => setDrawerTopic(null)}
          onToggleProblem={handleToggleProblem}
          onDeleteProblem={handleDeleteProblem}
          onAddProblem={handleAddProblem}
        />
      )}
    </div>
  );
}

export default PrepTab;
