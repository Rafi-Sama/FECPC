'use client';
// Home → Alumni desk: where an alumnus posts and manages jobs, writes for Blogs, edits what the alumni directory
// shows about them, and says whether they take questions. Each tab previews the real card members see.
import '@/components/app/ops.css';
import { useCallback, useEffect, useState } from 'react';
import type { AlumniJob, AlumniSummary, MemberProfile } from '@fecpc/contracts';
import { useTab } from '@/lib/useTab';
import { Page } from '@/components/app/Shell';
import { useStore } from '@/components/app/Store';
import { OpsTabs } from '@/components/app/admin/parts';
import { useConfirm } from '@/components/app/shared/PromptDialog';
import { MarkdownBody } from '@/components/app/shared/MarkdownEditor';
import { useUndo } from '@/components/app/finance/treasury';
import { JobCard } from './JobCard';
import { AlumniCard } from './AlumniCard';

const SLUGS = {
  'Post a job': '',
  'My listings': 'listings',
  'Write a post': 'write',
  Profile: 'profile',
  Availability: 'availability',
};
type Tab = keyof typeof SLUGS;
const TYPES = ['Full-time', 'Part-time', 'Contract', 'Internship'] as const;
const TOPICS = ['Career', 'Interviews', 'Engineering', 'Stories', 'Grad school', 'Life abroad'];
const ASK = [
  'CP',
  'DP',
  'Graphs',
  'Math',
  'Interviews',
  'Grad school',
  'Research SOPs',
  'System design',
];

async function call<T>(path: string, body: Record<string, unknown>): Promise<T | string> {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!r) return 'You seem to be offline.';
  const j = await r.json().catch(() => null);
  return r.ok ? (j as T) : ((j as { error?: string } | null)?.error ?? 'That did not work.');
}
const day = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
const lines = (t: string) =>
  t
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
const today = () => new Date().toISOString().slice(0, 10);

type Job = {
  company: string;
  role: string;
  type: (typeof TYPES)[number];
  vacancies: number;
  location: string;
  url: string;
  deadline: string;
  experience: string;
  salary: string;
  about: string;
  resp: string;
  req: string;
};
const BLANK: Job = {
  company: '',
  role: '',
  type: 'Full-time',
  vacancies: 1,
  location: '',
  url: '',
  deadline: '',
  experience: '',
  salary: '',
  about: '',
  resp: '',
  req: '',
};
const fromJob = (j: AlumniJob): Job => ({
  company: j.company,
  role: j.title || j.role,
  type: (TYPES as readonly string[]).includes(j.job_type ?? '')
    ? (j.job_type as Job['type'])
    : 'Full-time',
  vacancies: j.vacancies || 1,
  location: j.location ?? '',
  url: j.url,
  deadline: j.deadline ?? '',
  experience: j.experience ?? '',
  salary: j.salary ?? '',
  about: j.description ?? '',
  resp: (j.responsibilities ?? []).join('\n'),
  req: (j.requirements ?? []).join('\n'),
});

export function AlumniDesk() {
  const { me, act, toast } = useStore();
  const [asked, setTab] = useTab('/alumni-desk', SLUGS);
  const [p, setP] = useState<MemberProfile | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const r = await call<MemberProfile>('/api/members', {
      action: 'getMemberProfile',
      userId: me.id,
    });
    if (typeof r === 'string') setErr(r);
    else setP(r);
  }, [me.id]);
  useEffect(() => void load(), [load]);

  const [editing, setEditing] = useState<{ id: number; job: Job } | null>(null);
  const jobs = p?.jobs_posted ?? [];
  const tab = asked as Tab;
  const away = p?.away_until && p.away_until > today() ? p.away_until : '';
  const headline: Record<Tab, string> = {
    'Post a job': editing ? 'Edit your job' : 'Post a job',
    'My listings': 'My listings',
    'Write a post': 'Write',
    Profile: 'Your alumni profile',
    Availability: p?.available_for_questions ? 'Taking questions' : 'Not taking questions',
  };

  // What members see in the directory, rebuilt from the saved profile.
  const card = (over: Partial<AlumniSummary> = {}): AlumniSummary => ({
    id: me.id,
    no: p?.no ?? 0,
    name: p?.name ?? me.name,
    handle: p?.handle ?? '',
    cf_handle: p?.cf_handle ?? null,
    role: p?.role ?? null,
    title: p?.role ?? null,
    batch: p?.batch ?? 0,
    dept: p?.dept ?? '',
    rating: p?.rating ?? 0,
    cf_rating: p?.cf_rating ?? null,
    problems_solved: p?.problems_solved ?? 0,
    skills: p?.skills ?? [],
    avatar_url: p?.avatar_url ?? null,
    location: p?.location ?? null,
    available_for_questions: Boolean(p?.available_for_questions),
    ...over,
  });
  const save = async (fields: Record<string, unknown>, said: string) => {
    if (!(await act('saveAlumniProfile', fields))) return false;
    toast(said);
    await load();
    return true;
  };

  return (
    <Page
      title={
        <>
          {headline[tab]}
          <span className="acc">.</span>
        </>
      }
    >
      <div className="ws">
        <OpsTabs
          tabs={[
            ['Post a job', 0],
            ['My listings', jobs.length],
            ['Write a post', 0],
            ['Profile', 0],
            ['Availability', 0],
          ]}
          value={tab}
          onChange={(t) => setTab(t)}
          label="Alumni desk sections"
        />
        {!p ? (
          <p className="ws-help">{err || 'Loading…'}</p>
        ) : tab === 'Post a job' ? (
          <PostJob
            key={editing?.id ?? 'new'}
            editing={editing}
            onCancel={() => {
              setEditing(null);
              setTab('My listings');
            }}
            onDone={async () => {
              setEditing(null);
              await load();
              setTab('My listings');
            }}
          />
        ) : tab === 'My listings' ? (
          <Listings
            jobs={jobs}
            reload={load}
            onEdit={(j) => {
              setEditing({ id: j.id, job: fromJob(j) });
              setTab('Post a job');
            }}
            onPost={() => setTab('Post a job')}
          />
        ) : tab === 'Write a post' ? (
          <Write />
        ) : tab === 'Profile' ? (
          <Profile p={p} card={card} save={save} />
        ) : (
          <Availability p={p} away={away} card={card} save={save} />
        )}
      </div>
    </Page>
  );
}

function PostJob({
  editing,
  onCancel,
  onDone,
}: {
  editing: { id: number; job: Job } | null;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { act, toast } = useStore();
  const [j, setJ] = useState<Job>(editing?.job ?? BLANK);
  const set = (k: keyof Job) => (e: { target: { value: string } }) =>
    setJ((x) => ({ ...x, [k]: e.target.value }));
  const badUrl = !!j.url.trim() && !/^https?:\/\/\S+$/i.test(j.url.trim());
  const missing = (
    [
      ['company', j.company],
      ['role', j.role],
      ['apply link', j.url],
      ['closing date', j.deadline],
    ] as const
  )
    .filter(([, v]) => !v.trim())
    .map(([k]) => k);
  const bad = missing.length > 0 || badUrl;
  const post = async () => {
    const body = {
      ...(editing ? { jobId: editing.id } : {}),
      company: j.company.trim(),
      role: j.role.trim(),
      job_type: j.type,
      vacancies: j.vacancies,
      location: j.location.trim() || undefined,
      url: j.url.trim(),
      deadline: j.deadline,
      experience: j.experience.trim() || undefined,
      salary: j.salary.trim() || undefined,
      description: j.about.trim() || undefined,
      responsibilities: lines(j.resp),
      requirements: lines(j.req),
    };
    if (!(await act(editing ? 'updateAlumniJob' : 'createAlumniJob', body))) return;
    toast(editing ? 'Job updated' : 'Job posted · members see it in Jobs now');
    onDone();
  };
  const preview: AlumniJob = {
    id: 0,
    alumni_id: null,
    company: j.company.trim() || 'Company',
    role: j.role.trim() || 'Role title',
    title: j.role.trim() || 'Role title',
    vacancies: j.vacancies,
    location: j.location.trim() || null,
    job_type: j.type,
    experience: null,
    salary: null,
    description: null,
    responsibilities: [],
    requirements: [],
    deadline: j.deadline || null,
    company_logo_url: null,
    url: '',
    source: 'manual',
    fetched_at: null,
    created_at: '',
  };
  return (
    <div className="ad-split">
      <section className="ws-card-strong">
        <div className="ad-sec">
          <h3>The role</h3>
          <div className="ws-g2">
            <label className="ws-flabel">
              <span>
                Company <span className="ad-req">*</span>
              </span>
              <input
                className="ws-field"
                placeholder="e.g. Northwind Labs"
                maxLength={100}
                value={j.company}
                onChange={set('company')}
              />
            </label>
            <label className="ws-flabel">
              <span>
                Role <span className="ad-req">*</span>
              </span>
              <input
                className="ws-field"
                placeholder="e.g. Frontend Engineer"
                maxLength={120}
                value={j.role}
                onChange={set('role')}
              />
            </label>
          </div>
          <div className="ws-flabel">
            Type
            <div className="ws-chips" role="group" aria-label="Job type">
              {TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="ws-chip"
                  aria-pressed={j.type === t}
                  onClick={() => setJ((x) => ({ ...x, type: t }))}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div className="ws-g2">
            <div className="ws-flabel">
              Openings
              <div className="ad-stp">
                <button
                  type="button"
                  aria-label="Fewer"
                  disabled={j.vacancies <= 1}
                  onClick={() => setJ((x) => ({ ...x, vacancies: Math.max(1, x.vacancies - 1) }))}
                >
                  −
                </button>
                <span aria-live="polite">{j.vacancies}</span>
                <button
                  type="button"
                  aria-label="More"
                  disabled={j.vacancies >= 50}
                  onClick={() => setJ((x) => ({ ...x, vacancies: Math.min(50, x.vacancies + 1) }))}
                >
                  +
                </button>
              </div>
            </div>
            <label className="ws-flabel">
              Location
              <input
                className="ws-field"
                placeholder="Dhaka · Hybrid"
                maxLength={100}
                value={j.location}
                onChange={set('location')}
              />
            </label>
          </div>
        </div>
        <div className="ad-sec">
          <h3>How to apply</h3>
          <div className="ws-g2">
            <label className="ws-flabel">
              <span>
                Apply link <span className="ad-req">*</span>
              </span>
              <input
                className="ws-field"
                placeholder="https://…"
                maxLength={400}
                value={j.url}
                onChange={set('url')}
              />
              {badUrl && <span className="ad-err">Start with https://</span>}
            </label>
            <label className="ws-flabel">
              <span>
                Closes <span className="ad-req">*</span>
              </span>
              <input
                className="ws-field"
                type="date"
                min={editing ? undefined : today()}
                value={j.deadline}
                onChange={set('deadline')}
              />
            </label>
          </div>
          <div className="ws-g2">
            <label className="ws-flabel">
              Experience
              <input
                className="ws-field"
                placeholder="e.g. 2–4 years"
                maxLength={100}
                value={j.experience}
                onChange={set('experience')}
              />
            </label>
            <label className="ws-flabel">
              Pay
              <input
                className="ws-field"
                placeholder="e.g. ৳70k–110k"
                maxLength={100}
                value={j.salary}
                onChange={set('salary')}
              />
            </label>
          </div>
        </div>
        <div className="ad-sec">
          <h3>Details · optional</h3>
          <label className="ws-flabel">
            About the role
            <textarea
              className="ws-field ad-area"
              rows={3}
              maxLength={6000}
              placeholder="The team, the product, why it's a good first job"
              value={j.about}
              onChange={set('about')}
            />
          </label>
          {(
            [
              ['resp', 'Responsibilities'],
              ['req', 'Requirements'],
            ] as const
          ).map(([k, l]) => (
            <label key={k} className="ws-flabel">
              <span className="ad-row">
                {l}
                <span className="ws-help">{lines(j[k]).length} points · one per line</span>
              </span>
              <textarea className="ws-field ad-area" rows={3} value={j[k]} onChange={set(k)} />
            </label>
          ))}
        </div>
        <div className="ad-foot">
          <span className={bad ? 'ws-help' : 'ws-help ad-ok'}>
            {missing.length
              ? `Still needed: ${missing.join(', ')}`
              : badUrl
                ? 'Fix the apply link'
                : 'Ready to post'}
          </span>
          {editing && (
            <button type="button" className="btn sm ghost" onClick={onCancel}>
              Cancel edit
            </button>
          )}
          <button type="button" className="btn sm b" disabled={bad} onClick={() => void post()}>
            {editing ? 'Save changes' : 'Post job'}
          </button>
        </div>
      </section>
      <aside className="ad-side">
        <p className="ws-dlbl">How students see it</p>
        <div className="ad-preview" inert>
          <JobCard job={preview} onOpenDetail={() => {}} />
        </div>
        <p className="ws-help">Shared with all members and alumni · you can close it any time</p>
      </aside>
    </div>
  );
}

function Listings({
  jobs,
  reload,
  onEdit,
  onPost,
}: {
  jobs: AlumniJob[];
  reload: () => Promise<void>;
  onEdit: (j: AlumniJob) => void;
  onPost: () => void;
}) {
  const { act } = useStore();
  const sure = useConfirm();
  const [offer, undoBar] = useUndo();
  const [gone, setGone] = useState<number[]>([]);
  const shown = jobs.filter((j) => !gone.includes(j.id));
  const state = (j: AlumniJob) =>
    j.closed
      ? (['Closed', ''] as const)
      : j.deadline && j.deadline < today()
        ? (['Past deadline', 'action'] as const)
        : (['Open', 'good'] as const);
  const toggle = async (j: AlumniJob, open: boolean) => {
    if (!(await act('closeAlumniJob', { jobId: j.id, open }))) return;
    await reload();
    offer(open ? 'Reopened' : 'Closed · hidden from students', async () => {
      await act('closeAlumniJob', { jobId: j.id, open: !open });
      await reload();
    });
  };
  const remove = async (j: AlumniJob) => {
    if (
      !(await sure(
        `Delete ${j.title || j.role}?`,
        'It leaves the Jobs board and your listings for good.',
        'Delete',
        true,
      ))
    )
      return;
    setGone((g) => [...g, j.id]);
    if (!(await act('deleteAlumniJob', { jobId: j.id })))
      setGone((g) => g.filter((x) => x !== j.id));
    else await reload();
  };
  if (!shown.length)
    return (
      <div className="ws-panel ad-empty">
        <b>You haven&rsquo;t posted a job yet</b>
        <button type="button" className="btn sm" onClick={onPost}>
          Post one
        </button>
      </div>
    );
  return (
    <div className="ad-list">
      {shown.map((j) => {
        const [word, tone] = state(j);
        return (
          <section key={j.id} className="ws-panel ad-job">
            <div className="ad-job-main">
              <div className="ad-row">
                <b>{j.title || j.role}</b>
                <span className={`ws-tag ${tone}`}>{word}</span>
              </div>
              <span className="ws-help">
                {j.company}
                {j.deadline ? ` · closes ${day(j.deadline)}` : ''} · {j.vacancies} opening
                {j.vacancies === 1 ? '' : 's'}
              </span>
            </div>
            <div className="ws-acts">
              <button type="button" className="btn xs line" onClick={() => onEdit(j)}>
                Edit
              </button>
              <button
                type="button"
                className="btn xs ghost"
                onClick={() => void toggle(j, Boolean(j.closed))}
              >
                {j.closed ? 'Reopen' : 'Close early'}
              </button>
              <button
                type="button"
                className="btn xs line danger"
                aria-label={`Delete ${j.title || j.role}`}
                onClick={() => void remove(j)}
              >
                Delete
              </button>
            </div>
          </section>
        );
      })}
      {undoBar}
    </div>
  );
}

const TOOLS: [string, string, string, string, string][] = [
  ['B', 'Bold', '**', '**', 'bold'],
  ['I', 'Italic', '_', '_', 'italic'],
  ['H', 'Heading', '## ', '', 'Heading'],
  ['❝', 'Quote', '> ', '', 'quote'],
  ['</>', 'Code', '```\n', '\n```', 'code'],
  ['↗', 'Link', '[', '](https://)', 'link text'],
];
function Write() {
  const { toast } = useStore();
  const [t, setT] = useState('');
  const [sub, setSub] = useState('');
  const [body, setBody] = useState('');
  const [topic, setTopic] = useState('Career');
  const [tags, setTags] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState<0 | 1 | 2>(0);
  const [id, setId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  const addTag = () => {
    const x = draft.trim().replace(/,$/, '');
    if (x && tags.length < 3 && !tags.includes(x)) setTags([...tags, x]);
    setDraft('');
  };
  const send = async (published: boolean) => {
    setBusy(true);
    const r = await call<{ id?: number }>('/api/alumni', {
      action: id ? 'updateBlogPost' : 'createBlogPost',
      ...(id ? { id } : {}),
      title: t.trim(),
      subtitle: sub.trim() || undefined,
      body_md: body.trim(),
      tags: [topic, ...tags],
      published,
    });
    setBusy(false);
    if (typeof r === 'string') return setErr(r);
    setErr('');
    if (published) {
      setT('');
      setSub('');
      setBody('');
      setTags([]);
      setId(null);
      toast('Published · in Alumni › Blogs');
    } else {
      if (r.id) setId(r.id);
      toast('Draft saved · only you can see it');
    }
  };
  return (
    <section className="ws-card-strong ad-write">
      <input
        className="ad-title"
        placeholder="Title"
        aria-label="Title"
        maxLength={120}
        value={t}
        onChange={(e) => setT(e.target.value)}
      />
      <input
        className="ad-sub"
        placeholder="Subtitle · optional"
        aria-label="Subtitle"
        maxLength={200}
        value={sub}
        onChange={(e) => setSub(e.target.value)}
      />
      <div className="ad-row ad-wrap">
        <div className="ad-tb" role="toolbar" aria-label="Formatting">
          {TOOLS.map(([l, aria, pre, post, ph]) => (
            <button
              key={aria}
              type="button"
              aria-label={aria}
              title={aria}
              onClick={() =>
                setBody((b) => b + (b && !b.endsWith('\n') ? '\n' : '') + pre + ph + post)
              }
            >
              {l}
            </button>
          ))}
        </div>
        <div className="ws-seg" role="group" aria-label="View">
          {['Write', 'Side by side', 'Preview'].map((l, i) => (
            <button
              key={l}
              type="button"
              aria-pressed={mode === i}
              onClick={() => setMode(i as 0 | 1 | 2)}
            >
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className={mode === 1 ? 'ad-panes ad-two' : 'ad-panes'}>
        {mode !== 2 && (
          <textarea
            className="ws-field ad-body"
            placeholder="Tell your story in Markdown…"
            aria-label="Post body"
            maxLength={50000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        )}
        {mode !== 0 && (
          <div className="ad-pv">
            <h2>{t.trim() || 'Title'}</h2>
            {sub && <p className="ws-help">{sub}</p>}
            <MarkdownBody markdown={body} />
          </div>
        )}
      </div>
      <div className="ad-row ad-wrap ad-end">
        <label className="ws-flabel ad-topic">
          Topic
          <select className="ws-field" value={topic} onChange={(e) => setTopic(e.target.value)}>
            {TOPICS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <div className="ws-flabel ad-tags">
          Tags · up to 3
          <div className="ad-row ad-wrap">
            {tags.map((x) => (
              <span key={x} className="ws-tag ad-tag">
                {x}
                <button
                  type="button"
                  aria-label={`Remove tag ${x}`}
                  onClick={() => setTags(tags.filter((y) => y !== x))}
                >
                  ×
                </button>
              </span>
            ))}
            {tags.length < 3 && (
              <input
                className="ws-field ad-tagin"
                placeholder="Add a tag, Enter"
                aria-label="New tag"
                maxLength={30}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addTag();
                  }
                }}
              />
            )}
          </div>
        </div>
      </div>
      {err && (
        <p className="ad-err" role="alert">
          {err}
        </p>
      )}
      <div className="ad-foot ad-flat">
        <span className="ws-help">
          {words} words · {Math.max(1, Math.round(words / 220))} min read
        </span>
        <button
          type="button"
          className="btn sm line"
          disabled={busy || t.trim().length < 2 || !body.trim()}
          onClick={() => void send(false)}
        >
          Save draft
        </button>
        <button
          type="button"
          className="btn sm b"
          disabled={busy || t.trim().length < 2 || words < 20}
          onClick={() => void send(true)}
        >
          Publish
        </button>
      </div>
    </section>
  );
}

type Save = (fields: Record<string, unknown>, said: string) => Promise<boolean>;
type Exp = { role: string; period: string; summary: string };

function Profile({
  p,
  card,
  save,
}: {
  p: MemberProfile;
  card: (o?: Partial<AlumniSummary>) => AlumniSummary;
  save: Save;
}) {
  const [f, setF] = useState({
    title: p.role ?? '',
    location: p.location ?? '',
    bio: p.bio ?? '',
    github_url: p.github_url ?? '',
    linkedin_url: p.linkedin_url ?? '',
  });
  const [exp, setExp] = useState<Exp[]>(p.experience ?? []);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  const setRow = (i: number, k: keyof Exp, v: string) =>
    setExp((x) => x.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const badLink = (v: string) => !!v.trim() && !/^https:\/\/\S+$/i.test(v.trim());
  const bad = badLink(f.github_url) || badLink(f.linkedin_url) || exp.some((r) => !r.role.trim());
  const submit = async () => {
    setBusy(true);
    await save(
      {
        title: f.title.trim(),
        location: f.location.trim(),
        bio: f.bio.trim(),
        github_url: f.github_url.trim(),
        linkedin_url: f.linkedin_url.trim(),
        experience: exp.map((r) => ({
          role: r.role.trim(),
          period: r.period.trim(),
          summary: r.summary.trim(),
        })),
      },
      'Profile saved',
    );
    setBusy(false);
  };
  return (
    <div className="ad-split">
      <section className="ws-card-strong">
        <div className="ad-sec">
          <h3>On your card</h3>
          <div className="ws-g2">
            <label className="ws-flabel">
              Headline
              <input
                className="ws-field"
                placeholder="e.g. PhD researcher"
                maxLength={80}
                value={f.title}
                onChange={set('title')}
              />
            </label>
            <label className="ws-flabel">
              Location
              <input
                className="ws-field"
                placeholder="e.g. Toronto"
                maxLength={60}
                value={f.location}
                onChange={set('location')}
              />
            </label>
          </div>
          <label className="ws-flabel">
            About you
            <textarea
              className="ws-field ad-area"
              rows={4}
              maxLength={500}
              placeholder="What you work on, and what juniors can ask you"
              value={f.bio}
              onChange={set('bio')}
            />
          </label>
        </div>
        <div className="ad-sec">
          <h3>Career path</h3>
          {exp.map((r, i) => (
            <div key={i} className="ad-exp">
              <div className="ws-g2">
                <input
                  className="ws-field"
                  placeholder="Role · Company"
                  aria-label={`Role ${i + 1}`}
                  maxLength={120}
                  value={r.role}
                  onChange={(e) => setRow(i, 'role', e.target.value)}
                />
                <input
                  className="ws-field"
                  placeholder="2022 — now"
                  aria-label={`Period ${i + 1}`}
                  maxLength={60}
                  value={r.period}
                  onChange={(e) => setRow(i, 'period', e.target.value)}
                />
              </div>
              <div className="ad-row">
                <input
                  className="ws-field"
                  placeholder="One line on what you did · optional"
                  aria-label={`Summary ${i + 1}`}
                  maxLength={400}
                  value={r.summary}
                  onChange={(e) => setRow(i, 'summary', e.target.value)}
                />
                <button
                  type="button"
                  className="btn xs ghost"
                  aria-label={`Remove role ${i + 1}`}
                  onClick={() => setExp(exp.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
          {exp.length < 12 && (
            <button
              type="button"
              className="btn sm line ad-self"
              onClick={() => setExp([{ role: '', period: '', summary: '' }, ...exp])}
            >
              + Add a role
            </button>
          )}
        </div>
        <div className="ad-sec">
          <h3>Links</h3>
          <div className="ws-g2">
            {(
              [
                ['linkedin_url', 'LinkedIn'],
                ['github_url', 'GitHub'],
              ] as const
            ).map(([k, l]) => (
              <label key={k} className="ws-flabel">
                {l}
                <input
                  className="ws-field"
                  placeholder="https://…"
                  maxLength={200}
                  value={f[k]}
                  onChange={set(k)}
                />
                {badLink(f[k]) && <span className="ad-err">Start with https://</span>}
              </label>
            ))}
          </div>
          <span className="ws-help">
            Name, batch, photo and handles change through a request on your Profile page
          </span>
        </div>
        <div className="ad-foot">
          <span className="ws-help" />
          <button
            type="button"
            className="btn sm b"
            disabled={busy || bad}
            onClick={() => void submit()}
          >
            Save profile
          </button>
        </div>
      </section>
      <aside className="ad-side">
        <p className="ws-dlbl">Your card, as members see it</p>
        <div className="ad-preview" inert>
          <AlumniCard
            alumnus={card({
              role: f.title.trim() || null,
              title: f.title.trim() || null,
              location: f.location.trim() || null,
            })}
            onOpenProfile={() => {}}
          />
        </div>
      </aside>
    </div>
  );
}

function Availability({
  p,
  away,
  card,
  save,
}: {
  p: MemberProfile;
  away: string;
  card: (o?: Partial<AlumniSummary>) => AlumniSummary;
  save: Save;
}) {
  const open = Boolean(p.available_for_questions);
  const [topics, setTopics] = useState<string[]>(p.skills ?? []);
  const pick = (t: string) =>
    setTopics((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t].slice(0, 15)));
  const changed = topics.join('|') !== (p.skills ?? []).join('|');
  return (
    <div className="ad-split ad-narrow">
      <section className="ws-card-strong">
        <div className="ad-sec">
          <div className="ad-row ad-start">
            <button
              type="button"
              className="rp-switch ad-switch"
              aria-pressed={open}
              aria-label="Taking questions"
              onClick={() =>
                void save(
                  { available: !open, awayUntil: null },
                  open ? 'Questions turned off' : 'You’re taking questions',
                )
              }
            />
            <div>
              <b className="ad-big">{open ? 'Taking questions' : 'Not taking questions'}</b>
              <p className="ws-help">
                {away
                  ? `Away until ${day(away)}`
                  : open
                    ? 'Members see “open to questions” on your card'
                    : 'Members see “not taking questions right now”'}
              </p>
            </div>
          </div>
        </div>
        <div className="ad-sec">
          <h3>Ask me about</h3>
          <div className="ws-chips" role="group" aria-label="Topics">
            {[...new Set([...ASK, ...topics])].map((t) => (
              <button
                key={t}
                type="button"
                className="ws-chip"
                aria-pressed={topics.includes(t)}
                onClick={() => pick(t)}
              >
                {t}
              </button>
            ))}
          </div>
          {changed && (
            <button
              type="button"
              className="btn sm b ad-self"
              onClick={() => void save({ skills: topics }, 'Topics saved')}
            >
              Save topics
            </button>
          )}
        </div>
        <div className="ad-sec">
          <h3>Away</h3>
          <label className="ws-flabel">
            Back on · optional
            <input
              className="ws-field ad-date"
              type="date"
              min={today()}
              value={away}
              onChange={(e) =>
                void save(
                  e.target.value
                    ? { awayUntil: e.target.value }
                    : { available: true, awayUntil: null },
                  e.target.value ? `Away until ${day(e.target.value)}` : 'Back on',
                )
              }
            />
          </label>
          <span className="ws-help">
            Turns questions off until that day, then back on by itself
          </span>
        </div>
      </section>
      <aside className="ad-side">
        <p className="ws-dlbl">Your card, as members see it</p>
        <div className="ad-preview" inert>
          <AlumniCard alumnus={card({ skills: topics })} onOpenProfile={() => {}} />
        </div>
      </aside>
    </div>
  );
}
