'use client';
import './icpc-teams.styles.css';
import { ProfileLink } from '@/components/app/shared/ProfileProvider';
import { useState, useRef, useEffect, useCallback } from 'react';
import { Page } from '@/components/app/Shell';
import { SaveForm } from '@/components/app/SaveBar';
import { useStore } from '@/components/app/Store';
import { templates } from '@fecpc/content/training';
import { sheet as coreSheet } from '@fecpc/content/member-area';
import { useSolved } from '@/components/app/Judge';
import Link from 'next/link';
import { useTab } from '@/lib/useTab';
import { rankFor } from '@fecpc/contracts';
import { MemberFace } from '@/components/app/shared/MemberFace';

import { toastStack } from '@/components/app/shared/ui';

const chartLegend =
  '[&_span]:inline-flex [&_span]:items-center [&_span]:gap-2 [&_i]:w-[12px] [&_i]:h-[12px] [&_i]:inline-block flex flex-wrap gap-4 [font:14px_var(--mono),monospace]';

// ── Types ────────────────────────────────────────────────────────────────────
type Note = { user_id: string; topic: string; code: string; updated_at: string };
// Repeated across the pick modals below.
const overlay = 'fixed inset-0 bg-[rgba(0,0,0,.35)] flex items-center justify-center z-100';

export type TeamData = {
  team: {
    id: number;
    name: string;
    mine: boolean;
    size: number;
  } | null;
  members?: { id: string; name: string; handle: string }[];
  notes?: Note[];
  history?: {
    who: string;
    user_id: string;
    what: string;
    at: string;
    by: string | null;
    by_name: string | null;
  }[];
  free: { id: string; name: string; handle: string }[];
  invites: { from: string; fromName: string; name: string | null }[];
  sent: string[];
  sentRows?: { id: string; name: string; at: string }[];
  inviteLog?: InviteLog[];
  teams: { id: number; name: string; size: number }[];
  stats?: TeamStats;
};
type InviteLog = {
  id: number;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'closed';
  at: string;
  decidedAt: string | null;
  outgoing: boolean;
  with: string;
};
type TeamStats = {
  members: {
    id: string;
    cf_handle: string;
    cf_rating: number | null;
    peak: number;
    problems_solved: number;
    vj_solved: number;
    current_streak: number;
    contests_participated: number;
    topics: number;
    edits_30d: number;
  }[];
  tags: { tag: string; team: number; per: Record<string, number> }[];
  spread: { band: number; n: number }[];
  distinctSolved: number;
  solvedByAll: number;
};

const ago = (iso: string) => {
  const m = Math.round((Date.now() - +new Date(iso)) / 60000);
  return m < 1
    ? 'just now'
    : m < 60
      ? `${m} min ago`
      : m < 1440
        ? `${Math.round(m / 60)} h ago`
        : `${Math.round(m / 1440)} d ago`;
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export default function Teams({ initial }: { initial: TeamData | null }) {
  const { me, act } = useStore();
  const [d, setD] = useState<TeamData | null>(initial);
  const served = useRef(!!initial); // page.tsx already loaded the team

  const load = useCallback(async () => {
    const res = await fetch('/api/community', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'getTeam' }),
    });
    if (res.ok) setD(await res.json());
  }, []);
  useEffect(() => {
    if (served.current) return void (served.current = false);
    void load();
  }, [load]);
  const run = async (type: string, args: Record<string, unknown> = {}) => {
    const ok = await act(type, args);
    if (ok) await load();
    return ok;
  };

  const t = d?.team ?? null;
  const onTeam = !!t;
  const maxSlots = t?.size ?? 3;
  // No team yet: you alone, reading the club templates.
  const members = t ? (d?.members ?? []) : [{ id: me.id, name: me.name, handle: '' }];
  const memberSlots = members.map((m) => m.id);
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? id;
  const shortName = (id: string) =>
    id === me.id ? 'YOU' : (nameOf(id).split(' ')[0]?.toUpperCase() ?? id.toUpperCase());
  // Topics belong to each person, on a team or not. A club template prefills a topic of the same name.
  const topicsOf = (uid: string) =>
    (d?.notes ?? [])
      .filter((n) => n.user_id === uid)
      .map((n) => n.topic)
      .sort((a, b) => a.localeCompare(b));
  const codeOf = (uid: string, topic: string) =>
    d?.notes?.find((n) => n.user_id === uid && n.topic === topic)?.code;

  const [activeMember, setActiveMember] = useState<string>(me.id);
  const [topicName, setTopicName] = useState('');
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft !== null;
  const [manageTopics, setManageTopics] = useState(false);
  const [topicInput, setTopicInput] = useState('');
  const [confirmDeleteTopic, setConfirmDeleteTopic] = useState<{ name: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [selectedPrintMembers, setSelectedPrintMembers] = useState<string[]>([]);
  const [selectedMemberTopics, setSelectedMemberTopics] = useState<Record<string, string[]>>({});
  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);
  const topicInputRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const active = memberSlots.includes(activeMember) ? activeMember : me.id;
  const topicList = topicsOf(active);
  const tpl = topicList.includes(topicName) ? topicName : (topicList[0] ?? '');
  const own = active === me.id; // you change only your own topics
  const [renamingTopic, setRenamingTopic] = useState<string | null>(null);
  const [topicRenameInput, setTopicRenameInput] = useState('');
  const currentCode = tpl
    ? (codeOf(active, tpl) ?? '')
    : own
      ? `// Add your first topic with +. Club templates: ${templates.map((x) => x.name).join(', ')}.`
      : `// ${nameOf(active)} has no topics yet.`;
  const teamName = t?.name ?? '';

  // ── Team name rename state ──────────────────────────────────────────────
  const [renaming, setRenaming] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  // ── Leave team confirmation ─────────────────────────────────────────────
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaveTxt, setLeaveTxt] = useState('');
  // The notebook opens first; Strength (the team's numbers) is one click away.
  const [view, setView] = useTab('/train/icpc-teams', {
    notes: '',
    strength: 'strength',
    invites: 'invites',
  });

  function showToast(msg: string) {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(msg);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // ── Print notebook modal actions ─────────────────────────────────────────
  function openPrintModal() {
    const initialMap: Record<string, string[]> = {};
    for (const memId of memberSlots) {
      initialMap[memId] = topicsOf(memId);
    }
    setSelectedMemberTopics(initialMap);
    setSelectedPrintMembers([...memberSlots]);
    setShowPrintModal(true);
  }

  function toggleTopicForMember(memId: string, topicName: string) {
    setSelectedMemberTopics((prev) => {
      const currentList = prev[memId] || [];
      const isSelected = currentList.includes(topicName);
      const nextList = isSelected
        ? currentList.filter((t) => t !== topicName)
        : [...currentList, topicName];

      if (nextList.length > 0 && !selectedPrintMembers.includes(memId)) {
        setSelectedPrintMembers((mList) => [...mList, memId]);
      } else if (nextList.length === 0 && selectedPrintMembers.includes(memId)) {
        setSelectedPrintMembers((mList) => mList.filter((m) => m !== memId));
      }

      return {
        ...prev,
        [memId]: nextList,
      };
    });
  }

  function selectAllTopicsForMember(memId: string) {
    if (!selectedPrintMembers.includes(memId)) {
      setSelectedPrintMembers((prev) => [...prev, memId]);
    }
    setSelectedMemberTopics((prev) => ({
      ...prev,
      [memId]: topicsOf(memId),
    }));
  }

  function clearAllTopicsForMember(memId: string) {
    setSelectedPrintMembers((prev) => prev.filter((m) => m !== memId));
    setSelectedMemberTopics((prev) => ({
      ...prev,
      [memId]: [],
    }));
  }

  // Every topic of every member, straight to the browser's print dialog (choose "Save as PDF" there).
  function exportAll() {
    const all: Record<string, string[]> = {};
    for (const id of memberSlots) all[id] = topicsOf(id);
    handleExecutePrint(all);
  }

  function handleExecutePrint(picked: Record<string, string[]> = selectedMemberTopics) {
    const selectedMemberTopics = picked;
    const activeMembers = memberSlots.filter((id) => (selectedMemberTopics[id] || []).length > 0);
    if (activeMembers.length === 0) return;

    let sectionsHtml = '';
    for (const memId of activeMembers) {
      const sName = shortName(memId);
      const fullName = memId === me.id ? `${me.name} (YOU)` : `${nameOf(memId)} (${sName})`;
      const mTopics = topicsOf(memId).filter((x) =>
        (selectedMemberTopics[memId] || []).includes(x),
      );

      let topicsHtml = '';
      for (const tName of mTopics) {
        const code = codeOf(memId, tName) ?? '';
        topicsHtml += `
          <div class="topic-box">
            <div class="topic-title"><span>${escapeHtml(tName.toUpperCase())}</span><span>${escapeHtml(fullName.toUpperCase())}</span></div>
            <pre class="code-box">${escapeHtml(code || '// (No notes available for this topic)')}</pre>
          </div>
        `;
      }

      sectionsHtml += `
        <div class="member-group">
          <div class="member-banner">${escapeHtml(fullName.toUpperCase())} · ${mTopics.length} TOPIC${mTopics.length === 1 ? '' : 'S'}</div>
          ${topicsHtml}
        </div>
      `;
    }

    const printHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(teamName || me.name)} — Team Notebook</title>
  <style>
    @page { margin: 14mm 12mm; size: A4 portrait; }
    * { box-sizing: border-box; }
    body {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
      color: #111;
      background: #fff;
      margin: 0;
      padding: 10px;
      font-size: 10pt;
      line-height: 1.45;
    }
    .notebook-top {
      border-bottom: 2px solid #111;
      padding-bottom: 10px;
      margin-bottom: 22px;
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }
    .doc-title { font-size: 16pt; font-weight: 700; margin: 0; letter-spacing: -0.02em; }
    .doc-sub { font-size: 8.5pt; color: #555; }
    .member-group { margin-bottom: 26px; }
    .member-group + .member-group { break-before: page; page-break-before: always; }
    .member-banner {
      font-size: 11.5pt;
      font-weight: 700;
      background: #f0f0ea;
      border-left: 5px solid #111;
      padding: 7px 12px;
      margin: 0 0 14px 0;
      letter-spacing: 0.04em;
    }
    .topic-box {
      margin-bottom: 16px;
      border: 1px solid #d4d0c8;
      border-radius: 4px;
      overflow: hidden;
      page-break-inside: avoid;
    }
    .topic-title {
      background: #f9f9f6;
      border-bottom: 1px solid #e2ded6;
      padding: 6px 12px;
      font-weight: 700;
      font-size: 9.5pt;
      letter-spacing: 0.05em;
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }
    .code-box {
      margin: 0;
      padding: 12px;
      font-family: inherit;
      font-size: 8.5pt;
      line-height: 1.42;
      white-space: pre-wrap;
      word-break: break-all;
      background: #fff;
      color: #1a1a1a;
    }
  </style>
</head>
<body>
  <div class="notebook-top">
    <div>
      <h1 class="doc-title">${escapeHtml(teamName || me.name)} · Team Notebook</h1>
      <div class="doc-sub">ICPC reference · one section per member</div>
    </div>
    <div class="doc-sub">${new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}</div>
  </div>
  ${sectionsHtml}
</body>
</html>`;

    setShowPrintModal(false);

    let iframe = document.getElementById('notebook-print-frame') as HTMLIFrameElement | null;
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.id = 'notebook-print-frame';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = 'none';
      document.body.appendChild(iframe);
    }

    const doc = iframe.contentWindow?.document || iframe.contentDocument;
    if (!doc) return;

    doc.open();
    doc.write(printHtml);
    doc.close();

    setTimeout(() => {
      iframe?.contentWindow?.focus();
      iframe?.contentWindow?.print();
    }, 250);
  }

  // ── Notebook actions ────────────────────────────────────────────────────
  // On a team you may edit a teammate's page too; the server logs it on their page with your name.
  const [since, setSince] = useState('');
  function startEdit() {
    setSince(d?.notes?.find((n) => n.user_id === active && n.topic === tpl)?.updated_at ?? '');
    setDraft(codeOf(active, tpl) ?? '');
    setTimeout(() => textRef.current?.focus(), 0);
  }

  function cancelEdit() {
    setDraft(null);
  }

  async function saveEdit() {
    const owner = active === me.id ? {} : { owner: active };
    const ok = await run('teamNote', { topic: tpl, code: draft, since, ...owner });
    if (ok) setDraft(null);
    return ok;
  }

  function switchMember(id: string) {
    if (editing) cancelEdit();
    setActiveMember(id);
  }

  function switchTemplate(name: string) {
    if (editing) cancelEdit();
    setTopicName(name);
  }

  async function commitNewTopic() {
    const name = topicInput.trim();
    if (!name) return;
    const exists = topicList.some((x) => x.toLowerCase() === name.toLowerCase());
    if (exists) {
      showToast(`Topic "${name}" already exists`);
      topicInputRef.current?.focus();
      return;
    }
    if (await run('teamTopic', { topic: name })) {
      setTopicName(name); // switch to the new tab
      setTopicInput('');
    }
  }

  async function commitTopicRename(from: string) {
    const to = topicRenameInput.trim();
    setRenamingTopic(null);
    if (!to || to === from) return;
    if (topicList.some((x) => x !== from && x.toLowerCase() === to.toLowerCase()))
      return showToast(`You already have a topic named "${to}"`);
    if (await run('teamTopicRename', { topic: from, to })) setTopicName(to);
  }

  async function removeTopic(name: string) {
    if (editing) cancelEdit();
    await run('teamTopic', { topic: name, on: false });
  }

  // ── Rename ──────────────────────────────────────────────────────────────
  function startRename() {
    setNameInput(teamName);
    setRenaming(true);
    setTimeout(() => nameRef.current?.focus(), 0);
  }
  async function commitRename() {
    setRenaming(false);
    if (t && nameInput.trim() && nameInput.trim() !== teamName)
      await run('teamRename', { teamId: t.id, name: nameInput.trim() });
  }

  // ── Notebook extras: copy, history scope, page budget, the save diff ──
  const [histScope, setHistScope] = useState<'all' | 'page'>('all');
  const [copied, setCopied] = useState(false);
  const noteAt = d?.notes?.find((n) => n.user_id === active && n.topic === tpl)?.updated_at;
  const diffTxt = (() => {
    const before = (codeOf(active, tpl) ?? '').split('\n'),
      after = (draft ?? '').split('\n');
    const was = new Set(before),
      now = new Set(after);
    return `+${after.filter((l) => !was.has(l)).length} −${before.filter((l) => !now.has(l)).length}`;
  })();
  // About 60 printed lines a page; an ICPC notebook allows 25.
  const pages =
    (d?.notes ?? []).reduce((a, n) => a + (n.code ? n.code.split('\n').length : 0), 0) / 60;
  const firstOf = (id: string) => (id === me.id ? 'You' : nameOf(id).split(' ')[0]!);
  // History as a timeline: what, who, when, and the line diff when the log carries one.
  const timeline = [
    ...(editing
      ? [
          {
            what: `Editing ${tpl}`,
            who: firstOf(me.id),
            when: 'now',
            add: null,
            del: null,
            kind: 'edit',
          },
        ]
      : []),
    ...(d?.history ?? [])
      .filter((h) => histScope === 'all' || h.user_id === active || h.by === active)
      .map((h) => {
        const m = h.what.match(/\(\+(\d+) [-−](\d+) lines?\)/);
        const what = h.what.replace(/\s*\(\+\d+ [-−]\d+ lines?\)/, '');
        return {
          what: what.charAt(0).toUpperCase() + what.slice(1),
          who: firstOf(h.by ?? h.user_id),
          when: new Date(h.at).toLocaleString('en-GB', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          }),
          add: m ? Number(m[1]) : null,
          del: m ? Number(m[2]) : null,
          kind: /^added/i.test(h.what) ? 'add' : /^edited/i.test(h.what) ? 'edit' : 'other',
        };
      }),
  ];

  // ── Page header ─────────────────────────────────────────────────────────
  const rated = (d?.stats?.members ?? []).filter((m) => m.cf_rating);
  const avg = rated.length
    ? Math.round(rated.reduce((a, m) => a + m.cf_rating!, 0) / rated.length)
    : null;
  const title = onTeam ? (
    <>
      <span className="tm-who">
        <span className="shx-faces tm-faces">
          {members.map((m) => (
            <ProfileLink key={m.id} id={m.id} name={m.name}>
              <MemberFace id={m.id} name={m.name} size={30} />
            </ProfileLink>
          ))}
        </span>
        <span className="shx-mono">
          {avg !== null ? `avg ${avg} · ` : ''}
          {memberSlots.length}/{maxSlots} seats
        </span>
      </span>
      <span className="tm-title">
        {renaming ? (
          <>
            <input
              className="input tm-rename"
              ref={nameRef}
              aria-label="Team name"
              value={nameInput}
              maxLength={40}
              onChange={(e) => setNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void commitRename();
                if (e.key === 'Escape') setRenaming(false);
              }}
            />
            <button className="btn xs" onClick={() => void commitRename()}>
              Save
            </button>
            <button className="btn xs ghost" onClick={() => setRenaming(false)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            <span>
              {teamName}
              <span className="acc">.</span>
            </span>
            <button
              className="btn xs ghost tm-icon no-print"
              onClick={startRename}
              aria-label="Rename team"
              title="Rename"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden
              >
                <path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" />
              </svg>
            </button>
          </>
        )}
      </span>
    </>
  ) : (
    <>
      You are not on a team <span className="acc">yet.</span>
    </>
  );

  const invitesN = (d?.invites.length ?? 0) + (d?.sentRows?.length ?? 0);
  const views = [
    ['notes', 'Notebook'],
    ...(onTeam ? ([['strength', 'Strength']] as const) : []),
    ['invites', invitesN ? `Invites · ${invitesN}` : 'Invites'],
  ] as const;
  const vi = views.findIndex(([k]) => k === view);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent
          ? e.key === 'Escape'
          : !menuRef.current?.contains(e.target as Node)
      )
        setMenu(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [menu]);

  const aside = (
    <div className="tm-actions no-print">
      <div className="shx-seg" role="tablist" aria-label="Team sections">
        <span
          className="shx-seg-ind"
          style={{
            width: `calc((100% - 6px) / ${views.length})`,
            transform: `translateX(${vi * 100}%)`,
          }}
          aria-hidden
        />
        {views.map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={view === k}
            className={view === k ? 'on' : ''}
            onClick={() => setView(k)}
          >
            {label}
          </button>
        ))}
      </div>
      <button className="btn xs line tm-print" onClick={openPrintModal}>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden
        >
          <path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z" />
        </svg>
        Print notebook
      </button>
      {onTeam && (
        <div className="tm-more" ref={menuRef}>
          <button
            className="btn xs line tm-icon"
            aria-label="More team actions"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <circle cx="5" cy="12" r="2.3" />
              <circle cx="12" cy="12" r="2.3" />
              <circle cx="19" cy="12" r="2.3" />
            </svg>
          </button>
          {menu && (
            <div className="tm-menu" role="menu">
              <button
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  exportAll();
                }}
              >
                Export notebook as PDF
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  startRename();
                }}
              >
                Rename team
              </button>
              <i aria-hidden />
              <button
                role="menuitem"
                className="bad"
                onClick={() => {
                  setMenu(false);
                  setLeaveTxt('');
                  setConfirmLeave(true);
                }}
              >
                Leave team…
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (!d) return <Page title="ICPC teams">{null}</Page>;

  return (
    <Page title={title} aside={aside}>
      <div className="bento tm">
        {/* Someone is waiting on an answer: ask on every view but the invitations one. */}
        {view !== 'invites' && d.invites.length > 0 && (
          <InviteRequests invites={d.invites} run={run} onTeam={onTeam} />
        )}
        {view === 'invites' && <Invitations d={d} run={run} onTeam={onTeam} />}
        {/* ── Notebook: members and topics on top · the editor beside its history · page budget ── */}
        {(view === 'notes' || (!onTeam && view !== 'invites')) && (
          <div className="nb-wrap col-span-full">
            <section className="panel nb">
              <div className="nb-top">
                <p className="label m-0">{own ? 'Your topics' : `${nameOf(active)}'s topics`}</p>
                <div className="nb-members">
                  {memberSlots.map((id) => (
                    <button
                      key={id}
                      className={`shx-chip nb-chip${active === id ? ' on' : ''}`}
                      aria-pressed={active === id}
                      data-nav
                      onClick={() => switchMember(id)}
                    >
                      {shortName(id)}
                    </button>
                  ))}
                  {onTeam && memberSlots.length < maxSlots && (
                    <button
                      className="shx-chip nb-chip nb-sq"
                      title="Invite a teammate"
                      aria-label="Invite a teammate"
                      onClick={() => setView('invites')}
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        aria-hidden
                      >
                        <path d="M12 5v14M5 12h14" />
                      </svg>
                    </button>
                  )}
                  <span className="shx-mono">
                    {memberSlots.length}/{maxSlots}
                  </span>
                </div>
              </div>

              <div className="nb-topics">
                {topicList.map((x) =>
                  renamingTopic === x ? (
                    <input
                      key={x}
                      className="input nb-in"
                      autoFocus
                      aria-label={`Rename ${x}`}
                      value={topicRenameInput}
                      maxLength={40}
                      onChange={(e) => setTopicRenameInput(e.target.value)}
                      onBlur={() => commitTopicRename(x)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                        if (e.key === 'Escape') setRenamingTopic(null);
                      }}
                    />
                  ) : (
                    <span key={x} className={`nb-tchip${x === tpl ? ' on' : ''}`}>
                      <button
                        className="nb-tn"
                        data-nav
                        aria-pressed={x === tpl}
                        onClick={() => switchTemplate(x)}
                      >
                        {x}
                      </button>
                      {/* rename and delete live on the open topic only, as part of its chip */}
                      {own && x === tpl && (
                        <>
                          <button
                            type="button"
                            className="nb-mini"
                            onClick={() => {
                              setTopicRenameInput(x);
                              setRenamingTopic(x);
                            }}
                            title={`Rename ${x}`}
                            aria-label={`Rename ${x}`}
                          >
                            <svg
                              width="15"
                              height="15"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              aria-hidden
                            >
                              <path d="M4 20h4L19 9l-4-4L4 16z" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            className="nb-mini bad"
                            onClick={() => setConfirmDeleteTopic({ name: x })}
                            title={`Delete ${x}`}
                            aria-label={`Delete ${x}`}
                          >
                            <svg
                              width="15"
                              height="15"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              aria-hidden
                            >
                              <path d="M6 6l12 12M18 6L6 18" />
                            </svg>
                          </button>
                        </>
                      )}
                    </span>
                  ),
                )}
                {own &&
                  (manageTopics ? (
                    <span className="nb-add">
                      <input
                        className="input nb-in"
                        ref={topicInputRef}
                        autoFocus
                        aria-label="New topic name"
                        placeholder="topic name, Enter to add"
                        maxLength={40}
                        value={topicInput}
                        onChange={(e) => setTopicInput(e.target.value)}
                        onBlur={() => !topicInput.trim() && setManageTopics(false)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void commitNewTopic();
                          if (e.key === 'Escape') {
                            setManageTopics(false);
                            setTopicInput('');
                          }
                        }}
                      />
                    </span>
                  ) : (
                    <button
                      className="shx-chip nb-chip nb-new"
                      onClick={() => {
                        setManageTopics(true);
                        setTimeout(() => topicInputRef.current?.focus(), 0);
                      }}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        aria-hidden
                      >
                        <path d="M12 5v14M5 12h14" />
                      </svg>
                      New topic
                    </button>
                  ))}
              </div>

              <div className="nb-main">
                <div className="nb-ed">
                  <div className="nb-ed-head">
                    <span className="nb-file">
                      {active === me.id ? 'you' : nameOf(active).split(' ')[0]!.toLowerCase()} /{' '}
                      {tpl || 'untitled'}.cpp
                    </span>
                    <span className="td-tag">C++17</span>
                    <span className="shx-mono" aria-live="polite">
                      {editing
                        ? draft !== (codeOf(active, tpl) ?? '')
                          ? 'unsaved changes'
                          : 'editing'
                        : noteAt
                          ? `saved · ${ago(noteAt)}`
                          : ''}
                    </span>
                    <span className="grow" />
                    {!!tpl && (
                      <button
                        className="nb-mini big"
                        aria-label="Copy code"
                        title={copied ? 'Copied' : 'Copy'}
                        onClick={() => {
                          void navigator.clipboard?.writeText(
                            editing ? (draft ?? '') : currentCode,
                          );
                          setCopied(true);
                          setTimeout(() => setCopied(false), 1200);
                        }}
                      >
                        {copied ? (
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            aria-hidden
                          >
                            <path d="M4 12l5 5L20 6" />
                          </svg>
                        ) : (
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            aria-hidden
                          >
                            <rect x="8" y="8" width="12" height="12" />
                            <path d="M16 8V4H4v12h4" />
                          </svg>
                        )}
                      </button>
                    )}
                    {!own && !editing && (
                      <span className="shx-mono">{nameOf(active).split(' ')[0]}&apos;s page</span>
                    )}
                    {(own || onTeam) &&
                      !!tpl &&
                      (editing ? (
                        <>
                          <button className="btn xs ghost" data-close onClick={cancelEdit}>
                            Cancel
                          </button>
                          <button
                            className="btn xs"
                            type="submit"
                            form="nb-form"
                            disabled={draft === (codeOf(active, tpl) ?? '')}
                          >
                            Save · {diffTxt}
                          </button>
                        </>
                      ) : (
                        <button className="btn xs line no-print nb-edit" onClick={startEdit}>
                          <svg
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            aria-hidden
                          >
                            <path d="M4 20h4L19 9l-4-4L4 16z" />
                          </svg>
                          Edit
                        </button>
                      ))}
                  </div>
                  {editing ? (
                    <SaveForm
                      id="nb-form"
                      label={`Unsaved changes to ${tpl}`}
                      saveLabel="Save"
                      extraDirty={draft !== (codeOf(active, tpl) ?? '')}
                      onDiscard={cancelEdit}
                      onSubmit={saveEdit}
                    >
                      <div className="relative">
                        <span className="nb-caret" aria-hidden />
                        <textarea
                          className="nb-text"
                          ref={textRef}
                          aria-label={`Edit ${tpl}`}
                          spellCheck={false}
                          value={draft ?? ''}
                          maxLength={100000}
                          onChange={(e) => setDraft(e.target.value)}
                        />
                      </div>
                    </SaveForm>
                  ) : (
                    <div className="nb-code">
                      {currentCode.split('\n').map((l, i) => (
                        <span key={i} className="nb-ln">
                          {l}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="nb-budget">
                <span className="label">Notebook</span>
                <span
                  className="nb-bar"
                  role="img"
                  aria-label={`${pages.toFixed(1)} of 25 pages used`}
                >
                  <i style={{ width: `${Math.min(100, (pages / 25) * 100)}%` }} />
                </span>
                <span className="shx-mono">{pages.toFixed(1)} / 25 pages</span>
              </div>
            </section>
            <aside className="nb-hist">
              <div className="nb-hist-head">
                <span className="label">History</span>
                <div className="flex gap-0.5">
                  {(
                    [
                      ['all', 'All'],
                      ['page', own ? 'You' : nameOf(active).split(' ')[0]!],
                    ] as const
                  ).map(([k, l]) => (
                    <button
                      key={k}
                      className={`shx-chip nb-hchip${histScope === k ? ' on' : ''}`}
                      aria-pressed={histScope === k}
                      onClick={() => setHistScope(k)}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              <div className="nb-tl-list">
                {timeline.length === 0 && <p className="shx-mono">No changes yet.</p>}
                {timeline.map((h, i) => (
                  <div key={i} className="nb-tl" data-kind={h.kind}>
                    <span className="nb-tl-dot" aria-hidden />
                    <p className="nb-tl-w">{h.what}</p>
                    <p className="shx-mono">
                      {h.who} · {h.when}
                    </p>
                    {h.add !== null && (
                      <p className="shx-mono nb-tl-d">
                        <span className="td-good">+{h.add}</span>{' '}
                        <span className="td-bad">−{h.del}</span>
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </aside>
          </div>
        )}
        {onTeam && view === 'strength' && d.stats && (
          <TeamOverview stats={d.stats} names={nameOf} me={me.id} />
        )}
      </div>

      {/* ── Leave team: type the team name to confirm ───────────────────── */}
      {confirmLeave && (
        <div
          className="tm-scrim"
          onClick={(e) => e.target === e.currentTarget && setConfirmLeave(false)}
        >
          <div
            className="tm-modal tm-leave"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="lv-t"
          >
            <div className="tm-mbody">
              <h2 id="lv-t" className="tm-mtitle">
                Leave {teamName}?
              </h2>
              <p className="body">
                Your {topicsOf(me.id).length} notebook topic
                {topicsOf(me.id).length === 1 ? ' stays' : 's stay'} with you; you lose access to
                your teammates&apos; pages. You&apos;ll need a new invite to come back.
              </p>
              <label className="tm-l">
                <span className="label">Type the team name to confirm</span>
                <input
                  className="input"
                  autoFocus
                  value={leaveTxt}
                  placeholder={teamName}
                  onChange={(e) => setLeaveTxt(e.target.value)}
                />
              </label>
            </div>
            <div className="tm-mfoot">
              <span className="grow" />
              <button className="btn xs ghost" onClick={() => setConfirmLeave(false)}>
                Stay
              </button>
              <button
                className="btn xs tm-danger"
                disabled={leaveTxt.trim() !== teamName}
                onClick={() => {
                  setConfirmLeave(false);
                  void run('teamLeave');
                }}
              >
                Leave team
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Remove topic confirmation modal ───────────────────────────── */}
      {confirmDeleteTopic && (
        <div className={overlay}>
          <div className="bg-[var(--bg,#f5f5f0)] [border:1px_solid_var(--line)] rounded-[8px] p-7 max-w-[380px] w-[90%] [box-shadow:0_8px_30px_rgba(0,0,0,.15)]">
            <p className="h3 mt-0 mr-0 mb-2 ml-0">{`Remove "${confirmDeleteTopic.name}"?`}</p>
            <p className="body mt-0 mr-0 mb-5 ml-0">
              {`Your page on "${confirmDeleteTopic.name}" is deleted. Teammates' topics are not touched.`}
            </p>
            <div className="row gap-2.5 justify-end">
              <button className="btn sm line" onClick={() => setConfirmDeleteTopic(null)}>
                Cancel
              </button>
              {
                <button
                  className="btn sm bg-bad text-[#fff] [border:none]"

                  onClick={() => {
                    void removeTopic(confirmDeleteTopic.name);
                    setConfirmDeleteTopic(null);
                  }}
                >
                  Remove topic
                </button>
              }
            </div>
          </div>
        </div>
      )}

      {/* ── Print notebook: pick members and topics ─────────────────────── */}
      {showPrintModal &&
        (() => {
          const picked = memberSlots.flatMap((id) => selectedMemberTopics[id] ?? []).length;
          // About 60 printed lines a page, plus a header line per topic.
          const lines = memberSlots.reduce(
            (a, id) =>
              a +
              (selectedMemberTopics[id] ?? []).reduce(
                (n, tp) => n + 2 + (codeOf(id, tp) ?? '').split('\n').length,
                0,
              ),
            0,
          );
          return (
            <div
              className="tm-scrim"
              onClick={(e) => e.target === e.currentTarget && setShowPrintModal(false)}
            >
              <div className="tm-modal" role="dialog" aria-modal="true" aria-labelledby="pr-t">
                <div className="tm-mhead">
                  <div className="grow">
                    <h2 id="pr-t" className="tm-mtitle">
                      Print team notebook
                    </h2>
                    <p className="shx-mono">grouped by member, then topic</p>
                  </div>
                  <button
                    className="btn xs line tm-icon"
                    aria-label="Close"
                    onClick={() => setShowPrintModal(false)}
                  >
                    ✕
                  </button>
                </div>
                <div className="tm-mbody">
                  {memberSlots.map((id) => {
                    const all = topicsOf(id);
                    const sel = selectedMemberTopics[id] ?? [];
                    const full = all.length > 0 && sel.length === all.length;
                    return (
                      <div key={id} className="tm-pgroup">
                        <div className="flex items-center gap-2.5">
                          <button
                            className={`tm-cbx${full ? ' on' : sel.length ? ' part' : ''}`}
                            aria-label={`Include all of ${nameOf(id)}`}
                            aria-pressed={full}
                            disabled={!all.length}
                            onClick={() =>
                              full ? clearAllTopicsForMember(id) : selectAllTopicsForMember(id)
                            }
                          >
                            {full ? '✓' : sel.length ? '–' : ''}
                          </button>
                          <span className="grow font-semibold">
                            {id === me.id ? `${me.name} (you)` : nameOf(id)}
                          </span>
                          <span className="shx-mono">
                            {sel.length}/{all.length}
                          </span>
                        </div>
                        <div className="tm-ptopics">
                          {all.length === 0 && <span className="shx-mono">No topics yet.</span>}
                          {all.map((tp) => (
                            <button
                              key={tp}
                              className={`shx-chip${sel.includes(tp) ? ' on' : ''}`}
                              aria-pressed={sel.includes(tp)}
                              onClick={() => toggleTopicForMember(id, tp)}
                            >
                              {tp}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="tm-mfoot">
                  <span className="shx-mono grow">
                    {picked} topic{picked === 1 ? '' : 's'} · ~
                    {Math.max(picked ? 1 : 0, Math.ceil(lines / 60))} page
                    {Math.ceil(lines / 60) === 1 ? '' : 's'}
                  </span>
                  <button className="btn xs ghost" onClick={() => setShowPrintModal(false)}>
                    Cancel
                  </button>
                  <button
                    className="btn xs"
                    disabled={!picked}
                    onClick={() => handleExecutePrint()}
                  >
                    Print
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

      {/* ── Toast notification ────────────────────────────────────────── */}
      {toast && (
        <div className={toastStack}>
          <div className="toast flex items-center gap-2 [font-family:var(--mono,monospace)] font-semibold text-[0.85rem]">
            <span className="text-[1rem]">⚠</span>
            <span>{toast}</span>
          </div>
        </div>
      )}
    </Page>
  );
}

// One colour per member, readable on both the paper and the dark skin.
const MEMBER_COLORS = ['#1f3bff', '#ff5a1f', '#0fa968'];

/** The team's real numbers: synced Codeforces/VJudge stats, accepted problems by tag and difficulty, notebooks. */
function TeamOverview({
  stats,
  names,
  me,
}: {
  stats: TeamStats;
  names: (id: string) => string;
  me: string;
}) {
  const color = (id: string) =>
    MEMBER_COLORS[stats.members.findIndex((m) => m.id === id) % MEMBER_COLORS.length];
  const first = (id: string) => (id === me ? 'You' : names(id).split(' ')[0]);
  const rated = stats.members.filter((m) => m.cf_rating);
  const avg = rated.length
    ? Math.round(rated.reduce((a, m) => a + m.cf_rating!, 0) / rated.length)
    : null;
  const totalSolved = stats.members.reduce((a, m) => a + m.problems_solved, 0);
  const topTag = Math.max(1, ...stats.tags.map((x) => x.team));
  // Solves synced before tags were stored carry none; that member is "not synced", not weak everywhere.
  const tagged = new Set(stats.tags.flatMap((x) => Object.keys(x.per)));
  const unsynced = stats.members.filter((m) => m.problems_solved > 0 && !tagged.has(m.id));
  const topBand = Math.max(1, ...stats.spread.map((x) => x.n));
  const kpis: [string, string | number, string?][] = [
    ['avg rating', avg ?? '—', avg ? rankFor(avg).color : undefined],
    ['team solved', stats.distinctSolved],
    [`solved by all ${stats.members.length}`, stats.solvedByAll],
    ['notebook topics', stats.members.reduce((a, m) => a + m.topics, 0)],
  ];
  return (
    <>
      {/* Scoreboard: the four numbers, then who carries how much of the solving. */}
      <section className="[background:var(--ink)] text-bg p-[clamp(20px,2.6vw,32px)] flex flex-col gap-4.5 col-span-full">
        <div className="flex justify-between gap-3 flex-wrap [font:14px_var(--mono),monospace] tracking-[0.08em] uppercase opacity-[0.7]">
          <span>team overview</span>
        </div>
        <div className="[&>div]:flex [&>div]:flex-col [&>div]:gap-[4px] [&>div]:pl-3.5 [&>div]:[border-left:2px_solid_color-mix(in_srgb,var(--bg)_25%,transparent)] [&_b]:[font:600_clamp(34px,4.4vw,52px)_/_1_var(--mono),monospace] [&_b]:[letter-spacing:-0.03em] [&_span]:[font:14px_var(--mono),monospace] [&_span]:opacity-[0.7] [display:grid] grid-cols-[repeat(auto-fit,minmax(150px,1fr))] max-[640px]:grid-cols-2 gap-5">
          {kpis.map(([k, v, c]) => (
            <div key={k}>
              <b style={c ? { color: `color-mix(in srgb, ${c} 65%, white)` } : undefined}>{v}</b>
              <span>{k}</span>
            </div>
          ))}
        </div>
        {totalSolved > 0 && (
          <>
            <div
              className="[&_i]:min-w-[3px] flex h-[10px] gap-0.75"
              aria-label="Share of Codeforces solves per member"
            >
              {stats.members.map((m) => (
                <i
                  key={m.id}
                  title={`${names(m.id)}: ${m.problems_solved}`}
                  style={{ flexGrow: m.problems_solved, background: color(m.id) }}
                />
              ))}
            </div>
            <div className={chartLegend}>
              {stats.members.map((m) => (
                <span key={m.id}>
                  <i style={{ background: color(m.id) }} />
                  {first(m.id)} {Math.round((m.problems_solved / totalSolved) * 100)}%
                </span>
              ))}
            </div>
          </>
        )}
      </section>

      {/* One card per member, in their Codeforces rank colour. */}
      <div className="tm-cards col-span-full">
        {stats.members.map((m) => {
          const rank = rankFor(m.cf_rating);
          const next = Math.min(
            ...[1200, 1400, 1600, 1900, 2100, 2400, 3000].filter((x) => x > (m.cf_rating ?? 0)),
          );
          const prev = Math.max(
            0,
            ...[1200, 1400, 1600, 1900, 2100, 2400, 3000].filter((x) => x <= (m.cf_rating ?? 0)),
          );
          const toNext =
            Number.isFinite(next) && m.cf_rating ? ((m.cf_rating - prev) / (next - prev)) * 100 : 0;
          return (
            <section
              key={m.id}
              className="tm-mcard"
              style={{ '--rk': rank.color, '--mc': color(m.id) } as React.CSSProperties}
            >
              <div className="[&>span]:flex [&>span]:flex-col [&>span]:min-w-0 [&_strong]:text-[17px] flex items-center gap-3">
                <ProfileLink id={m.id} name={names(m.id)}>
                  <MemberFace id={m.id} name={names(m.id)} size={44} fg={color(m.id)} />
                </ProfileLink>
                <span>
                  <ProfileLink id={m.id} name={names(m.id)} className="plink-name">
                    <strong>{names(m.id)}</strong>
                  </ProfileLink>
                  <span className="label">
                    {m.cf_handle || 'no CF handle'}
                    {m.id === me && ' · you'}
                  </span>
                </span>
              </div>
              <div className="[&_b]:[font:600_56px_/_1_var(--mono),monospace] [&_b]:[color:var(--rk)] [&_b]:[letter-spacing:-0.04em] flex items-baseline gap-3 flex-wrap">
                <b>{m.cf_rating ?? '—'}</b>
                <span className="p-[3px_10px] [border:1px_solid_var(--rk)] [color:var(--rk)] [font:14px_var(--mono),monospace] uppercase tracking-[0.06em]">
                  {rank.title}
                </span>
              </div>
              <div className="[&>div]:h-[6px] [&>div]:[background:color-mix(in_srgb,var(--ink)_12%,transparent)] [&_i]:block [&_i]:h-full [&_i]:[background:var(--rk)] flex flex-col gap-1.5">
                <div>
                  <i style={{ width: `${toNext}%` }} />
                </div>
                <span className="label">
                  {m.cf_rating && Number.isFinite(next)
                    ? `${next - m.cf_rating} to ${next} · peak ${m.peak || m.cf_rating}`
                    : `peak ${m.peak || '—'}`}
                </span>
              </div>
              <dl className="[&>div]:p-[10px_0_0] [&_dt]:[font:14px_var(--mono),monospace] [&_dt]:[color:var(--mut)] [&_dd]:m-[2px_0_0] [&_dd]:[font:600_22px_var(--mono),monospace] [display:grid] grid-cols-[repeat(3,1fr)] m-0 [border-top:1px_solid_var(--line)]">
                {(
                  [
                    ['CF solved', m.problems_solved],
                    ['VJ solved', m.vj_solved],
                    ['contests', m.contests_participated],
                    ['streak', `${m.current_streak}d`],
                    ['topics', m.topics],
                    ['edits · 30d', m.edits_30d],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })}
      </div>

      {/* Solve map: bar length = distinct team solves; segments = each member's solves on that tag. */}
      <section className="panel c8">
        <div className="row between items-baseline">
          <p className="label">solve map · top tags</p>
          <div className={chartLegend}>
            {stats.members.map((m) => (
              <span key={m.id}>
                <i style={{ background: color(m.id) }} />
                {first(m.id)}
              </span>
            ))}
          </div>
        </div>
        {stats.tags.length === 0 ? (
          <p className="body">
            No tagged solves yet. Each member syncs Codeforces once to fill this in.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {unsynced.length > 0 && (
              <p className="label">
                {unsynced.map((m) => first(m.id)).join(', ')}: sync Codeforces once to add tags
              </p>
            )}
            {stats.tags.map((x) => {
              const sum = stats.members.reduce((a, m) => a + (x.per[m.id] ?? 0), 0) || 1;
              const gaps = stats.members
                .filter((m) => tagged.has(m.id) && !x.per[m.id])
                .map((m) => first(m.id));
              return (
                <div
                  key={x.tag}
                  className="[display:grid] grid-cols-[minmax(110px,180px)_1fr_48px] [grid-template-areas:'name_track_n'_'._gap_gap'] items-center gap-x-3.5 max-[561px]:grid-cols-[1fr_48px] max-[561px]:[grid-template-areas:'name_n'_'track_track'_'gap_gap'] max-[561px]:gap-y-1.5"
                >
                  <span className="[grid-area:name] text-[15px]">{x.tag}</span>
                  <div className="[&>div]:flex [&>div]:gap-0.5 [&>div]:h-full [&_i]:min-w-[3px] [grid-area:track] h-[18px] [background:color-mix(in_srgb,var(--ink)_7%,transparent)]">
                    <div style={{ width: `${(x.team / topTag) * 100}%` }}>
                      {stats.members.map((m) =>
                        x.per[m.id] ? (
                          <i
                            key={m.id}
                            title={`${names(m.id)}: ${x.per[m.id]}`}
                            style={{ flexGrow: x.per[m.id]! / sum, background: color(m.id) }}
                          />
                        ) : null,
                      )}
                    </div>
                  </div>
                  <b className="[grid-area:n] text-right [font:600_18px_var(--mono),monospace]">
                    {x.team}
                  </b>
                  <span className="[&:empty]:hidden [grid-area:gap] [font:14px_var(--mono),monospace] [color:var(--bad,#d1392b)]">
                    {gaps.length ? `gap: ${gaps.join(', ')}` : ''}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="c4 tm-side">
        {/* Difficulty histogram, each band in the Codeforces colour of that rating. */}
        <section className="panel">
          <p className="label">difficulty spread</p>
          {stats.spread.length === 0 ? (
            <p className="body">No rated problems yet. Sync Codeforces from your profile.</p>
          ) : (
            <div className="[&>div]:flex-1 [&>div]:h-full [&>div]:flex [&>div]:flex-col [&>div]:justify-end [&>div]:items-stretch [&>div]:gap-1.5 [&>div]:text-center [&_i]:block flex items-end gap-2 h-[220px] pt-2">
              {stats.spread.map((b) => (
                <div key={b.band} title={`${b.n} problems rated ${b.band}–${b.band + 399}`}>
                  <span className="[font:600_16px_var(--mono),monospace]">{b.n}</span>
                  <i
                    style={{
                      height: `${Math.max(4, (b.n / topBand) * 100)}%`,
                      background: rankFor(b.band).color,
                    }}
                  />
                  <span className="[font:14px_var(--mono),monospace] [color:var(--mut)]">
                    {b.band === 2800 ? '2800+' : b.band}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
        <WeakSpot stats={stats} />
      </div>
    </>
  );
}

// ICPC staples, each with where the club trains it: a Core sheet topic and the words a course would use.
const STAPLES: { tag: string; label: string; core?: string; words: RegExp }[] = [
  { tag: 'dp', label: 'Dynamic programming', core: 'DP', words: /\bdp\b|dynamic/i },
  { tag: 'graphs', label: 'Graphs', core: 'Graphs', words: /graph|tree|bfs|dfs/i },
  { tag: 'greedy', label: 'Greedy', core: 'Greedy', words: /greedy/i },
  { tag: 'math', label: 'Math', core: 'Math', words: /math|number theory|combinator/i },
  { tag: 'strings', label: 'Strings', core: 'Strings', words: /string/i },
  { tag: 'data structures', label: 'Data structures', words: /data structure|segment|fenwick/i },
  { tag: 'binary search', label: 'Binary search', words: /binary search/i },
  { tag: 'number theory', label: 'Number theory', core: 'Math', words: /number theory|prime/i },
];

/** The staple the team has solved least, and where to practise it: the Core sheet, a course, the roadmap. */
function WeakSpot({ stats }: { stats: TeamStats }) {
  const { courses } = useStore();
  const { isSolved } = useSolved();
  if (!stats.tags.length) return null;
  const listed = (tag: string) => stats.tags.some((x) => x.tag === tag);
  const n = (tag: string) => stats.tags.find((x) => x.tag === tag)?.team ?? -1;
  const weak = [...STAPLES].sort((a, b) => n(a.tag) - n(b.tag))[0]!;
  const core = weak.core ? coreSheet.filter((p) => p.topic === weak.core) : [];
  const left = core.filter((p) => !isSolved(p.id));
  const picks = courses.filter((c) => weak.words.test(`${c.title} ${c.description}`)).slice(0, 2);
  return (
    <section className="panel tm-weak">
      <p className="label">Weak spot</p>
      <p className="tm-weak-t">{weak.label}</p>
      {/* `stats.tags` holds the top tags only, so a staple missing from it is "fewer", not zero. */}
      <p className="body">
        {listed(weak.tag)
          ? `${n(weak.tag)} ${weak.tag} solve${n(weak.tag) === 1 ? '' : 's'} across the team, the fewest of the ICPC staples.`
          : `Not among the team’s most-solved tags yet, the weakest of the ICPC staples.`}
      </p>
      <p className="label tm-weak-l">Suggested for the team</p>
      <div className="flex flex-col gap-1.5">
        {core.length > 0 && (
          <Link className="tm-sug" href="/train/sheets">
            <span className="tm-sug-k core">Core</span>
            <span className="grow min-w-0">
              <span className="tm-sug-n">{weak.core!.toLowerCase()}/ on the core sheet</span>
              <span className="shx-mono block">
                {left.length} of {core.length} left
                {left[0] ? ` · from ${Math.min(...left.map((p) => p.rating))}` : ''}
              </span>
            </span>
            <span aria-hidden>→</span>
          </Link>
        )}
        {picks.map((c) => (
          <Link key={c.id} className="tm-sug" href="/train/learn/courses">
            <span className="tm-sug-k course">Course</span>
            <span className="grow min-w-0">
              <span className="tm-sug-n">{c.title}</span>
              <span className="shx-mono block">
                by {c.instructor} · {c.weeks} week{c.weeks === 1 ? '' : 's'}
              </span>
            </span>
            <span aria-hidden>→</span>
          </Link>
        ))}
        <Link className="tm-sug" href="/train/learn">
          <span className="tm-sug-k road">Roadmap</span>
          <span className="grow min-w-0">
            <span className="tm-sug-n">The club roadmap</span>
            <span className="shx-mono block">find {weak.label.toLowerCase()} on your path</span>
          </span>
          <span aria-hidden>→</span>
        </Link>
      </div>
    </section>
  );
}

const INVITE_STATUS: Record<InviteLog['status'], [string, string]> = {
  pending: ['Waiting', 'warn'],
  accepted: ['Accepted', 'ok'],
  declined: ['Declined', 'bad'],
  withdrawn: ['Withdrawn', ''],
  closed: ['Closed · joined another team', ''],
};
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Invitations waiting on this member, with the answer right there. */
function InviteRequests({
  invites,
  run,
  onTeam,
}: {
  invites: TeamData['invites'];
  run: (type: string, args?: Record<string, unknown>) => Promise<boolean>;
  onTeam: boolean;
}) {
  return (
    <section className="panel col-span-full [border-left:4px_solid_var(--acc)]">
      <p className="label mb-2">
        {invites.length} invitation{invites.length > 1 ? 's' : ''} waiting for you
      </p>
      <div className="list">
        {invites.map((x) => (
          <div key={x.from} className="flex-wrap">
            <span className="grow">
              <strong>{x.fromName}</strong> invited you to{' '}
              {x.name ? <strong>{x.name}</strong> : 'start a team together'}
            </span>
            <button
              className="btn xs"
              disabled={onTeam}
              title={onTeam ? 'Leave your team first' : undefined}
              onClick={() => run('teamJoin', { from: x.from })}
            >
              Join
            </button>
            <button className="btn xs line" onClick={() => run('teamDecline', { from: x.from })}>
              Decline
            </button>
          </div>
        ))}
      </div>
      {onTeam && <p className="label mt-2">You are on a team: leave it first to join another.</p>}
    </section>
  );
}

/** Open invitations both ways, then the history of answered ones. */
function Invitations({
  d,
  run,
  onTeam,
}: {
  d: TeamData;
  run: (type: string, args?: Record<string, unknown>) => Promise<boolean>;
  onTeam: boolean;
}) {
  const sent = d.sentRows ?? [];
  const past = (d.inviteLog ?? []).filter((x) => x.status !== 'pending');
  return (
    <div className="tm-inv col-span-full">
      <div className="tm-inv-main">
        {d.invites.length > 0 ? (
          <InviteRequests invites={d.invites} run={run} onTeam={onTeam} />
        ) : (
          <section className="panel col-span-full">
            <p className="label mb-1">Received</p>
            <p className="body">No invitations waiting for you.</p>
          </section>
        )}
        <section className="panel col-span-full">
          <p className="label mb-2">Sent · waiting for an answer</p>
          {sent.length === 0 ? (
            <p className="body">
              Nothing pending. Use + on the Notebook to invite someone who is not on a team.
            </p>
          ) : (
            <div className="list">
              {sent.map((x) => (
                <div key={x.id} className="flex-wrap">
                  <span className="grow">
                    <strong>{x.name}</strong>
                    <br />
                    <span className="label">sent {day(x.at)}</span>
                  </span>
                  <span className="pill warn">Waiting</span>
                  <button
                    className="btn xs line"
                    onClick={() => run('teamUninvite', { user: x.id })}
                  >
                    Withdraw
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="panel col-span-full">
          <p className="label mb-2">History</p>
          {past.length === 0 ? (
            <p className="body">Answered invitations show up here.</p>
          ) : (
            <div className="list">
              {past.map((x) => {
                const [label, tone] = INVITE_STATUS[x.status];
                return (
                  <div key={x.id} className="flex-wrap">
                    <span className="grow">
                      {x.outgoing ? (
                        <>
                          You invited <strong>{x.with}</strong>
                        </>
                      ) : (
                        <>
                          <strong>{x.with}</strong> invited you
                        </>
                      )}
                      <br />
                      <span className="label">
                        sent {day(x.at)}
                        {x.decidedAt ? ` · ${label.toLowerCase()} ${day(x.decidedAt)}` : ''}
                      </span>
                    </span>
                    <span className={`pill ${tone}`}>{label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
      <InviteSearch d={d} run={run} />
    </div>
  );
}

/** Find someone who is not on a team and invite them (the team's free seats permitting). */
function InviteSearch({
  d,
  run,
}: {
  d: TeamData;
  run: (type: string, args?: Record<string, unknown>) => Promise<boolean>;
}) {
  const [q, setQ] = useState('');
  const full = !!d.team && (d.members?.length ?? 0) >= d.team.size;
  const needle = q.trim().toLowerCase();
  const pool = d.free.filter(
    (m) => !needle || `${m.name} ${m.handle}`.toLowerCase().includes(needle),
  );
  return (
    <aside>
      <section className="panel tm-invite">
        <p className="label">Invite a member</p>
        <label className="shx-search">
          <span className="sr">Search members</span>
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
            placeholder="Name or handle"
            value={q}
            disabled={full}
            onChange={(e) => setQ(e.target.value)}
            data-save-ignore
          />
        </label>
        {full ? (
          <p className="shx-mono">
            Team is full ({d.members?.length}/{d.team!.size}). Someone has to leave before you can
            invite.
          </p>
        ) : pool.length === 0 ? (
          <p className="shx-mono">
            {needle ? `Nobody free matches “${q.trim()}”.` : 'Everyone is on a team.'}
          </p>
        ) : (
          <div className="tm-pool">
            {pool.slice(0, 8).map((m) => {
              const asked = d.sent.includes(m.id);
              return (
                <div key={m.id} className="tm-pool-r">
                  <ProfileLink id={m.id} name={m.name}>
                    <MemberFace id={m.id} name={m.name} size={26} />
                  </ProfileLink>
                  <span className="grow min-w-0">
                    <ProfileLink id={m.id} name={m.name} className="plink-name block">
                      <span className="font-semibold">{m.name}</span>
                    </ProfileLink>
                    {m.handle && <span className="shx-mono block">@{m.handle}</span>}
                  </span>
                  <button
                    className="btn xs line"
                    disabled={asked}
                    onClick={() => run('teamInvite', { user: m.id })}
                  >
                    {asked ? 'Asked' : 'Invite'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </aside>
  );
}
