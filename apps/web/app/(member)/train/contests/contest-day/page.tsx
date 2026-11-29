'use client';
import { SaveForm } from '@/components/app/SaveBar';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ContestsPage } from '@/components/app/contests/Head';
import { useStore } from '@/components/app/Store';
import { can, isCommittee } from '@fecpc/contracts';
import { balloonColor } from '@fecpc/content/training';
import { VjudgeBox } from '@/components/app/Judge';
import { useTab } from '@/lib/useTab';
import type { VjudgeContestData } from '@/app/api/vjudge/route';

type ConfiguredContest = {
  id: string;
  name: string;
  type: 'running' | 'previous';
  addedAt: string;
};

type Board = VjudgeContestData | { error: string } | null;

export default function ContestDay() {
  const { s, act } = useStore();

  // The scoreboard's contests are club-wide, chosen by `contest.run` holders and stored on the server.
  const registry = useMemo<ConfiguredContest[]>(() => {
    try {
      const r = JSON.parse(s.kv.contests ?? '');
      if (Array.isArray(r)) return r;
    } catch {}
    return [];
  }, [s.kv.contests]);
  const setRegistry = (next: (prev: ConfiguredContest[]) => ConfiguredContest[]) =>
    act('contestDay', { contests: next(registry) });

  const runningConfig = registry.find((c) => c.type === 'running');
  const previousConfigs = registry.filter((c) => c.type === 'previous');

  const [selectedPrevId, setSelectedPrevId] = useState<string>(previousConfigs[0]?.id ?? '');

  // Setup is for `contest.run` holders; Balloons for the committee and the balloon/print runners.
  const isAdmin = !!can(s.roles, 'contest.run');
  const runner =
    isCommittee(s.roles) || s.present.some((k) => /^vol:(Balloon|Print) runner$/.test(k));
  const [asked, setTab] = useTab('/train/contests/contest-day', {
    'RUNNING CONTEST': '',
    'PREVIOUS CONTESTS': 'previous',
    'ADMIN SETUP': 'setup',
    BALLOONS: 'balloons',
  });
  // A tab this role cannot open, reached by its URL, shows the running contest.
  const tab =
    (asked === 'ADMIN SETUP' && !isAdmin) || (asked === 'BALLOONS' && !runner)
      ? 'RUNNING CONTEST'
      : asked;

  // Contest data states
  const [runningData, setRunningData] = useState<Board>(null);
  const [runningLoading, setRunningLoading] = useState(true);

  const [prevData, setPrevData] = useState<Board>(null);
  const [prevLoading, setPrevLoading] = useState(true);

  // Filter search queries
  const [searchQuery, setSearchQuery] = useState('');

  // Admin form state
  const [adminInputId, setAdminInputId] = useState('');
  const [adminInputName, setAdminInputName] = useState('');
  const [adminInputType, setAdminInputType] = useState<'running' | 'previous'>('running');
  const [adminMsg, setAdminMsg] = useState<{ text: string; error?: boolean } | null>(null);

  const load = (id: string, set: (d: Board) => void, busy: (b: boolean) => void) => {
    busy(true);
    fetch(`/api/vjudge?id=${encodeURIComponent(id)}`)
      .then((r) => r.json())
      .then(set, () => set({ error: 'Could not reach the server.' }))
      .finally(() => busy(false));
  };
  const refreshContest = (id: string, isRunning: boolean) =>
    isRunning ? load(id, setRunningData, setRunningLoading) : load(id, setPrevData, setPrevLoading);
  useEffect(() => {
    if (runningConfig?.id) load(runningConfig.id, setRunningData, setRunningLoading);
    else {
      setRunningData(null);
      setRunningLoading(false);
    }
  }, [runningConfig?.id]);
  useEffect(() => {
    if (selectedPrevId) load(selectedPrevId, setPrevData, setPrevLoading);
    else {
      setPrevData(null);
      setPrevLoading(false);
    }
  }, [selectedPrevId]);

  // Admin: Add or update contest ID
  const handleAddContest = async () => {
    if (!adminInputId.trim()) {
      setAdminMsg({ text: 'Please enter a VJudge Contest ID or URL', error: true });
      return 'Please enter a VJudge Contest ID or URL';
    }

    // Extract ID from full URL (e.g. https://vjudge.net/contest/612840#rank)
    const match = adminInputId.match(/contest\/(?:rank\/single\/)?(\d+)/i);
    const cleanId = match ? match[1] : adminInputId.trim().replace(/\D/g, '');

    if (!cleanId || cleanId.length > 12) {
      setAdminMsg({
        text: 'Use a VJudge contest number (e.g. 612840) or its link.',
        error: true,
      });
      return 'Use a VJudge contest number (e.g. 612840) or its link.';
    }

    const title = adminInputName.trim().slice(0, 120) || `Contest #${cleanId}`;

    const ok = await setRegistry((prev) => {
      let updated = [...prev];
      if (adminInputType === 'running') {
        // Demote previous running to previous
        updated = updated.map((c) =>
          c.type === 'running' ? { ...c, type: 'previous' as const } : c,
        );
      }
      const existingIdx = updated.findIndex((c) => c.id === cleanId);
      const newEntry: ConfiguredContest = {
        id: cleanId,
        name: title,
        type: adminInputType,
        addedAt: new Date().toISOString().slice(0, 10),
      };

      if (existingIdx >= 0) {
        updated[existingIdx] = newEntry;
      } else {
        updated.unshift(newEntry);
      }
      return updated;
    });
    if (!ok) return false;

    setAdminMsg({ text: `Added VJudge contest #${cleanId}.`, error: false });
    setAdminInputId('');
    setAdminInputName('');

    if (adminInputType === 'running') {
      setTab('RUNNING CONTEST');
    } else {
      setSelectedPrevId(cleanId);
      setTab('PREVIOUS CONTESTS');
    }
    return true;
  };

  const handleSetAsRunning = (contestId: string) => {
    setRegistry((prev) =>
      prev.map((c) => ({
        ...c,
        type: c.id === contestId ? 'running' : 'previous',
      })),
    );
    setTab('RUNNING CONTEST');
  };

  const handleDeleteContest = (contestId: string) => {
    setRegistry((prev) => prev.filter((c) => c.id !== contestId));
  };

  const done = (id: string) => s.flags['cd:' + id];
  // One balloon per accepted problem on the running board, newest first; delivery is a shared committee switch.
  const balloons =
    runningData && !('error' in runningData)
      ? runningData.standings
          .flatMap((r) =>
            Object.entries(r.problems)
              .filter(([, c]) => c.solved)
              .map(([p, c]) => ({
                id: `b:${runningData.id}:${r.userId}:${p}`,
                team: r.nickname || r.username,
                p,
                first: !!c.isFirst,
                time: c.time ?? 0,
              })),
          )
          .sort((a, b) => b.time - a.time)
      : [];

  // Standings toolbar and live clock.
  const [pinned, setPinned] = useState<string | null>(null);
  const [auto, setAuto] = useState(true);
  const [spin, setSpin] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const meRow = useRef<HTMLTableRowElement>(null);
  const live =
    tab === 'RUNNING CONTEST' &&
    !!runningData &&
    !('error' in runningData) &&
    runningData.isRunning;
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live]);
  // Auto-refresh the live board every minute.
  useEffect(() => {
    if (!live || !auto || !runningConfig) return;
    const t = setInterval(() => refreshContest(runningConfig.id, true), 60_000);
    return () => clearInterval(t);
  }, [live, auto, runningConfig?.id]);
  const isMe = (r: { username: string }) =>
    !!s.vjudge && r.username.toLowerCase() === s.vjudge.toLowerCase();
  const hm = (ms: number) =>
    new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const clock = (sec: number) =>
    `${Math.floor(sec / 3600)}:${String(Math.floor(sec / 60) % 60).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  const message = (data: Board, isLoading: boolean) =>
    isLoading ? (
      <section className="shx-card strong">
        <p className="body">Loading standings from VJudge…</p>
      </section>
    ) : !data || 'error' in data ? (
      <section className="shx-card strong">
        <p className="body">
          {data
            ? data.error
            : isAdmin
              ? 'No contest set. Add one in Setup.'
              : 'No contest set yet.'}
        </p>
      </section>
    ) : null;

  const runCard = (d: VjudgeContestData) => {
    const left = d.isRunning ? Math.max(0, Math.floor((d.begin + d.length - now) / 1000)) : 0;
    const pct = Math.min(100, ((d.length / 1000 - left) / (d.length / 1000)) * 100);
    const mine = d.standings.find(isMe);
    const pending = mine ? Object.values(mine.problems).filter((c) => c.pending).length : 0;
    return (
      <section className="shx-card strong cd-run">
        <div className="cd-run-top">
          <div className="min-w-0">
            <p className="label">
              {d.isRunning ? 'Live' : 'Ended'} · VJudge #{d.id} · {d.problems.length} problems
            </p>
            <h2 className="cd-title">{d.title}</h2>
          </div>
          <div className="text-right">
            <p className="label">{d.isRunning ? 'Time left' : 'Status'}</p>
            <p className="cd-timer">{d.isRunning ? clock(left) : 'Ended'}</p>
          </div>
        </div>
        <div className="cd-livebar">
          <i style={{ width: `${pct}%` }} />
        </div>
        <div className="cd-times">
          <span>started {hm(d.begin)}</span>
          <span>ends {hm(d.begin + d.length)}</span>
        </div>
        <div className="cd-run-foot">
          {mine ? (
            <span>
              You&apos;re <b className="acc">#{mine.rank}</b> with {mine.solved} solved
              {pending ? ` · ${pending} pending` : ''}
            </span>
          ) : (
            <span className="dim">
              {s.vjudge ? 'You are not on this board.' : 'Link VJudge to find yourself.'}
            </span>
          )}
          <a
            className="btn xs ml-auto"
            href={`https://vjudge.net/contest/${d.id}`}
            target="_blank"
            rel="noreferrer"
          >
            Open contest ↗
          </a>
          {d.isRunning && (
            <label className="shx-switch-l">
              Auto-refresh
              <button
                className={`shx-switch${auto ? ' on' : ''}`}
                aria-pressed={auto}
                aria-label="Auto refresh standings every minute"
                onClick={() => setAuto(!auto)}
              />
            </label>
          )}
        </div>
      </section>
    );
  };

  const prevCard = (d: VjudgeContestData | null) => (
    <section className="shx-card strong cd-prev">
      <label className="cd-pick">
        <span className="label">Contest</span>
        <select
          className="input"
          value={selectedPrevId}
          onChange={(e) => setSelectedPrevId(e.target.value)}
          data-save-ignore
        >
          {previousConfigs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · #{c.id}
            </option>
          ))}
        </select>
      </label>
      {d && (
        <div className="cd-stats">
          <div>
            <span className="label">Problems</span>
            <b>{d.problems.length}</b>
          </div>
          <div>
            <span className="label">Teams</span>
            <b>{d.standings.length}</b>
          </div>
          <div>
            <span className="label">Solves</span>
            <b>{d.standings.reduce((a, r) => a + r.solved, 0)}</b>
          </div>
        </div>
      )}
      {d && (
        <span className="shx-st" data-tone="info">
          ✓ Final standings
        </span>
      )}
    </section>
  );

  const board = (d: VjudgeContestData) => {
    const q = searchQuery.trim().toLowerCase();
    let rows = d.standings.filter(
      (r) => !q || `${r.username} ${r.nickname}`.toLowerCase().includes(q),
    );
    if (pinned)
      rows = [
        ...rows.filter((r) => String(r.userId) === pinned),
        ...rows.filter((r) => String(r.userId) !== pinned),
      ];
    return (
      <>
        <div className="shx-tools">
          <label className="shx-search">
            <span className="sr">Find a team or member</span>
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
              className="input"
              placeholder="Find a team or member"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              data-save-ignore
            />
          </label>
          {d.standings.some(isMe) && (
            <button
              className="btn xs line"
              onClick={() => {
                setSearchQuery('');
                setPinned(String(d.standings.find(isMe)!.userId));
                meRow.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
              }}
            >
              Jump to me
            </button>
          )}
          <button
            className="btn xs ghost cd-refresh"
            onClick={() => {
              setSpin(true);
              refreshContest(String(d.id), d.isRunning);
              setTimeout(() => setSpin(false), 900);
            }}
          >
            <span className={spin ? 'spin' : ''}>↻</span> Refresh
          </button>
          <div className="cd-legend">
            <span>
              <i className="first" />
              first
            </span>
            <span>
              <i className="ac" />
              accepted
            </span>
            <span>
              <i className="wa" />
              rejected
            </span>
            <span>
              <i className="pd" />
              judging
            </span>
          </div>
        </div>
        <section className="shx-card strong flush scroll-x">
          <table className="st-t">
            <thead>
              <tr>
                <th className="w-[52px]">#</th>
                <th className="team">Team</th>
                <th className="w-[60px]">Solved</th>
                <th className="w-[76px] pen">Penalty</th>
                {d.problems.map((p) => {
                  const st = d.problemStats[p];
                  const pct = st?.totalAttempts ? (st.solvedCount / st.totalAttempts) * 100 : 0;
                  return (
                    <th
                      key={p}
                      className="w-[58px]"
                      title={`Problem ${p}: ${st?.solvedCount ?? 0} accepted of ${st?.totalAttempts ?? 0} tries`}
                    >
                      <span className="st-h">
                        <span>
                          <i
                            className="cd-b"
                            style={{ background: balloonColor[p] ?? 'var(--acc)' }}
                          />
                          {p}
                        </span>
                        <span className="st-acc">
                          <i style={{ width: `${pct}%` }} />
                        </span>
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const me = isMe(r),
                  pin = pinned === String(r.userId);
                return (
                  <tr
                    key={r.userId}
                    ref={me ? meRow : undefined}
                    className={`r${me ? ' me' : ''}${pin ? ' pin' : ''}`}
                    style={{ animationDelay: `${Math.min(i, 20) * 0.035}s` }}
                  >
                    <td>
                      <span className={`medal${r.rank <= 3 ? ` m${r.rank}` : ''}`}>{r.rank}</span>
                    </td>
                    <td className="team">
                      <span className="flex items-center gap-1.5">
                        <span className="min-w-0">
                          <span className="st-team">
                            {r.username}
                            {me && <span className="st-you">YOU</span>}
                          </span>
                          <span className="st-nick">{r.nickname}</span>
                        </span>
                        <button
                          className="pinbtn"
                          aria-label={`${pin ? 'Unpin' : 'Pin'} ${r.username}`}
                          aria-pressed={pin}
                          onClick={() => setPinned(pin ? null : String(r.userId))}
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill={pin ? 'currentColor' : 'none'}
                            stroke="currentColor"
                            strokeWidth="1.8"
                            aria-hidden
                          >
                            <path d="M9 3h6l-1 6 4 3v2H6v-2l4-3zM12 14v7" />
                          </svg>
                        </button>
                      </span>
                    </td>
                    <td className="st-solved">{r.solved}</td>
                    <td className="pen">{r.penalty ? r.penalty.toLocaleString('en-US') : '—'}</td>
                    {d.problems.map((p) => {
                      const c = r.problems[p];
                      if (!c || (!c.solved && !c.attempts))
                        return (
                          <td key={p}>
                            <span className="cellv none">·</span>
                          </td>
                        );
                      if (c.solved)
                        return (
                          <td
                            key={p}
                            title={`${c.isFirst ? 'First solve. ' : ''}Accepted at minute ${c.time} after ${c.attempts} failed tries`}
                          >
                            <span className={`cellv ${c.isFirst ? 'first' : 'ac'}`}>
                              {c.isFirst && (
                                <svg
                                  className="balloon"
                                  width="12"
                                  height="16"
                                  viewBox="0 0 12 16"
                                  role="img"
                                  aria-label="First to solve"
                                >
                                  <ellipse
                                    cx="6"
                                    cy="5.5"
                                    rx="5"
                                    ry="5.5"
                                    fill={balloonColor[p] ?? 'var(--acc)'}
                                    stroke="#111"
                                    strokeWidth="1"
                                  />
                                  <path d="M6 11v5" stroke="#111" strokeWidth="1" />
                                </svg>
                              )}
                              <b>{c.attempts > 0 ? `+${c.attempts}` : '+'}</b>
                              <small>{c.time}m</small>
                            </span>
                          </td>
                        );
                      return (
                        <td
                          key={p}
                          title={
                            c.pending ? `${c.attempts} runs judging` : `${c.attempts} rejected`
                          }
                        >
                          <span className={`cellv ${c.pending ? 'pd' : 'wa'}`}>
                            <b>{c.pending ? '?' : `−${c.attempts}`}</b>
                            {c.pending && <small>judging</small>}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td className="team">Solved / attempts</td>
                <td className="st-sum">{d.standings.reduce((a, r) => a + r.solved, 0)}</td>
                <td />
                {d.problems.map((p) => (
                  <td key={p}>
                    {d.problemStats[p]?.solvedCount ?? 0}/{d.problemStats[p]?.totalAttempts ?? 0}
                  </td>
                ))}
              </tr>
              <tr className="fs">
                <td />
                <td className="team">First solver at</td>
                <td />
                <td />
                {d.problems.map((p) => (
                  <td key={p} title={d.problemStats[p]?.firstSolver?.name}>
                    {d.problemStats[p]?.firstSolver
                      ? `${d.problemStats[p]!.firstSolver!.time}m`
                      : '—'}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
          {rows.length === 0 && (
            <div className="shx-empty">
              <p>{q ? `No team matches “${searchQuery.trim()}”.` : 'Nobody has submitted yet.'}</p>
            </div>
          )}
        </section>
      </>
    );
  };

  const views = [
    ['RUNNING CONTEST', 'Running'],
    ['PREVIOUS CONTESTS', `Previous · ${previousConfigs.length}`],
    ...(isAdmin ? ([['ADMIN SETUP', 'Setup']] as const) : []),
    ...(runner
      ? ([['BALLOONS', `Balloons · ${balloons.filter((b) => !done(b.id)).length}`]] as const)
      : []),
  ] as const;

  return (
    <ContestsPage at="/train/contests/contest-day">
      <div className="cd-views">
        {views.map(([k, label]) => (
          <button
            key={k}
            className={`shx-chip${tab === k ? ' on' : ''}`}
            aria-pressed={tab === k}
            onClick={() => setTab(k)}
          >
            {k === 'RUNNING CONTEST' && <i className="cd-rec" aria-hidden />}
            {label}
          </button>
        ))}
      </div>

      {!s.vjudge && (tab === 'RUNNING CONTEST' || tab === 'PREVIOUS CONTESTS') && (
        <section className="shx-card mb-4">
          <p className="body">Link your VJudge handle to find yourself on the board.</p>
          <VjudgeBox />
        </section>
      )}

      {tab === 'RUNNING CONTEST' &&
        (message(runningData, runningLoading) ?? (
          <div className="cd-stack">
            {runCard(runningData as VjudgeContestData)}
            {board(runningData as VjudgeContestData)}
          </div>
        ))}

      {tab === 'PREVIOUS CONTESTS' && (
        <div className="cd-stack">
          {previousConfigs.length > 0 &&
            prevCard(prevData && !('error' in prevData) ? prevData : null)}
          {message(prevData, prevLoading) ?? board(prevData as VjudgeContestData)}
        </div>
      )}

      {/* Tab 3: Admin Section (Section for the admin to add contest id) */}
      {tab === 'ADMIN SETUP' && (
        <div className="flex flex-col gap-4">
          {/* Add Contest ID Box */}
          <div className="shx-card strong">
            <h2 className="h3 mb-1.5">Admin Contest ID Manager</h2>
            <p className="body mb-5 text-[14px] text-dim">
              Add running or past club contests by entering a VJudge Contest ID or URL. Standings
              will be fetched and computed directly from{' '}
              <code>https://vjudge.net/contest/&lt;id&gt;#rank</code> and{' '}
              <code>https://vjudge.net/contest/rank/single/&lt;id&gt;</code>.
            </p>

            <SaveForm
              className="flex flex-col gap-4"
              onSubmit={handleAddContest}
              label="Contest not added"
              saveLabel="Add contest to board"
              onDiscard={() => {
                setAdminInputId('');
                setAdminInputName('');
              }}
            >
              <div className="grid [--min:260px] gap-4">
                <div className="field">
                  <label className="label">VJudge Contest ID or Link *</label>
                  <input
                    className="input"
                    placeholder="e.g. 612840 or https://vjudge.net/contest/612840#rank"
                    value={adminInputId}
                    onChange={(e) => setAdminInputId(e.target.value)}
                    required
                    maxLength={200}
                  />
                </div>

                <div className="field">
                  <label className="label">Contest Name (Optional)</label>
                  <input
                    className="input"
                    placeholder="e.g. FECPC ICPC Selection Mock 2026"
                    value={adminInputName}
                    onChange={(e) => setAdminInputName(e.target.value)}
                    maxLength={120}
                  />
                </div>
              </div>

              <div className="field">
                <label className="label">Contest Status Classification</label>
                <div className="row [--g:16px] [accent-color:#22c55e]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="adminType"
                      checked={adminInputType === 'running'}
                      onChange={() => setAdminInputType('running')}
                    />
                    <strong>Set as Running Contest</strong> (Active Live Scoreboard)
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="adminType"
                      checked={adminInputType === 'previous'}
                      onChange={() => setAdminInputType('previous')}
                    />
                    <span>Add to Previous Contests Archive</span>
                  </label>
                </div>
              </div>

              {adminMsg && (
                <div
                  className="py-2.5 px-3.5 [border:1px_solid_currentColor] text-[14px] font-medium"
                  style={{
                    background: adminMsg.error
                      ? 'rgba(239, 68, 68, 0.12)'
                      : 'rgba(34, 197, 94, 0.12)',
                    color: adminMsg.error ? '#dc2626' : '#16a34a',
                  }}
                >
                  {adminMsg.text}
                </div>
              )}
              <div>
                <button type="submit" className="btn sm">
                  Add contest to board
                </button>
              </div>
            </SaveForm>
          </div>

          {/* Configured Contests List */}
          <div className="shx-card strong">
            <div className="row between mb-3.5">
              <p className="label">Configured VJudge Contests ({registry.length})</p>
              <span className="label">Direct VJudge Links</span>
            </div>

            <div className="scroll-x">
              <table className="tbl w-full [border-collapse:collapse]">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Contest Name &amp; ID</th>
                    <th>VJudge Rank URL</th>
                    <th>Single API URL</th>
                    <th className="r">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {registry.map((c) => (
                    <tr key={c.id}>
                      <td>
                        {c.type === 'running' ? (
                          <span className="tag on bg-[#16a34a] border-[#16a34a] text-[#fff]">
                            RUNNING
                          </span>
                        ) : (
                          <span className="tag">ARCHIVED</span>
                        )}
                      </td>
                      <td>
                        <strong>{c.name}</strong>
                        <div className="label text-[11px] mt-0.5">ID: #{c.id}</div>
                      </td>
                      <td>
                        <a
                          className="link acc text-[13px]"
                          href={`https://vjudge.net/contest/${c.id}#rank`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          https://vjudge.net/contest/{c.id}#rank ↗
                        </a>
                      </td>
                      <td>
                        <a
                          className="link dim text-[13px]"
                          href={`https://vjudge.net/contest/rank/single/${c.id}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          /rank/single/{c.id} ↗
                        </a>
                      </td>
                      <td className="r">
                        <div className="row justify-end [--g:6px]">
                          {c.type !== 'running' && (
                            <button
                              className="btn xs line"
                              onClick={() => handleSetAsRunning(c.id)}
                              title="Promote to active live contest"
                            >
                              Set Running
                            </button>
                          )}
                          <button
                            className="btn xs line text-bad"

                            onClick={() => handleDeleteContest(c.id)}
                            title="Remove from list"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Logistics Tab: Balloons, from the running board */}
      {tab === 'BALLOONS' && (
        <section className="shx-card strong">
          <div className="list">
            {balloons.length === 0 && (
              <p className="body dim">
                {runningConfig ? 'No accepted problems yet.' : 'No running contest is set.'}
              </p>
            )}
            {balloons.map((b) => (
              <div key={b.id} style={{ opacity: done(b.id) ? 0.45 : 1 }}>
                <i
                  aria-hidden
                  className="balloon"
                  style={{ background: balloonColor[b.p] ?? 'var(--acc)' }}
                />
                <span className="grow">
                  <strong>{b.team}</strong>
                  <br />
                  <span className="label">
                    Problem {b.p}
                    {b.first ? ' · first solve' : ''} · {b.time} min
                  </span>
                </span>
                {isCommittee(s.roles) && (
                  <button
                    className={`btn xs ${done(b.id) ? 'line' : ''}`}
                    aria-pressed={!!done(b.id)}
                    onClick={() => act('flag', { key: 'cd:' + b.id, on: !done(b.id) })}
                  >
                    {done(b.id) ? 'DELIVERED · UNDO' : 'DELIVER'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </ContestsPage>
  );
}
