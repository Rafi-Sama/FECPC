'use client';
import './alumni.styles.css';
import { SaveForm } from '@/components/app/SaveBar';
import React, { useEffect, useState } from 'react';
import type { InterviewTopic, InterviewProblem } from '@fecpc/contracts';

const drawerInput = 'input td-in';

const drawerBtn = 'btn sm';

const sectionLabel = 'label td-l block';

export function TopicDrawer({
  roadmapName = 'Data structures & algorithms',
  topic,
  problems,
  canManage,
  canEditLink = false,
  onSaveLink,
  onClose,
  onToggleProblem,
  onDeleteProblem,
  onAddProblem,
  builtOn = [],
}: {
  roadmapName?: string;
  /** Names of the topics this one builds on (its parent in the tree). */
  builtOn?: string[];
  topic: InterviewTopic;
  problems: InterviewProblem[];
  canManage: boolean;
  /** CP head and president: set the topic's editorial link here. */
  canEditLink?: boolean;
  onSaveLink?: (link: string) => Promise<true | string | false>;
  onClose: () => void;
  onToggleProblem: (problemId: number, currentlySolved: boolean) => void;
  onDeleteProblem: (problemId: number) => void;
  /** true once added; a string is why it was not. */
  onAddProblem: (data: {
    title: string;
    url: string;
    difficulty: string;
  }) => Promise<true | string | false>;
}) {
  const [link, setLink] = useState(topic.link ?? '');
  useEffect(() => setLink(topic.link ?? ''), [topic.id, topic.link]);
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newDiff, setNewDiff] = useState('easy');

  const total = problems.length;
  const solvedCount = problems.filter((p) => p.solved).length;
  const pct = total > 0 ? Math.round((solvedCount / total) * 100) : 0;

  const clearNew = () => {
    setNewTitle('');
    setNewUrl('');
    setNewDiff('easy');
  };
  const handleCreate = async () => {
    const ok = await onAddProblem({
      title: newTitle.trim(),
      url: newUrl.trim(),
      difficulty: newDiff,
    });
    if (ok === true) clearNew();
    return ok;
  };

  // The next unsolved problem, in list order, for the footer's "Start next problem".
  const next = problems.find((p) => !p.solved && p.url);

  return (
    <div
      className="td-scrim"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="td-drawer" role="dialog" aria-modal="true" aria-labelledby="td-title">
        <div className="td-head">
          <div className="min-w-0 grow">
            <p className="label">{roadmapName}</p>
            <h2 id="td-title" className="td-title">
              {topic.name}
            </h2>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="btn xs line td-x">
            ✕
          </button>
        </div>

        <div className="td-body">
          {topic.description && <p className="td-desc">{topic.description}</p>}
          <div>
            <div className="td-prog-t">
              <span>
                {solvedCount} of {total} solved
              </span>
              <span>{pct}%</span>
            </div>
            <span className="shx-bar td-prog">
              <i style={{ width: `${pct}%`, background: 'var(--tone-good)' }} />
            </span>
          </div>

          {topic.link && (
            <a href={topic.link} target="_blank" rel="noopener noreferrer" className="btn td-play">
              <span className="flex items-center gap-2">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M8 5v14l11-7z" />
                </svg>
                Editorial playlist
              </span>
              <span aria-hidden>↗</span>
            </a>
          )}
          {/* CP head and president set the editorial link here */}
          {canEditLink && onSaveLink && (
            <SaveForm
              onSubmit={() => onSaveLink(link.trim())}
              onDiscard={() => setLink(topic.link ?? '')}
              baselineKey={`${topic.id}:${topic.link ?? ''}`}
              label="Unsaved editorial link"
              saveLabel="Save link"
            >
              <label className="label td-l" htmlFor="t-link">
                Editorial link
              </label>
              <div className="flex gap-2">
                <input
                  id="t-link"
                  type="url"
                  className="input td-in"
                  maxLength={400}
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="https://youtube.com/playlist?list=…"
                />
                <button
                  type="submit"
                  disabled={link.trim() === (topic.link ?? '')}
                  className="btn xs whitespace-nowrap td-in-btn"
                >
                  {link.trim() || !topic.link ? 'Save' : 'Remove'}
                </button>
              </div>
            </SaveForm>
          )}

          {builtOn.length > 0 && (
            <div>
              <p className="label td-l">Builds on</p>
              <div className="flex gap-1.5 flex-wrap">
                {builtOn.map((b) => (
                  <span key={b} className="td-tag">
                    {b}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="label td-l">Problems</p>
            {problems.length === 0 ? (
              <p className="body dim">No problems added yet for this topic.</p>
            ) : (
              problems.map((p) => {
                const d = (p.difficulty || 'easy').toLowerCase() as 'easy' | 'medium' | 'hard';
                return (
                  <div
                    key={p.id}
                    className={`td-prob${p.solved ? ' done' : ''}${p.url ? ' link' : ''}`}
                  >
                    {/* A Codeforces problem is ticked by the Codeforces sync and cannot be unticked here. */}
                    <input
                      type="checkbox"
                      checked={Boolean(p.solved)}
                      disabled={Boolean(p.synced)}
                      onChange={() => onToggleProblem(p.id, Boolean(p.solved))}
                      aria-label={`Solved: ${p.title}`}
                      title={p.synced ? 'Solved on Codeforces' : undefined}
                      className="td-prob-chk"
                    />
                    {p.url ? (
                      <a
                        href={p.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="td-prob-t"
                        title="Open problem in new tab"
                      >
                        {p.cf_id && <span className="td-prob-id">{p.cf_id}</span>}
                        <span className="pname">{p.title}</span> <span aria-hidden>↗</span>
                      </a>
                    ) : (
                      <span className="td-prob-t">
                        <span className="pname">{p.title}</span>
                      </span>
                    )}
                    {p.synced && <span className="td-prob-sync">synced</span>}
                    {canManage && (
                      <button
                        type="button"
                        className="td-del"
                        aria-label={`Delete ${p.title}`}
                        title="Delete"
                        onClick={() => onDeleteProblem(p.id)}
                      >
                        ✕
                      </button>
                    )}
                    <span className="td-diff" data-d={d}>
                      {d}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          {/* Add problem inline form (CP head and president) */}
          {canManage && (
            <SaveForm
              onSubmit={handleCreate}
              onDiscard={clearNew}
              label="Unsaved problem"
              saveLabel="Add problem"
              className="td-add"
            >
              <div className="label td-l">Add a problem</div>

              <div className="mb-3">
                <label className={sectionLabel} htmlFor="p-title">
                  Title
                </label>
                <input
                  id="p-title"
                  required
                  minLength={2}
                  maxLength={120}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Valid Anagram"
                  className={drawerInput}
                />
              </div>

              <div className="mb-3">
                <label className={sectionLabel} htmlFor="p-url">
                  URL
                </label>
                <input
                  id="p-url"
                  type="url"
                  required
                  maxLength={500}
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="https://leetcode.com/problems/..."
                  className={drawerInput}
                />
              </div>

              <div className="mb-4">
                <label className={sectionLabel} htmlFor="p-diff">
                  Difficulty
                </label>
                <select
                  id="p-diff"
                  value={newDiff}
                  onChange={(e) => setNewDiff(e.target.value)}
                  className="input td-in"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
              <button type="submit" className={`${drawerBtn} w-full`}>
                Add problem
              </button>
            </SaveForm>
          )}
        </div>

        <div className="td-foot">
          <a className="btn xs ghost" href="/club/community">
            Ask in community
          </a>
          <span className="grow" />
          {next && (
            <a className="btn xs" href={next.url} target="_blank" rel="noopener noreferrer">
              Start next problem ↗
            </a>
          )}
        </div>
      </aside>
    </div>
  );
}

export default TopicDrawer;
