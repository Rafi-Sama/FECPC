// Builds everything one member's screens need, in one query (two for officers).
// This is the only place that decides what a role may SEE: a dataset the role has no capability for is never sent.
import { createHash } from 'node:crypto';
import { mailStatus } from './mail.ts';
import {
  formatMilestoneTitle,
  milestoneKudosNotification,
  can,
  canFully,
  duesFor,
  FEE_KEYS,
  WALLETS_KEY,
  XP_DEFAULTS,
  XP_KEY,
  xpRates,
  earnCounts,
  judgeCounts,
  feesOf,
  periods,
  dueOf,
  PROFILE_FIELDS,
  type ProfileRequest,
  isAdmin,
  isCommittee,
  rankFor,
  type Role,
  type Who,
} from '@fecpc/contracts';
import type {
  Applicant,
  DuesMember,
  AppState,
  Expense,
  MilestoneType,
  Office,
  PeopleSummary,
  Roster,
  S,
} from '@fecpc/contracts';
import * as data from './office-data.ts';
import { sheet } from '@fecpc/content/member-area';
import { face, pool, type Db } from './db.ts';
import { JOINED, need, ROLES } from './rules.ts';
import { listRecentMilestones } from './milestones.ts';

export const TZ = 'Asia/Dhaka';
export const today = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now); // YYYY-MM-DD
export const yesterday = () => today(new Date(Date.now() - 864e5));
export { isAdmin, isCommittee };
/** Money records need a finance capability. */
export const seesMoney = (r: Who) => !!(can(r, 'payments.verify') || can(r, 'expense.approve'));

/** The member's own lists and preferences, as stored in users.progress. Unknown or missing fields fall back to empty. */
export type Progress = {
  base: { solved: number; done: number };
  solved: string[];
  done: string[];
  read: string[];
  flags: Record<string, boolean>;
  kv: Record<string, string>;
  checkin: string;
  /** Consecutive days checked in, ending on `checkin`. */
  run: number;
  /** Days checked in, ever. */
  days: number;
};
export function progress(raw: Partial<Progress> | null): Progress {
  const p = raw ?? {};
  return {
    base: { solved: p.base?.solved ?? 0, done: p.base?.done ?? 0 },
    solved: p.solved ?? [],
    done: p.done ?? [],
    read: p.read ?? [],
    flags: p.flags ?? {},
    kv: p.kv ?? {},
    checkin: p.checkin ?? '',
    run: p.run ?? (p.checkin ? 1 : 0),
    days: p.days ?? (p.checkin ? 1 : 0),
  };
}

const ROSTER = `json_build_object('id', id, 'no', member_no, 'name', name, 'handle', coalesce(nullif(cf_handle, ''), handle), 'cf_handle', nullif(coalesce(nullif(cf_handle, ''), handle), ''), 'batch', batch, 'dept', dept, 'squad', squad, 'role', title, 'is_alumni', role = 'alumni', 'rating', coalesce(cf_rating, rating), 'cf_rating', coalesce(cf_rating, nullif(rating, 0)), 'peak', peak,
  'solved', greatest(problems_solved, solved), 'problems_solved', greatest(problems_solved, solved), 'avatar_url', case when avatar_key is null then avatar_url else '/api/avatars/' || id || '?v=' || avatar_key end, 'streak', greatest(current_streak, streak), 'current_streak', greatest(current_streak, streak), 'contests_participated', contests_participated, 'helper', helper, 'skills', skills, 'xp', solved * xp_rate('cfSolved', ${XP_DEFAULTS.cfSolved}) + vj_solved * xp_rate('vjSolved', ${XP_DEFAULTS.vjSolved}) + streak * xp_rate('streakDay', ${XP_DEFAULTS.streakDay}) + helper * xp_rate('helper', ${XP_DEFAULTS.helper}), 'roleKey', role, 'post', post, 'email', email, 'suspended', suspended, 'system', system, 'pending', not ${JOINED()},
  'seen', (select max(s.last_seen_at) from sessions s where s.user_id = id))`;
const EXPENSE = `json_build_object('id', 'EXP-' || e.id, 'by', e.by, 'name', w.name, 'what', e.what, 'amount', e.amount, 'event', e.event, 'status', e.status,
  'at', e.created_at, 'decidedAt', e.decided_at, 'decidedBy', (select d.name from users d where d.id = e.decided_by))`;
// A challenge's solvers: the first ten since it was posted, ten from before, the member, and the two totals.
const SOLVER = `cf_solves s join users su on su.id = s.user_id where s.problem = ch.problem and not su.system and not su.suspended`;
// counts.solved is shown for the fixed starter sheet only, so only its problems are counted.
const CORE_IDS = sheet.map((p) => p.id);
const MINE = `
select u.email, u.progress, to_char(u.created_at at time zone '${TZ}', 'YYYY-MM-DD') as joined, to_char(u.post_since, 'YYYY-MM-DD') as post_since,
  (select coalesce(json_agg(json_build_object('id', e.id, 'title', e.title, 'fee', e.fee, 'date', to_char(e.starts_at at time zone '${TZ}', 'YYYY-MM-DD')) order by e.starts_at), '[]')
    from event_entries x join club_events e on e.id = x.event_id where x.user_id = $1 and x.role_id is null and x.status = 'approved' and e.fee > 0) as fee_events,
  u.vjudge_handle, u.vj_solved, u.judge_synced_at, nullif(coalesce(nullif(u.cf_handle, ''), u.handle), '') as cf_handle,
  (select coalesce(json_object_agg(post, roles), '{}') from post_roles) as post_roles, (select ${ROSTER} from users m where m.id = u.id) as me,
  (select coalesce(json_agg(distinct event_id), '[]') from event_entries where user_id = $1 and role_id is null and status = 'approved') as reg,
  (select coalesce(json_agg(key), '[]') from attendance where user_id = $1) as present,
  (select coalesce(json_agg(c.problem), '[]') from cf_solves c where c.user_id = $1 and u.progress->'solved' ? c.problem) as verified,
  (select coalesce(json_object_agg(poll_id, option), '{}') from votes where user_id = $1) as votes,
  (select coalesce(json_agg(target), '[]') from reactions where user_id = $1) as kudos,
  (select coalesce(json_object_agg(invoice_id, j), '{}') from (select distinct on (invoice_id) invoice_id,
      json_build_object('trx', trx, 'via', via, 'status', status, 'id', id, 'amount', amount, 'label', label, 'at', created_at, 'decided_at', decided_at, 'note', note) j
    from payments where user_id = $1 order by invoice_id, (status <> 'rejected') desc, id desc) x) as pay,
  (select count(*)::int from announcements where user_id = $1) as posts,
  (select count(*)::int from feed_posts where user_id = $1) as feed_posts,
  (select coalesce(sum(least(daily, xp_rate('feedUpvoteDailyCap', ${XP_DEFAULTS.feedUpvoteDailyCap}))), 0)::int from (select date_trunc('day', v.created_at at time zone '${TZ}') d, count(*) daily from feed_votes v join feed_posts fp on fp.id = v.post_id where fp.user_id = $1 and v.user_id <> $1 and v.value = 1 group by 1) x) as feed_upvotes,
  (select count(*)::int from ideas where user_id = $1) as ideas_count,
  (select count(*)::int from wiki_suggestions where by = $1 and status = 'merged') as wiki_merged,
  (select coalesce(json_object_agg(page, value), '{}') from wiki_votes where user_id = $1) as wiki_votes,
  ((select count(*) from reactions where user_id = $1) + (select count(*) from milestone_kudos where user_id = $1))::int as kudos_given,
  u.solved as j_solved, u.vj_solved as j_vj, u.streak as j_streak, u.helper as j_helper,
  (select points from xp_snapshot where user_id = $1) as xp_snap,
  (select count(*)::int from idea_interests where user_id = $1 and status = 'accepted') as accepted_interests,
  (select count(*)::int from (
      select 1 from reactions where target = 'member:' || $1
      union all select 1 from ideas i join reactions r on r.target = 'idea:' || i.id where i.user_id = $1
      union all select 1 from milestone_kudos mk join milestones m on m.id = mk.milestone_id where m.user_id = $1 and mk.user_id <> $1
    ) k) as kudos_received,
  (select coalesce(json_agg(json_build_object(
      'milestoneId', mk.milestone_id, 'userId', mk.user_id, 'from', g.name,
      'type', m.type, 'toValue', m.to_value, 'at', mk.created_at
    ) order by mk.created_at desc), '[]'::json)
     from milestone_kudos mk
     join milestones m on m.id = mk.milestone_id
     join users g on g.id = mk.user_id
     where m.user_id = $1 and mk.user_id <> $1) as milestone_kudos_inbox,
  (select coalesce(json_agg(json_build_object('id', x.id, 'eventId', x.event_id, 'title', e.title, 'role', r.title, 'reason', x.reason, 'at', x.at) order by x.id desc), '[]')
     from event_entries x join club_events e on e.id = x.event_id left join event_roles r on r.id = x.role_id
     where x.user_id = $1 and x.status = 'rejected') as declined_entries,
  (select json_build_object('id', r.id::text, 'status', r.status, 'changes', r.changes, 'note', r.note, 'reason', r.reason, 'at', coalesce(r.decided_at, r.created_at))
     from profile_requests r where r.user_id = $1 and (r.status = 'pending' or (r.status in ('approved','rejected') and r.decided_at > now() - interval '14 days'))
     order by r.id desc limit 1) as profile_request,
  (select coalesce(json_agg(json_build_object('id', r.id::text, 'status', r.status, 'note', r.note, 'reason', r.reason,
      'changes', case when r.changes ? 'avatar_url' and r.changes->>'avatar_url' is not null
        then jsonb_set(r.changes, '{avatar_url}', 'true') else r.changes end,
      'at', r.created_at, 'decidedAt', r.decided_at, 'decidedBy', d.name) order by r.id desc), '[]')
     from (select * from profile_requests where user_id = $1 order by id desc limit 20) r
     left join users d on d.id = r.decided_by) as profile_history,
  (select json_build_object('n', count(*)::int, 'at', max(created_at)) from finance_messages
     where member = $1 and from_user is distinct from $1 and read_at is null) as fmsg_replies,
  (select json_build_object('n', count(*)::int, 'at', max(created_at)) from finance_messages
     where from_user = member and read_at is null) as fmsg_waiting,
  (select coalesce(json_agg(json_build_object('id', p.from_user || ':' || p.kind || ':' || p.ref, 'kind', p.kind, 'from', f.name, 'at', p.at) order by p.at desc), '[]') from pings p join users f on f.id = p.from_user where p.to_user = $1 and p.kind = 'invite' and p.ref like 'team:%') as team_invites,
  (select coalesce(json_agg(json_build_object('ideaId', ii.idea_id, 'userId', ii.user_id, 'from', w.name, 'title', i.title, 'at', ii.created_at) order by ii.created_at desc), '[]')
     from idea_interests ii join ideas i on i.id = ii.idea_id join users w on w.id = ii.user_id where i.user_id = $1 and ii.status = 'pending') as incoming_interests,
  (select coalesce(json_agg(json_build_object('ideaId', ii.idea_id, 'status', ii.status, 'title', i.title, 'at', ii.decided_at) order by ii.decided_at desc), '[]')
     from idea_interests ii join ideas i on i.id = ii.idea_id where ii.user_id = $1 and ii.status <> 'pending') as decided_interests,
  (select coalesce(json_agg(${EXPENSE} order by e.id desc), '[]') from (select * from expenses where by = $1 order by id desc limit 200) e join users w on w.id = e.by) as my_exp,
  (select coalesce(json_agg(json_build_object('id', ch.id, 'problem', ch.problem, 'name', ch.name, 'rating', ch.rating,
      'by', ch.by, 'at', ch.at,
      'solvers', (select coalesce(json_agg(json_build_object('id', x.user_id, 'at', x.at) order by x.at nulls last), '[]') from (
          (select s.user_id, s.at from ${SOLVER} and s.at >= ch.at order by s.at limit 10)
          union (select s.user_id, s.at from ${SOLVER} and (s.at < ch.at or s.at is null) order by s.at nulls last limit 10)
          union (select s.user_id, s.at from cf_solves s where s.problem = ch.problem and s.user_id = $1)) x),
      'since', (select count(*)::int from ${SOLVER} and s.at >= ch.at),
      'earlier', (select count(*)::int from ${SOLVER} and (s.at < ch.at or s.at is null))) order by ch.at desc), '[]')
     from (select * from challenges where at > now() - interval '30 days' order by at desc limit 30) ch) as challenges,
  (select coalesce(json_agg(json_build_object('id', q.id, 'question', q.question, 'options', q.options,
      'picked', a.selected_index, 'answer', case when a.member_id is not null then q.correct_index end,
      'why', case when a.member_id is not null then q.explanation end,
      'clubRight', case when a.member_id is not null then (select round(100.0 * count(*) filter (where x.is_correct) / nullif(count(*), 0))::int
        from learning_quiz_answers x where x.quiz_date = d.quiz_date and x.question_id = q.id) end) order by d.position), '[]')
     from learning_quiz_daily_picks d join learning_quiz_questions q on q.id = d.question_id
     left join learning_quiz_answers a on a.member_id = $1 and a.quiz_date = d.quiz_date and a.question_id = q.id
     where d.quiz_date = (now() at time zone '${TZ}')::date) as quiz,
  (select coalesce(json_agg(distinct x.quiz_date::text), '[]') from learning_quiz_answers x
     where x.member_id = $1 and x.quiz_date > (now() at time zone '${TZ}')::date - 60) as quiz_days
from users u where u.id = $1 and not u.suspended`;
// The club-wide part of the state: the same for every member, so it is computed once and kept briefly.
const SHARED = `
select
  (select coalesce(json_object_agg(key, n), '{}') from (select key, count(*)::int n from attendance where key like 'vol:%' group by 1) x) as c_vol,
  (select coalesce(json_agg(json_build_array(poll_id, option, n)), '[]') from (select poll_id, option, count(*)::int n from votes where poll_id in (select 'poll:' || id from club_polls order by id desc limit 50) group by 1, 2) x) as c_votes,
  (select coalesce(json_object_agg(pid, n), '{}') from (select pid, count(*)::int n from users, jsonb_array_elements_text(coalesce(progress -> 'solved', '[]')) pid where not system and not suspended and pid = any($1::text[]) group by 1) x) as c_solved,
  (select coalesce(json_object_agg(announcement_id, n), '{}') from (select announcement_id, count(*)::int n from announcement_reads where announcement_id in (select 'an:' || id from announcements order by id desc limit 50) group by 1) x) as c_ann_reads,
  (select count(*)::int from users where role = 'alumni' and not system and not suspended) as c_alumni,
  (select count(*)::int from users where not system and not suspended) as c_people,
  (select coalesce(json_agg(json_build_object('id', h.id, 'name', h.name, 'helper', h.helper, 'solved', greatest(h.problems_solved, h.solved),
      'avatar_url', ${face('h')}) order by h.helper desc, h.rating desc, h.id), '[]')
     from (select * from users where not system and not suspended order by helper desc, rating desc, id limit 5) h) as top_helpers,
  (select count(*)::int from alumni_jobs where (source = 'manual' or fetched_at > now() - interval '30 days') and (deadline is null or deadline >= current_date)) as c_jobs,
  (select count(*)::int from interview_topics) as c_prep_topics,
  (select count(*)::int from blog_posts where status = 'published') as c_blogs,
  (select json_build_object('week', w::text, 'next', (w + 7)::text, 'teams', coalesce((
      select json_agg(json_build_object('by', f.id, 'week', substr(kv.k, 9), 'picks', kv.v))
      from users f, jsonb_each_text(coalesce(f.progress->'kv', '{}')) kv(k, v)
      where kv.k like 'fantasy:%' and substr(kv.k, 9) >= (w - 7)::text and not f.system and not f.suspended), '[]'))
     from (select date_trunc('week', now() at time zone '${TZ}')::date as w) wk) as fantasy,
  (select coalesce(json_agg(json_build_object('id', sh.id, 'kind', sh.kind, 'title', sh.title, 'note', sh.note, 'week', sh.week, 'by', w.name, 'at', sh.at,
      'problems', (select coalesce(json_agg(pr || jsonb_build_object('club', (select count(*)::int from cf_solves cs join users cu on cu.id = cs.user_id
          where cs.problem = pr->>'id' and not cu.system and not cu.suspended),
        'solvers', (select coalesce(json_agg(v.user_id), '[]') from (select cs.user_id from cf_solves cs join users cu on cu.id = cs.user_id
          where cs.problem = pr->>'id' and not cu.system and not cu.suspended order by cu.name limit 3) v)) order by o), '[]') from jsonb_array_elements(sh.problems) with ordinality x(pr, o)),
      'board', case when sh.kind = 'weekly' then (select coalesce(json_agg(json_build_object('id', b.user_id, 'n', b.n) order by b.n desc, b.user_id), '[]')
        from (select cs.user_id, count(*)::int n from cf_solves cs join users cu on cu.id = cs.user_id
          where cs.problem in (select jsonb_array_elements(sh.problems)->>'id') and not cu.system and not cu.suspended group by cs.user_id) b) else '[]'::json end)
      order by sh.kind = 'weekly' desc, sh.at desc), '[]')
     from sheets sh left join users w on w.id = sh.by
     where sh.kind = 'custom' or sh.week = (select max(week) from sheets)) as sheets,
  (select coalesce(json_agg(json_build_object(
      'id', 'an:' || a.id, 'user_id', a.user_id, 'title', a.title, 'body_md', coalesce(a.body_md, ''), 'by', w.name,
      'by_role', w.title, 'by_solved', greatest(w.problems_solved, w.solved), 'by_avatar', ${face('w')},
      'at', a.created_at, 'edited_at', a.edited_at, 'pinned', a.pinned,
      'requires_ack', a.requires_ack,
      'read_count', (select count(*)::int from announcement_reads ar where ar.announcement_id = 'an:' || a.id)
    ) order by a.id desc), '[]')
     from (select * from announcements order by id desc limit 50) a join users w on w.id = a.user_id) as news,
  (select coalesce(json_agg(json_build_object('id', 'poll:' || p.id, 'user_id', p.user_id, 'q', p.question,
      'opts', p.options, 'by', w.name, 'at', p.created_at) order by p.id desc), '[]')
     from (select * from club_polls order by id desc limit 50) p join users w on w.id = p.user_id) as polls,
  (select coalesce(json_object_agg(key, value), '{}') from club) as club,
  (select coalesce(json_agg(json_build_object('id', w.id, 'title', w.title, 'cat', w.cat, 'body', w.body, 'rev', w.rev,
      'by', u.name, 'at', w.at, 'related', w.related,
      'up', (select count(*)::int from wiki_votes v where v.page = w.id and v.value = 1)) order by w.cat, w.title), '[]')
     from wiki_pages w left join users u on u.id = w.by) as wiki,
  (select coalesce(json_agg(json_build_object('id', c.id, 'title', c.title, 'instructor', c.instructor, 'weeks', c.duration_weeks,
      'description', c.description, 'url', c.url, 'at', c.created_at) order by c.created_at desc), '[]') from learning_courses c) as courses,
  (select coalesce(json_agg(json_build_object('id', b.member_id, 'right', b.r) order by b.r desc, b.t), '[]')
     from (select x.member_id, count(*) filter (where x.is_correct)::int r, max(x.answered_at) t from learning_quiz_answers x
       join users u on u.id = x.member_id and not u.system and not u.suspended
       where x.quiz_date = (now() at time zone '${TZ}')::date group by x.member_id) b) as quiz_board,
  (select coalesce(json_agg(u.id order by u.name), '[]') from users u
     where u.progress->'flags'->>'mock' = 'true' and not u.system and not u.suspended) as mockers`;
// $1 the member, $2 whether they review: their own last 60 days, plus every pending one for a reviewer.
const SUGGESTIONS = `
select coalesce(json_agg(json_build_object('id', g.id, 'title', g.title, 'why', g.why, 'problems', g.problems, 'by', w.name,
    'mine', g.by = $1, 'status', g.status, 'at', g.at, 'decidedAt', g.decided_at) order by g.at desc), '[]') as list
from sheet_suggestions g join users w on w.id = g.by
where (g.by = $1 and g.at > now() - interval '60 days') or ($2 and g.status = 'pending')`;
// Same shape for the wiki: $1 the member, $2 whether they review (full `wiki.edit`).
const WIKI_SUGGESTIONS = `
select coalesce(json_agg(json_build_object('id', g.id, 'page', g.page, 'title', p.title, 'kind', g.kind, 'body', g.body,
    'by', w.name, 'mine', g.by = $1, 'status', g.status, 'at', g.at, 'decidedAt', g.decided_at) order by g.at desc), '[]') as list
from wiki_suggestions g join users w on w.id = g.by join wiki_pages p on p.id = g.page
where (g.by = $1 and g.at > now() - interval '60 days') or ($2 and g.status = 'pending')`;
const QUIZ_BANK = `
select coalesce(json_agg(json_build_object('id', q.id, 'question', q.question, 'options', q.options, 'answer', q.correct_index,
    'why', q.explanation, 'today', exists (select 1 from learning_quiz_daily_picks d where d.question_id = q.id and d.quiz_date = (now() at time zone '${TZ}')::date))
  order by q.created_at desc), '[]') as bank
from learning_quiz_questions q`;
// The day's five, least recently used first. One statement: when two loads race, the loser's rows all collide
// on (quiz_date, position) and are dropped, so the day never mixes two sets.
const QUIZ_PICK = `
insert into learning_quiz_daily_picks (quiz_date, position, question_id)
select (now() at time zone '${TZ}')::date, row_number() over (), id from (
  select q.id from learning_quiz_questions q where q.is_active
  order by (select max(p.quiz_date) from learning_quiz_daily_picks p where p.question_id = q.id) asc nulls first, random()
  limit 5) x
where not exists (select 1 from learning_quiz_daily_picks where quiz_date = (now() at time zone '${TZ}')::date)
on conflict do nothing`;
const APPLICANT = `json_build_object('id', a.id::text, 'link', a.link_id, 'name', a.name, 'sid', a.sid, 'dept', a.dept, 'batch', a.batch,
      'email', a.email, 'phone', a.phone, 'cf', a.cf, 'why', a.why, 'answers', a.answers, 'src', a.src, 'status', a.status, 'reason', a.decline_reason,
      'decidedBy', d.name, 'photo', a.photo is not null, 'at', a.created_at)`;
const OFFICE = `
select
  case when $1 then (select coalesce(json_agg(json_build_object('id', 'PAY-' || p.id, 'name', u.name, 'label', p.label, 'amount', p.amount, 'via', p.via, 'paidTo', p.paid_to, 'trx', p.trx,
      'sender', left(p.sender, 3) || '••••' || right(p.sender, 4), 'status', p.status, 'mine', p.user_id = $6, 'at', p.created_at,
      'user', p.user_id, 'note', p.note, 'decidedBy', d.name, 'decidedAt', p.decided_at) order by (p.status <> 'pending'), case when p.status = 'pending' then p.id end, p.id desc), '[]')
    from (select * from payments order by (status <> 'pending'), id desc limit 500) p join users u on u.id = p.user_id left join users d on d.id = p.decided_by) end as queue,
  case when $2 then (select coalesce(json_agg(${EXPENSE} order by e.id desc), '[]') from (select * from expenses order by id desc limit 200) e join users w on w.id = e.by) end as expenses,
  case when $3 then (select coalesce(json_agg(${APPLICANT} order by a.id desc), '[]')
    from (select * from applications where status = 'pending' order by id desc limit 3) a left join users d on d.id = a.decided_by) end as latest,
  case when $3 then (select count(*)::int from applications where status = 'pending') end as applied,
  case when $3 then (select coalesce(json_agg(json_build_object('id', l.id, 'token', l.token, 'title', l.title, 'batch', l.batch, 'form', l.form,
      'closes', l.closes_at, 'open', l.closes_at > now(), 'by', w.name, 'at', l.created_at,
      'mail', case when l.mail_html is null then null else json_build_object('subject', l.mail_subject, 'html', l.mail_html) end,
      'pending', (select count(*) from applications x where x.link_id = l.id and x.status = 'pending')::int,
      'accepted', (select count(*) from applications x where x.link_id = l.id and x.status = 'accepted')::int,
      'declined', (select count(*) from applications x where x.link_id = l.id and x.status = 'declined')::int) order by l.id desc), '[]')
    from recruit_links l join users w on w.id = l.by) end as links,
  case when $4 then (select coalesce(json_agg(json_build_object('body', body, 'at', created_at) order by id desc), '[]') from (select * from messages where kind = 'suggest' order by id desc limit 100) m) end as suggestions,
  case when $5 then (select coalesce(json_agg(json_build_object('body', body, 'at', created_at) order by id desc), '[]') from (select * from messages where kind = 'feedback' order by id desc limit 100) m) end as feedback`;

// Real money movements: verified payments in, approved expenses out. The ledger rows only for finance roles.
const TERM = `with term as (select date_trunc('year', now() at time zone '${TZ}')
  + case when extract(month from now() at time zone '${TZ}') >= 7 then interval '6 months' else interval '0' end as since)`;
// The club's money, the same for everyone who sees it: built once per SHARED_TTL_MS (clubMoney).
const CLUB_MONEY = `
${TERM}
select
  (select coalesce(sum(amount), 0) from payments where status = 'verified')::int
    - (select coalesce(sum(amount), 0) from expenses where status = 'approved')::int as net,
  (select to_char(since, 'YYYY-MM-DD') from term) as since,
  (select coalesce(sum(amount), 0)::int from payments, term where status = 'verified' and created_at at time zone '${TZ}' >= since) as incoming,
  (select coalesce(sum(amount), 0)::int from expenses, term where status = 'approved' and created_at at time zone '${TZ}' >= since) as spent,
  (select coalesce(json_agg(json_build_object('date', to_char(e.created_at at time zone '${TZ}', 'YYYY-MM-DD'), 'what', e.what,
      'cat', e.category, 'amount', e.amount, 'by', u.name) order by e.created_at desc, e.id desc), '[]')
    from (select e.* from expenses e, term where e.status = 'approved' and e.created_at at time zone '${TZ}' >= since
      order by e.created_at desc, e.id desc limit 100) e left join users u on u.id = e.decided_by) as term_expenses,
  (select coalesce(json_agg(json_build_object('cat', category, 'amount', amount) order by amount desc), '[]') from (
    select e.category, sum(e.amount)::int amount from expenses e, term
    where e.status = 'approved' and e.created_at at time zone '${TZ}' >= since group by 1) x) as term_cats,
  (select json_agg(json_build_object('month', to_char(m, 'YYYY-MM'), 'in', coalesce(i.t, 0), 'out', coalesce(o.t, 0)) order by m)
    from generate_series(date_trunc('month', now() at time zone '${TZ}') - interval '5 months', date_trunc('month', now() at time zone '${TZ}'), interval '1 month') m
    left join (select date_trunc('month', created_at at time zone '${TZ}') mm, sum(amount)::int t from payments
      where status = 'verified' and created_at >= (date_trunc('month', now() at time zone '${TZ}') - interval '5 months') at time zone '${TZ}' group by 1) i on i.mm = m
    left join (select date_trunc('month', created_at at time zone '${TZ}') mm, sum(amount)::int t from expenses
      where status = 'approved' and created_at >= (date_trunc('month', now() at time zone '${TZ}') - interval '5 months') at time zone '${TZ}' group by 1) o on o.mm = m) as flow`;

// What each member sees of the club's records. $1 finance roles, $2 the member, $3 committee.
const MONEY = `
select
  case when $1 then (select coalesce(json_agg(x order by x.date desc, x.what), '[]') from (
    (select to_char(created_at at time zone '${TZ}', 'YYYY-MM-DD') as date, label || ' · PAY-' || id as what, 'Dues' as cat, amount as amt
      from payments where status = 'verified' order by id desc limit 100)
    union all
    (select to_char(created_at at time zone '${TZ}', 'YYYY-MM-DD'), what || ' · EXP-' || id, 'Expense', -amount
      from expenses where status = 'approved' order by id desc limit 100)) x) end as ledger,
  case when $1 then (select coalesce(json_agg(json_build_object('id', b.id, 'name', b.name, 'plan', b.plan,
      'spent', b.spent_before + (select coalesce(sum(amount), 0) from expenses e where e.status = 'approved' and e.event = b.name)) order by b.id), '[]')
    from budgets b) end as budgets,
  -- Waivers are no longer requested; ones already granted still settle their invoice.
  (select coalesce(json_agg(json_build_object('invoice', invoice_id, 'what', what, 'amount', amount, 'reason', reason, 'at', created_at)), '[]')
    from waiver_requests where user_id = $2 and status = 'waived') as waived,
  case when $3 then (select coalesce(json_agg(json_build_object('id', id, 'title', title, 'who', who, 'due', to_char(due, 'YYYY-MM-DD'), 'col', col, 'notes', notes) order by due nulls last, id), '[]')
    from committee_tasks) end as tasks,
  case when $3 then (select coalesce(json_agg(json_build_object('id', d.id, 'title', d.title, 'about', d.about, 'url', d.url, 'folder', d.folder, 'pinned', d.pinned, 'by', u.name, 'byId', d.created_by,
      'at', to_char(d.created_at at time zone '${TZ}', 'YYYY-MM-DD')) order by d.id desc), '[]')
    from documents d left join users u on u.id = d.created_by) end as docs,
  case when $3 then (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'holder', holder,
      'days', ((now() at time zone '${TZ}')::date - (held_since at time zone '${TZ}')::date)) order by id), '[]') from inventory) end as inventory`;

type Raw = Roster & {
  system: boolean;
  roleKey: Role;
  suspended: boolean;
  pending: boolean;
};

const ROSTER_ALL = `
select u.role, (select p.roles from post_roles p where p.post = u.post) as post_roles,
  (select coalesce(json_agg(${ROSTER} order by rating desc, id), '[]') from users) as members,
  -- Every kudos each member received: on their profile, their ideas and their milestones.
  (select coalesce(json_object_agg(owner, n), '{}') from (select owner, count(*)::int n from (
      select substr(r.target, 8) as owner from reactions r where r.target like 'member:%'
      union all
      select i.user_id from reactions r join ideas i on i.id = substr(r.target, 6)::int where r.target ~ '^idea:[0-9]{1,9}$'
      union all
      select m.user_id from milestone_kudos mk join milestones m on m.id = mk.milestone_id where mk.user_id <> m.user_id
    ) k group by owner) x) as kudos
from users u where u.id = $1 and not u.suspended`;

/**
 * The club roster as `userId` may see it, or null when the account is gone or suspended. It grows with the club,
 * so it is its own request (GET /v1/me/roster, revalidated by ETag) instead of part of every state payload.
 */
export async function loadRoster(db: Db, userId: string): Promise<Roster[] | null> {
  const row = (await db.query(ROSTER_ALL, [userId])).rows[0];
  if (!row) return null;
  const role = row.role as Role,
    admin = isAdmin([role, ...((row.post_roles as Role[] | null) ?? [])]),
    kudos = row.kudos as Record<string, number>;
  // The operator account is listed only for a Super Admin, who is the only one able to act on it.
  return (
    (row.members as Raw[])
      .filter((m) => (admin ? !m.system || role === 'super_admin' : !m.system && !m.suspended))
      // Emails only for the Super Admin, who appoints the President by email.
      .map(({ system: _s, roleKey, suspended, pending, email, seen, ...m }) => ({
        ...m,
        ...(kudos[m.id] ? { kudos: kudos[m.id] } : {}),
        ...(admin ? { roleKey, suspended, pending, seen } : {}),
        ...(role === 'super_admin' ? { email } : {}),
      }))
  );
}

// What is the same for every member (the roster, by what a role may see, and the club-wide part of the state) is
// built once and kept briefly, so a 304, a second member or a page view does not recompute it. Every action and
// judge sync clears it (forgetShared); other members' changes show within SHARED_TTL_MS. Up to STALE_MS old, a
// copy still answers at once while its rebuild runs: the first view after a quiet spell does not wait for it.
// shortcut: per-process cache, so another API instance can serve data up to STALE_MS old once; keep a version
// number in the database if the API runs on more than one instance.
const SHARED_TTL_MS = 10_000;
const STALE_MS = 60_000;
const kept = new Map<string, { at: number; v: Promise<unknown> }>();
let gen = 0;
export const forgetShared = () => void (gen++, kept.clear());

/** Club-wide `make(db)`, built once per SHARED_TTL_MS (never inside a transaction, which may hold uncommitted
 *  writes). Callers at the same moment share one build. */
function once<T>(key: string, db: Db, make: (db: Db) => Promise<T>): Promise<T> {
  if (db !== pool()) return make(db);
  const k = kept.get(key);
  const age = k ? Date.now() - k.at : Infinity;
  if (age <= SHARED_TTL_MS) return k!.v as Promise<T>;
  const g = gen;
  const v = make(db);
  const entry = { at: Date.now(), v };
  if (age <= STALE_MS) {
    k!.at = entry.at; // one rebuild at a time
    v.then(
      () => g === gen && kept.set(key, entry),
      () => {},
    );
    return k!.v as Promise<T>;
  }
  kept.set(key, entry);
  v.catch(() => kept.get(key) === entry && kept.delete(key));
  return v;
}

/** The club-wide money columns (CLUB_MONEY). */
const clubMoney = (db: Db) =>
  once('money', db, async (d) => (await d.query(CLUB_MONEY)).rows[0] as Record<string, unknown>);

/** The club-wide columns of the state. Never cached inside a transaction, which may hold uncommitted writes. */
const sharedState = (db: Db) =>
  once(
    'club',
    db,
    async (d) => (await d.query(SHARED, [CORE_IDS])).rows[0] as Record<string, unknown>,
  );

/** The roster response body and its ETag for `userId`'s view, or null when the account is gone or suspended. */
export async function rosterJson(db: Db, userId: string) {
  const who = (
    await db.query(
      `select u.role, (select p.roles from post_roles p where p.post = u.post) as post_roles
       from users u where u.id = $1 and not u.suspended`,
      [userId],
    )
  ).rows[0];
  if (!who) return null;
  // loadRoster's filter depends on exactly these two facts.
  const view =
    who.role === 'super_admin'
      ? 'super_admin'
      : isAdmin([who.role, ...((who.post_roles as Role[] | null) ?? [])])
        ? 'admin'
        : 'member';
  return once(`roster:${view}`, db, async (d) => {
    const body = JSON.stringify({ members: (await loadRoster(d, userId)) ?? [] });
    return { body, tag: `"${createHash('sha1').update(body).digest('base64url')}"` };
  });
}

/**
 * Everything `userId` may see, or null when the account is gone or suspended. `members` is empty unless
 * `roster` is set: clients load it from loadRoster.
 */
export async function loadState(
  db: Db,
  userId: string,
  { roster = false } = {},
): Promise<AppState | null> {
  await db.query(QUIZ_PICK);
  const mine = (await db.query(MINE, [userId])).rows[0];
  if (!mine) return null;
  const row = { ...mine, ...(await sharedState(db)) };
  const postRoles = row.post_roles as AppState['postRoles'],
    raw = row.me as Raw,
    // Permissions come from the member's own role plus what their post grants.
    roles: Role[] = [raw.roleKey, ...((raw.post && postRoles[raw.post]) || [])],
    role = raw.roleKey,
    p = progress(row.progress),
    committee = isCommittee(roles),
    admin = isAdmin(roles);
  const caps = {
    queue: !!can(roles, 'payments.verify'),
    exp: !!can(roles, 'expense.approve'),
    apps: !!can(roles, 'application.approve'),
    suggest: admin,
    feedback: !!can(roles, 'event.publish'),
  };
  const reviews = !raw.system && !!canFully(roles, 'sheet.curate');
  const sheetSuggestions: AppState['sheetSuggestions'] = (
    await db.query(SUGGESTIONS, [userId, reviews])
  ).rows[0].list;
  const wikiReviews = !raw.system && !!canFully(roles, 'wiki.edit');
  const wikiSuggestions: AppState['wikiSuggestions'] = (
    await db.query(WIKI_SUGGESTIONS, [userId, wikiReviews])
  ).rows[0].list;
  // Moderators (feed.moderate): how many feed posts wait on a decision.
  const reported: number = can(roles, 'feed.moderate')
    ? (await db.query(`select count(distinct post_id)::int n from feed_reports`)).rows[0].n
    : 0;
  const off = Object.values(caps).some(Boolean)
    ? (await db.query(OFFICE, [...Object.values(caps), userId])).rows[0]
    : {};

  const flags = { ...p.flags },
    kv = { ...p.kv },
    club = row.club as Record<string, unknown>,
    fees = feesOf({
      [FEE_KEYS.term]: club['kv:' + FEE_KEYS.term],
      [FEE_KEYS.post]: club['kv:' + FEE_KEYS.post],
    });
  for (const [k, v] of Object.entries(row.club as Record<string, unknown>)) {
    const [kind, key] = [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)];
    const everyone =
      (kind === 'flag' && (key === 'unfrozen' || key.startsWith('mod:'))) ||
      (kind === 'kv' &&
        (key === 'contests' || key === WALLETS_KEY || key === XP_KEY || key.startsWith('fee:')));
    if (!committee && !everyone) continue; // members see only what changes their own screens
    if (kind === 'flag') flags[key] = v === true;
    else kv[key] = String(v);
  }
  const expenses: Expense[] = off.expenses ?? [],
    decided = (list: Expense[]) =>
      Object.fromEntries(list.filter((e) => e.status !== 'pending').map((e) => [e.id, e.status]));
  const s: S = {
    role,
    roles,
    handle: row.cf_handle ?? '', // the account's column is the one copy officers and the member both write
    vjudge: row.vjudge_handle ?? '',
    vjSolved: row.vj_solved ?? 0,
    syncedAt: row.judge_synced_at ?? null,
    base: p.base,
    solved: p.solved,
    verified: row.verified,
    done: p.done,
    read: p.read,
    checkin: p.checkin === today(),
    run: p.checkin === today() || p.checkin === yesterday() ? p.run : 0,
    kudos: row.kudos,
    reg: row.reg,
    dues: raw.system
      ? []
      : duesFor(
          { joined: row.joined, postSince: row.post_since, alumni: role === 'alumni' },
          fees,
          row.fee_events,
          today(),
        ),
    present: row.present,
    votes: row.votes,
    pay: row.pay,
    posts: row.posts,
    feedPosts: row.feed_posts ?? 0,
    feedUpvotes: row.feed_upvotes ?? 0,
    ideasCount: row.ideas_count ?? 0,
    acceptedInterests: row.accepted_interests ?? 0,
    wikiMerged: row.wiki_merged ?? 0,
    kudosReceived: row.kudos_received ?? 0,
    checkins: p.days,
    kudosGiven: row.kudos_given ?? 0,
    flags,
    kv,
    queue: Object.fromEntries(
      (off.queue ?? []).map((q: { id: string; status: string }) => [q.id, q.status]),
    ),
    exp: decided(expenses),
  };

  const members = roster ? ((await loadRoster(db, userId)) ?? []) : [];
  const { pending: _p, ...me } = raw;

  const money = {
    ...(await clubMoney(db)),
    ...(await db.query(MONEY, [seesMoney(roles), userId, committee])).rows[0],
  };
  // A waiver granted before the feature was removed settles its invoice, unless a payment already did.
  for (const w of money.waived as {
    invoice: string;
    what: string;
    amount: number;
    reason: string;
    at: string;
  }[])
    if (!row.pay[w.invoice] || row.pay[w.invoice].status === 'rejected')
      row.pay[w.invoice] = {
        trx: '',
        via: 'Waiver',
        status: 'waived',
        id: 0,
        amount: w.amount,
        label: w.what,
        at: w.at,
        note: w.reason,
      };
  const office: Office = {};
  if (caps.queue) office.queue = off.queue;
  if (seesMoney(roles))
    office.fund = {
      accounts: [...data.accounts],
      ledger: [...money.ledger, ...data.ledger],
      budgets: money.budgets,
    };
  if (seesMoney(roles)) {
    // Each member's standing is its own query (duesMembers): at 5,000 members it is 1 MB.
    const { members, ...d } = await duesOf(db);
    const late = members.filter((m) => m.overdue > 0);
    office.dues = {
      ...d,
      overdue: late.length,
      owed: members.reduce((a, m) => a + m.owed, 0),
      since: late.map((m) => m.since!).sort()[0] ?? null,
    };
  }
  if (caps.exp) office.expenses = expenses;
  if (caps.apps) office.recruit = { links: off.links, pending: off.applied, latest: off.latest };
  if (caps.apps || caps.feedback) office.mail = await mailStatus(db);
  if (canFully(roles, 'member.editDetails'))
    office.profileRequests = (
      await db.query(
        // The new photo stays out of state (it is fetched on its own); `true` marks that there is one.
        `select r.id::text, r.user_id "user", u.name, r.note, r.created_at at,
           case when r.changes ? 'avatar_url' and r.changes->>'avatar_url' is not null
             then jsonb_set(r.changes, '{avatar_url}', 'true') else r.changes end changes,
           jsonb_build_object(${PROFILE_FIELDS.filter(([k]) => k !== 'avatar_url')
             .map(([k]) => `'${k}', u.${k}`)
             .join(', ')}, 'avatar_url', u.avatar_url is not null) current
         from profile_requests r join users u on u.id = r.user_id
         where r.status = 'pending' order by r.id limit 200`,
      )
    ).rows;
  if (caps.suggest) office.suggestions = off.suggestions;
  if (caps.feedback) office.feedback = off.feedback;
  if (
    (['application.approve', 'roles.assign', 'audit.view', 'data.export'] as const).some((c) =>
      can(roles, c),
    ) ||
    canFully(roles, 'member.editDetails')
  )
    office.people = await once('people', db, peopleSummary);
  if (committee)
    office.ops = {
      tasks: money.tasks,
      docs: money.docs,
      inventory: money.inventory,
    };

  // The inbox is derived from real records, so it can never claim something that did not happen.
  const inbox: AppState['inbox'] = [];
  for (const inv of s.dues) {
    const pay = row.pay[inv.id];
    if (!pay)
      inbox.push({
        id: `n:due:${inv.id}`,
        cat: 'Finance',
        text: `${inv.label}: ৳${inv.amount} is due on ${inv.due}`,
        href: '/club/finance',
        // Overdue (or due within three days) is urgent; otherwise it just waits on the member.
        tone: Date.parse(inv.due) - Date.now() < 3 * 864e5 ? 'urgent' : 'action',
      });
    else if (pay.status === 'rejected')
      inbox.push({
        id: `n:rej:${pay.id}`,
        cat: 'Finance',
        text: `Your payment for "${inv.label}" was rejected${pay.note ? `: ${pay.note}` : ''}. Submit it again.`,
        href: '/club/finance',
        at: pay.decided_at ?? pay.at,
        tone: 'urgent',
      });
    else if (pay.status === 'verified')
      inbox.push({
        id: `n:paid:${pay.id}`,
        cat: 'Finance',
        text: `Your payment for "${inv.label}" was verified.`,
        href: '/club/finance',
        at: pay.decided_at ?? pay.at,
        tone: 'good',
      });
  }
  for (const n of row.news as AppState['news'])
    inbox.push({
      id: n.id,
      cat: 'Announcement',
      text: `${n.by}: ${n.title}`,
      href: `/club/community/announcements?open=${encodeURIComponent(n.id)}`,
      at: n.at,
      tone: n.requires_ack ? 'action' : 'info',
    });
  // Messages to the treasurer: the member hears about replies; whoever verifies payments, about questions waiting.
  const replies = row.fmsg_replies as { n: number; at: string | null };
  if (replies.n)
    inbox.push({
      id: `n:fmsg:${replies.at}`,
      cat: 'Finance',
      text:
        replies.n > 1
          ? `The treasurer sent you ${replies.n} replies`
          : 'The treasurer replied to your message',
      href: '/club/finance#chat',
      at: replies.at,
      tone: 'action',
    });
  const asked = row.fmsg_waiting as { n: number; at: string | null };
  if (asked.n && canFully(roles, 'payments.verify'))
    inbox.push({
      id: `n:fmsgw:${asked.at}`,
      cat: 'Finance',
      text: `${asked.n} message${asked.n > 1 ? 's' : ''} from members waiting for a reply`,
      href: '/run/treasury/messages',
      at: asked.at,
      tone: 'action',
    });
  for (const g of row.team_invites as { id: string; from: string; at: string }[])
    inbox.push({
      id: `n:ping:${g.id}`,
      cat: 'Social',
      text: `${g.from} invited you to their ICPC team`,
      actions: [{ label: 'Join team', type: 'teamJoin', args: { from: g.id.split(':')[0] } }],
      href: '/train/icpc-teams',
      at: g.at,
      tone: 'action',
    });
  for (const ii of row.incoming_interests as {
    ideaId: number;
    userId: string;
    from: string;
    title: string;
    at: string;
  }[])
    inbox.push({
      id: `n:int:${ii.ideaId}:${ii.userId}`,
      cat: 'Community',
      text: `${ii.from} is interested in "${ii.title}"`,
      href: '/club/community/ideas',
      at: ii.at,
      tone: 'action',
      actions: (['accepted', 'declined'] as const).map((decision) => ({
        label: decision === 'accepted' ? 'Accept' : 'Decline',
        type: 'decideInterest',
        args: { ideaId: ii.ideaId, userId: ii.userId, decision },
      })),
    });
  for (const di of row.decided_interests as {
    ideaId: number;
    status: string;
    title: string;
    at: string | null;
  }[])
    inbox.push({
      id: `n:intd:${di.ideaId}:${di.status}`,
      cat: 'Community',
      text: `Your interest in "${di.title}" was ${di.status}`,
      href: '/club/community/ideas',
      at: di.at,
      tone: di.status === 'accepted' ? 'good' : 'info',
    });
  for (const mk of (row.milestone_kudos_inbox ?? []) as {
    milestoneId: number;
    userId: string;
    from: string;
    type: MilestoneType;
    toValue: string;
    at: string;
  }[]) {
    inbox.push({
      id: `n:mk:${mk.milestoneId}:${mk.userId}`,
      cat: 'Community',
      text: milestoneKudosNotification({
        giverName: mk.from,
        milestoneTitle: formatMilestoneTitle(mk.type, mk.toValue),
      }),
      href: '/club/community',
      at: mk.at,
      tone: 'good',
    });
  }
  for (const d of row.declined_entries as {
    id: number;
    eventId: string;
    title: string;
    role: string | null;
    reason: string | null;
    at: string;
  }[])
    inbox.push({
      id: `n:evdec:${d.id}`,
      cat: 'Events',
      text: `Your ${d.role ? `application for ${d.role} at` : 'registration for'} "${d.title}" was declined${d.reason ? `: ${d.reason}` : '.'}`,
      href: `/club/events/${d.eventId}`,
      at: d.at,
      tone: 'urgent',
    });
  if (reported)
    inbox.push({
      id: `n:reports:${reported}`,
      cat: 'Community',
      text: `${reported} reported post${reported > 1 ? 's' : ''} to review`,
      href: '/club/community',
      tone: 'action',
    });
  const toReview = sheetSuggestions.filter((g) => g.status === 'pending' && reviews);
  if (toReview.length)
    inbox.push({
      id: `n:sugg:${toReview[0]!.id}`,
      cat: 'Sheets',
      text: `${toReview.length} sheet suggestion${toReview.length > 1 ? 's' : ''} to review`,
      href: '/train/sheets/curated',
      at: toReview.at(-1)!.at,
      tone: 'action',
    });
  for (const g of sheetSuggestions)
    if (g.mine && g.decidedAt && Date.now() - Date.parse(g.decidedAt) < 14 * 864e5)
      inbox.push({
        id: `n:sugg-done:${g.id}`,
        cat: 'Sheets',
        text:
          g.status === 'published'
            ? `Your sheet “${g.title}” was published.`
            : `Your sheet suggestion “${g.title}” was declined.`,
        href: '/train/sheets/curated',
        at: g.decidedAt,
        tone: g.status === 'published' ? 'good' : 'info',
      });
  const wikiToReview = wikiSuggestions.filter((g) => g.status === 'pending' && wikiReviews);
  if (wikiToReview.length)
    inbox.push({
      id: `n:wsugg:${wikiToReview[0]!.id}`,
      cat: 'Wiki',
      text: `${wikiToReview.length} wiki suggestion${wikiToReview.length > 1 ? 's' : ''} to review`,
      href: '/club/wiki',
      at: wikiToReview.at(-1)!.at,
      tone: 'action',
    });
  for (const g of wikiSuggestions)
    if (g.mine && g.decidedAt && Date.now() - Date.parse(g.decidedAt) < 14 * 864e5)
      inbox.push({
        id: `n:wsugg-done:${g.id}`,
        cat: 'Wiki',
        text:
          g.status === 'merged'
            ? `Your suggestion on “${g.title}” was merged. Points added.`
            : `Your suggestion on “${g.title}” was declined.`,
        href: '/club/wiki',
        at: g.decidedAt,
        tone: g.status === 'merged' ? 'good' : 'info',
      });
  const pr = row.profile_request as ProfileRequest | null;
  if (pr && pr.status !== 'pending')
    inbox.push({
      id: `n:preq:${pr.id}`,
      cat: 'Profile',
      text:
        pr.status === 'approved'
          ? 'Your profile change was approved.'
          : `Your profile change was rejected: ${pr.reason}`,
      href: '/profile',
      at: pr.at,
      tone: pr.status === 'approved' ? 'good' : 'urgent',
    });
  if (office.profileRequests?.length)
    inbox.push({
      id: `n:preqs:${office.profileRequests[0]!.id}`,
      cat: 'Admin',
      text: `${office.profileRequests.length} profile change request${office.profileRequests.length > 1 ? 's' : ''} to review`,
      href: '/run/desk/profile-changes',
      at: office.profileRequests.at(-1)?.at ?? null,
      tone: 'action',
    });
  const waiting = (off.queue ?? []).filter((q: { status: string }) => q.status === 'pending');
  if (canFully(roles, 'payments.verify') && waiting.length)
    inbox.push({
      id: `n:queue:${waiting[0].id}`,
      cat: 'Finance',
      text: `${waiting.length} payment${waiting.length > 1 ? 's are' : ' is'} waiting for verification`,
      href: '/run/treasury',
      at: waiting.at(-1)?.at ?? null,
      tone: 'action',
    });
  const mineToDecide = expenses.filter(
    (e) =>
      e.by !== userId &&
      (e.status === 'sent to President'
        ? can(roles, 'expense.approve') === true
        : e.status === 'pending'),
  );
  if (mineToDecide.length)
    inbox.push({
      id: `n:exp:${mineToDecide[0]!.id}`,
      cat: 'Finance',
      text: `${mineToDecide.length} expense request${mineToDecide.length > 1 ? 's need' : ' needs'} a decision`,
      href: '/run/treasury/expenses',
      tone: 'action',
    });
  // Every applicant is its own query (applicants); the state has the count and the newest three pending.
  const applied = off.latest ?? [];
  if (applied.length)
    inbox.push({
      id: `n:app:${applied[0].id}`,
      cat: 'Admin',
      text: `${off.applied} application${off.applied > 1 ? 's' : ''} to review`,
      href: '/run/desk/recruit',
      at: applied[0].at ?? null,
      tone: 'action',
    });

  // New challenges from others in the last three days that this member has not solved yet.
  const open = (row.challenges as AppState['challenges']).filter(
    (c) =>
      c.by !== userId &&
      Date.parse(c.at) > Date.now() - 3 * 864e5 &&
      !c.solvers.some((x) => x.id === userId),
  );
  if (open.length)
    inbox.push({
      id: `n:ch:${open[0]!.id}`,
      cat: 'Arena',
      text:
        open.length > 1
          ? `${open.length} open challenges in the Arena`
          : `New challenge: ${open[0]!.name}`,
      href: '/play/arena',
      at: open[0]!.at,
      tone: 'info',
    });

  if (!raw.system) {
    const rates = xpRates(kv);
    const counts = {
      ...earnCounts(s, rates),
      ...judgeCounts({
        solved: row.j_solved,
        vjSolved: row.j_vj,
        streak: row.j_streak,
        helper: row.j_helper,
      }),
    };
    await recordXp(db, userId, row.xp_snap, counts, rates);
  }

  const votes: AppState['counts']['votes'] = {};
  for (const [poll, opt, n] of row.c_votes as [string, string, number][])
    (votes[poll] ??= {})[opt] = n;
  return {
    me: { ...me, email: row.email },
    s,
    members,
    counts: {
      vol: row.c_vol,
      votes,
      solved: row.c_solved,
      annReads: row.c_ann_reads,
      recentMilestones: await listRecentMilestones(db, userId),
      alumniCount: Number(row.c_alumni ?? 0),
      peopleCount: Number(row.c_people ?? 0),
      topHelpers: row.top_helpers,
      jobsCount: Number(row.c_jobs ?? 0),
      prepTopicsCount: Number(row.c_prep_topics ?? 0),
      blogsCount: Number(row.c_blogs ?? 0),
    },
    news: row.news,
    polls: row.polls,
    inbox,
    myExpenses: row.my_exp,
    term: {
      since: money.since,
      incoming: money.incoming,
      spent: money.spent,
      expenses: money.term_expenses,
      categories: money.term_cats,
      flow: money.flow,
    },
    // The seeded opening balance plus every verified payment, minus every approved expense.
    fundTotal: data.accounts.reduce((a, x) => a + x[1], 0) + money.net,
    office,
    profileRequest: (row.profile_request as ProfileRequest | null) ?? null,
    profileHistory: row.profile_history ?? [],
    sheets: row.sheets,
    sheetSuggestions,
    wiki: row.wiki,
    wikiVotes: row.wiki_votes,
    wikiSuggestions,
    fantasy: row.fantasy,
    challenges: row.challenges,
    postRoles,
    courses: row.courses,
    quiz: row.quiz,
    quizDays: row.quiz_days,
    quizBoard: row.quiz_board,
    mockers: row.mockers,
    quizBank: canFully(roles, 'learning.curate') ? (await db.query(QUIZ_BANK)).rows[0].bank : null,
  };
}

/** The admin dashboard's member counts: people only (no operator account, no alumni). */
async function peopleSummary(db: Db): Promise<PeopleSummary> {
  const rows = (
    await db.query(
      `select id, name, batch, suspended, not ${JOINED()} as pending,
         nullif(coalesce(nullif(cf_handle, ''), handle), '') is not null as linked,
         coalesce(cf_rating, nullif(rating, 0)) as rating, greatest(current_streak, streak) > 0 as daily
       from users where not system and role <> 'alumni' and id <> 'admin'
       order by coalesce(cf_rating, rating) desc, id`,
    )
  ).rows as {
    id: string;
    name: string;
    batch: number;
    suspended: boolean;
    pending: boolean;
    linked: boolean;
    rating: number | null;
    daily: boolean;
  }[];
  const active = rows.filter((m) => !m.suspended && !m.pending),
    linked = active.filter((m) => m.linked),
    rated = linked
      .map((m) => m.rating ?? 0)
      .filter((r) => r > 0)
      .sort((a, b) => a - b);
  const ranks = new Map<string, [number, string]>();
  for (const r of rated) {
    const k = rankFor(r);
    ranks.set(k.title, [(ranks.get(k.title)?.[0] ?? 0) + 1, k.color]);
  }
  const batches = new Map<number, number>();
  for (const m of active) batches.set(m.batch, (batches.get(m.batch) ?? 0) + 1);
  return {
    active: active.length,
    invited: rows.filter((m) => m.pending).length,
    suspended: rows.filter((m) => m.suspended).length,
    linked: linked.length,
    rated: rated.length,
    median: rated.length ? rated[Math.floor(rated.length / 2)]! : 0,
    daily: active.filter((m) => m.daily).length,
    ranks: [...ranks].map(([t, [n, c]]) => [t, n, c]),
    batches: [...batches].sort((a, b) => b[0] - a[0]),
    unlinked: active
      .filter((m) => !m.linked)
      .slice(0, 8)
      .map(({ id, name, batch }) => ({ id, name, batch })),
  };
}

/** Club-wide, so built once per SHARED_TTL_MS like the shared state. */
const duesOf = (db: Db) =>
  once('dues', db, async (d) => {
    const club = (await sharedState(d)).club as Record<string, unknown>;
    return duesSummary(
      d,
      feesOf({
        [FEE_KEYS.term]: club['kv:' + FEE_KEYS.term],
        [FEE_KEYS.post]: club['kv:' + FEE_KEYS.post],
      }),
    );
  });

/** Every applicant, pending first, for roles that decide applications (Run → Desk → Recruit). */
export async function applicants(db: Db, id: string) {
  const me = (await db.query(`select ${ROLES} from users where id = $1 and not suspended`, [id]))
    .rows[0];
  need(me && can(me.roles, 'application.approve'), 'Your role cannot review applications.');
  return (
    await db.query(`select coalesce(json_agg(${APPLICANT} order by (a.status <> 'pending'), a.id desc), '[]') list
      from (select * from applications order by (status <> 'pending'), id desc limit 1000) a left join users d on d.id = a.decided_by`)
  ).rows[0].list as Applicant[];
}

/** Every member's dues standing, for finance roles (Run → Treasury → Member dues). */
export async function duesMembers(db: Db, id: string) {
  const me = (await db.query(`select ${ROLES} from users where id = $1 and not suspended`, [id]))
    .rows[0];
  need(me && seesMoney(me.roles), 'Only finance roles see member dues.');
  return (await duesOf(db)).members;
}

/** Who is paid up for their current period, counted per account id over every live payment. */
async function duesSummary(db: Db, fees: { term: number; post: number }) {
  const people = (
    await db.query(
      `select id, name, member_no no, batch, to_char(created_at at time zone '${TZ}', 'YYYY-MM-DD') joined, to_char(post_since, 'YYYY-MM-DD') post_since
       from users where not system and not suspended and role <> 'alumni' and ${JOINED()}`,
    )
  ).rows as {
    id: string;
    name: string;
    no: string | null;
    batch: string | number | null;
    joined: string;
    post_since: string | null;
  }[];
  const live = new Map(
    (
      await db.query(
        `select user_id || ' ' || invoice_id k, status from payments where status <> 'rejected' and invoice_id ~ '^(TERM|POST)-'
         union all select user_id || ' ' || invoice_id, 'verified' from waiver_requests where status = 'waived'`,
      )
    ).rows.map((r: { k: string; status: string }) => [r.k, r.status]),
  );
  const t = today();
  const tally = (
    kind: 'TERM' | 'POST',
    fee: number,
    from: (u: (typeof people)[number]) => string | null,
  ) => {
    const r = { of: 0, paid: 0, waiting: 0, fee };
    if (!fee) return r;
    for (const u of people) {
      const start = from(u),
        cur = start && periods(start, t).at(-1);
      if (!cur) continue;
      r.of++;
      const st = live.get(`${u.id} ${kind}-${cur}`);
      if (st === 'verified') r.paid++;
      else if (st === 'pending') r.waiting++;
    }
    return r;
  };
  const gifts = (
    await db.query(
      `${TERM} select coalesce(sum(amount), 0)::int amount, count(*)::int count from payments, term
       where status = 'verified' and invoice_id like 'GIFT-%' and created_at at time zone '${TZ}' >= since`,
    )
  ).rows[0] as { amount: number; count: number };
  // Each member's standing across every billed period, so officers see who owes, how much and since when.
  const members: DuesMember[] = people.map((u) => {
    const bills = (
      [
        ['TERM', fees.term, u.joined],
        ['POST', fees.post, u.post_since],
      ] as const
    ).flatMap(([kind, fee, from]) =>
      fee && from
        ? periods(from, t).map((p) => {
            const st = live.get(`${u.id} ${kind}-${p}`);
            return {
              id: `${kind}-${p}`,
              fee,
              due: dueOf(p),
              status: (st === 'verified' ? 'paid' : st === 'pending' ? 'waiting' : 'unpaid') as
                'paid' | 'waiting' | 'unpaid',
            };
          })
        : [],
    );
    const unpaid = bills.filter((b) => b.status === 'unpaid');
    const overdue = unpaid.filter((b) => b.due < t);
    return {
      id: u.id,
      name: u.name,
      no: u.no,
      batch: u.batch === null ? null : String(u.batch),
      bills: bills.map(({ id, status, due }) => ({ id, status, due })),
      paid: bills.filter((b) => b.status === 'paid').length,
      waiting: bills.filter((b) => b.status === 'waiting').length,
      unpaid: unpaid.length,
      overdue: overdue.length,
      owed: unpaid.reduce((a, b) => a + b.fee, 0),
      since: overdue[0]?.due ?? null,
    };
  });
  return {
    term: tally('TERM', fees.term, (u) => u.joined),
    post: tally('POST', fees.post, (u) => u.post_since),
    gifts,
    members,
  };
}

type Snap = Record<string, [count: number, points: number]>;
/**
 * Writes what changed in a member's XP since the last look as history rows. The snapshot is swapped only if it is
 * still the one read, so two loads at once never write the same change twice. The first look records the XP
 * earned before history began, so the history always adds up to the total.
 */
async function recordXp(
  db: Db,
  userId: string,
  prev: Snap | null,
  counts: Partial<Record<string, number>>,
  rates: Record<string, number>,
) {
  const now: Snap = Object.fromEntries(
    Object.entries(counts).map(([k, n]) => [k, [n ?? 0, (n ?? 0) * (rates[k] ?? 0)]]),
  );
  const rows: [string, number, number, string | null][] = [];
  if (!prev) {
    for (const [k, [n, pts]] of Object.entries(now)) if (pts) rows.push([k, pts, n, 'start']);
    const made = await db.query(
      `insert into xp_snapshot (user_id, points) values ($1, $2) on conflict do nothing`,
      [userId, now],
    );
    if (!made.rowCount) return;
  } else {
    for (const k of new Set([...Object.keys(now), ...Object.keys(prev)])) {
      const [n1, p1] = now[k] ?? [0, 0],
        [n0, p0] = prev[k] ?? [0, 0];
      if (p1 !== p0) rows.push([k, p1 - p0, n1 - n0, n1 === n0 ? 'rate' : null]);
    }
    if (!rows.length) return;
    const swapped = await db.query(
      `update xp_snapshot set points = $2, at = now() where user_id = $1 and points = $3::jsonb`,
      [userId, now, prev],
    );
    if (!swapped.rowCount) return;
  }
  if (rows.length)
    await db.query(
      `insert into xp_history (user_id, kind, delta, count, note)
       select $1, * from unnest($2::text[], $3::int[], $4::int[], $5::text[])`,
      [
        userId,
        rows.map((x) => x[0]),
        rows.map((x) => x[1]),
        rows.map((x) => x[2]),
        rows.map((x) => x[3]),
      ],
    );
}

/** A page of this member's XP history, newest first, and where the total comes from now. */
export async function xpHistory(db: Db, userId: string, input: { before?: unknown }) {
  const before = Number(input.before);
  const items = (
    await db.query(
      `select id::int, kind, delta, count, note, at from xp_history
       where user_id = $1 and ($2::bigint is null or id < $2) order by id desc limit 51`,
      [userId, Number.isInteger(before) && before > 0 ? before : null],
    )
  ).rows;
  const snap = (await db.query(`select points from xp_snapshot where user_id = $1`, [userId]))
    .rows[0]?.points as Snap | undefined;
  return {
    items: items.slice(0, 50),
    more: items.length > 50,
    breakdown: Object.entries(snap ?? {}).map(([kind, [count, points]]) => ({
      kind,
      count,
      points,
    })),
  };
}
