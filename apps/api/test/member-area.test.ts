// Backend tests against a real PostgreSQL database (fecpc_test), rebuilt from the schema on every run.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
  XP,
  walletsOf,
  xpRates,
  earnCounts,
  earned,
  InviteAcceptSchema,
  PasswordChangeSchema,
  type ClubEvent,
  type EventDetail,
} from '@fecpc/contracts';
import {
  act,
  exportMembers,
  getFeedPostDetail,
  getIdeaDetail,
  avatar,
  getMemberProfile,
  listFeedPosts,
  listFeedReports,
  listAlumniJobs,
  listIdeas,
  listMembers,
  spreadAuthors,
} from '../src/modules/member-area/actions.ts';
import { xpHistory } from '../src/modules/member-area/state.ts';
import { members as membersQuery } from '../src/modules/member-area/queries.ts';
import type { AnnualReport } from '@fecpc/contracts';
import { getTeam, lineDiff } from '../src/modules/member-area/teams.ts';
import { auditQuery } from '../src/modules/member-area/actions.ts';
import { eventsQuery, verifyCertificate } from '../src/modules/member-area/events.ts';
import { apply, recruitPublic } from '../src/modules/member-area/recruit.ts';
import { drainMail, enqueue, mailAccounts, mailStatus } from '../src/modules/member-area/mail.ts';
import { HttpException } from '@nestjs/common';
import { AuthService } from '../src/modules/auth/auth.service.ts';
import { AuditService } from '../src/modules/audit/audit.service.ts';
import { ConfigService } from '../src/platform/config/config.service.ts';
import { DbService } from '../src/platform/database/db.service.ts';
import { LoginThrottlingService } from '../src/modules/auth/login-throttling.service.ts';
import { sha } from '../src/modules/member-area/tokens.ts';
import { pool, usePool } from '../src/modules/member-area/db.ts';
import {
  backfillMilestones,
  detectCrossovers,
  syncCodeforces,
  syncUserCodeforcesStats,
  countVjudgeSolved,
  listRecentMilestones,
} from '../src/modules/member-area/milestones.ts';
import { setup } from '../src/db/seed-data.ts';
import {
  applicants,
  duesMembers,
  loadRoster,
  loadState,
  today,
} from '../src/modules/member-area/state.ts';
import { CONTRIBUTION } from '@fecpc/content/member-area';

process.env.DATABASE_URL = (
  process.env.DATABASE_URL || 'postgres://fecpc:fecpc_dev@127.0.0.1:5433/fecpc'
).replace(/\/[^/]+$/, '/fecpc_test'); // never the development database
const PW = 'test-password-123';
const db = () => pool();
/** An action's answer, for actions that answer with data (the `queries` writes). */
const does = (who: string, input: Record<string, unknown>) => act(who, input) as Promise<any>;

// The API's real sign-in service, on the same pool as the member-area actions.
process.env.SMTP_URL = ''; // never send real mail from tests, even when .env.local configures it
process.env.GOOGLE_CLIENT_ID = 'test-client';
process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
process.env.GITHUB_CLIENT_ID = 'test-client';
process.env.GITHUB_CLIENT_SECRET = 'test-secret';
const cfg = new ConfigService();
const dbs = new DbService(cfg);
dbs.onModuleInit();
usePool(dbs.getPool());
const auth = new AuthService(dbs, cfg, new LoginThrottlingService(dbs), new AuditService(dbs));
const login = (email: string, pw: string, ip = '') => auth.login(email, pw, ip);
const acceptInvite = (token: string, pw: string) => auth.acceptInvite(token, pw, '');
/** Who a session token signs in as, or null: what AuthGuard checks. */
const sessionUser = async (token: string | undefined) =>
  token
    ? ((
        await db().query(
          `select user_id from sessions where token_hash = $1 and expires_at > now()`,
          [sha(token)],
        )
      ).rows[0]?.user_id ?? null)
    : null;
/** Google answers the token exchange with this profile. */
const googleSays = (profile: object) => {
  globalThis.fetch = (async (url: string) =>
    Response.json(
      String(url).includes('oauth2.googleapis.com/token') ? { access_token: 'at' } : profile,
    )) as typeof fetch;
};
/** The member-dues period every seeded account is in: they all joined this month. */
const TERM = 'TERM-' + today().slice(0, 7);
const st = async (id: string) => (await loadState(db(), id, { roster: true }))!;
/** The newest audit entries, as the President sees them. */
const logOf = async (id: string, b: Record<string, unknown> = {}) =>
  (await auditQuery(db(), id, b)).rows;
/** Asserts the action is refused with this HTTP status. */
const refused = (status: number, p: Promise<unknown>) =>
  assert.rejects(
    p,
    (e: unknown) => e instanceof HttpException && e.getStatus() === status,
    `expected a ${status} refusal`,
  );

before(async () => {
  assert.match(process.env.DATABASE_URL!, /fecpc_test$/);
  await db().query(`drop schema public cascade; create schema public`);
  assert.equal(await setup(db(), PW), true);
  assert.equal(await setup(db(), PW), false, 'setup is idempotent and never reseeds');
});
after(() => dbs.onModuleDestroy());

test('auth: password login, sessions, logout', async () => {
  const s = await login(' Tasnim@FECPC.example ', PW);
  assert.equal(await sessionUser(s.token), 'tasnim');
  assert.equal(await sessionUser(s.token + 'x'), null);
  assert.equal(await sessionUser(undefined), null);
  await refused(401, login('tasnim@fecpc.example', 'wrong-password'));
  await refused(401, login('nobody@fecpc.example', PW)); // same answer as a wrong password: no account enumeration
  await auth.logout(s.token);
  assert.equal(await sessionUser(s.token), null);
  const raw = (await db().query(`select token_hash from sessions limit 1`)).rows[0];
  assert.ok(!raw || raw.token_hash.length === 64, 'only a hash of the session token is stored');
});
test('auth: the operator account signs in with the seed password', async () => {
  const s = await login('admin@fecpc.example', PW);
  assert.equal(await sessionUser(s.token), 'admin');
});
test('auth: expired sessions stop working', async () => {
  const s = await login('zahid@fecpc.example', PW);
  await db().query(
    `update sessions set expires_at = now() - interval '1 second' where user_id = 'zahid'`,
  );
  assert.equal(await sessionUser(s.token), null);
});
test('auth: changing a password signs out every other device', async () => {
  const old = await login('mim@fecpc.example', PW);
  await refused(401, auth.changePassword('mim', 'not-my-password', 'another-password-1', ''));
  assert.equal(
    PasswordChangeSchema.safeParse({ currentPassword: PW, newPassword: 'short' }).success,
    false,
  );
  const fresh = await auth.changePassword('mim', PW, 'another-password-1', '');
  assert.equal(await sessionUser(old.token), null);
  assert.equal(await sessionUser(fresh), 'mim');
  await refused(401, login('mim@fecpc.example', PW));
  assert.ok(await login('mim@fecpc.example', 'another-password-1'));
});
test('auth: Google sign-in only for a verified address that is already a member', async () => {
  const realFetch = globalThis.fetch;
  try {
    googleSays({ sub: 'g1', email: 'stranger@gmail.com', email_verified: true });
    await refused(403, auth.loginWithGoogle('code'));
    googleSays({ sub: 'g1', email: 'priya@fecpc.example', email_verified: false });
    await refused(401, auth.loginWithGoogle('code'));
    googleSays({ sub: 'g1', email: 'priya@fecpc.example', email_verified: true });
    assert.equal(await sessionUser((await auth.loginWithGoogle('code')).token), 'priya');
    googleSays({ sub: 'someone-else', email: 'priya@fecpc.example', email_verified: true });
    await refused(403, auth.loginWithGoogle('code')); // the link cannot be taken over
    globalThis.fetch = (async () => Response.json({ error: 'invalid_grant' })) as typeof fetch;
    await refused(401, auth.loginWithGoogle('forged-code')); // no code, no identity
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('auth: GitHub sign-in links the first account whose verified email is a member', async () => {
  const realFetch = globalThis.fetch;
  const githubSays = (id: number, emails: object[]) => {
    globalThis.fetch = (async (url: string) =>
      Response.json(
        String(url).includes('access_token')
          ? { access_token: 'at' }
          : String(url).endsWith('/emails')
            ? emails
            : { id },
      )) as typeof fetch;
  };
  try {
    githubSays(7, [{ email: 'mim@fecpc.example', verified: false, primary: true }]);
    await refused(401, auth.loginWithGithub('code')); // unverified addresses never count
    githubSays(7, [{ email: 'stranger@gmail.com', verified: true, primary: true }]);
    await refused(403, auth.loginWithGithub('code'));
    githubSays(7, [
      { email: 'me@gmail.com', verified: true, primary: true },
      { email: 'Mim@FECPC.example', verified: true, primary: false },
    ]);
    assert.equal(await sessionUser((await auth.loginWithGithub('code')).token), 'mim');
    githubSays(8, [{ email: 'mim@fecpc.example', verified: true, primary: true }]);
    await refused(403, auth.loginWithGithub('code')); // the link cannot be taken over
    githubSays(7, [{ email: 'me@gmail.com', verified: true, primary: true }]);
    assert.equal(await sessionUser((await auth.loginWithGithub('code')).token), 'mim'); // linked id wins
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('visibility: each role receives only the datasets it has a capability for', async () => {
  const member = await st('tasnim'),
    treasurer = await st('anika'),
    secretary = await st('sadia'),
    president = await st('tanvir'),
    cpHead = await st('nadia');
  assert.deepEqual(Object.keys(member.office), []);
  assert.deepEqual([member.s.queue, member.s.exp, member.office.recruit], [{}, {}, undefined]);
  await refused(403, auditQuery(db(), 'tasnim', {}));
  assert.deepEqual(Object.keys(cpHead.office).sort(), ['ops']);
  assert.deepEqual(Object.keys(treasurer.office).sort(), [
    'dues',
    'expenses',
    'fund',
    'ops',
    'people',
    'queue',
    'suggestions',
  ]);
  assert.equal(treasurer.office.queue!.length, 4);
  assert.match(treasurer.office.queue![0]!.sender, /^\d{3}••••\d{4}$/, 'sender numbers are masked');
  assert.deepEqual(Object.keys(secretary.office).sort(), [
    'feedback',
    'mail',
    'ops',
    'people',
    'profileRequests',
    'recruit',
    'suggestions',
  ]);
  await refused(403, auditQuery(db(), 'sadia', {})); // the Secretary cannot read the audit log
  assert.ok(president.office.queue, 'the President sees the payment queue');
  assert.equal(
    (await logOf('tanvir')).some((l) => /PAY-897|EXP-069/.test(l.what)),
    false,
    'the audit log starts empty: nothing fabricated is seeded into it',
  );
  assert.equal(JSON.stringify(member).includes('pass_hash'), false);
  assert.equal(
    member.members.some((m) => 'email' in m),
    false,
    "no member's email is in the roster",
  );
  assert.equal(
    member.members.some((m) => 'roleKey' in m || 'suspended' in m || 'system' in m),
    false,
    'account-management fields stay with the officers who manage accounts',
  );
  assert.equal(
    member.members.some((m) => m.id === 'admin'),
    false,
    'the operator account is not a person and is not listed',
  );
  assert.equal(
    secretary.members.find((m) => m.id === 'tanvir')?.roleKey,
    'president',
    'officers who manage accounts see role keys',
  );
  assert.equal(
    president.members.some((m) => m.id === 'admin'),
    false,
    'only a Super Admin is shown the operator account',
  );
  assert.equal(member.me.email, 'tasnim@fecpc.example');
});

test('progress: only real items are accepted; XP follows', async () => {
  const x0 = earned((await st('shuvo')).s);
  await act('shuvo', { type: 'toggle', list: 'solved', id: '282A' });
  await refused(403, act('shuvo', { type: 'toggle', list: 'solved', id: '9999Z' }));
  await refused(400, act('shuvo', { type: 'toggle', list: 'spent', id: 'x' }));
  await refused(400, act('shuvo', { type: 'toggle', list: 'solved', id: '<script>' }));
  await act('shuvo', { type: 'checkin' });
  await act('shuvo', { type: 'toggle', list: 'done', id: 'wiki:icpc' });
  await refused(403, act('shuvo', { type: 'toggle', list: 'done', id: 'wiki:nope' }));
  // Reaching the end and pressing the button both send this; the second changes nothing, and unmarking is refused.
  await act('shuvo', { type: 'toggle', list: 'done', id: 'wiki:icpc', on: true });
  await refused(403, act('shuvo', { type: 'toggle', list: 'done', id: 'wiki:icpc' }));
  await refused(400, act('shuvo', { type: 'toggle', list: 'lessons', id: 'dp:0' }));
  const s = (await st('shuvo')).s;
  assert.ok(s.solved.includes('282A') && s.checkin);
  // A ticked solve earns nothing until Codeforces confirms it (cf_solves); the rest counts at once.
  assert.equal(earned(s) - x0, XP.checkin + XP.resource);
  await act('shuvo', { type: 'toggle', list: 'solved', id: '282A' });
  assert.equal((await st('shuvo')).s.solved.includes('282A'), false);
});
test('wiki: the Secretary or President edits pages and gives points for suggestions', async () => {
  const page = { title: 'Lab rules', cat: 'Club', body: 'Log out.\n\nClean up.' };
  await refused(403, act('shuvo', { type: 'wikiSave', ...page }));
  await act('sadia', { type: 'wikiSave', ...page }); // secretary
  await refused(409, act('tanvir', { type: 'wikiSave', ...page }));
  await act('tanvir', { type: 'wikiSave', ...page, id: 'lab-rules', body: 'Log out.' }); // president
  await act('tanvir', {
    type: 'wikiSave',
    ...page,
    id: 'lab-rules',
    body: 'Log out.',
    related: ['icpc', 'nope'],
  });
  const w = (await st('shuvo')).wiki.find((x) => x.id === 'lab-rules')!;
  assert.deepEqual([w.rev, w.body, w.related], [3, ['Log out.'], ['icpc']]);
  // A vote can change or be taken back; one per member.
  await act('shuvo', { type: 'wikiVote', page: 'lab-rules', value: 1 });
  await act('shuvo', { type: 'wikiVote', page: 'lab-rules', value: 1 });
  assert.equal((await st('shuvo')).wiki.find((x) => x.id === 'lab-rules')!.up, 1);
  await act('shuvo', { type: 'wikiVote', page: 'lab-rules', value: -1 });
  const v = await st('shuvo');
  assert.deepEqual(
    [v.wiki.find((x) => x.id === 'lab-rules')!.up, v.wikiVotes['lab-rules']],
    [0, -1],
  );

  const x0 = earned((await st('shuvo')).s);
  await refused(
    400,
    act('shuvo', { type: 'wikiSuggest', page: 'lab-rules', kind: 'Fix', body: 'x' }),
  );
  await act('shuvo', {
    type: 'wikiSuggest',
    page: 'lab-rules',
    kind: 'Add',
    body: 'Add: no food.',
  });
  await act('shuvo', { type: 'wikiSuggest', page: 'lab-rules', kind: 'Fix', body: 'Typo in 01.' });
  const [b, a] = (await st('sadia')).wikiSuggestions.filter((g) => g.page === 'lab-rules');
  await refused(403, act('shuvo', { type: 'wikiReview', id: a!.id, decision: 'merge' }));
  await act('sadia', { type: 'wikiSuggest', page: 'lab-rules', kind: 'Fix', body: 'My own fix.' });
  const own = (await st('sadia')).wikiSuggestions.find((g) => g.mine)!;
  await refused(404, act('sadia', { type: 'wikiReview', id: own.id, decision: 'merge' }));
  await act('sadia', { type: 'wikiReview', id: a!.id, decision: 'merge' });
  await refused(404, act('tanvir', { type: 'wikiReview', id: a!.id, decision: 'merge' })); // once only
  await act('tanvir', { type: 'wikiReview', id: b!.id, decision: 'decline' });
  assert.equal(earned((await st('shuvo')).s) - x0, XP.wikiMerge);
  await refused(403, act('shuvo', { type: 'wikiDelete', id: 'lab-rules' }));
  await act('sadia', { type: 'wikiDelete', id: 'lab-rules' });
  assert.equal(
    (await st('shuvo')).wiki.some((x) => x.id === 'lab-rules'),
    false,
  );
});
test('progress: simultaneous writes by one member never lose an update', async () => {
  const ids = ['282A', '118A', '266A', '160A', '1352C', '26A', '230B', '1512B'];
  await Promise.all(
    ids.map((id) => act('imran', { type: 'toggle', list: 'solved', id, on: true })),
  );
  const solved = (await st('imran')).s.solved;
  for (const id of ids) assert.ok(solved.includes(id), id);
});
test('courses: only learning curators add and delete them', async () => {
  const course = {
    title: 'Segment trees',
    instructor: 'Nadia',
    weeks: 3,
    url: 'https://cp-algorithms.com',
  };
  await refused(403, act('shuvo', { type: 'courseAdd', ...course }));
  await refused(403, act('admin', { type: 'courseAdd', ...course })); // operator account
  await refused(400, act('nadia', { type: 'courseAdd', ...course, url: 'javascript:alert(1)' }));
  await refused(400, act('nadia', { type: 'courseAdd', ...course, weeks: 0 }));
  await act('nadia', { type: 'courseAdd', ...course });
  const added = (await st('shuvo')).courses[0]!;
  assert.equal(added.title, 'Segment trees');
  await refused(403, act('shuvo', { type: 'courseDelete', id: added.id }));
  await refused(404, act('nadia', { type: 'courseDelete', id: 'not-a-uuid' }));
  await act('tanvir', { type: 'courseDelete', id: added.id });
  assert.ok(!(await st('shuvo')).courses.some((c) => c.id === added.id));
});
test('daily quiz: five fixed picks, answers hidden until picked, one answer each', async () => {
  const s = await st('shuvo');
  assert.equal(s.quizBank, null, 'members never get the bank');
  assert.equal(s.quiz.length, 5);
  assert.ok(s.quiz.every((q) => q.answer === null && q.picked === null));
  assert.deepEqual(
    (await st('imran')).quiz.map((q) => q.id),
    s.quiz.map((q) => q.id),
    'everyone gets the same five',
  );
  const q = s.quiz[0]!;
  await act('shuvo', { type: 'quizAnswer', id: q.id, pick: 1, isCorrect: true });
  const mine = await st('shuvo');
  const after = mine.quiz[0]!;
  assert.equal(after.picked, 1);
  assert.equal(typeof after.answer, 'number');
  assert.equal(
    after.clubRight,
    after.answer === 1 ? 100 : 0,
    'the club share counts today’s answers',
  );
  assert.equal(typeof after.why, 'string', 'the explanation comes with the answer');
  assert.equal(mine.quiz[1]!.why, null, 'and not before');
  assert.ok(mine.quizDays.length >= 1);
  assert.ok(mine.quizBoard.some((b) => b.id === 'shuvo'));
  await refused(409, act('shuvo', { type: 'quizAnswer', id: q.id, pick: 2 }));
  await refused(400, act('shuvo', { type: 'quizAnswer', id: q.id, pick: 4 }));
  const bank = (await st('nadia')).quizBank!;
  const other = bank.find((b) => !b.today)!;
  await refused(400, act('shuvo', { type: 'quizAnswer', id: other.id, pick: 0 }));
  assert.equal(
    (await st('imran')).quiz[0]!.answer,
    null,
    'one member answering reveals nothing to others',
  );
});
test('daily quiz: two first loads of the day agree on one set', async () => {
  await db().query(`delete from learning_quiz_daily_picks`);
  const [a, b] = await Promise.all([st('shuvo'), st('imran')]);
  assert.equal(a.quiz.length, 5);
  assert.deepEqual(
    a.quiz.map((q) => q.id),
    b.quiz.map((q) => q.id),
  );
});
test('quiz bank: curators add, import all or nothing, edit and delete', async () => {
  const q = { question: 'BFS uses a?', options: ['Stack', 'Queue', 'Heap', 'Set'], answer: 1 };
  await refused(403, act('shuvo', { type: 'quizAdd', ...q }));
  await refused(400, act('nadia', { type: 'quizAdd', ...q, options: ['a', 'b', 'c'] }));
  const n0 = (await st('nadia')).quizBank!.length;
  await act('nadia', { type: 'quizAdd', ...q });
  const good = {
    q: 'DSU find is about?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(α(n))'],
    answer: 3,
  };
  await refused(
    400,
    act('nadia', { type: 'quizImport', questions: [good, { ...good, answer: 9 }] }),
  );
  assert.equal((await st('nadia')).quizBank!.length, n0 + 1, 'a bad item imports nothing');
  await act('nadia', { type: 'quizImport', questions: [good, good] });
  const bank = (await st('tanvir')).quizBank!;
  assert.equal(bank.length, n0 + 3);
  const mine = bank.find((b) => b.question === 'BFS uses a?')!;
  await act('nadia', { type: 'quizEdit', id: mine.id, ...q, answer: 0 });
  assert.equal((await st('nadia')).quizBank!.find((b) => b.id === mine.id)!.answer, 0);
  await refused(403, act('shuvo', { type: 'quizDelete', id: mine.id }));
  await act('nadia', { type: 'quizDelete', id: mine.id });
  await refused(404, act('nadia', { type: 'quizDelete', id: mine.id }));
});

test('sync: registrations, kudos and poll votes are counted across members', async () => {
  await act('shuvo', { type: 'register', eventId: 'git-night', phone: '01700000000' });
  await act('priya', { type: 'register', eventId: 'git-night', phone: '01700000000' });
  await act('priya', { type: 'toggle', list: 'kudos', id: 'member:shuvo' });
  await refused(
    403,
    act('tasnim', {
      type: 'createPoll',
      question: 'Workshop day?',
      options: ['Sunday', 'Saturday'],
    }),
  );
  await refused(400, act('sadia', { type: 'createPoll', question: 'Day?', options: ['Sunday'] }));
  await act('sadia', {
    type: 'createPoll',
    question: 'Workshop day?',
    options: ['Sunday', 'Saturday'],
  });
  const p1 = (await st('tasnim')).polls[0]!.id;
  await act('shuvo', { type: 'vote', poll: p1, option: 'Sunday' });
  await act('priya', { type: 'vote', poll: p1, option: 'Sunday' });
  await act('priya', { type: 'vote', poll: p1, option: 'Saturday' }); // a poll vote can be changed
  await refused(403, act('priya', { type: 'vote', poll: p1, option: 'Never' }));
  await refused(403, act('priya', { type: 'vote', poll: 'poll:999999', option: 'Sunday' }));
  await refused(
    404,
    act('priya', { type: 'register', eventId: 'no-such-event', phone: '01700000000' }),
  );
  const seen = await st('tasnim');
  const list = (await eventsQuery(db(), 'tasnim', { action: 'list' })) as ClubEvent[];
  assert.equal(list.find((e) => e.id === 'git-night')!.taken, 2);
  assert.equal((await loadRoster(db(), 'tasnim'))!.find((m) => m.id === 'shuvo')!.kudos, 1);
  assert.deepEqual(seen.counts.votes[p1], { Sunday: 1, Saturday: 1 });
  await refused(403, act('priya', { type: 'deletePoll', id: p1 }));
  await act('sadia', { type: 'deletePoll', id: p1 });
  assert.equal((await st('tasnim')).polls.length, 0);
  assert.equal((await st('tasnim')).counts.votes[p1], undefined);
});
test('cheers, reads and seats cannot be invented: XP needs a real target', async () => {
  await refused(403, act('priya', { type: 'toggle', list: 'kudos', id: 'member:priya' }));
  await refused(403, act('priya', { type: 'toggle', list: 'kudos', id: 'made:up' }));
  await refused(403, act('priya', { type: 'toggle', list: 'read', id: 'n:not-in-my-inbox' }));
  await refused(403, act('priya', { type: 'toggle', list: 'kudos', id: 'post:4A' })); // editorials are gone
  await refused(403, act('priya', { type: 'markAnnouncementRead', id: 'an:999999' }));
  // the last seat goes to one of two simultaneous registrations
  await pool().query(`update club_events set seats = 1 where id = 'icpc-mock-3'`);
  const r = await Promise.allSettled(
    ['shuvo', 'priya'].map((u) =>
      act(u, { type: 'register', eventId: 'icpc-mock-3', phone: '01700000000' }),
    ),
  );
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  await refused(
    409,
    act('imran', { type: 'register', eventId: 'icpc-mock-3', phone: '01700000000' }),
  );
});
test('feed moderation and announcement removal are role-gated and audited', async () => {
  await act('priya', {
    type: 'createFeedPost',
    title: 'Spam spam spam',
    body_md: 'buy now',
    category: 'topic',
  });
  const post = (await listFeedPosts(db(), 'priya', { q: 'Spam spam' })).items[0]!;
  await act('shuvo', { type: 'reportFeedPost', postId: post.id, reason: 'spam' });
  await refused(403, listFeedReports(db(), 'shuvo'));
  await refused(
    403,
    act('shuvo', { type: 'moderateFeedPost', postId: post.id, decision: 'remove' }),
  );
  assert.equal((await listFeedReports(db(), 'sadia')).items[0]!.id, post.id); // secretary
  // Moderators get a to-review line in the inbox; members do not.
  assert.ok((await st('sadia')).inbox.some((n) => n.id.startsWith('n:reports:')));
  assert.ok(!(await st('shuvo')).inbox.some((n) => n.id.startsWith('n:reports:')));
  await act('sadia', { type: 'moderateFeedPost', postId: post.id, decision: 'dismiss' });
  assert.equal((await listFeedReports(db(), 'sadia')).items.length, 0);
  assert.ok(!(await st('sadia')).inbox.some((n) => n.id.startsWith('n:reports:')));
  await act('sadia', { type: 'moderateFeedPost', postId: post.id, decision: 'remove' });
  assert.equal((await listFeedPosts(db(), 'priya', { q: 'Spam spam' })).items.length, 0);

  await act('nadia', { type: 'announce', title: 'Delete me later' });
  const ann = (await st('nadia')).news.find((n) => n.title === 'Delete me later')!;
  await refused(403, act('priya', { type: 'deleteAnnouncement', id: ann.id }));
  await act('sadia', { type: 'deleteAnnouncement', id: ann.id }); // a full announce.post grant
  assert.equal(
    (await st('nadia')).news.some((n) => n.id === ann.id),
    false,
  );
});
test('contest day: the scoreboard list is chosen by contest.run holders and seen by everyone', async () => {
  const contests = [{ id: '612840', name: 'Live', type: 'running' }];
  await refused(403, act('priya', { type: 'contestDay', contests }));
  await refused(
    400,
    act('nadia', { type: 'contestDay', contests: [{ id: 'abc', name: 'x', type: 'running' }] }),
  );
  await act('nadia', { type: 'contestDay', contests });
  assert.equal(JSON.parse((await st('priya')).s.kv.contests!)[0].id, '612840');
});
test('ICPC teams: invite-only joining, own notebook pages, and only the team, or the CP Head see it', async () => {
  await refused(403, act('admin', { type: 'teamInvite', user: 'shuvo' }));
  await refused(403, act('shuvo', { type: 'teamJoin', from: 'priya' })); // no invitation
  await act('priya', { type: 'teamInvite', user: 'shuvo' });
  assert.equal((await getTeam(db(), 'priya', {})).team, null); // no team of one
  assert.ok(!(await getTeam(db(), 'priya', {})).free.some((m) => m.id === 'priya'));
  await act('priya', { type: 'teamInvite', user: 'zahid' });
  // Shuvo answers from the inbox: the notification carries the exact action.
  const [join] = (await st('shuvo')).inbox.find(
    (n) => n.actions?.[0]?.type === 'teamJoin',
  )!.actions!;
  await act('shuvo', { type: join!.type, ...join!.args });
  const id = (await getTeam(db(), 'priya', {})).team!.id as number;
  assert.equal((await getTeam(db(), 'shuvo', {})).team!.id, id);
  assert.equal((await getTeam(db(), 'zahid', {})).invites[0]!.name, `Team ${id}`); // still valid, now for the team
  await act('priya', { type: 'teamRename', name: 'Test Lambdas' });
  assert.ok(!(await getTeam(db(), 'imran', {})).free.some((m) => m.id === 'shuvo')); // on a team: not invitable
  await refused(403, act('shuvo', { type: 'teamInvite', user: 'priya' }));

  await act('priya', { type: 'teamTopic', topic: 'DSU' });
  await refused(403, act('shuvo', { type: 'teamNote', topic: 'DSU', code: 'x' })); // Priya's topic, not his
  await act('shuvo', { type: 'teamTopic', topic: 'DSU' }); // same name, another person: fine
  await refused(409, act('priya', { type: 'teamTopic', topic: 'dsu' })); // no duplicates, ignoring case
  await act('shuvo', { type: 'teamNote', topic: 'DSU', code: 'int p[N];' });
  // A teammate may edit Shuvo's page; it is logged on his page with her name, and stale saves are refused.
  const opened = (await getTeam(db(), 'priya', {})).notes!.find((n) => n.user_id === 'shuvo')!;
  await act('priya', {
    type: 'teamNote',
    owner: 'shuvo',
    topic: 'DSU',
    code: 'int p[N];\nint find(int x);',
    since: opened.updated_at,
  });
  await refused(
    409,
    act('priya', {
      type: 'teamNote',
      owner: 'shuvo',
      topic: 'DSU',
      code: 'x',
      since: opened.updated_at,
    }),
  );
  await refused(403, act('imran', { type: 'teamNote', owner: 'shuvo', topic: 'DSU', code: 'x' }));
  const byPriya = (await getTeam(db(), 'shuvo', {})).history!.find((h) => h.by === 'priya')!;
  assert.deepEqual([byPriya.user_id, byPriya.what], ['shuvo', 'edited DSU (+1 −0 lines)']);
  await act('shuvo', { type: 'teamNote', topic: 'DSU', code: 'int p[N];' });
  const t = await getTeam(db(), 'priya', {});
  assert.match(t.notes!.find((n) => n.user_id === 'priya')!.code, /struct DSU/); // starts from the club template
  assert.equal(t.notes!.find((n) => n.user_id === 'shuvo')!.code, 'int p[N];');
  assert.ok(
    t.history!.some((h) => h.user_id === 'shuvo' && /^edited DSU \(\+1 −\d+ lines\)$/.test(h.what)),
  );
  await act('priya', { type: 'teamTopic', topic: 'Graphs' });
  await refused(409, act('priya', { type: 'teamTopicRename', topic: 'Graphs', to: 'dsu' }));
  await act('priya', { type: 'teamTopicRename', topic: 'DSU', to: 'Union-Find' });
  await act('priya', { type: 'teamTopic', topic: 'Graphs', on: false });
  const mine = (await getTeam(db(), 'priya', {})).notes!;
  assert.deepEqual(
    mine.map((n) => `${n.user_id}:${n.topic}`).sort(),
    ['priya:Union-Find', 'shuvo:DSU'], // renaming and removing touch only the owner's topics
  );
  // Team overview: distinct problems across the team, per-tag counts per member, difficulty bands.
  await db().query(
    `insert into cf_solves (user_id, problem, rating, tags) values
       ('priya', '9001A', 1300, '{dp,math}'), ('shuvo', '9001A', 1300, '{dp,math}'), ('shuvo', '9001B', 1700, '{dp}')
     on conflict do nothing`,
  );
  const st8 = (await getTeam(db(), 'priya', {})).stats!;
  const dp = st8.tags.find((x) => x.tag === 'dp')!;
  assert.deepEqual([dp.team, dp.per.priya, dp.per.shuvo], [2, 1, 2]);
  assert.ok(st8.solvedByAll >= 1 && st8.distinctSolved >= 2);
  assert.ok(st8.spread.some((b) => b.band === 1200) && st8.spread.some((b) => b.band === 1600));
  assert.equal(st8.members.length, 2);
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nc\nd\ne'), [2, 1]);

  await refused(403, getTeam(db(), 'imran', { teamId: id })); // an outsider
  await refused(403, act('imran', { type: 'teamNote', topic: 'DSU', code: 'x' }));
  await refused(403, act('imran', { type: 'teamRename', teamId: id, name: 'Hijacked' }));
  assert.equal((await getTeam(db(), 'nadia', { teamId: id })).team!.mine, false); // the CP Head oversees
  await act('nadia', { type: 'teamRename', teamId: id, name: 'Test Lambdas 2' });
  await refused(403, act('nadia', { type: 'teamNote', topic: 'DSU', code: 'x' })); // and writes only her own pages
  await refused(403, getTeam(db(), 'mehedi', { teamId: id })); // no coaches: outsiders stay out

  await act('priya', { type: 'teamInvite', user: 'imran' });
  await act('priya', { type: 'teamInvite', user: 'mim' });
  assert.ok((await getTeam(db(), 'imran', {})).free.some((m) => m.id === 'priya')); // the inviter shows up
  await act('imran', { type: 'teamInvite', user: 'priya' }); // inviting back accepts
  assert.equal((await getTeam(db(), 'imran', {})).team!.id, id);
  await refused(409, act('mim', { type: 'teamJoin', from: 'priya' })); // three is a team
  await refused(409, act('priya', { type: 'teamInvite', user: 'sadia' }));

  await act('shuvo', { type: 'teamLeave' });
  const gone = await getTeam(db(), 'shuvo', {});
  assert.equal(gone.team, null);
  assert.deepEqual(
    gone.notes!.map((n) => n.topic),
    ['DSU'],
  ); // topics stay with the person
  assert.equal(
    (await getTeam(db(), 'priya', {})).notes!.some((n) => n.user_id === 'shuvo'),
    false,
  );
});

test('notebook: a member with no team keeps, edits and renames their own topics', async () => {
  await act('mim', { type: 'teamTopic', topic: 'Segment Tree' });
  await act('mim', { type: 'teamNote', topic: 'Segment Tree', code: 'int t[4 * N];' });
  await act('mim', { type: 'teamTopicRename', topic: 'Segment Tree', to: 'SegTree' });
  await refused(409, act('mim', { type: 'teamTopic', topic: 'segtree' }));
  const nb = await getTeam(db(), 'mim', {});
  assert.equal(nb.team, null);
  assert.deepEqual(
    nb.notes!.map((n) => [n.topic, n.code]),
    [['SegTree', 'int t[4 * N];']],
  );
  assert.deepEqual(nb.history!.map((h) => h.what).reverse(), [
    'added topic Segment Tree',
    'edited Segment Tree (+1 −1 lines)',
    'renamed topic Segment Tree to SegTree',
  ]);
});
test('election voting is removed', async () => {
  await refused(403, act('shuvo', { type: 'vote', poll: 'election', option: 'sadia' }));
  assert.equal((await st('shuvo')).s.votes.election, undefined);
});
test('volunteer shifts: a full shift refuses, and the last place goes to exactly one of two simultaneous sign-ups', async () => {
  await refused(409, act('shuvo', { type: 'toggle', list: 'present', id: 'vol:Print runner' })); // 4 of 4
  await refused(403, act('shuvo', { type: 'toggle', list: 'present', id: 'dp-bootcamp' })); // class attendance needs the code
  const r = await Promise.allSettled(
    ['shuvo', 'priya', 'imran'].map((u) =>
      act(u, { type: 'toggle', list: 'present', id: 'vol:Registration desk' }),
    ),
  ); // 3 of 4
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal((await st('tasnim')).counts.vol['vol:Registration desk'], 1);
});
test("attendance needs the event's room code and an approved registration", async () => {
  await db().query(`update club_events set checkin = 'K74QX2' where id = 'dp-bootcamp'`);
  await refused(403, act('tasnim', { type: 'attend', eventId: 'dp-bootcamp', code: 'K74QX2' })); // not registered
  await act('shuvo', { type: 'register', eventId: 'dp-bootcamp', phone: '01700000000' });
  await refused(400, act('shuvo', { type: 'attend', eventId: 'dp-bootcamp', code: 'WRONG1' }));
  await refused(400, act('shuvo', { type: 'attend', eventId: 'git-night', code: 'K74QX2' })); // another event's code
  await act('shuvo', { type: 'attend', eventId: 'dp-bootcamp', code: 'k7-4q-x2' });
  assert.ok((await st('shuvo')).s.present.includes('dp-bootcamp'));
});

test("payments: validated, one transaction ID pays once, and the Treasurer's decision reaches the member", async () => {
  const ok = {
    type: 'pay',
    invoice: TERM,
    wallet: 'bkash',
    trx: 'bk12345678',
    sender: '01712345678',
  };
  await refused(400, act('tasnim', { ...ok, trx: 'short' }));
  await refused(400, act('tasnim', { ...ok, trx: "BK1234'; DROP" }));
  await refused(400, act('tasnim', { ...ok, sender: '12345' }));
  await refused(400, act('tasnim', { ...ok, wallet: 'paypal' }));
  await refused(403, act('tasnim', { ...ok, invoice: 'INV-0000' }));
  await act('tasnim', ok);
  await refused(409, act('tasnim', { ...ok, trx: 'BK99999999' })); // one live payment per invoice
  await refused(409, act('priya', ok)); // someone else's transaction ID
  const race = await Promise.allSettled(
    ['shuvo', 'imran'].map((u) => act(u, { ...ok, trx: 'RACE000001' })),
  );
  assert.equal(
    race.filter((x) => x.status === 'fulfilled').length,
    1,
    'the same ID submitted twice at once is accepted once',
  );
  assert.equal((await st('tasnim')).s.pay[TERM]!.status, 'pending');
  assert.equal(earned((await st('tasnim')).s), 0, 'an unverified payment earns nothing');

  const row = (await st('anika')).office.queue!.find((q) => q.trx === 'BK12345678')!;
  await refused(
    403,
    act('tasnim', { type: 'decide', kind: 'payment', id: row.id, to: 'verified' }),
  );
  await refused(
    403,
    act('tanvir', { type: 'decide', kind: 'payment', id: row.id, to: 'verified' }),
  ); // the President sees, never verifies
  await refused(400, act('anika', { type: 'decide', kind: 'payment', id: row.id, to: 'paid' }));
  await act('anika', { type: 'decide', kind: 'payment', id: row.id, to: 'verified' });
  await refused(
    409,
    act('anika', {
      type: 'decide',
      kind: 'payment',
      id: row.id,
      to: 'rejected',
      reason: 'changed my mind',
    }),
  ); // decided once
  assert.equal((await st('tasnim')).s.pay[TERM]!.status, 'verified');
  assert.equal(earned((await st('tasnim')).s), XP.pay);
});
test('payments: a rejected payment can be resubmitted; nobody verifies their own', async () => {
  await refused(
    403,
    act('anika', {
      type: 'pay',
      invoice: 'EV-hack-night',
      wallet: 'nagad',
      trx: 'NGOWN00001',
      sender: '01812345678',
    }),
  ); // an event fee, and she has not registered
  await act('anika', { type: 'register', eventId: 'hack-night', phone: '01700000000' });
  await act('anika', {
    type: 'pay',
    invoice: 'EV-hack-night',
    wallet: 'nagad',
    trx: 'NGOWN00001',
    sender: '01812345678',
  });
  const mine = (await st('anika')).office.queue!.find((q) => q.trx === 'NGOWN00001')!;
  await refused(
    409,
    act('anika', { type: 'decide', kind: 'payment', id: mine.id, to: 'verified' }),
  );
  await refused(
    400,
    act('admin', { type: 'decide', kind: 'payment', id: mine.id, to: 'rejected' }),
  ); // a rejection needs a reason
  await act('admin', {
    type: 'decide',
    kind: 'payment',
    id: mine.id,
    to: 'rejected',
    reason: 'Amount in the SMS was 100, not 150',
  });
  const after = await st('anika');
  assert.equal(
    after.s.pay['EV-hack-night']!.status,
    'rejected',
    'the member is shown the rejection, not a silent reset',
  );
  assert.ok(
    after.inbox.some((n) => /was rejected: Amount in the SMS was 100, not 150/.test(n.text)),
    "with the Treasurer's reason",
  );
  await act('anika', {
    type: 'pay',
    invoice: 'EV-hack-night',
    wallet: 'nagad',
    trx: 'NGOWN00001',
    sender: '01812345678',
  }); // the same ID again: a wrong rejection is recoverable
  assert.equal((await st('anika')).s.pay['EV-hack-night']!.status, 'pending');
  await refused(
    409,
    act('priya', {
      type: 'pay',
      invoice: TERM,
      wallet: 'nagad',
      trx: 'NGOWN00001',
      sender: '01812345678',
    }),
  ); // but it is taken again while live
});
test('expenses: filed by the committee; the Treasurer decides small ones and passes large ones up; the President decides those', async () => {
  await refused(
    403,
    act('tasnim', { type: 'expense', what: 'Pizza for me', amount: 500, event: '' }),
  );
  await refused(
    400,
    act('nadia', { type: 'expense', what: 'Printed problem sets', amount: 0, event: '' }),
  );
  await refused(
    400,
    act('nadia', { type: 'expense', what: 'Printed problem sets', amount: 12.5, event: '' }),
  );
  await act('nadia', {
    type: 'expense',
    what: 'Weekly #43 prizes',
    amount: 1200,
    event: 'Weekly #43',
  });
  const mine = (await st('nadia')).myExpenses;
  assert.deepEqual(
    mine.map((e) => [e.what, e.status]),
    [
      ['Weekly #43 prizes', 'pending'],
      ['ICPC Mock #3 printed problem sets', 'pending'],
    ],
    'a requester sees her own requests and their status',
  );
  assert.equal((await st('nadia')).office.expenses, undefined, 'but not the approval queue');
  const list = (await st('anika')).office.expenses!,
    small = list.find((e) => e.amount === 900)!.id,
    big = list.find((e) => e.amount === 14400)!.id;
  await refused(403, act('tasnim', { type: 'decide', kind: 'expense', id: small, to: 'approved' }));
  await act('anika', { type: 'decide', kind: 'expense', id: small, to: 'approved' });
  await refused(409, act('tanvir', { type: 'decide', kind: 'expense', id: small, to: 'rejected' }));
  await refused(400, act('anika', { type: 'decide', kind: 'expense', id: big, to: 'approved' })); // above the threshold
  await refused(400, act('tanvir', { type: 'decide', kind: 'expense', id: big, to: 'approved' })); // not even the President skips the first signature
  await refused(400, act('admin', { type: 'decide', kind: 'expense', id: big, to: 'approved' }));
  await act('anika', { type: 'decide', kind: 'expense', id: big, to: 'sent to President' });
  await refused(
    409,
    act('anika', { type: 'decide', kind: 'expense', id: big, to: 'sent to President' }),
  );
  assert.ok(
    (await st('tanvir')).inbox.some((n) => /expense request/.test(n.text)),
    'the President is told something is waiting',
  );
  await act('tanvir', { type: 'decide', kind: 'expense', id: big, to: 'approved' });
  await refused(
    403,
    act('anika', { type: 'decide', kind: 'expense', id: 'EXP-99999', to: 'approved' }),
  );
  const two = await Promise.allSettled([
    act('anika', { type: 'decide', kind: 'expense', id: mine[0]!.id, to: 'approved' }),
    act('admin', { type: 'decide', kind: 'expense', id: mine[0]!.id, to: 'rejected' }),
  ]);
  assert.equal(
    two.filter((x) => x.status === 'fulfilled').length,
    1,
    'two simultaneous decisions: exactly one stands',
  );
  assert.deepEqual(
    [(await st('anika')).s.exp[small], (await st('anika')).s.exp[big]],
    ['approved', 'approved'],
  );
  assert.equal(
    (await st('nadia')).myExpenses.find((e) => e.amount === 900)!.status,
    'approved',
    'the requester sees the outcome',
  );
  assert.deepEqual((await st('sadia')).s.exp, {}, 'the Secretary has no view of expense decisions');
});
test('waivers: requests are gone; a waiver granted earlier still settles its invoice', async () => {
  await db().query(
    `insert into users (id, email, name, handle, batch, dept) values ('zz_w', 'zz_w@x.test', 'ZZ Waiver', 'zzw', 26, 'CSE')`,
  );
  await refused(
    400,
    act('zz_w', { type: 'requestWaiver', invoice: TERM, reason: 'Family emergency' }),
  );
  await refused(400, act('tanvir', { type: 'decide', kind: 'waiver', id: 'W-1', to: 'waived' }));
  await db().query(
    `insert into waiver_requests (user_id, invoice_id, what, amount, reason, status)
     select 'zz_w', $1, 'Dues', 300, 'Granted earlier', 'waived'`,
    [TERM],
  );
  assert.equal((await st('zz_w')).s.pay[TERM]!.status, 'waived');
  await refused(
    403,
    act('zz_w', {
      type: 'pay',
      invoice: TERM,
      wallet: 'bkash',
      trx: 'ZZWAIVE001',
      sender: '01700000001',
    }),
  );
});

const PHOTO = 'data:image/webp;base64,' + Buffer.from('RIFF\0\0\0\0WEBPVP8 ').toString('base64');
const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
/** Opens a recruitment link as the Secretary and returns its token. */
const openLink = async (batch: number, form: unknown = undefined) => {
  await act('sadia', {
    type: 'recruitCreate',
    title: `Batch ${batch} intake`,
    batch,
    closes: inDays(7),
    form,
  });
  return (await st('sadia')).office.recruit!.links.find((l) => l.batch === batch)!;
};

test('recruitment: links are officer-only; the form is validated; batch comes from the link; accepting creates an account', async () => {
  await refused(
    403,
    act('tasnim', {
      type: 'recruitCreate',
      title: 'Batch 26 intake',
      batch: 26,
      closes: inDays(7),
    }),
  );
  await refused(
    400,
    act('sadia', { type: 'recruitCreate', title: 'Batch 26', batch: 26, closes: inDays(120) }),
  );
  await refused(
    400,
    act('sadia', {
      type: 'recruitCreate',
      title: 'Batch 26',
      batch: 26,
      closes: '2026-01-01T00:00',
    }),
  );
  const link = await openLink(26, { cf: true, why: true, questions: [{ label: 'Own a laptop?' }] });
  const pub = (await recruitPublic(db(), link.token))!;
  assert.equal(pub.open, true);
  const qid = pub.form.questions[0]!.id;
  const form = {
    token: link.token,
    name: 'Rina Akter',
    sid: '2026-331-077',
    dept: 'CSE',
    batch: '99', // ignored: the link decides
    email: 'Rina@Example.com',
    phone: '01712-345678',
    photo: PHOTO,
    cf: 'rina_a',
    why: 'I want to learn graphs properly.',
    answers: { [qid]: 'yes', nope: 'dropped' },
  };
  await refused(404, apply(db(), { ...form, token: 'nope' }));
  await refused(400, apply(db(), { ...form, email: 'not-an-email' }));
  await refused(400, apply(db(), { ...form, photo: '' }));
  await refused(400, apply(db(), { ...form, phone: '12' }));
  await refused(400, apply(db(), { ...form, photo: 'data:text/html;base64,PGI+' }));
  await refused(409, apply(db(), { ...form, email: 'tasnim@fecpc.example' })); // already a member
  await apply(db(), form);
  await refused(409, apply(db(), form));
  const row = (await applicants(db(), 'sadia')).find((a) => a.name === 'Rina Akter')!;
  assert.deepEqual(
    [row.batch, row.phone, row.email, row.photo, row.answers],
    [26, '01712345678', 'rina@example.com', true, [{ q: 'Own a laptop?', a: 'yes' }]],
  );
  await refused(
    403,
    act('tasnim', { type: 'decide', kind: 'application', id: row.id, to: 'accepted' }),
  );
  await refused(
    403,
    act('anika', { type: 'decide', kind: 'application', id: row.id, to: 'accepted' }),
  );
  const note = (await act('sadia', {
    type: 'decide',
    kind: 'application',
    id: row.id,
    to: 'accepted',
  })) as string;
  await refused(
    409,
    act('sadia', { type: 'decide', kind: 'application', id: row.id, to: 'declined' }),
  );
  const token = /invite=([\w-]+)/.exec(note)![1]!;
  await refused(401, login('rina@example.com', PW)); // no password until the invite is used
  assert.equal(InviteAcceptSchema.safeParse({ token, password: 'short' }).success, false);
  assert.equal(
    await sessionUser((await acceptInvite(token, 'rina-password-1')).token),
    'rina_akter',
  );
  await refused(410, acceptInvite(token, 'rina-password-2')); // one time only
  const rina = await st('rina_akter');
  assert.deepEqual(
    [rina.s.role, rina.s.solved, earned(rina.s), Object.keys(rina.office)],
    ['member', [], 0, []],
  );
  assert.equal(
    (await db().query(`select avatar_url, batch from users where id = 'rina_akter'`)).rows[0].batch,
    26,
  );
  // the form's student ID and phone stay with the account, for the member's own eyes
  const own = await getMemberProfile(db(), 'rina_akter', { userId: 'rina_akter' });
  assert.deepEqual([own.student_id, own.phone], ['2026-331-077', '01712345678']);
  // the photo travels as a link to GET /v1/avatars/:id, which serves the uploaded bytes
  assert.match(own.avatar_url!, /^\/api\/avatars\/rina_akter\?v=[0-9a-f]{10}$/);
  const v = own.avatar_url!.split('v=')[1]!;
  assert.equal((await avatar(db(), 'rina_akter', v)).body.toString('base64'), PHOTO.split(',')[1]);
  await refused(404, avatar(db(), 'rina_akter', 'ffffffffff')); // only the current version is served
  const other = await getMemberProfile(db(), 'tasnim', { userId: 'rina_akter' });
  assert.deepEqual([other.student_id, other.phone, other.email], [undefined, undefined, undefined]);
  const log = (
    await db().query(`select what from audit where what like 'accepted applicant Rina%'`)
  ).rows[0].what;
  assert.match(
    log,
    /accepted applicant Rina Akter \(ID 2026-331-077, CSE batch 26, from "Batch 26 intake"\)/,
  );
  // The batch is locked once someone applied; closing stops the form.
  await refused(
    409,
    act('sadia', {
      type: 'recruitUpdate',
      id: link.id,
      title: 'x intake',
      batch: 27,
      closes: inDays(3),
    }),
  );
  await act('sadia', { type: 'recruitClose', id: link.id });
  await refused(410, apply(db(), { ...form, email: 'late@example.com' }));
  assert.equal((await recruitPublic(db(), link.token))!.open, false);
});

test('recruitment: CSV rows become pending applicants, deduplicated; a rejection reason is logged', async () => {
  const link = await openLink(25);
  const row = (n: number, email = `csv${n}@example.com`) => ({
    name: `Csv Person ${'abcdefghij'[n]}`,
    sid: `S-${1000 + n}`,
    dept: 'EEE',
    email,
    phone: '01811111111',
  });
  await refused(403, act('tasnim', { type: 'recruitImport', id: link.id, rows: [row(1)] }));
  await refused(
    400,
    act('sadia', { type: 'recruitImport', id: link.id, rows: [row(1), { ...row(2), phone: 'x' }] }),
  );
  await refused(400, act('sadia', { type: 'recruitImport', id: link.id, rows: [] }));
  const info = (await act('sadia', {
    type: 'recruitImport',
    id: link.id,
    rows: [row(1), row(2), row(3, 'CSV1@example.com'), row(4, 'tasnim@fecpc.example')],
  })) as string;
  assert.match(info, /^2 applicants added for review\. 2 skipped/);
  const mine = (await applicants(db(), 'sadia')).filter((a) => a.link === link.id);
  assert.deepEqual(
    mine.map((a) => [a.status, a.batch, a.src, a.photo]),
    [
      ['pending', 25, 'CSV import', false],
      ['pending', 25, 'CSV import', false],
    ],
  );
  await act('sadia', {
    type: 'decide',
    kind: 'application',
    id: mine[0]!.id,
    to: 'declined',
    reason: 'not enrolled',
  });
  const log = (await db().query(`select what from audit order by id desc limit 1`)).rows[0].what;
  assert.match(
    log,
    /^rejected applicant Csv Person .+ batch 25, from "Batch 25 intake"\)\. Reason: not enrolled$/,
  );
});

test("recruitment: bulk decisions skip decided applicants; deleting a link keeps accepted members' records", async () => {
  const link = await openLink(23);
  const row = (n: number) => ({
    name: `Bulk Person ${'abcdefgh'[n]}`,
    sid: `B-${2000 + n}`,
    dept: 'CSE',
    email: `bulk${n}@example.com`,
    phone: '01811111111',
  });
  await act('sadia', { type: 'recruitImport', id: link.id, rows: [1, 2, 3, 4].map(row) });
  const ids = (await applicants(db(), 'sadia')).filter((a) => a.link === link.id).map((a) => a.id);
  await refused(403, act('tasnim', { type: 'recruitDecide', ids, to: 'accepted' }));
  await refused(403, applicants(db(), 'tasnim'));
  const pending = (await st('sadia')).office.recruit!;
  assert.equal(
    pending.pending,
    (await applicants(db(), 'sadia')).filter((a) => a.status === 'pending').length,
  );
  assert.ok(pending.latest.length <= 3 && pending.latest.every((a) => a.status === 'pending'));
  await refused(400, act('sadia', { type: 'recruitDecide', ids: [], to: 'accepted' }));
  const note = (await act('sadia', {
    type: 'recruitDecide',
    ids: ids.slice(0, 2),
    to: 'accepted',
  })) as string;
  assert.equal(note.match(/invite=/g)?.length, 2, 'without email, every link is shown');
  const again = (await act('sadia', {
    type: 'recruitDecide',
    ids: ids.slice(1),
    to: 'declined',
    reason: 'class clash',
  })) as string;
  assert.match(again, /^Rejected 2 applicants\. 1 skipped/);
  await refused(409, act('sadia', { type: 'recruitDecide', ids: ids.slice(0, 1), to: 'declined' }));
  await refused(403, act('tasnim', { type: 'recruitDelete', id: link.id }));
  await act('sadia', { type: 'recruitDelete', id: link.id });
  const left = (await st('sadia')).office.recruit!;
  assert.equal(
    left.links.some((l) => l.id === link.id),
    false,
  );
  assert.deepEqual(
    (await applicants(db(), 'sadia'))
      .filter((a) => a.name.startsWith('Bulk'))
      .map((a) => [a.status, a.link]),
    [
      ['accepted', null],
      ['accepted', null],
    ],
  );
});

test('recruitment: bots fill the honeypot for nothing; one address is capped at 10 an hour', async () => {
  const link = await openLink(24);
  const form = (n: number) => ({
    token: link.token,
    name: `Bot ${'abcdefghijklm'[n]}`,
    sid: `2026-000-${n}`,
    dept: 'CSE',
    email: `bot${n}@example.com`,
    phone: '01700000000',
    photo: PHOTO,
  });
  await apply(db(), { ...form(0), website: 'spam.example' }, '203.0.113.9');
  const count = async () =>
    (await db().query(`select count(*)::int as n from applications where name like 'Bot %'`))
      .rows[0].n;
  assert.equal(await count(), 0);
  for (let n = 1; n <= 10; n++) await apply(db(), form(n), '203.0.113.9');
  await refused(429, apply(db(), form(11), '203.0.113.9'));
  await apply(db(), form(12), '198.51.100.4'); // another address is unaffected
  assert.equal(await count(), 11);
});

test('roles: only the Super Admin assigns roles; never to oneself; the operator is untouchable', async () => {
  await refused(
    403,
    act('tanvir', { type: 'role', user: 'zahid', role: 'secretary', reason: 'term roster' }),
  ); // the President assigns posts, not roles
  await refused(
    403,
    act('admin', { type: 'role', user: 'admin', role: 'member', reason: 'demote myself' }),
  );
  await refused(
    400,
    act('admin', { type: 'role', user: 'zahid', role: 'emperor', reason: 'term roster' }),
  );
  await refused(400, act('admin', { type: 'role', user: 'zahid', role: 'mentor', reason: 'x' })); // removed role
  await refused(400, act('admin', { type: 'role', user: 'zahid', role: 'secretary', reason: '' }));
  await act('admin', { type: 'role', user: 'zahid', role: 'secretary', reason: 'term roster' });
  const z = await st('zahid');
  assert.equal(z.s.role, 'secretary');
  assert.ok(
    z.office.recruit,
    'new capabilities apply on the next request, without signing in again',
  );
  assert.match(
    (await logOf('tanvir'))[0]!.what,
    /assigned role Secretary to Zahid Hasan \(reason: term roster\)/,
  );
  assert.equal(z.me.role, 'Secretary', 'the public title follows the role');
  await act('admin', { type: 'role', user: 'zahid', role: 'member', reason: 'term ended' });
  await act('admin', { type: 'role', user: 'nusrat', role: 'member', reason: 'term ended' });
  assert.equal((await st('nusrat')).me.role, null, 'a demoted officer does not keep the title');
});

test('posts: the President assigns them, the Super Admin decides which roles each grants', async () => {
  await refused(403, act('sadia', { type: 'post', user: 'zahid', post: 'treasurer' }));
  await refused(403, act('tanvir', { type: 'post', user: 'tanvir', post: 'treasurer' }));
  await refused(400, act('tanvir', { type: 'post', user: 'zahid', post: 'emperor' }));
  await refused(404, act('tanvir', { type: 'post', user: 'admin', post: 'treasurer' }));
  await act('tanvir', { type: 'post', user: 'zahid', post: 'joint_treasurer' });
  let z = await st('zahid');
  assert.equal(z.me.role, 'Joint Treasurer', 'the public title follows the post');
  assert.ok(z.s.roles.includes('member') && z.s.roles.includes('treasurer'));
  assert.ok(z.office.queue, 'the post grants what its roles can do');

  await refused(
    403,
    act('tanvir', { type: 'postRole', post: 'joint_treasurer', role: 'treasurer', on: false }),
  );
  await refused(
    400,
    act('admin', { type: 'postRole', post: 'joint_treasurer', role: 'president', on: true }),
  ); // a post never grants rank
  await act('admin', { type: 'postRole', post: 'joint_treasurer', role: 'treasurer', on: false });
  z = await st('zahid');
  assert.deepEqual(z.s.roles, ['member']);
  assert.equal(z.office.queue, undefined);
  assert.deepEqual(z.postRoles.joint_treasurer, []);
  await act('admin', { type: 'postRole', post: 'joint_treasurer', role: 'treasurer', on: true });
  await act('admin', { type: 'postRole', post: 'joint_treasurer', role: 'treasurer', on: true });
  assert.deepEqual((await st('zahid')).postRoles.joint_treasurer, ['treasurer'], 'no duplicates');
  await act('tanvir', { type: 'post', user: 'zahid', post: null });
  assert.deepEqual((await st('zahid')).s.roles, ['member']);
});
test('suspension signs the member out everywhere and blocks every door', async () => {
  const s = await login('sabbir@fecpc.example', PW);
  await refused(403, act('anika', { type: 'suspend', user: 'sabbir', on: true }));
  await refused(403, act('tanvir', { type: 'suspend', user: 'tanvir', on: true }));
  await act('tanvir', { type: 'suspend', user: 'sabbir', on: true });
  assert.equal(await sessionUser(s.token), null);
  assert.equal(await loadState(db(), 'sabbir'), null);
  await refused(403, login('sabbir@fecpc.example', PW));
  await refused(401, act('sabbir', { type: 'checkin' }));
  assert.equal(
    (await st('tasnim')).members.some((m) => m.id === 'sabbir'),
    false,
    'members do not see suspended accounts',
  );
  assert.equal((await st('tanvir')).members.find((m) => m.id === 'sabbir')!.suspended, true);
  await act('tanvir', { type: 'suspend', user: 'sabbir', on: false });
  assert.ok(await loadState(db(), 'sabbir'));
});

test('shared switches: members cannot flip them and do not see committee state', async () => {
  for (const dead of ['mod:Finance', 'rule:Dues overdue over 30 days', 'remind', 'riskzahid'])
    await refused(403, act('tanvir', { type: 'flag', key: dead, on: true })); // switches that did nothing are gone, for everyone
  await refused(403, act('tasnim', { type: 'flag', key: 'unfrozen', on: true }));
  await refused(403, act('tasnim', { type: 'flag', key: 'susp:zahid', on: true }));
  await refused(403, act('tasnim', { type: 'kv', key: 'task:t1', value: 'Done' }));
  await refused(403, act('tasnim', { type: 'kv', key: 'role:tasnim', value: 'President' }));
  await act('sadia', { type: 'flag', key: 'unfrozen', on: true });
  await act('tasnim', { type: 'flag', key: 'dark', on: true });
  const [member, officer] = [await st('tasnim'), await st('anika')];
  assert.deepEqual(
    [member.s.flags.unfrozen, member.s.flags.dark, officer.s.flags.dark],
    [true, true, undefined],
  );
});
test('preferences are validated', async () => {
  await refused(400, act('tasnim', { type: 'kv', key: 'conf:4A', value: 'certain' }));
  const { week, next } = (await st('tasnim')).fantasy;
  const team = `fantasy:${next}`;
  await refused(403, act('tasnim', { type: 'kv', key: `fantasy:${week}`, value: 'nadia' })); // this week is locked
  await refused(403, act('tasnim', { type: 'kv', key: 'fantasy', value: 'nadia' }));
  await refused(403, act('tasnim', { type: 'kv', key: team, value: 'nadia,tanvir,sadia,rahim' }));
  await refused(403, act('tasnim', { type: 'kv', key: team, value: 'nadia,ghost' }));
  await act('tasnim', { type: 'kv', key: team, value: 'nadia,tanvir,nadia' });
  assert.equal((await st('tasnim')).s.kv[team], 'nadia,tanvir');
  assert.ok(
    (await st('nadia')).fantasy.teams.some((t) => t.by === 'tasnim' && t.week === next),
    'every member sees the league',
  );
  await refused(400, act('tasnim', { type: 'kv', key: 'note', value: 'x'.repeat(201) }));
  await refused(400, act('tasnim', { type: 'handle', value: 'a b' }));
  await refused(409, act('tasnim', { type: 'handle', value: 'tourist' })); // linked: changes go through a request
  await db().query(`update users set cf_handle = null, handle = '' where id = 'tasnim'`);
  await refused(400, act('tasnim', { type: 'handle', value: '' })); // nothing to unlink to
  await act('tasnim', { type: 'handle', value: 'tourist' }); // the first link is direct
  assert.equal((await st('tasnim')).s.handle, 'tourist');
});
test('announcements: posted by officers, seen by everyone, stored as plain text', async () => {
  await refused(403, act('tasnim', { type: 'announce', title: 'Free pizza' }));
  await refused(400, act('sadia', { type: 'announce', title: 'x' }));
  await act('sadia', { type: 'announce', title: '  Lab 3 is closed\u0000 on <b>Friday</b>  ' });
  const news = (await st('tasnim')).news[0]!;
  assert.deepEqual([news.title, news.by], ['Lab 3 is closed  on <b>Friday</b>', 'Sadia Islam']); // kept as text; the page escapes it
  await act('tasnim', { type: 'toggle', list: 'read', id: news.id });
  assert.ok((await st('tasnim')).s.read.includes(news.id));
});
test('export: capability-gated, audited, and safe to open in a spreadsheet', async () => {
  await refused(403, exportMembers('tasnim'));
  await db().query(`update users set name = '=HYPERLINK("http://x","click")' where id = 'jannat'`);
  const csv = await exportMembers('anika');
  assert.match(csv, /^name,handle,batch,dept,rating,solved,status\n/);
  assert.equal(csv.includes('Site Admin'), false, 'the operator account is not a member');
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"",""click"")"`), 'formula cells are neutralised');
  assert.match((await logOf('tanvir'))[0]!.what, /exported member data/);
  // Only the picked members, and the log says how many.
  const some = await exportMembers('anika', ['jannat', 'tasnim']);
  assert.equal(some.trim().split('\n').length, 3);
  assert.match((await logOf('tanvir'))[0]!.what, /exported 2 members/);
  await refused(400, exportMembers('anika', []));
  await refused(400, exportMembers('anika', ['bad id;']));
});
test('the action endpoint refuses anything it does not know', async () => {
  for (const bad of [
    null,
    'x',
    {},
    { type: 'constructor' },
    { type: '__proto__' },
    { type: 'toString' },
    { type: 'dropTables' },
  ])
    await refused(400, act('tasnim', bad));
  await refused(401, act('ghost', { type: 'checkin' }));
  await refused(400, act('tanvir', { type: 'rollover' })); // removed: it only ever wrote a log line
  await refused(403, act('tasnim', { type: 'invite', user: 'zahid' }));
  await refused(400, act('tasnim', { type: 'ping', kind: 'duel', to: 'zahid' })); // removed
  await refused(400, act('tasnim', { type: 'assignMentor', user: 'zahid', mentor: null })); // removed
});

test('messages are delivered: suggestions anonymously to officers, feedback to organisers', async () => {
  await refused(
    400,
    act('jannat', { type: 'send', kind: 'checkin', body: 'Mentor check-ins are gone.' }),
  );
  await act('priya', { type: 'send', kind: 'suggest', body: 'Please open the lab on Fridays.' });
  assert.equal(
    (await db().query(`select user_id from messages where kind = 'suggest'`)).rows[0]!.user_id,
    null,
    'the sender of a suggestion is not stored',
  );
  assert.equal((await st('sadia')).office.suggestions![0]!.body, 'Please open the lab on Fridays.');
  assert.equal((await st('priya')).office.suggestions, undefined);
  await act('priya', { type: 'send', kind: 'feedback', body: 'More time for problem E.' });
  assert.equal((await st('sadia')).office.feedback![0]!.body, 'More time for problem E.');
  assert.equal(
    (await st('anika')).office.feedback,
    undefined,
    'feedback goes to those who run events',
  );
});
test('inbox is built from real records and can be cleared', async () => {
  const z = await st('rahim');
  assert.deepEqual(
    z.inbox.filter((n) => n.cat === 'Finance').map((n) => n.id),
    [`n:due:${TERM}`],
    'term dues only: no fee for an event he never registered for',
  );
  await act('rahim', { type: 'register', eventId: 'hack-night', phone: '01700000000' });
  assert.ok((await st('rahim')).inbox.some((n) => n.id === 'n:due:EV-hack-night'));
  await act('rahim', { type: 'readAll' });
  const after = await st('rahim');
  assert.ok(after.inbox.every((n) => after.s.read.includes(n.id)));
  await refused(403, act('rahim', { type: 'toggle', list: 'read', id: 'x'.repeat(79) }));
});
test('profile: only the Secretary or President edits member details, audited, within limits', async () => {
  await refused(
    403,
    act('imran', { type: 'profile', user: 'imran', name: 'Imran C', dept: 'CE', batch: 23 }),
  );
  await refused(
    403,
    act('sadia', { type: 'profile', user: 'sadia', name: 'Sadia I', dept: 'CE', batch: 23 }),
  );
  await refused(
    403,
    act('sadia', { type: 'profile', user: 'tanvir', name: 'T A', dept: 'CE', batch: 20 }),
  );
  await refused(
    400,
    act('sadia', { type: 'profile', user: 'imran', name: '', dept: 'CE', batch: 23 }),
  );
  await refused(
    400,
    act('sadia', {
      type: 'profile',
      user: 'imran',
      name: 'Imran Chowdhury',
      dept: 'CE',
      batch: 123,
    }),
  );
  await act('sadia', {
    type: 'profile',
    user: 'imran',
    name: 'Imran  Chowdhury\u0007',
    dept: 'CSE',
    batch: 24,
    role: 'president',
    xp: 99999,
  });
  const me = (await st('imran')).me;
  assert.deepEqual(
    [me.name, me.dept, me.batch, me.roleKey],
    ['Imran  Chowdhury', 'CSE', 24, 'member'],
    'only name, department and batch change',
  );
  const log = (await db().query(`select what from audit order by id desc limit 1`)).rows[0].what;
  assert.match(log, /edited .*'s details: name .* → Imran {2}Chowdhury/);
});
test('reset links: issued only by someone who outranks the account, single-use, expiring, and they sign the old sessions out', async () => {
  const old = await login('priya@fecpc.example', PW);
  await refused(403, act('priya', { type: 'invite', user: 'priya' })); // own password is changed from the profile
  await refused(403, act('sadia', { type: 'invite', user: 'anika' })); // a Secretary cannot take over an officer's account
  await refused(403, act('sadia', { type: 'invite', user: 'admin' }));
  await refused(403, act('tanvir', { type: 'invite', user: 'admin' })); // nor the President a Super Admin's
  const note = (await act('sadia', { type: 'invite', user: 'priya' })) as string;
  assert.match(note, /^Password reset link for Priya Saha/);
  const token = /invite=([\w-]+)/.exec(note)![1]!;
  assert.equal(
    await sessionUser(old.token),
    'priya',
    'issuing a link does not lock the member out',
  );
  const fresh = await acceptInvite(token, 'a-brand-new-password');
  assert.equal(await sessionUser(old.token), null);
  assert.equal(await sessionUser(fresh.token), 'priya');
  await refused(410, acceptInvite(token, 'another-password-12'));
  const again = /invite=([\w-]+)/.exec(
    (await act('tanvir', { type: 'invite', user: 'anika' })) as string,
  )![1]!;
  await db().query(
    `update users set invite_expires = now() - interval '1 minute' where id = 'anika'`,
  );
  await refused(410, acceptInvite(again, 'expired-link-password'));
  assert.ok(
    (await logOf('tanvir')).some((l) => /accepted their invite and set a password/.test(l.what)),
    'auth events are in the audit log',
  );
});
test('the operator account is not a member: no ballot, no dues, no purchases', async () => {
  await refused(403, act('admin', { type: 'vote', poll: 'election', option: 'sadia' }));
  await refused(403, act('admin', { type: 'vote', poll: 'poll:1', option: 'Sunday' }));
  await refused(
    403,
    act('admin', { type: 'register', eventId: 'git-night', phone: '01700000000' }),
  );
  await refused(
    403,
    act('admin', {
      type: 'pay',
      invoice: TERM,
      wallet: 'bkash',
      trx: 'ADMIN00001',
      sender: '01712345678',
    }),
  );
  const a = await st('admin');
  assert.equal(a.me.system, true);
  assert.equal(
    a.inbox.some((n) => n.id.startsWith('n:due:')),
    false,
  );
  await refused(404, act('tanvir', { type: 'post', user: 'admin', post: 'member' }));
});
test('sign-in limits: per address and per account, so rotating addresses does not help', async () => {
  for (let n = 0; n < 5; n++)
    await refused(401, login('shuvo@fecpc.example', 'wrong-password-' + n, '10.0.0.1'));
  await refused(429, login('shuvo@fecpc.example', PW, '10.0.0.1')); // 5 from one address (this 6th counts too)
  for (let n = 0; n < 14; n++)
    await refused(401, login('shuvo@fecpc.example', 'wrong-password-' + n, '10.0.1.' + n));
  await refused(429, login('shuvo@fecpc.example', PW, '10.9.9.9')); // 20 for the account, from anywhere
  await db().query(`update login_attempts set window_start = now() - interval '16 minutes'`);
  assert.ok(await login('shuvo@fecpc.example', PW, '10.9.9.9'), 'the window passes');
});

test('community feed: create, list, filter, vote (+XP), edit/delete author-only', async () => {
  const xBefore = earned((await st('farhan')).s);
  await refused(
    400,
    act('farhan', {
      type: 'createFeedPost',
      title: 'Hi',
      body_md: 'Short',
      category: 'problem-solving',
    }),
  );
  await refused(
    400,
    act('farhan', {
      type: 'createFeedPost',
      title: 'Valid title',
      body_md: 'Valid body',
      category: 'invalid',
    }),
  );
  await act('farhan', {
    type: 'createFeedPost',
    title: 'Bitmask DP trick for N<=20',
    body_md: 'Use **SOS DP** when iterating over submasks.',
    category: 'problem-solving',
  });
  assert.equal(earned((await st('farhan')).s) - xBefore, XP.feedPost);

  const page1 = await listFeedPosts(db(), 'priya', { q: 'Bitmask', category: 'wins', limit: 20 });
  assert.equal(page1.items.length, 1);
  const post = page1.items[0]!;
  assert.equal(post.category, 'problem-solving');
  assert.equal(post.score, 0);

  // Another user upvotes -> author earns +2 XP
  await act('priya', { type: 'voteFeed', postId: post.id, value: 1 });
  assert.equal(earned((await st('farhan')).s) - xBefore, XP.feedPost + XP.feedUpvote);
  const detail = await getFeedPostDetail(db(), 'priya', { postId: post.id });
  assert.equal(detail.score, 1);
  assert.equal(detail.my_vote, 1);
  assert.equal('comments' in detail, false);
  // My posts; "best" (hot) pages by a rank:id keyset: every post exactly once, in rank order
  const mine = await listFeedPosts(db(), 'farhan', { mine: true, limit: 50 });
  assert.ok(mine.items.length >= 1 && mine.items.every((p) => p.user_id === 'farhan'));
  assert.equal((await listFeedPosts(db(), 'priya', { mine: true, q: 'Bitmask' })).items.length, 0);
  const seen: number[] = [];
  let cursor: string | null = null;
  do {
    const page = await listFeedPosts(db(), 'priya', { sort: 'hot', limit: 2, cursor });
    assert.match(page.nextCursor ?? '0:0', /^-?[\d.e+-]+:\d+$/);
    seen.push(...page.items.map((p) => p.id));
    cursor = page.nextCursor;
  } while (cursor);
  const all = (await listFeedPosts(db(), 'priya', { sort: 'new', limit: 50 })).items;
  assert.equal(new Set(seen).size, seen.length, 'no repeats');
  assert.deepEqual([...seen].sort(), all.map((p) => p.id).sort(), 'no gaps');
  await refused(
    400,
    act('priya', { type: 'comment', targetType: 'feed', targetId: post.id, body: 'Not allowed' }),
  );

  // Non-author cannot edit or delete
  await refused(
    403,
    act('priya', { type: 'updateFeedPost', postId: post.id, title: 'Hacked', body_md: 'Nope' }),
  );
  await refused(403, act('priya', { type: 'deleteFeedPost', postId: post.id }));

  // Author can edit and delete
  await act('farhan', {
    type: 'updateFeedPost',
    postId: post.id,
    title: 'SOS DP trick for N<=20',
    body_md: 'Updated **markdown** body.',
  });
  assert.equal(
    (await getFeedPostDetail(db(), 'farhan', { postId: post.id })).title,
    'SOS DP trick for N<=20',
  );
  await act('farhan', { type: 'deleteFeedPost', postId: post.id });
  await refused(404, getFeedPostDetail(db(), 'farhan', { postId: post.id }));
});

test('community announcements: extended fields + idempotent markAnnouncementRead (+3 XP once)', async () => {
  await act('sadia', {
    type: 'announce',
    title: 'Seminar with alumni speaker',
    body_md: 'Hey @everyone!\n\n> Date: 21 Nov 2026\n> Venue: CSE Seminar Room',
    pinned: true,
    requires_ack: true,
  });
  const latest = (await st('farhan')).news[0]!;
  assert.equal(latest.title, 'Seminar with alumni speaker');
  assert.equal(latest.pinned, true);
  assert.equal(latest.requires_ack, true);
  assert.match(latest.body_md, /@everyone/);

  const x0 = earned((await st('farhan')).s);
  await act('farhan', { type: 'markAnnouncementRead', id: latest.id });
  const afterFirst = await st('farhan');
  assert.equal(earned(afterFirst.s) - x0, XP.read);
  assert.equal(afterFirst.counts.annReads[latest.id], 1);

  // Opening modal again must be idempotent (no double XP, no duplicate read count)
  await act('farhan', { type: 'markAnnouncementRead', id: latest.id });
  const afterSecond = await st('farhan');
  assert.equal(earned(afterSecond.s) - x0, XP.read);
  assert.equal(afterSecond.counts.annReads[latest.id], 1);
});

test('community ideas: poster-only interested payload, expressInterest, decideInterest (+5 XP), inbox ping link', async () => {
  const xPoster0 = earned((await st('farhan')).s);
  await refused(
    400,
    act('farhan', {
      type: 'createIdea',
      title: 'Missing type',
      body_md: 'No ideaType passed.',
      roles: [],
    }),
  );
  await act('farhan', {
    type: 'createIdea',
    title: 'ICPC Dhaka regional practice trio',
    body_md: 'Need a teammate strong in **geometry and flows**.',
    ideaType: 'teammate',
    roles: ['Rating?', 'Favorite topic?'],
  });
  assert.equal(earned((await st('farhan')).s) - xPoster0, XP.idea);

  const teamList = await listIdeas(db(), 'priya', { q: 'practice trio', type: 'teammate' });
  assert.equal(teamList.items.length, 1);
  const ideaId = teamList.items[0]!.id;

  // Non-poster expresses interest
  const xApp0 = earned((await st('priya')).s);
  await refused(403, act('farhan', { type: 'expressInterest', ideaId, response: {} })); // poster cannot apply to own
  // Every question the poster asked needs an answer.
  await refused(
    400,
    act('priya', { type: 'expressInterest', ideaId, response: { 'Rating?': '1400' } }),
  );
  await act('priya', {
    type: 'expressInterest',
    ideaId,
    response: { 'Rating?': '1400', 'Favorite topic?': 'Graphs', 'Injected?': 'dropped' },
  });

  // CRITICAL: Non-poster detail payload MUST NOT contain `interested` key at all
  const viewerDetail = await getIdeaDetail(db(), 'priya', { ideaId });
  assert.equal(
    'interested' in viewerDetail,
    false,
    'non-poster must never receive interested[] in payload',
  );
  assert.equal(viewerDetail.interested_count, 1);
  assert.equal(viewerDetail.my_interest, 'pending');

  // Poster detail payload MUST contain `interested` with applicant's response
  const posterDetail = await getIdeaDetail(db(), 'farhan', { ideaId });
  assert.ok(Array.isArray(posterDetail.interested) && posterDetail.interested.length === 1);
  assert.equal(posterDetail.interested[0]!.user_id, 'priya');
  assert.equal(posterDetail.interested[0]!.response['Rating?'], '1400');

  // Non-poster cannot decide; poster accepts -> applicant gets +5 XP and notification
  await refused(
    403,
    act('priya', { type: 'decideInterest', ideaId, userId: 'priya', decision: 'accepted' }),
  );
  // Farhan accepts from the inbox: the notification carries the exact action.
  const accept = (await st('farhan')).inbox
    .find((n) => n.text.includes('is interested in'))!
    .actions!.find((x) => x.label === 'Accept')!;
  await act('farhan', { type: accept.type, ...accept.args });
  assert.ok(!(await st('farhan')).inbox.some((n) => n.text.includes('is interested in'))); // answered, gone
  const priyaState = await st('priya');
  assert.equal(earned(priyaState.s) - xApp0, XP.interestAccepted);
  assert.ok(
    priyaState.inbox.some((n) => n.href === '/club/community/ideas' && /accepted/.test(n.text)),
  );
});

test('members redesign: paginated listMembers, filters, and no alumni', async () => {
  const p0 = await listMembers(db(), 'tasnim', { page: 0, pageSize: 16 });
  assert.equal(p0.members.length, 16);
  assert.equal(p0.hasMore, true);
  assert.ok(p0.total > 16);

  const p1 = await listMembers(db(), 'tasnim', { page: 1, pageSize: 16 });
  assert.equal(p1.members.length, p0.total - 16);
  assert.equal(p1.hasMore, false);

  // Alumni live in the alumni directory, never in the member list
  assert.ok(p0.members.every((m) => !m.is_alumni));
  assert.equal((await listMembers(db(), 'tasnim', { q: 'shahriar' })).members.length, 0);

  // Batch filter
  const batch16 = await listMembers(db(), 'tasnim', { batch: 16 });
  assert.ok(batch16.members.every((m) => m.batch === 16));

  // Rank counts cover the other filters and ignore the rank filter itself
  const sum = (c: Record<string, number>) => Object.values(c).reduce((a, n) => a + n, 0);
  assert.equal(sum(p0.rankCounts), p0.total);
  const [title, n] = Object.entries(p0.rankCounts)[0]!;
  const tier = await listMembers(db(), 'tasnim', { rating: title, pageSize: 48 });
  assert.equal(tier.total, n);
  assert.deepEqual(tier.rankCounts, p0.rankCounts);

  // Sort
  const byStreak = (await listMembers(db(), 'tasnim', { sort: 'streak', pageSize: 48 })).members;
  assert.ok(
    byStreak.every((m, i) => i === 0 || byStreak[i - 1]!.current_streak >= m.current_streak),
  );
  const bySolved = (await listMembers(db(), 'tasnim', { sort: 'solved', pageSize: 48 })).members;
  assert.ok(
    bySolved.every((m, i) => i === 0 || bySolved[i - 1]!.problems_solved >= m.problems_solved),
  );

  // Search matches skills; active today counts current members with a session seen since midnight
  const withSkill = p0.members.find((m) => m.skills.length)!;
  const bySkill = await listMembers(db(), 'tasnim', { q: withSkill.skills[0], pageSize: 48 });
  assert.ok(bySkill.members.some((m) => m.id === withSkill.id));
  await db().query(`delete from sessions`);
  assert.equal((await listMembers(db(), 'tasnim')).activeToday, 0);
  await db().query(
    `insert into sessions (token_hash, user_id, expires_at) values ('t-active', 'tasnim', now() + interval '1 day')`,
  );
  assert.equal((await listMembers(db(), 'tasnim')).activeToday, 1);
});

test('members redesign: getMemberProfile privacy, updateProfile, alumni jobs, and admin actions', async () => {
  // Privacy: viewer != user omits email; viewer == user includes email
  const pubProfile = await getMemberProfile(db(), 'tasnim', { userId: 'nadia' });
  assert.equal('email' in pubProfile, false, 'other members never see private email');
  assert.ok(pubProfile.experience.length >= 1);
  assert.ok(pubProfile.contest_history.length >= 1);

  const ownProfile = await getMemberProfile(db(), 'tasnim', { userId: 'tasnim' });
  assert.equal(ownProfile.email, 'tasnim@fecpc.example');

  // Members cannot edit their own profile; the Secretary edits it for them
  await refused(403, act('tasnim', { type: 'updateProfile', user: 'tasnim', bio: 'mine' }));
  await refused(403, act('sadia', { type: 'updateProfile', user: 'sadia', bio: 'mine' })); // not your own
  await refused(
    403,
    act('sadia', { type: 'updateProfile', user: 'tanvir', bio: 'x' }), // the President: Super Admin only
  );
  await refused(
    400,
    act('sadia', { type: 'updateProfile', user: 'tasnim', github_url: 'javascript:alert(1)' }),
  );
  await refused(400, act('sadia', { type: 'updateProfile', user: 'tasnim', bio: 'x'.repeat(401) }));
  await act('sadia', {
    type: 'updateProfile',
    user: 'tasnim',
    bio: 'Batch 24 CSE, grinding DP and graphs.',
    cf_handle: 'tasnim_cf',
    github_url: 'https://github.com/tasnim-a',
    linkedin_url: 'https://linkedin.com/in/tasnim-a',
    skills: ['CP', 'DP', 'Web'],
    avatar_url: null,
  });
  const updated = await getMemberProfile(db(), 'nadia', { userId: 'tasnim' });
  assert.equal(updated.bio, 'Batch 24 CSE, grinding DP and graphs.');
  assert.equal(updated.cf_handle, 'tasnim_cf');
  assert.equal(updated.github_url, 'https://github.com/tasnim-a');
  assert.deepEqual(updated.skills, ['CP', 'DP', 'Web']);
  assert.equal((await st('tasnim')).s.handle, 'tasnim_cf', "the member's own judge link follows");
  assert.equal(
    (await getMemberProfile(db(), 'sadia', { userId: 'tasnim' })).email,
    'tasnim@fecpc.example',
    'officers who keep records see contact details',
  );

  // Kudos with member:<id>
  await act('tasnim', { type: 'toggle', list: 'kudos', id: 'member:nadia' });
  assert.ok((await st('tasnim')).s.kudos.includes('member:nadia'));

  // Alumni jobs: regular member refused; alumni posts & deletes
  await refused(
    403,
    act('tasnim', {
      type: 'createAlumniJob',
      company: 'Acme',
      role: 'SWE',
      url: 'https://acme.example/jobs/1',
    }),
  );
  await act('shahriar', {
    type: 'createAlumniJob',
    company: 'Pathao',
    role: 'Backend Engineer',
    location: 'Dhaka',
    url: 'https://pathao.example/careers/be',
  });
  const shahriarProf = await getMemberProfile(db(), 'tasnim', { userId: 'shahriar' });
  assert.equal(shahriarProf.is_alumni, true);
  assert.ok((shahriarProf.interview_prep?.length ?? 0) >= 1);
  assert.ok((shahriarProf.jobs_fetched?.length ?? 0) >= 1);
  const posted = shahriarProf.jobs_manual?.find((j) => j.company === 'Pathao');
  assert.ok(posted);
  await refused(403, does('tasnim', { type: 'deleteAlumniJob', jobId: posted!.id }));
  await does('shahriar', { type: 'deleteAlumniJob', jobId: posted!.id });

  // Admin actions: makeAlumni, suspend
  await refused(403, act('sadia', { type: 'makeAlumni', userId: 'mim' }));
  await refused(403, act('tanvir', { type: 'suspend', user: 'tanvir', on: true }));

  await act('tanvir', { type: 'makeAlumni', userId: 'mim' });
  assert.equal((await st('mim')).s.role, 'alumni');
  assert.equal((await getMemberProfile(db(), 'tasnim', { userId: 'mim' })).is_alumni, true);

  await act('tanvir', { type: 'suspend', user: 'mim', on: true });
  assert.equal(await loadState(db(), 'mim'), null);
  await refused(404, getMemberProfile(db(), 'tasnim', { userId: 'mim' }));
  const afterDeact = await listMembers(db(), 'tasnim', { q: 'Mim' });
  assert.equal(
    afterDeact.members.some((m) => m.id === 'mim'),
    false,
  );
});

test('milestones: backfill, CF sync crossover detection, freshness window, permanent kudos, XP, notifications, and daily cap', async () => {
  // 1. First-deploy backfill populated real DB rows (idempotent on re-run)
  const backfilled = await listRecentMilestones(db(), 'tasnim', { limit: 5 });
  assert.equal(backfilled.length, 5, 'sidebar hydrates up to 5 recent backfilled milestones');
  assert.equal(await backfillMilestones(db()), 0, 'backfill is idempotent');

  // Hydrated state includes recentMilestones
  const initState = await st('tasnim');
  assert.equal(initState.counts.recentMilestones.length, 5);

  // 2. Pure crossover detection for all three types
  const detected = detectCrossovers(
    { cf_rating: 1150, problems_solved: 480, current_streak: 29 },
    { cf_rating: 1215, problems_solved: 510, current_streak: 30 },
    { cf_handle: 'demo_cf' },
  );
  assert.deepEqual(
    detected.map((d) => [d.type, d.from_value, d.to_value, d.threshold]),
    [
      ['rank_promotion', 'Newbie', 'Pupil', 1215],
      ['solved_milestone', '480', '500', 500],
      ['contest_streak', '29', '30', 30],
    ],
  );
  // Rating drop or same tier does not emit promotion
  assert.deepEqual(
    detectCrossovers(
      { cf_rating: 1620, problems_solved: 600, current_streak: 30 },
      { cf_rating: 1580, problems_solved: 600, current_streak: 30 },
    ),
    [],
  );

  // 3. DB CF sync crossover detection + idempotency
  const sync1 = await syncUserCodeforcesStats(db(), 'tasnim', {
    cf_handle: 'tasnim_cf',
    cf_rating: 1220, // Newbie (1154) -> Pupil (1220)
    problems_solved: 505, // crosses 500
    current_streak: 60, // crosses 60 (was 41)
  });
  assert.equal(
    sync1.inserted,
    3,
    'rank_promotion + solved_milestone(500) + contest_streak(60) inserted',
  );
  const sync2 = await syncUserCodeforcesStats(db(), 'tasnim', {
    cf_handle: 'tasnim_cf',
    cf_rating: 1230,
    problems_solved: 510,
    current_streak: 60,
  });
  assert.equal(sync2.inserted, 0, 're-syncing without crossing new thresholds inserts nothing');

  const recentAfterSync = await listRecentMilestones(db(), 'nadia', { limit: 10 });
  const tasnimPromo = recentAfterSync.find(
    (m) => m.user_id === 'tasnim' && m.type === 'rank_promotion' && m.to_value === 'Pupil',
  );
  const tasnimSolved = recentAfterSync.find(
    (m) => m.user_id === 'tasnim' && m.type === 'solved_milestone' && m.to_value === '500',
  );
  const tasnimStreak = recentAfterSync.find(
    (m) => m.user_id === 'tasnim' && m.type === 'contest_streak' && m.to_value === '60',
  );
  assert.ok(tasnimPromo && tasnimPromo.from_value === 'Newbie' && tasnimPromo.threshold === 1220);
  assert.ok(tasnimSolved && tasnimSolved.threshold === 500);
  assert.ok(tasnimStreak && tasnimStreak.threshold === 60);

  // 4. Generic toggle refuses milestone: prefix while keeping member: kudos intact
  await refused(
    403,
    act('nadia', { type: 'toggle', list: 'kudos', id: `milestone:${tasnimPromo!.id}` }),
  );
  await act('nadia', { type: 'toggle', list: 'kudos', id: 'member:tasnim' });
  assert.ok((await st('nadia')).s.kudos.includes('member:tasnim'));

  // 5. Self-kudos is refused; giving kudos awards +2 XP to owner (NOT giver) + one notification
  await refused(403, does('tasnim', { type: 'kudosMilestone', milestoneId: tasnimPromo!.id }));

  const ownerXpBefore = earned((await st('tasnim')).s);
  const giverXpBefore = earned((await st('nadia')).s);

  const k1 = await does('nadia', { type: 'kudosMilestone', milestoneId: tasnimPromo!.id });
  assert.equal(k1.ok, true);
  if (k1.ok) {
    assert.equal(k1.alreadyGiven, false);
    assert.equal(k1.kudosCount, 1);
    assert.equal(k1.hasKudos, true);
  }

  // Replaying same milestone kudos is idempotent: no extra count, no extra XP, no duplicate notification
  const k1Replay = await does('nadia', { type: 'kudosMilestone', milestoneId: tasnimPromo!.id });
  assert.equal(k1Replay.ok, true);
  if (k1Replay.ok) {
    assert.equal(k1Replay.alreadyGiven, true);
    assert.equal(k1Replay.kudosCount, 1);
  }

  const ownerAfter = await st('tasnim');
  const giverAfter = await st('nadia');
  assert.equal(
    earned(ownerAfter.s) - ownerXpBefore,
    XP.kudosReceived,
    'owner earns +2 XP on first kudos',
  );
  assert.equal(earned(giverAfter.s) - giverXpBefore, XP.kudos, 'giving kudos earns XP too');

  const ownerNotifs = ownerAfter.inbox.filter((n) => n.id === `n:mk:${tasnimPromo!.id}:nadia`);
  assert.equal(ownerNotifs.length, 1, 'exactly one notification per unique giver');
  assert.equal(ownerNotifs[0]!.text, 'Nadia Rahman congratulated you on reaching Pupil');

  // Owner sees recent_givers; another viewer does not
  const ownerList = await listRecentMilestones(db(), 'tasnim', { limit: 10 });
  const ownerRow = ownerList.find((m) => m.id === tasnimPromo!.id)!;
  assert.deepEqual(ownerRow.recent_givers, ['Nadia Rahman']);
  const otherList = await listRecentMilestones(db(), 'priya', { limit: 10 });
  const otherRow = otherList.find((m) => m.id === tasnimPromo!.id)!;
  assert.equal(otherRow.kudos_count, 1);
  assert.equal(otherRow.has_kudos, false);
  assert.deepEqual(otherRow.recent_givers, []);

  // 6. No daily cap: kudos never reset, so 21 in a day all count
  const many: number[] = [];
  for (let i = 1; i <= 21; i++) {
    const r = await db().query(
      `insert into milestones (user_id, type, from_value, to_value, threshold)
       values ('farhan', 'contest_streak', $1, $2, $3)
       on conflict (user_id, type, to_value) do update set created_at = now()
       returning id`,
      [String(i * 30 - 30), String(i * 30), i * 30],
    );
    many.push(Number(r.rows[0]!.id));
  }
  for (const id of many)
    assert.equal((await does('priya', { type: 'kudosMilestone', milestoneId: id })).ok, true);
  const replay = await does('priya', { type: 'kudosMilestone', milestoneId: many[0]! });
  assert.equal(replay.ok && replay.alreadyGiven, true);

  // 7. 14-day freshness window & empty state
  await db().query(`update milestones set created_at = now() - interval '15 days'`);
  const stale = await listRecentMilestones(db(), 'tasnim', { limit: 5 });
  assert.deepEqual(stale, [], 'milestones older than 14 days are excluded from sidebar');
  assert.deepEqual((await st('tasnim')).counts.recentMilestones, []);
});

test('officers cannot act on accounts at or above their rank; suspension blocks sign-in', async () => {
  const reason = 'rank test';
  // The President (tanvir) against the Super Admin's account.
  await refused(403, act('tanvir', { type: 'role', user: 'admin', role: 'member', reason }));
  await refused(404, act('tanvir', { type: 'post', user: 'admin', post: 'member' }));
  await refused(404, act('tanvir', { type: 'suspend', user: 'admin', on: true }));
  await refused(404, act('tanvir', { type: 'makeAlumni', userId: 'admin' }));
  await refused(403, act('rahim', { type: 'role', user: 'tasnim', role: 'member', reason })); // a plain member assigns nothing
  await act('admin', { type: 'role', user: 'nusrat', role: 'secretary', reason }); // later tests use her as Secretary

  await act('tanvir', { type: 'suspend', user: 'imran', on: true });
  await refused(403, login('imran@fecpc.example', PW)); // sign-in sees the suspension
  await act('tanvir', { type: 'suspend', user: 'imran', on: false });
  assert.ok(await login('imran@fecpc.example', PW));
});

test('codeforces sync: uses the handle stored for the member, never one from the caller', async () => {
  const realFetch = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(String(url));
    return Response.json(
      String(url).includes('user.info')
        ? { status: 'OK', result: [{ handle: 'priya_cf', rating: 1650, maxRating: 1700 }] }
        : String(url).includes('user.rating')
          ? {
              status: 'OK',
              result: [
                {
                  contestId: 1,
                  contestName: 'Round 1',
                  rank: 99,
                  oldRating: 1600,
                  newRating: 1650,
                  ratingUpdateTimeSeconds: 9,
                },
              ],
            }
          : {
              status: 'OK',
              result: [
                {
                  verdict: 'OK',
                  creationTimeSeconds: Date.now() / 1000,
                  problem: { contestId: 1, index: 'A', rating: 800, tags: ['math', 'greedy'] },
                },
                {
                  verdict: 'OK',
                  creationTimeSeconds: Date.now() / 1000,
                  problem: { contestId: 1, index: 'A' },
                },
                {
                  verdict: 'WRONG_ANSWER',
                  creationTimeSeconds: 1,
                  problem: { contestId: 2, index: 'B' },
                },
              ],
            },
    );
  }) as typeof fetch;
  try {
    await db().query(
      `update users set cf_handle = 'priya_cf', handle = 'priya_cf' where id = 'priya'`,
    );
    const res = await syncCodeforces(db(), 'priya');
    assert.equal(res?.handle, 'priya_cf');
    assert.ok(
      asked.every((u) => u.includes('priya_cf')),
      'only the stored handle is fetched',
    );
    await db().query(`update users set peak = 9999 where id = 'priya'`); // a stale stored peak
    await syncCodeforces(db(), 'priya');
    const row = (
      await db().query(`select cf_rating, peak, problems_solved from users where id = 'priya'`)
    ).rows[0];
    assert.deepEqual([row.cf_rating, row.peak, row.problems_solved], [1650, 1700, 1]); // peak is Codeforces' max; duplicates and wrong answers do not count
    const stored = (await db().query(`select rating, tags from cf_solves where user_id = 'priya'`))
      .rows;
    assert.deepEqual(stored, [{ rating: 800, tags: ['math', 'greedy'] }]); // kept for the team solve map
    const ticked = (await db().query(`select progress->'solved' s from users where id = 'priya'`))
      .rows[0].s;
    assert.equal(
      ticked.filter((x: string) => x === '1A').length,
      1,
      'a confirmed sheet problem is ticked once',
    );
    const rounds = (await db().query(`select cf_contests c from users where id = 'priya'`)).rows[0]
      .c;
    assert.deepEqual(rounds, [
      { id: 1, name: 'Round 1', rank: 99, delta: 50, at: 9000, solved: 0 },
    ]); // practice accepts do not count

    globalThis.fetch = (async () => Response.json({ status: 'FAILED' })) as typeof fetch;
    assert.equal(await syncCodeforces(db(), 'priya'), null, 'a failed fetch changes nothing');
    assert.equal(await syncCodeforces(db(), 'admin'), null, 'the operator account is never synced');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('profile: Codeforces rating and solve count never come from a client', async () => {
  const before = (
    await db().query(`select cf_rating, problems_solved, rating from users where id = 'farhan'`)
  ).rows[0];
  await act('sadia', {
    type: 'updateProfile',
    user: 'farhan',
    bio: 'hi',
    cf_rating: 3999,
    problems_solved: 9999,
  });
  await act('farhan', { type: 'profileRequest', changes: { location: 'X', cf_rating: 3999 } });
  const after = (
    await db().query(
      `select cf_rating, problems_solved, rating, bio from users where id = 'farhan'`,
    )
  ).rows[0];
  assert.deepEqual(
    [after.cf_rating, after.problems_solved, after.rating],
    [before.cf_rating, before.problems_solved, before.rating],
  );
  assert.equal(after.bio, 'hi', 'the rest of the profile still saves');
});

test('VJudge: Codeforces solves are not counted twice; a changed handle starts from zero', async () => {
  assert.equal(
    countVjudgeSolved({
      acRecords: { CodeForces: ['1A'], Gym: ['100001A'], UVA: ['100', '100', '101'], SPOJ: ['X'] },
    }),
    3,
  );
  assert.equal(countVjudgeSolved(null), 0);
  await refused(400, act('tasnim', { type: 'vjudge', value: 'bad handle!' }));
  await act('tasnim', { type: 'vjudge', value: 'tasnim_vj' });
  await db().query(`update users set vj_solved = 40 where id = 'tasnim'`);
  const before = await st('tasnim');
  assert.deepEqual([before.s.vjudge, before.s.vjSolved], ['tasnim_vj', 40]);
  await refused(409, act('tasnim', { type: 'vjudge', value: 'other_vj' })); // changes go through a request
  await refused(400, act('tasnim', { type: 'vjudge', value: '' })); // never unlinked
  await refused(
    400,
    act('sadia', { type: 'updateProfile', user: 'tasnim', vjudge_handle: '' }), // not even by an officer
  );
  await act('sadia', { type: 'updateProfile', user: 'tasnim', vjudge_handle: 'other_vj' });
  const after = await st('tasnim');
  assert.deepEqual([after.s.vjudge, after.s.vjSolved], ['other_vj', 0]);
  assert.equal(before.me.xp - after.me.xp, 40 * 12, 'VJudge solves count toward XP');
});

test('appointPresident: Super Admin only, email re-checked, the old President steps down', async () => {
  const appoint = (by: string, user: string, email: string) =>
    act(by, { type: 'appointPresident', user, email });
  await refused(403, appoint('tanvir', 'tasnim', 'tasnim@fecpc.example'));
  await refused(404, appoint('admin', 'tasnim', 'anika@fecpc.example')); // email must match the account
  // One President: `role` neither makes a second one nor removes the current one.
  await refused(
    403,
    act('admin', { type: 'role', user: 'tasnim', role: 'president', reason: 'two' }),
  );
  await refused(
    404,
    act('admin', { type: 'role', user: 'tanvir', role: 'member', reason: 'none' }),
  );
  await appoint('admin', 'tasnim', ' Tasnim@FECPC.example ');
  const [t, old] = [await st('tasnim'), await st('tanvir')];
  assert.deepEqual(
    [t.s.role, t.me.role, old.s.role, old.me.role],
    ['president', 'President', 'member', null],
  );
  assert.ok(
    t.members.every((m) => m.email === undefined),
    'emails go to the Super Admin only',
  );
  assert.ok((await st('admin')).members.some((m) => m.email === 'tasnim@fecpc.example'));
  await appoint('admin', 'tanvir', 'tanvir@fecpc.example');
  assert.equal((await st('tasnim')).s.role, 'member');
});

test('a post grants the powers of its ticked roles, and loses them when unticked', async () => {
  await act('tanvir', { type: 'post', user: 'tasnim', post: 'vice_president' });
  const vp = await st('tasnim');
  assert.ok(vp.office.recruit && vp.office.feedback, 'Secretary powers from the post');
  await act('admin', { type: 'postRole', post: 'vice_president', role: 'secretary', on: false });
  assert.equal((await st('tasnim')).office.recruit, undefined);
  await act('admin', { type: 'postRole', post: 'vice_president', role: 'secretary', on: true });
  await act('tanvir', { type: 'post', user: 'tasnim', post: null });
});

test('accounts: reinstating keeps an unjoined account invited; alumni lose their post', async () => {
  await db().query(
    `insert into users (id, email, name, handle, batch, dept) values ('zz_new', 'zz_new@x.test', 'ZZ New', 'zzn', 26, 'CSE')`,
  );
  await act('tanvir', { type: 'suspend', user: 'zz_new', on: true });
  await act('tanvir', { type: 'suspend', user: 'zz_new', on: false });
  assert.equal(
    (await db().query(`select status from users where id = 'zz_new'`)).rows[0].status,
    'invited',
  );
  await act('tanvir', { type: 'post', user: 'zz_new', post: 'treasurer' });
  await act('tanvir', { type: 'makeAlumni', userId: 'zz_new' });
  assert.equal((await db().query(`select post from users where id = 'zz_new'`)).rows[0].post, null);
});

test("alumni: availability is the owner's or the President's; jobs are bounded and links are http(s)", async () => {
  await refused(
    403,
    does('anika', { type: 'setAvailableForQuestions', value: false, alumniId: 'shahriar' }),
  );
  await does('tanvir', { type: 'setAvailableForQuestions', value: true, alumniId: 'shahriar' });
  const job = { type: 'createAlumniJob', company: 'Acme', title: 'SWE', url: 'https://acme.test' };
  await refused(400, act('shahriar', { ...job, company_logo_url: 'javascript:alert(1)' }));
  await refused(400, act('shahriar', { ...job, deadline: 'soon' }));
  await refused(400, act('shahriar', { ...job, description: 'x'.repeat(7000) }));
});

test('club fund: verified payments add to it and approved expenses take from it', async () => {
  const before = (await st('anika')).fundTotal;
  const pay = (
    await db().query(
      `insert into payments (user_id, invoice_id, label, amount, via, trx, sender) values ('mim', 'INV-FUND', 'Fund test', 120, 'Nagad', 'FUNDTEST01', '01711111111') returning id`,
    )
  ).rows[0];
  await act('anika', { type: 'decide', kind: 'payment', id: `PAY-${pay.id}`, to: 'verified' });
  assert.equal((await st('anika')).fundTotal, before + 120);
  await act('nusrat', { type: 'expense', what: 'Fund test', amount: 70, event: '' });
  const e = (await db().query(`select id from expenses where what = 'Fund test'`)).rows[0];
  const mid = (await st('anika')).fundTotal;
  await act('anika', { type: 'decide', kind: 'expense', id: `EXP-${e.id}`, to: 'approved' });
  const after = await st('anika');
  assert.equal(after.fundTotal, mid - 70);
  assert.ok(after.office.fund!.ledger.some((l) => l.what.includes(`EXP-${e.id}`) && l.amt === -70));
  assert.equal((await st('tasnim')).office.fund, undefined, 'the ledger is for finance roles');
});

test('ops: the committee creates, edits, assigns and deletes tasks, documents and equipment', async () => {
  const ops = async () => (await st('nadia')).office.ops!;
  await refused(403, act('tasnim', { type: 'saveTask', title: 'Not mine' }));
  await refused(403, act('tasnim', { type: 'kv', key: 'inv:1', value: 'me' })); // the old switches are gone
  await act('sadia', { type: 'saveTask', title: 'Book the hall', who: 'nadia', due: '2026-12-01' });
  let t = (await ops()).tasks.find((x) => x.title === 'Book the hall')!;
  assert.deepEqual([t.who, t.due, t.col], ['nadia', '2026-12-01', 'To do']);
  await refused(400, act('nadia', { type: 'saveTask', ...t, col: 'Lost' }));
  await refused(400, act('nadia', { type: 'saveTask', ...t, due: 'soon' }));
  await refused(403, act('nadia', { type: 'saveTask', ...t, who: 'nobody_here' }));
  await act('nadia', { type: 'saveTask', ...t, col: 'Done', who: null, notes: 'Room 304' });
  t = (await ops()).tasks.find((x) => x.id === t.id)!;
  assert.deepEqual([t.who, t.col, t.notes], [null, 'Done', 'Room 304']);
  await refused(403, act('nadia', { type: 'deleteTask', id: t.id })); // not hers, and she is not an admin
  await act('sadia', { type: 'deleteTask', id: t.id });
  assert.equal((await st('tasnim')).office.ops, undefined, "the workspace is the committee's");

  await refused(403, act('tasnim', { type: 'saveDoc', title: 'Minutes', url: 'https://x.test/a' }));
  await refused(
    400,
    act('nadia', { type: 'saveDoc', title: 'Minutes', url: 'javascript:alert(1)' }),
  );
  await refused(403, act('nadia', { type: 'saveDoc', title: 'Minutes' })); // a link is required
  await act('sadia', {
    type: 'saveDoc',
    title: 'Constitution',
    about: '2024 revision',
    url: 'https://drive.example/constitution',
    folder: 'Minutes',
  });
  await refused(
    400,
    act('sadia', { type: 'saveDoc', title: 'Odd', url: 'https://x.test/b', folder: 'Junk' }),
  );
  let doc = (await ops()).docs.find((y) => y.title === 'Constitution')!;
  assert.deepEqual(
    [doc.about, doc.byId, doc.at.length, doc.folder, doc.pinned],
    ['2024 revision', 'sadia', 10, 'Minutes', false],
  );
  await refused(403, act('tasnim', { type: 'pinDoc', id: doc.id, pinned: true }));
  await act('nadia', { type: 'pinDoc', id: doc.id, pinned: true });
  doc = (await ops()).docs.find((y) => y.id === doc.id)!;
  assert.equal(doc.pinned, true);
  await refused(403, act('nadia', { type: 'deleteDoc', id: doc.id })); // not hers, and she is not an admin
  await act('sadia', { type: 'deleteDoc', id: doc.id });
  assert.ok(!(await ops()).docs.some((y) => y.id === doc.id));

  await refused(403, act('nadia', { type: 'saveItem', name: 'Camera', holder: 'tasnim' })); // not an admin
  await act('nadia', { type: 'saveItem', name: 'Camera', holder: 'nadia' });
  await act('sadia', { type: 'saveItem', name: 'Tripod', holder: 'rahim' });
  assert.deepEqual(
    (await ops()).inventory
      .filter((y) => ['Camera', 'Tripod'].includes(y.name))
      .map((y) => y.holder),
    ['nadia', 'rahim'],
  );
  await act('sadia', { type: 'saveItem', name: 'Spare router' });
  const it = (await ops()).inventory.find((y) => y.name === 'Spare router')!;
  assert.equal(it.days, null, 'in the club room');
  await act('nadia', { type: 'holdItem', id: it.id, to: 'nadia' });
  assert.equal((await ops()).inventory.find((y) => y.id === it.id)!.days, 0);
  await refused(409, act('sadia', { type: 'holdItem', id: it.id, to: 'sadia' })); // already out
  await refused(403, act('nadia', { type: 'holdItem', id: it.id, to: 'tasnim' })); // only an admin hands it on
  await act('nadia', { type: 'holdItem', id: it.id, to: null });
  await act('sadia', { type: 'holdItem', id: it.id, to: 'tasnim' });
  await refused(403, act('nadia', { type: 'holdItem', id: it.id, to: null })); // she no longer holds it
  await refused(403, act('nadia', { type: 'deleteItem', id: it.id }));
  await act('sadia', { type: 'deleteItem', id: it.id });
});

test('budgets: the Treasurer plans them; spending and the term totals come from the real ledger', async () => {
  const before = (await st('tasnim')).term;
  assert.match(before.since, /^\d{4}-(01|07)-01$/);
  await refused(403, act('tanvir', { type: 'saveBudget', name: 'Spring Fest', plan: 1000 })); // the President only views
  await act('anika', { type: 'saveBudget', name: 'Spring Fest', plan: 1000 });
  await refused(409, act('anika', { type: 'saveBudget', name: 'Spring Fest', plan: 1000 }));
  await act('nusrat', { type: 'expense', what: 'Fest posters', amount: 300, event: 'Spring Fest' });
  const e = (await db().query(`select id from expenses where what = 'Fest posters'`)).rows[0];
  await act('anika', { type: 'decide', kind: 'expense', id: `EXP-${e.id}`, to: 'approved' });
  const b = (await st('anika')).office.fund!.budgets.find((x) => x.name === 'Spring Fest')!;
  assert.equal(b.spent, 300);
  assert.equal((await st('tasnim')).term.spent, before.spent + 300);
  await refused(400, act('anika', { type: 'saveBudget', id: b.id, name: 'Spring Fest', plan: 0 }));
  await act('anika', { type: 'saveBudget', id: b.id, name: 'Spring Fest', plan: 2000 });
  assert.equal((await st('anika')).office.fund!.budgets.find((x) => x.id === b.id)!.plan, 2000);
  await refused(403, act('nusrat', { type: 'deleteBudget', id: b.id }));
  await act('anika', { type: 'deleteBudget', id: b.id });
  assert.equal((await st('tasnim')).office.fund, undefined, 'budgets are for finance roles');
});

test('events: organisers run them; members register, apply, rate and download certificates', async () => {
  const ev = (id: string, who = 'nusrat') =>
    eventsQuery(db(), who, { action: 'event', id }) as Promise<EventDetail>;
  const base = { title: 'Graph Night', eventType: 'Workshop', startsAt: '2026-12-20T18:00' };
  await refused(403, act('priya', { type: 'eventSave', ...base }));
  await act('nusrat', {
    type: 'eventSave',
    ...base,
    status: 'draft',
    approval: 'manual',
    fields: [{ label: 'Laptop?', required: true, options: ['Yes', 'No'] }],
  });
  const id = ((await eventsQuery(db(), 'nusrat', { action: 'list' })) as ClubEvent[]).find(
    (e) => e.title === 'Graph Night',
  )!.id;
  await refused(404, ev(id, 'priya')); // drafts are for organisers
  // the page may propose the new event's id, so it can open it; a taken or malformed one is refused
  await act('nusrat', { type: 'eventSave', ...base, newId: 'graph-night-ab12' });
  assert.equal((await ev('graph-night-ab12')).title, 'Graph Night');
  await refused(409, act('nusrat', { type: 'eventSave', ...base, newId: 'graph-night-ab12' }));
  await refused(400, act('nusrat', { type: 'eventSave', ...base, newId: 'Bad Id!' }));
  await act('nusrat', { type: 'eventDelete', id: 'graph-night-ab12' });
  const save = (more: object) =>
    act('nusrat', {
      type: 'eventSave',
      id,
      ...base,
      approval: 'manual',
      fields: [{ label: 'Laptop?', required: true, options: ['Yes', 'No'] }],
      ...more,
    });
  await refused(400, save({ startsAt: '2026-02-31T10:00' })); // not a real date
  await save({ status: 'published' });
  const reg = (u: string, more: object = {}) =>
    act(u, {
      type: 'register',
      eventId: id,
      phone: '01711111111',
      answers: { 'Laptop?': 'Yes' },
      ...more,
    });
  await refused(409, reg('priya')); // published, not open yet
  // the window has to fit before the start
  await refused(400, save({ status: 'published', regCloses: '2026-12-21T10:00' }));
  await refused(400, save({ status: 'published', regOpens: '2026-12-21T10:00' }));
  // a published event with an opening date that has passed opens by itself
  await save({ status: 'published', regOpens: '2025-01-01T10:00' });
  assert.equal((await ev(id)).regOpen, true);
  await save({ status: 'open' });
  await refused(400, reg('priya', { answers: {} })); // required question
  await refused(400, reg('priya', { answers: { 'Laptop?': 'Maybe' } }));
  await refused(400, reg('priya', { phone: 'call me' }));
  await reg('priya');
  await refused(409, reg('priya'));
  assert.equal((await ev(id, 'priya')).mine[0]!.status, 'pending', 'manual approval');
  assert.equal((await ev(id, 'priya')).admin, undefined, 'responses are for organisers');

  // a Google Forms event takes no platform registrations
  await save({ status: 'open', mode: 'form', formUrl: 'https://forms.gle/abc' });
  await refused(409, reg('shuvo'));
  await save({ status: 'open', approval: 'auto' });
  await reg('shuvo');

  // a volunteer role with its own question; the phone is required
  await act('nusrat', {
    type: 'roleSave',
    eventId: id,
    title: 'Volunteer',
    fields: [{ label: 'Shift', required: false }],
  });
  const roleId = (await ev(id)).roles[0]!.id;
  await refused(400, reg('imran', { roleId, phone: '' }));
  await reg('imran', { roleId, answers: { Shift: 'morning' } });

  const d = await ev(id);
  const entry = (u: string, role: number | null = null) =>
    d.admin!.entries.find((x) => x.userId === u && x.roleId === role)!;
  assert.equal(d.roles[0]!.counts!.pending, 1);
  await refused(
    403,
    act('priya', { type: 'entryStatus', id: entry('priya').id, status: 'approved' }),
  );
  await act('nusrat', {
    type: 'entryStatus',
    ids: [entry('priya').id, entry('imran', roleId).id],
    status: 'approved',
  });
  // organisers cannot approve past the seat limit (priya and shuvo hold 2 seats)
  await save({ status: 'open', approval: 'auto', seats: 2 });
  // a decline needs a reason, and the member sees it
  await refused(
    400,
    act('nusrat', { type: 'entryStatus', id: entry('shuvo').id, status: 'rejected' }),
  );
  await act('nusrat', {
    type: 'entryStatus',
    id: entry('shuvo').id,
    status: 'rejected',
    reason: 'Seats are full',
  });
  assert.equal((await ev(id, 'shuvo')).mine[0]!.reason, 'Seats are full');
  assert.ok(
    (await st('shuvo')).inbox.some(
      (n) => n.href === `/club/events/${id}` && /was declined: Seats are full$/.test(n.text),
    ),
    'the member is notified why',
  );
  await reg('tasnim');
  await refused(
    409,
    act('nusrat', { type: 'entryStatus', id: entry('shuvo').id, status: 'approved' }),
  );
  const tasnim = (await ev(id)).admin!.entries.find((x) => x.userId === 'tasnim')!;
  await act('nusrat', {
    type: 'entryStatus',
    id: tasnim.id,
    status: 'rejected',
    reason: 'Seats are full',
  });
  await act('nusrat', { type: 'entryStatus', id: entry('shuvo').id, status: 'approved' });
  // the seat limit cannot drop below the seats already held (priya and shuvo)
  await refused(409, save({ status: 'open', approval: 'auto', seats: 1 }));
  await save({ status: 'open', approval: 'auto', seats: null });
  await act('nusrat', { type: 'entryPlace', id: entry('shuvo').id, place: 1 });
  await refused(
    404,
    act('nusrat', { type: 'entryPlace', id: entry('imran', roleId).id, place: 2 }),
  );

  // feedback once, only after completion, only from people who took part
  await refused(409, act('priya', { type: 'eventFeedback', eventId: id, rating: 5 }));
  // completing is only for an event that has started, and it is final
  await refused(409, save({ status: 'completed', approval: 'auto' }));
  await save({ status: 'completed', approval: 'auto', startsAt: '2026-11-01T18:00' });
  await refused(403, act('tasnim', { type: 'eventFeedback', eventId: id, rating: 5 }));
  await refused(409, save({ status: 'open' })); // completed is final
  await refused(409, save({ status: 'completed', title: 'Renamed' })); // and not editable
  await act('priya', { type: 'eventFeedback', eventId: id, rating: 4, body: 'Good' });
  await refused(409, act('priya', { type: 'eventFeedback', eventId: id, rating: 5 }));
  assert.deepEqual(
    (await ev(id)).admin!.feedback.map((f) => f.rating),
    [4],
  );

  // certificates: one template per kind, generated from the database, downloadable once switched on
  const tpl = (kind: string) =>
    act('nusrat', {
      type: 'certTemplate',
      eventId: id,
      kind,
      html: `<h1>${kind} {{name}} {{place}} {{code}}</h1>`,
    });
  await refused(
    403,
    act('priya', { type: 'certTemplate', eventId: id, kind: 'participant', html: 'x' }),
  );
  await tpl('participant');
  await tpl('winner1');
  await tpl(`role:${roleId}`);
  await refused(400, tpl('role:999999'.replace('role', 'rolex')));
  await act('nusrat', { type: 'certIssue', eventId: id });
  assert.deepEqual((await ev(id)).admin!.issued, {
    participant: 1,
    winner1: 1,
    [`role:${roleId}`]: 1,
  });
  assert.deepEqual((await ev(id, 'shuvo')).certificates, [], 'not until distribution is on');
  await act('nusrat', { type: 'certDistribute', eventId: id, on: true });
  const [mine] = (await ev(id, 'shuvo')).certificates;
  assert.equal(mine!.kind, 'winner1');
  assert.match(mine!.html, /^<h1>winner1 Shuvo [^<]* 1st FEC-[0-9A-F]{10}<\/h1>$/);
  assert.equal((await verifyCertificate(db(), mine!.code.toLowerCase()))!.event, 'Graph Night');
  assert.equal(await verifyCertificate(db(), 'FEC-0000000000'), null);
  // re-issuing after a decline removes the certificate that entry no longer earns
  await act('nusrat', {
    type: 'entryStatus',
    id: entry('priya').id,
    status: 'rejected',
    reason: 'Seats are full',
  });
  await act('nusrat', { type: 'certIssue', eventId: id });
  assert.deepEqual((await ev(id)).admin!.issued, { winner1: 1, [`role:${roleId}`]: 1 });
  assert.equal((await ev(id, 'shuvo')).certificates[0]!.code, mine!.code, 'codes stay stable');
  // CSV rows keyed by email; values are escaped into the HTML
  await act('nusrat', {
    type: 'certIssue',
    eventId: id,
    kind: 'participant',
    rows: [{ email: 'guest@example.com', name: '<script>x</script>' }],
  });
  // the same address in another case is the same person: updated, not a conflict
  await act('nusrat', {
    type: 'certIssue',
    eventId: id,
    kind: 'participant',
    rows: [{ email: 'GUEST@example.com', name: '<script>x</script>' }],
  });
  assert.equal((await ev(id)).admin!.issued.participant, 1);
  const html = (
    await pool().query(`select html from event_certificates where email = 'guest@example.com'`)
  ).rows[0].html;
  assert.ok(html.includes('&lt;script&gt;') && !html.includes('<script>'));
  await refused(
    400,
    act('nusrat', {
      type: 'certIssue',
      eventId: id,
      kind: 'participant',
      rows: [{ name: 'no email' }],
    }),
  );
  await refused(409, act('nusrat', { type: 'eventDelete', id })); // issued certificates must stay verifiable

  // republishing a past event makes a new one with its roles; the past one is untouched
  await act('nusrat', {
    type: 'eventSave',
    ...base,
    title: 'Graph Night 2',
    startsAt: '2027-01-20T18:00',
    status: 'draft',
    copyOf: id,
  });
  const copy = (await pool().query(`select id from club_events where title = 'Graph Night 2'`))
    .rows[0].id;
  assert.notEqual(copy, id);
  assert.deepEqual(
    (await ev(copy)).roles.map((r) => r.title),
    ['Volunteer'],
  );
  assert.equal((await ev(copy)).admin!.entries.length, 0);
  assert.equal((await ev(id)).status, 'completed');
  assert.equal((await ev(id)).title, 'Graph Night');
});

test('events: a banner must really be the image format it claims', async () => {
  const save = (banner: string) =>
    act('nusrat', {
      type: 'eventSave',
      title: 'Banner check',
      eventType: 'Workshop',
      startsAt: '2027-01-10T10:00',
      banner,
    });
  await refused(400, save('data:image/png;base64,EXIkud5UO6vXwzkRjqqAN6oh'));
  await refused(
    400,
    save('data:image/webp;base64,' + Buffer.from('RIFF....JPEG').toString('base64')),
  );
  await save(
    'data:image/png;base64,' + Buffer.from('\x89PNG\r\n\x1a\n0000', 'latin1').toString('base64'),
  );
});

test('sheets: only the CP Head or President curates; links become problems', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error('offline');
  }) as typeof fetch;
  try {
    const links =
      'https://codeforces.com/problemset/problem/1352/C https://codeforces.com/contest/455/problem/A';
    await refused(403, act('tasnim', { type: 'sheetSave', title: 'DP drill', links }));
    await refused(400, act('nadia', { type: 'sheetSave', title: 'DP drill', links: 'nothing' }));
    await act('nadia', { type: 'sheetSave', title: 'DP drill', links });
    const sh = (await st('tasnim')).sheets.find((x) => x.title === 'DP drill')!;
    assert.deepEqual(
      sh.problems.map((p) => p.id),
      ['1352C', '455A'],
    );
    await refused(403, act('tasnim', { type: 'sheetDelete', id: sh.id }));
    await act('tanvir', { type: 'sheetDelete', id: sh.id });
    assert.equal(
      (await st('tasnim')).sheets.some((x) => x.id === sh.id),
      false,
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('sheet suggestions: any member sends one, only a curator publishes or declines it', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error('offline');
  }) as typeof fetch;
  try {
    const links = 'https://codeforces.com/contest/455/problem/A';
    await refused(400, act('tasnim', { type: 'sheetSuggest', title: 'Mine', links: 'none' }));
    await act('tasnim', { type: 'sheetSuggest', title: 'Tasnim picks', why: 'warm-up', links });
    const g = (await st('tasnim')).sheetSuggestions.find((x) => x.title === 'Tasnim picks')!;
    assert.equal(g.status, 'pending');
    assert.equal(g.mine, true);
    // The Treasurer does not see it; the CP Head does, with a to-review notice.
    assert.equal(
      (await st('anika')).sheetSuggestions.some((x) => x.id === g.id),
      false,
    );
    const head = await st('nadia');
    assert.ok(head.sheetSuggestions.some((x) => x.id === g.id && !x.mine));
    assert.ok(head.inbox.some((n) => n.id.startsWith('n:sugg:')));
    await refused(403, act('tasnim', { type: 'sheetReview', id: g.id, decision: 'publish' }));
    await act('nadia', { type: 'sheetReview', id: g.id, decision: 'publish' });
    await refused(404, act('nadia', { type: 'sheetReview', id: g.id, decision: 'decline' }));
    const after = await st('tasnim');
    const sh = after.sheets.find((x) => x.title === 'Tasnim picks')!;
    assert.deepEqual(
      sh.problems.map((p) => p.id),
      ['455A'],
    );
    assert.equal(sh.note, 'warm-up');
    assert.equal(after.sheetSuggestions.find((x) => x.id === g.id)!.status, 'published');
    assert.ok(after.inbox.some((n) => n.id === `n:sugg-done:${g.id}`));
    await act('nadia', { type: 'sheetDelete', id: sh.id });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('challenges: one Codeforces link, ranked by who solved it first, removable by the poster', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error('offline');
  }) as typeof fetch;
  try {
    await refused(400, act('tasnim', { type: 'challenge', link: 'no link here' }));
    await refused(
      400,
      act('tasnim', {
        type: 'challenge',
        link: 'https://codeforces.com/contest/1/problem/A https://codeforces.com/contest/2/problem/B',
      }),
    );
    await act('tasnim', {
      type: 'challenge',
      link: 'https://codeforces.com/problemset/problem/4/A',
    });
    await refused(
      409,
      act('nadia', { type: 'challenge', link: 'codeforces.com/contest/4/problem/A' }),
    );
    await db().query(
      `insert into cf_solves (user_id, problem, at) values ('nadia', '4A', now()), ('rahim', '4A', now() - interval '1 hour')
       on conflict (user_id, problem) do update set at = excluded.at`,
    );
    const ch = (await st('priya')).challenges.find((x) => x.problem === '4A')!;
    assert.equal(ch.by, 'tasnim');
    assert.deepEqual(
      ch.solvers.filter((x) => x.id === 'nadia' || x.id === 'rahim').map((x) => x.id),
      ['rahim', 'nadia'],
      'first accept first',
    );
    assert.ok(
      (await st('priya')).inbox.some((n) => n.id === `n:ch:${ch.id}`),
      'others are told',
    );
    await refused(404, act('priya', { type: 'challengeDelete', id: ch.id }));
    await act('tasnim', { type: 'challengeDelete', id: ch.id });
    assert.equal(
      (await st('priya')).challenges.some((x) => x.id === ch.id),
      false,
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

/** Runs `fn` as if SMTP were configured; tests never reach a real server (drainMail gets a fake sender). */
const withMail = async (fn: () => Promise<void>, limit = '') => {
  const was = [process.env.SMTP_URL, process.env.MAIL_DAILY_LIMIT];
  process.env.SMTP_URL = 'smtp://test.invalid';
  process.env.MAIL_DAILY_LIMIT = limit;
  try {
    await db().query(`delete from mail_queue`);
    await fn();
  } finally {
    process.env.SMTP_URL = was[0];
    process.env.MAIL_DAILY_LIMIT = was[1];
  }
};
const queue = async () =>
  (
    await db().query(
      `select to_email, subject, html, status, attempts, error, next_at from mail_queue order by id`,
    )
  ).rows;

test('mail queue: sends within the rolling daily limit, clears bodies, pauses on quota, drops late mail', async () => {
  await withMail(async () => {
    const m = (n: number, expires: Date | null = null) =>
      enqueue(db(), {
        to: `q${n}@example.com`,
        subject: `S${n}`,
        html: '<p>x</p>',
        text: 'x',
        kind: 'test',
        expires,
      });
    for (let n = 1; n <= 4; n++) await m(n);
    await m(5, new Date(Date.now() - 1000)); // already too late
    const sent: string[] = [];
    await drainMail(async (x) => void sent.push(x.to));
    assert.deepEqual(sent, ['q1@example.com', 'q2@example.com', 'q3@example.com'], 'limit 3 a day');
    let q = await queue();
    assert.deepEqual(
      q.map((r) => r.status),
      ['sent', 'sent', 'sent', 'queued', 'failed'],
    );
    assert.equal(q[0].html, null, 'a sent body is cleared: it may hold a one-time link');
    assert.match(q[4].error, /too late/);
    // the next day's room is used, then Gmail answers with its quota error: the whole queue waits an hour
    await db().query(
      `update mail_queue set sent_at = now() - interval '25 hours' where status = 'sent'`,
    );
    await m(6);
    await drainMail(async () => {
      throw Object.assign(new Error('550 5.4.5 Daily user sending quota exceeded'), {
        responseCode: 550,
      });
    });
    q = await queue();
    assert.deepEqual(
      q.slice(3).map((r) => [r.status, r.attempts]),
      [
        ['queued', 0],
        ['failed', 0],
        ['queued', 0],
      ],
    );
    assert.ok(
      q
        .slice(3)
        .filter((r) => r.status === 'queued')
        .every((r) => +r.next_at > Date.now() + 50 * 6e4),
    );
    // a refused address fails on its own and can be retried by an officer
    await db().query(`update mail_queue set next_at = now() where status = 'queued'`); // an hour later
    await db().query(`delete from mail_pause`);
    await drainMail(async (x) => {
      if (x.to === 'q4@example.com')
        throw Object.assign(new Error('550 5.1.1 no such user'), { responseCode: 550 });
    });
    q = await queue();
    assert.deepEqual(
      q.slice(3).map((r) => r.status),
      ['failed', 'failed', 'sent'],
    );
    assert.match((await act('sadia', { type: 'mailRetry' })) as string, /^1 email back/);
    await refused(403, act('tasnim', { type: 'mailRetry' }));
  }, '3');
});

test('mail accounts: limits add up, each account keeps its own pace and daily limit, one sender at a time', async () => {
  const list =
    'smtps://a%40x.org:pw@one.invalid:465?daily=3&per_minute=2&from=A%20%3Ca%40x.org%3E smtp://b@two.invalid?daily=5&per_minute=2';
  const [a, b] = mailAccounts(list);
  assert.deepEqual(
    [a!.key, a!.daily, a!.perMinute, a!.from, a!.url],
    ['a@x.org@one.invalid:465', 3, 2, 'A <a@x.org>', 'smtps://a%40x.org:pw@one.invalid:465'],
  );
  assert.equal(b!.key, 'b@two.invalid');
  const was = process.env.SMTP_URL;
  process.env.SMTP_URL = list;
  try {
    await db().query(`delete from mail_queue; delete from mail_pause`);
    for (let n = 1; n <= 10; n++)
      await enqueue(db(), {
        to: `m${n}@example.com`,
        subject: 'S',
        html: 'x',
        text: 'x',
        kind: 'test',
      });
    const by: string[] = [];
    const send = async (_m: unknown, acc: { key: string }) => void by.push(acc.key);
    const minuteLater = () =>
      db().query(
        `update mail_queue set sent_at = sent_at - interval '2 minutes' where status = 'sent'`,
      );
    await drainMail(send); // one pass: each account's pace for this minute
    assert.equal(by.length, 4);
    assert.equal(by.filter((k) => k === a!.key).length, 2, 'spread across both accounts');
    await minuteLater();
    await drainMail(send);
    await minuteLater();
    await drainMail(send);
    assert.deepEqual(
      [by.filter((k) => k === a!.key).length, by.filter((k) => k === b!.key).length],
      [3, 5],
      'each stops at its own daily limit',
    );
    const via = (
      await db().query(
        `select via, count(*)::int n from mail_queue where status = 'sent' group by via order by via`,
      )
    ).rows;
    assert.deepEqual(via, [
      { via: a!.key, n: 3 },
      { via: b!.key, n: 5 },
    ]);
    // a quota answer pauses only that account
    await db().query(`delete from mail_queue where status = 'sent'`);
    const left: string[] = [];
    await drainMail(async (m, acc) => {
      if (acc.key === a!.key)
        throw Object.assign(new Error('550 5.4.5 quota exceeded'), { responseCode: 550 });
      left.push(m.to);
    });
    assert.equal(left.length, 2, 'the other account carried on');
    assert.equal(
      (await db().query(`select via from mail_pause where until > now()`)).rows[0].via,
      a!.key,
    );
    const status = await mailStatus(db());
    assert.deepEqual(
      status.paused.map((p: { account: string }) => p.account),
      [a!.key],
    );
    // Retry wakes the paused account (the officer may have fixed it)
    assert.equal(await act('sadia', { type: 'mailRetry' }), 'Sending again now.');
    assert.equal((await mailStatus(db())).paused.length, 0);
    // only one run sends at a time
    await db().query(
      `delete from mail_pause; update mail_queue set sent_at = now() - interval '2 days' where status = 'sent'`,
    );
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const first = drainMail(async () => held);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(
      await drainMail(async () => void assert.fail('a second run must not send')),
      false,
    );
    release();
    await first;
  } finally {
    process.env.SMTP_URL = was;
    await db().query(`delete from mail_queue; delete from mail_pause`);
  }
});

test('mail run with a time budget waits out the per-minute pace instead of stopping', async () => {
  const was = process.env.SMTP_URL;
  process.env.SMTP_URL = 'smtp://c@three.invalid?per_minute=1';
  try {
    await db().query(`delete from mail_queue; delete from mail_pause`);
    // this minute's one message went out 59 s ago, so the next may go in about 2 s
    await db().query(
      `insert into mail_queue (to_email, subject, kind, status, sent_at, via) values ('old@example.com', 'S', 'test', 'sent', now() - interval '59 seconds', 'c@three.invalid')`,
    );
    await enqueue(db(), {
      to: 'next@example.com',
      subject: 'S',
      html: 'x',
      text: 'x',
      kind: 'test',
    });
    const sent: string[] = [];
    assert.equal(
      await drainMail(async (m) => void sent.push(m.to)),
      true,
      'one pass: paced, mail left',
    );
    assert.equal(sent.length, 0);
    const t = Date.now();
    assert.equal(await drainMail(async (m) => void sent.push(m.to), 8000), false);
    assert.deepEqual(sent, ['next@example.com']);
    assert.ok(Date.now() - t < 6000);
  } finally {
    process.env.SMTP_URL = was;
    await db().query(`delete from mail_queue`);
  }
});

test('mail: acceptances and event approvals are emailed with the saved designs; templates are checked', async () => {
  await withMail(async () => {
    const link = await openLink(22);
    await refused(
      400,
      act('sadia', {
        type: 'recruitMail',
        id: link.id,
        subject: 'Welcome!',
        html: '<p>no link in here, sorry</p>',
      }),
    );
    await refused(
      403,
      act('tasnim', {
        type: 'recruitMail',
        id: link.id,
        subject: 'Welcome!',
        html: '<p>{{link}}</p>',
      }),
    );
    await act('sadia', {
      type: 'recruitMail',
      id: link.id,
      subject: 'Hello {{name}}',
      html: '<p onclick="x()">Hi {{name}}, <a href="{{link}}">set it</a></p><script>bad()</script>',
    });
    assert.equal(
      (await st('sadia')).office.recruit!.links.find((l) => l.id === link.id)!.mail!.html,
      '<p>Hi {{name}}, <a href="{{link}}">set it</a></p>',
    );
    await act('sadia', {
      type: 'recruitImport',
      id: link.id,
      rows: [
        {
          name: 'Mail Person',
          sid: 'M-1',
          dept: 'CSE',
          email: 'mailp@example.com',
          phone: '01811111111',
        },
      ],
    });
    const app = (await applicants(db(), 'sadia')).find((a) => a.name === 'Mail Person')!;
    const note = (await act('sadia', {
      type: 'decide',
      kind: 'application',
      id: app.id,
      to: 'accepted',
    })) as string;
    assert.match(note, /set-password email is on its way to mailp@example\.com/);
    assert.doesNotMatch(note, /invite=/, 'no link to pass on when the email goes out');
    const [mail] = await queue();
    assert.equal(mail.subject, 'Hello Mail Person');
    assert.match(
      mail.html,
      /^<p>Hi Mail Person, <a href="http[^"]+\/login\?invite=[\w-]+">set it<\/a><\/p>$/,
    );
    // a new recruitment starts from that design
    const next = await openLink(21);
    assert.equal(next.mail!.subject, 'Hello {{name}}');

    // events: a manual approval and an auto-approved sign-up each email the member
    await act('nusrat', {
      type: 'eventSave',
      title: 'Mail Night',
      eventType: 'Workshop',
      startsAt: '2027-03-01T18:00',
      status: 'open',
      approval: 'manual',
      newId: 'mail-night-0001',
    });
    await refused(
      403,
      act('priya', {
        type: 'eventMail',
        eventId: 'mail-night-0001',
        subject: 'In!',
        html: '<p>{{event}} for {{name}}</p>',
      }),
    );
    await act('nusrat', {
      type: 'eventMail',
      eventId: 'mail-night-0001',
      subject: 'In: {{event}}',
      html: '<p>{{event}} for {{name}} at {{venue}}</p>',
    });
    await act('priya', { type: 'register', eventId: 'mail-night-0001', phone: '01711111111' });
    const ev = (await eventsQuery(db(), 'nusrat', {
      action: 'event',
      id: 'mail-night-0001',
    })) as EventDetail;
    assert.equal(ev.admin!.mail!.subject, 'In: {{event}}');
    const entry = ev.admin!.entries.find((x) => x.status === 'pending')!;
    const said = (await act('nusrat', {
      type: 'entryStatus',
      ids: [entry.id],
      status: 'approved',
    })) as string;
    assert.match(said, /^Approved 1; their email is on the way\.$/);
    await act('nusrat', { type: 'entryStatus', ids: [entry.id], status: 'approved' }); // no second email
    const ev2 = (await queue()).filter((r) => r.subject === 'In: Mail Night');
    assert.equal(ev2.length, 1);
    assert.equal(ev2[0].html, '<p>Mail Night for Priya Saha at to be announced</p>');
  });
});

test('profile change requests: members ask, officers approve (applied) or reject (with a reason)', async () => {
  const ask = (u: string, changes: object, note?: string) =>
    act(u, { type: 'profileRequest', changes, ...(note ? { note } : {}) });
  await refused(400, ask('nadia', { cf_handle: '' })); // a judge handle is never removed
  await refused(400, ask('nadia', { vjudge_handle: 'nadia_vj' })); // not linked yet: she links it herself
  await refused(409, ask('nadia', { cf_handle: (await st('priya')).s.handle })); // another member's
  // A linked handle changes on approval only.
  await ask('nadia', { cf_handle: 'nadia_new' });
  assert.notEqual((await st('nadia')).s.handle, 'nadia_new');
  await act('sadia', {
    type: 'profileRequestDecide',
    id: (await st('nadia')).profileRequest!.id,
    to: 'approved',
  });
  assert.equal((await st('nadia')).s.handle, 'nadia_new');
  await refused(400, ask('nadia', { phone: '12' }));
  const nadia = await getMemberProfile(db(), 'nadia', { userId: 'nadia' });
  await refused(400, ask('nadia', { name: nadia.name })); // nothing differs
  await ask('nadia', { location: 'Dhaka' });
  await ask('nadia', { location: 'Faridpur', phone: '01711112222' }, 'moved back home'); // replaces the open one
  let mine = (await st('nadia')).profileRequest!;
  assert.deepEqual(
    [mine.status, mine.changes, mine.note],
    ['pending', { location: 'Faridpur', phone: '01711112222' }, 'moved back home'],
  );
  const review = (await st('sadia')).office.profileRequests!.find((r) => r.user === 'nadia')!;
  assert.equal(review.current.location ?? null, nadia.location ?? null);
  assert.equal((await st('tasnim')).office.profileRequests, undefined, 'members do not review');
  assert.ok((await st('sadia')).inbox.some((n) => n.text.includes('profile change request')));
  await refused(
    403,
    act('tasnim', { type: 'profileRequestDecide', id: review.id, to: 'approved' }),
  );
  await refused(400, act('sadia', { type: 'profileRequestDecide', id: review.id, to: 'rejected' })); // reason needed
  await act('sadia', { type: 'profileRequestDecide', id: review.id, to: 'approved' });
  const after = await getMemberProfile(db(), 'nadia', { userId: 'nadia' });
  assert.deepEqual([after.location, after.phone], ['Faridpur', '01711112222']);
  await refused(409, act('sadia', { type: 'profileRequestDecide', id: review.id, to: 'approved' }));
  assert.ok((await st('nadia')).inbox.some((n) => n.text === 'Your profile change was approved.'));

  // rejected with a reason the member sees; and a member can withdraw an open request
  await ask('nadia', { bio: 'New bio' });
  const r2 = (await st('sadia')).office.profileRequests!.find((r) => r.user === 'nadia')!;
  await act('sadia', {
    type: 'profileRequestDecide',
    id: r2.id,
    to: 'rejected',
    reason: 'Please keep it professional',
  });
  mine = (await st('nadia')).profileRequest!;
  assert.deepEqual([mine.status, mine.reason], ['rejected', 'Please keep it professional']);
  await ask('nadia', { bio: 'Another bio' });
  await act('nadia', { type: 'profileRequestCancel' });
  await refused(409, act('nadia', { type: 'profileRequestCancel' }));
  // the Secretary's own request goes to someone else
  await ask('sadia', { location: 'Dhaka' });
  const own = (await st('sadia')).office.profileRequests!.find((r) => r.user === 'sadia')!;
  await refused(403, act('sadia', { type: 'profileRequestDecide', id: own.id, to: 'approved' }));
  await act('tanvir', { type: 'profileRequestDecide', id: own.id, to: 'approved' });
});

test('audit log: sections, search, paging, and it cannot be edited or deleted', async () => {
  await act('sadia', {
    type: 'recruitCreate',
    title: 'Audit intake',
    batch: 30,
    closes: new Date(Date.now() + 864e5).toISOString(),
  });
  await act('sadia', { type: 'saveTask', title: 'Book the lab' });
  const all = await auditQuery(db(), 'tanvir', {});
  assert.equal(all.rows[0]!.area, 'Workspace');
  assert.equal(all.rows[1]!.area, 'Recruitment');
  assert.ok((all.counts.Recruitment ?? 0) > 0);
  const rec = await auditQuery(db(), 'tanvir', { area: 'Recruitment', q: 'audit intake' });
  assert.ok(rec.rows.length >= 1 && rec.rows.every((r) => r.area === 'Recruitment'));
  const next = await auditQuery(db(), 'tanvir', { before: all.rows[0]!.id });
  assert.equal(next.rows[0]!.id, all.rows[1]!.id);
  // by post: every account holding it, matched on email (names repeat)
  const byOne = await auditQuery(db(), 'tanvir', { who: ['sadia'] });
  assert.ok(byOne.rows.length && byOne.rows.every((r) => r.who === 'Sadia Islam'));
  const bySome = await auditQuery(db(), 'tanvir', { who: ['sadia', 'tanvir'] });
  assert.ok(bySome.rows.length >= byOne.rows.length);
  assert.ok(bySome.rows.every((r) => r.who === 'Sadia Islam' || r.who === 'Tanvir Ahmed'));
  assert.ok(bySome.actors.some((x) => x.id === 'sadia' && x.role === 'secretary'));
  // Each entry keeps the account's email; the President and Super Admin see it and can search it.
  const raw = (
    await db().query(`select email from audit where who = 'Sadia Islam' order by id desc limit 1`)
  ).rows[0];
  assert.match(raw.email, /@/);
  assert.equal(bySome.rows[0]!.email, raw.email);
  const sa = await auditQuery(db(), 'admin', { who: ['sadia'] });
  assert.ok(sa.rows.length && sa.rows.every((r) => r.email === raw.email));
  const byEmail = await auditQuery(db(), 'tanvir', { q: raw.email });
  assert.ok(byEmail.rows.length && byEmail.rows.every((r) => r.email === raw.email));
  // sign-in events land under security, in plain words
  const sec = await auditQuery(db(), 'tanvir', { area: 'Security & settings' });
  assert.ok(sec.rows.every((r) => !/\(users /.test(r.what)));
  // append-only
  await assert.rejects(db().query(`delete from audit`), /append-only/);
  await assert.rejects(db().query(`update audit set what = 'nothing happened'`), /append-only/);
});

test('dues: 3-month periods; the President or Secretary sets the amounts; alumni contribute instead', async () => {
  const nadia = (await st('nadia')).s;
  assert.deepEqual(
    nadia.dues.map((d) => [d.id, d.amount]),
    [[TERM, 300]],
    'member dues for the period that began in the join month; no post dues while the post fee is 0',
  );
  await refused(403, act('anika', { type: 'setFee', kind: 'term', amount: 500 }));
  await refused(400, act('sadia', { type: 'setFee', kind: 'term', amount: -5 }));
  await refused(400, act('sadia', { type: 'setFee', kind: 'event', amount: 5 }));
  await refused(403, act('nadia', { type: 'kv', key: 'fee:term', value: '1' })); // not through personal settings
  await act('sadia', { type: 'setFee', kind: 'term', amount: 450 });
  await act('tanvir', { type: 'setFee', kind: 'post', amount: 200 });
  const after = (await st('nadia')).s.dues;
  assert.deepEqual(
    after.map((d) => [d.id.replace(/\d{4}-\d{2}$/, ''), d.amount]),
    [
      ['TERM-', 450],
      ['POST-', 200],
    ],
    'a CP Head holds a post, so post dues start',
  );
  assert.equal((await st('tasnim')).s.dues.find((d) => d.id === TERM)!.amount, 450);
  const summary = (await st('anika')).office.dues!;
  assert.equal(summary.term.fee, 450);
  assert.ok(summary.term.of > 0 && summary.post.of > 0 && summary.post.of < summary.term.of);
  assert.equal((await st('nadia')).office.dues, undefined, 'only finance roles see the summary');

  const alum = (await st('nabila')).s;
  assert.equal(alum.dues.length, 0, 'alumni owe no member or post dues');
  const gift = { type: 'contribute', wallet: 'nagad', sender: '01812345678' };
  await refused(403, act('nabila', { ...gift, type: 'pay', invoice: TERM, trx: 'GF00000001' }));
  await refused(403, act('nadia', { ...gift, amount: 100, trx: 'GF00000002' }));
  await refused(400, act('nabila', { ...gift, amount: 0, trx: 'GF00000003' }));
  await act('nabila', { ...gift, amount: 2500, trx: 'GF00000004' });
  await act('nabila', { ...gift, amount: 700, trx: 'GF00000005' }); // any number of times
  const q = (await st('anika')).office.queue!.filter((p) => p.label === CONTRIBUTION);
  assert.deepEqual(q.map((p) => p.amount).sort(), [2500, 700].sort());
  await act('sadia', { type: 'setFee', kind: 'term', amount: 300 });
  await act('sadia', { type: 'setFee', kind: 'post', amount: 0 });
});

test('platform streak: consecutive daily check-ins, reset after a missed day', async () => {
  const set = (checkin: string, run: number) =>
    db().query(`update users set progress = progress || $2::jsonb where id = $1`, [
      'imran',
      JSON.stringify({ checkin, run }),
    ]);
  const day = (n: number) => today(new Date(Date.now() - n * 864e5));
  await set(day(1), 4);
  assert.equal((await st('imran')).s.run, 4, 'yesterday still counts until today ends');
  await act('imran', { type: 'checkin' });
  await act('imran', { type: 'checkin' });
  assert.equal((await st('imran')).s.run, 5);
  await set(day(2), 9);
  assert.equal((await st('imran')).s.run, 0);
  await act('imran', { type: 'checkin' });
  assert.equal((await st('imran')).s.run, 1);
});

test('ICPC invites: declined and withdrawn ones stay in both members’ history', async () => {
  await act('farhan', { type: 'teamInvite', user: 'sabbir' });
  await act('farhan', { type: 'teamInvite', user: 'tasnim' });
  assert.deepEqual((await getTeam(db(), 'farhan', {})).sentRows.map((r) => r.id).sort(), [
    'sabbir',
    'tasnim',
  ]);
  await refused(403, act('sabbir', { type: 'teamDecline', from: 'tasnim' })); // no such invitation
  await act('sabbir', { type: 'teamDecline', from: 'farhan' });
  await refused(403, act('sabbir', { type: 'teamJoin', from: 'farhan' })); // declined is closed
  await act('farhan', { type: 'teamUninvite', user: 'tasnim' });
  assert.equal((await getTeam(db(), 'tasnim', {})).invites.length, 0);
  const log = (await getTeam(db(), 'farhan', {})).inviteLog;
  assert.deepEqual(
    log.map((x) => [x.status, x.outgoing]),
    [
      ['withdrawn', true],
      ['declined', true],
    ],
  );
  const theirs = (await getTeam(db(), 'sabbir', {})).inviteLog[0]!;
  assert.deepEqual([theirs.status, theirs.outgoing, !!theirs.decidedAt], ['declined', false, true]);
});

test('finance: officers keep the payment methods; the dues sheet says who owes and since when', async () => {
  const methods = (await st('anika')).s.kv;
  const keep = walletsOf(methods);
  const rocket = { provider: 'Rocket', number: '01911111111', account: 'Treasurer', active: true };
  await refused(403, act('tasnim', { type: 'setWallets', wallets: [rocket] }));
  await refused(400, act('anika', { type: 'setWallets', wallets: [{ ...rocket, number: '1' }] }));
  await act('anika', { type: 'setWallets', wallets: [...keep, { ...rocket, id: 'rocket' }] });
  assert.ok(walletsOf((await st('tasnim')).s.kv).some((w) => w.id === 'rocket'));
  await act('anika', {
    type: 'setWallets',
    wallets: [...keep, { ...rocket, id: 'rocket', active: false }],
  });
  await refused(
    400,
    act('shuvo', {
      type: 'pay',
      invoice: TERM,
      wallet: 'rocket',
      trx: 'RK12345678',
      sender: '01712345678',
    }),
  );
  await act('anika', { type: 'setWallets', wallets: keep });

  const sheet = await duesMembers(db(), 'anika');
  assert.ok(sheet.length > 0);
  for (const m of sheet) {
    assert.equal(m.paid + m.waiting + m.unpaid, m.bills.length);
    assert.ok(m.overdue <= m.unpaid);
    assert.equal(m.since === null, m.overdue === 0);
  }
  assert.equal((await st('tasnim')).office.dues, undefined);
  await refused(403, duesMembers(db(), 'tasnim'));
  // The state carries only the totals of that list.
  const d = (await st('anika')).office.dues!;
  assert.equal(d.overdue, sheet.filter((m) => m.overdue > 0).length);
  assert.equal(
    d.owed,
    sheet.reduce((a, m) => a + m.owed, 0),
  );
});

test('add member: President or Super Admin, one account per email, role set before the first sign-in', async () => {
  const add = (who: string, extra: Record<string, unknown> = {}) =>
    act(who, {
      type: 'addMember',
      name: 'Nabil Karim',
      email: 'Nabil.Karim@Example.com',
      batch: 26,
      dept: 'CSE',
      ...extra,
    }) as Promise<string>;
  await refused(403, add('tasnim'));
  await refused(403, add('sadia')); // Secretary: approves applications, does not assign roles
  await refused(403, add('tanvir', { role: 'cp_head' })); // a raw role is the Super Admin's
  await refused(400, add('tanvir', { email: 'not-an-email' }));
  await refused(400, add('tanvir', { batch: 0 }));
  await refused(409, add('tanvir', { email: 'TASNIM@fecpc.example' })); // emails are unique, any case
  const note = await add('admin', { role: 'treasurer', post: 'joint_treasurer' });
  await refused(409, add('tanvir')); // the same person twice
  const token = /invite=([\w-]+)/.exec(note)![1]!;
  const row = (
    await db().query(
      `select id, role, post, status from users where email = 'nabil.karim@example.com'`,
    )
  ).rows[0];
  assert.deepEqual([row.role, row.post, row.status], ['treasurer', 'joint_treasurer', 'invited']);
  // Setting the password signs them in, already with the role.
  const session = await acceptInvite(token, 'nabil-password-1');
  assert.equal(await sessionUser(session.token), row.id);
  assert.equal(session.user.role, 'treasurer');
  assert.equal((await st(row.id)).s.role, 'treasurer');
  await refused(410, acceptInvite(token, 'nabil-password-2'));
});

test('XP: the Super Admin sets amounts; totals follow and every change lands in the member’s history', async () => {
  const before = await st('priya');
  const rates = xpRates(before.s.kv);
  await refused(403, act('tanvir', { type: 'setXpRates', rates: { checkin: 50 } }));
  await refused(400, act('admin', { type: 'setXpRates', rates: { checkin: -1 } }));
  await refused(400, act('admin', { type: 'setXpRates', rates: { nope: 1 } }));
  await act('admin', { type: 'setXpRates', rates: { ...rates, read: rates.read + 7 } });
  const after = await st('priya');
  const reads = earnCounts(after.s).read ?? 0;
  assert.equal(xpRates(after.s.kv).read, rates.read + 7);
  assert.equal(earned(after.s, xpRates(after.s.kv)) - earned(before.s, rates), reads * 7);
  const hist = await xpHistory(db(), 'priya', {});
  if (reads) {
    const line = hist.items.find((x) => x.kind === 'read')!;
    assert.deepEqual([line.delta, line.note], [reads * 7, 'rate']);
  }
  // A check-in is a dated line of its own, and the history adds up to the breakdown.
  await act('priya', { type: 'checkin' });
  await st('priya');
  const h2 = await xpHistory(db(), 'priya', {});
  const sum = (await db().query(`select sum(delta)::int n from xp_history where user_id = 'priya'`))
    .rows[0].n;
  assert.equal(
    sum,
    h2.breakdown.reduce((a, b) => a + b.points, 0),
  );
  await act('admin', { type: 'setXpRates', rates }); // put the amounts back for the other tests
});

test('best order: a new post sits between a fresh hit and old quiet posts; one author never twice in a row', async () => {
  const at = (h: number) => new Date(Date.now() - h * 3600e3).toISOString();
  const ids = (
    await db().query(
      `insert into feed_posts (user_id, title, body_md, category, score, created_at) values
         ('priya', 'Rank old quiet', 'x', 'topic', 0, $1),
         ('zahid', 'Rank fresh hit', 'x', 'topic', 40, $2),
         ('mim', 'Rank brand new', 'x', 'topic', 0, $3)
       returning id`,
      [at(24 * 10), at(6), at(0)],
    )
  ).rows.map((r) => r.id as number);
  const order = (
    await listFeedPosts(db(), 'tasnim', { sort: 'hot', q: 'Rank ', limit: 10 })
  ).items.map((p) => p.id);
  assert.deepEqual(order, [ids[1], ids[2], ids[0]]);
  assert.deepEqual(
    spreadAuthors(['a', 'a', 'b', 'a', 'c'], (x) => x),
    ['a', 'b', 'a', 'c', 'a'],
  );
});

test('expense history: approved expenses total per week, month and year, split by category', async () => {
  // Dated in 2001 so the club's real expenses never land in the same periods.
  await db().query(
    `insert into expenses (by, what, amount, event, status, category, created_at) values
       ('nadia', 'Pens', 100, '', 'approved', 'Printing', '2001-03-05 12:00+06'),
       ('nadia', 'Tea', 40, '', 'approved', 'Food', '2001-03-20 12:00+06'),
       ('nadia', 'Prize', 500, '', 'approved', 'Prizes', '2001-07-01 12:00+06'),
       ('nadia', 'Refused', 999, '', 'rejected', 'Food', '2001-03-06 12:00+06')`,
  );
  type P = { start: string; count: number; total: number; cats: Record<string, number> };
  const q = async (by: string) =>
    ((await membersQuery(db(), 'tasnim', { action: 'expenseHistory', by })) as P[]).filter((p) =>
      p.start.startsWith('2001'),
    );
  const months = await q('month');
  assert.deepEqual(
    months.map((p) => [p.start, p.count, p.total, p.cats]),
    [
      ['2001-07-01', 1, 500, { Prizes: 500 }],
      ['2001-03-01', 2, 140, { Printing: 100, Food: 40 }],
    ],
  );
  assert.deepEqual(
    (await q('year')).map((p) => [p.start, p.total]),
    [['2001-01-01', 640]],
  );
  assert.equal((await q('week')).length, 3);
  await refused(400, membersQuery(db(), 'tasnim', { action: 'expenseHistory', by: 'day' }));
  await db().query(`delete from expenses where created_at < '2002-01-01'`);
});

test('annual report: committee only, every figure from the tables', async () => {
  const q = (id: string, b: Record<string, unknown> = {}) =>
    membersQuery(db(), id, { action: 'annualReport', ...b }) as Promise<AnnualReport>;
  await refused(403, q('tasnim')); // a plain member
  const r = await q('nadia');
  await refused(400, q('nadia', { year: r.year + 1 }));
  const one = async (sql: string) => Number((await db().query(sql)).rows[0].n);
  const thisYear = (c: string) => `extract(year from ${c} at time zone 'Asia/Dhaka') = ${r.year}`;
  assert.equal(r.years[0], r.year);
  assert.equal(r.trend.months.length, new Date().getMonth() + 1);
  assert.equal(
    r.money.inflow,
    await one(
      `select coalesce(sum(amount), 0) n from payments where status = 'verified' and ${thisYear('created_at')}`,
    ),
  );
  assert.equal(
    r.alumni.total,
    await one(`select count(*) n from users where not system and role = 'alumni'`),
  );
  assert.equal(
    r.contests.solved,
    await one(
      `select count(*) n from cf_solves s join users u on u.id = s.user_id where not u.system and ${thisYear('s.at')}`,
    ),
  );
  assert.equal(
    r.contests.solved,
    r.trend.solves.reduce((a, b) => a + b, 0),
  );
  // An approved expense this year shows in the total, its month and its category.
  await db().query(
    `insert into expenses (by, what, amount, event, status, category) values ('nadia', 'Report check', 777, '', 'approved', 'ReportCheck')`,
  );
  const after = await q('nadia');
  assert.equal(after.money.outflow, r.money.outflow + 777);
  assert.deepEqual(
    after.money.byCategory.find((c) => c.category === 'ReportCheck'),
    { category: 'ReportCheck', total: 777 },
  );
  await db().query(`delete from expenses where category = 'ReportCheck'`);
});

test('treasurer messages: a member writes, the treasurer sees it waiting and replies, each side reads the other', async () => {
  type M = { mine: boolean; body: string; read: boolean };
  type T = { id: string; unread: number; fromMember: boolean; last: string };
  const q = (id: string, b: Record<string, unknown>) => membersQuery(db(), id, b);
  await refused(400, q('priya', { action: 'financeMessage', body: '   ' }));
  const sent = (await q('priya', {
    action: 'financeMessage',
    body: 'Did my Nagad payment arrive?',
  })) as M[];
  assert.deepEqual(sent.at(-1), {
    ...sent.at(-1)!,
    mine: true,
    body: 'Did my Nagad payment arrive?',
  });
  // Another member can neither read nor answer the thread; the President reads it but does not reply.
  await refused(403, q('tasnim', { action: 'financeThread', member: 'priya' }));
  await refused(403, q('tasnim', { action: 'financeMessage', member: 'priya', body: 'hi' }));
  await refused(403, q('tanvir', { action: 'financeMessage', member: 'priya', body: 'hi' }));
  const threads = (await q('anika', { action: 'financeThreads' })) as T[];
  assert.deepEqual(
    threads.find((t) => t.id === 'priya'),
    { ...threads.find((t) => t.id === 'priya')!, unread: 1, fromMember: true },
  );
  assert.ok((await st('anika')).inbox.some((n) => n.id.startsWith('n:fmsgw:')));
  await q('anika', { action: 'financeThread', member: 'priya' }); // opening it reads it
  assert.ok(!(await st('anika')).inbox.some((n) => n.id.startsWith('n:fmsgw:')));
  await q('anika', {
    action: 'financeMessage',
    member: 'priya',
    body: 'Yes, verified this morning.',
  });
  assert.ok((await st('priya')).inbox.some((n) => n.id.startsWith('n:fmsg:')));
  const read = (await q('priya', { action: 'financeThread' })) as M[];
  assert.deepEqual(
    read.slice(-2).map((m) => [m.mine, m.body]),
    [
      [true, 'Did my Nagad payment arrive?'],
      [false, 'Yes, verified this morning.'],
    ],
  );
  assert.ok(!(await st('priya')).inbox.some((n) => n.id.startsWith('n:fmsg:')));
  await db().query(`delete from finance_messages where member = 'priya'`);
});

test('treasury: back to waiting, a large expense rejected at once, cash, reminders', async () => {
  // The member's oldest bill with no live payment on it.
  const openBill = async (u: string) => {
    const x = (await st(u)).s;
    return x.dues
      .filter((d) => !x.pay[d.id] || x.pay[d.id]!.status === 'rejected')
      .sort((a, b) => a.due.localeCompare(b.due))[0]!;
  };
  const bill = await openBill('priya');
  await act('priya', {
    type: 'pay',
    invoice: bill.id,
    wallet: 'bkash',
    trx: 'BKUNDO0001',
    sender: '01712345678',
  });
  const pay = (await st('anika')).office.queue!.find((q) => q.trx === 'BKUNDO0001')!;
  assert.equal(pay.user, 'priya');
  await act('anika', { type: 'decide', kind: 'payment', id: pay.id, to: 'verified' });
  await refused(403, act('tanvir', { type: 'decide', kind: 'payment', id: pay.id, to: 'pending' }));
  await act('anika', { type: 'decide', kind: 'payment', id: pay.id, to: 'pending' });
  assert.equal((await st('priya')).s.pay[bill.id]!.status, 'pending', 'back to waiting');
  await refused(409, act('anika', { type: 'decide', kind: 'payment', id: pay.id, to: 'pending' }));

  // A large expense can be turned down at the first step; nobody is made to pass it up first.
  await act('nadia', { type: 'expense', what: 'Projector for the lab', amount: 9000, event: '' });
  const big = (await st('anika')).office.expenses!.find((e) => e.what === 'Projector for the lab')!;
  await act('anika', { type: 'decide', kind: 'expense', id: big.id, to: 'rejected' });

  // Cash: the oldest open bill, verified on the spot by someone else.
  const who = (await duesMembers(db(), 'anika')).find(
    (m) => m.unpaid > 0 && !['anika', 'priya'].includes(m.id),
  )!.id;
  const cashBill = await openBill(who);
  await refused(403, act('tanvir', { type: 'cashPayment', member: who })); // the President only views
  await refused(403, act('anika', { type: 'cashPayment', member: 'anika' }));
  await act('anika', { type: 'cashPayment', member: who });
  assert.equal((await st(who)).s.pay[cashBill.id]!.status, 'verified');
  const cash = (await st('anika')).office.queue!.find((q) => q.via === 'Cash' && q.user === who)!;
  await refused(409, act('anika', { type: 'decide', kind: 'payment', id: cash.id, to: 'pending' }));

  // Reminders land in each member's thread with the treasurer.
  await refused(
    403,
    act('tanvir', { type: 'remindDues', items: [{ member: 'priya', body: 'Pay' }] }),
  );
  await refused(400, act('anika', { type: 'remindDues', items: [] }));
  await act('anika', {
    type: 'remindDues',
    items: [{ member: 'priya', body: 'Your dues are open.\n\nYou owe ৳300.' }],
  });
  assert.ok((await st('priya')).inbox.some((n) => n.id.startsWith('n:fmsg:')));
  await db().query(`delete from finance_messages where member = 'priya'`);
});

test('alumni desk: edit, close and reopen a job; edit the alumni profile; away until a date', async () => {
  await act('shahriar', {
    type: 'createAlumniJob',
    company: 'DeskCo',
    role: 'SRE',
    url: 'https://deskco.example/jobs',
  });
  const mine = async () =>
    (await getMemberProfile(db(), 'shahriar', { userId: 'shahriar' })).jobs_posted!.find(
      (j) => j.company === 'DeskCo' || j.company === 'DeskCo Ltd',
    )!;
  const job = await mine();
  await refused(
    403,
    act('tasnim', {
      type: 'updateAlumniJob',
      jobId: job.id,
      company: 'X',
      role: 'Y',
      url: 'https://x.example',
    }),
  );
  await act('shahriar', {
    type: 'updateAlumniJob',
    jobId: job.id,
    company: 'DeskCo Ltd',
    role: 'SRE II',
    url: 'https://deskco.example/jobs',
    vacancies: 3,
  });
  assert.equal((await mine()).role, 'SRE II');
  const onBoard = async () =>
    (await listAlumniJobs(db(), 'tasnim', { q: 'DeskCo' })).jobs.some((j) => j.id === job.id);
  await act('shahriar', { type: 'closeAlumniJob', jobId: job.id, open: false });
  assert.equal((await mine()).closed, true);
  assert.equal(await onBoard(), false, 'a closed job leaves the board');
  await act('shahriar', { type: 'closeAlumniJob', jobId: job.id, open: true });
  assert.equal(await onBoard(), true);
  await does('shahriar', { type: 'deleteAlumniJob', jobId: job.id });

  await refused(403, act('tasnim', { type: 'saveAlumniProfile', bio: 'hi' }));
  await refused(400, act('shahriar', { type: 'saveAlumniProfile', github_url: 'not a url' }));
  await act('shahriar', {
    type: 'saveAlumniProfile',
    title: 'Staff Engineer',
    location: 'Berlin',
    skills: ['DP', 'Graphs'],
    experience: [{ role: 'Staff Engineer · Acme', period: '2024 — now', summary: '' }],
  });
  const p = await getMemberProfile(db(), 'tasnim', { userId: 'shahriar' });
  assert.equal(p.location, 'Berlin');
  assert.deepEqual(p.skills, ['DP', 'Graphs']);
  assert.equal(p.experience[0]!.role, 'Staff Engineer · Acme');

  const later = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10);
  await act('shahriar', { type: 'saveAlumniProfile', awayUntil: later });
  const away = await getMemberProfile(db(), 'tasnim', { userId: 'shahriar' });
  assert.equal(away.available_for_questions, false, 'away means no questions');
  assert.equal(away.away_until, later);
  await act('shahriar', { type: 'saveAlumniProfile', available: true, awayUntil: null });
  assert.equal(
    (await getMemberProfile(db(), 'tasnim', { userId: 'shahriar' })).available_for_questions,
    true,
  );
});
