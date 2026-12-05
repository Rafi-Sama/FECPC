// Run → Workspace → Reports: the club's year in numbers. Read-only, committee only, every figure from the database.
import { isCommittee, type AnnualReport } from '@fecpc/contracts';
import { Fail, type Db } from './db.ts';
import { JOINED, need, ROLES } from './rules.ts';
import { TZ } from './state.ts';

/** The year (club time) of a timestamp column. */
const Y = (col: string) => `extract(year from ${col} at time zone '${TZ}')::int`;
/** A real, current member: signed in at least once, not an operator account, not alumni. */
const MEMBER = `not u.system and u.role <> 'alumni' and ${JOINED()}`;

export async function annualReport(db: Db, id: string, year: unknown): Promise<AnnualReport> {
  const me = (await db.query(`select ${ROLES} from users where id = $1`, [id])).rows[0];
  need(me && isCommittee(me.roles), 'Only the committee reads the club report.');
  const now = Number((await db.query(`select ${Y('now()')} as y`)).rows[0].y);
  const first = Number(
    (
      await db.query(
        `select coalesce(min(${Y('created_at')}), ${now}) as y from users where not system`,
      )
    ).rows[0].y,
  );
  const y = Number(year ?? now);
  if (!Number.isInteger(y) || y < first || y > now)
    throw new Fail(400, 'Pick a year the club has data for.');
  const q = async <T>(sql: string, args: unknown[] = [y]) =>
    (await db.query(sql, args)).rows as T[];

  const [
    trend,
    members,
    contests,
    solvers,
    promotions,
    winners,
    icpc,
    events,
    money,
    alumni,
    officers,
  ] = await Promise.all([
    // One row per month of the year, up to this month: members by then, % of them active, problems solved.
    q<{ m: string; members: number; active: number; solves: number }>(
      `with m as (
           select gs as start, gs + interval '1 month' as stop
           from generate_series(make_date($1, 1, 1)::timestamp,
                                least(make_date($1, 12, 1)::timestamp, date_trunc('month', now() at time zone '${TZ}')),
                                interval '1 month') gs),
         acts as (
           select x.user_id, x.at at time zone '${TZ}' as at from xp_history x
           union all select s.user_id, s.at at time zone '${TZ}' from cf_solves s)
         select to_char(m.start, 'Mon') as m,
           (select count(*)::int from users u where ${MEMBER} and u.created_at at time zone '${TZ}' < m.stop) as members,
           (select count(distinct a.user_id)::int from acts a join users u on u.id = a.user_id
             where ${MEMBER} and a.at >= m.start and a.at < m.stop) as active,
           (select count(*)::int from cf_solves s join users u on u.id = s.user_id
             where not u.system and s.at at time zone '${TZ}' >= m.start and s.at at time zone '${TZ}' < m.stop) as solves
         from m order by m.start`,
    ),
    q<{
      total: number;
      joined: number;
      suspended: number;
      alumni: number;
      active: number;
      by_batch: { batch: number; n: number }[];
      by_dept: { dept: string; n: number }[];
      by_squad: { squad: string; n: number }[];
    }>(
      `with mem as (select u.* from users u where ${MEMBER} and not u.suspended)
         select (select count(*)::int from mem) as total,
           (select count(*)::int from mem where ${Y('created_at')} = $1) as joined,
           (select count(*)::int from users u where not u.system and u.suspended) as suspended,
           (select count(*)::int from users u where not u.system and u.role = 'alumni') as alumni,
           (select count(distinct a.user_id)::int from (
              select user_id, at from xp_history union all select user_id, at from cf_solves) a
              join mem on mem.id = a.user_id where ${Y('a.at')} = $1) as active,
           (select coalesce(json_agg(b order by b.batch desc), '[]') from
              (select batch, count(*)::int n from mem group by 1) b) as by_batch,
           (select coalesce(json_agg(d order by d.n desc, d.dept), '[]') from
              (select dept, count(*)::int n from mem group by 1) d) as by_dept,
           (select coalesce(json_agg(s order by s.n desc, s.squad), '[]') from
              (select squad, count(*)::int n from mem group by 1) s) as by_squad`,
    ),
    // Rated Codeforces rounds the members sat this year, from the server's own sync.
    q<{ id: string; name: string; cid: number; contest: string; rank: number; delta: number }>(
      `select u.id, u.name, (c->>'id')::int as cid, c->>'name' as contest,
           (c->>'rank')::int as rank, coalesce((c->>'delta')::int, 0) as delta
         from users u cross join jsonb_array_elements(u.cf_contests) c
         where not u.system and ${Y(`to_timestamp((c->>'at')::bigint / 1000.0)`)} = $1`,
    ),
    q<{ id: string; name: string; n: number }>(
      `select u.id, u.name, count(*)::int n from cf_solves s join users u on u.id = s.user_id
         where not u.system and ${Y('s.at')} = $1 group by 1, 2 order by n desc, u.name`,
    ),
    q<{ id: string; name: string; to: string; at: string }>(
      `select u.id, u.name, m.to_value as to, to_char(m.created_at at time zone '${TZ}', 'YYYY-MM-DD') as at
         from milestones m join users u on u.id = m.user_id
         where m.type = 'rank_promotion' and not u.system and ${Y('m.created_at')} = $1
         order by m.created_at desc limit 20`,
    ),
    q<{ event: string; place: number; name: string }>(
      `select e.title as event, x.place, x.name from event_entries x join club_events e on e.id = x.event_id
         where x.place is not null and x.status = 'approved' and ${Y('e.starts_at')} = $1
         order by e.starts_at, x.place`,
    ),
    q<{ name: string; coach: string | null; members: string[] }>(
      `select t.name, c.name as coach,
           coalesce((select json_agg(u.name order by u.name) from icpc_members m join users u on u.id = m.user_id
             where m.team_id = t.id), '[]') as members
         from icpc_teams t left join users c on c.id = t.coach order by t.name`,
      [],
    ),
    q<AnnualReport['events']['list'][number] & { people: string[] }>(
      `select e.id, e.title, e.type, to_char(e.starts_at at time zone '${TZ}', 'YYYY-MM-DD') as date, e.status,
           (select count(*)::int from event_entries x where x.event_id = e.id and x.status = 'approved') as entries,
           (select coalesce(json_agg(distinct x.user_id), '[]') from event_entries x
             where x.event_id = e.id and x.status = 'approved') as people,
           (select round(avg(f.rating)::numeric, 1)::float from event_feedback f where f.event_id = e.id) as rating,
           (select count(*)::int from event_feedback f where f.event_id = e.id) as reviews,
           (select count(*)::int from event_certificates c where c.event_id = e.id) as certs
         from club_events e where e.status not in ('draft', 'cancelled') and ${Y('e.starts_at')} = $1
         order by e.starts_at`,
    ),
    q<{
      inflow: number;
      outflow: number;
      pending: number;
      by_month: { month: string; in: number; out: number }[];
      by_category: { category: string; total: number }[];
      by_source: { label: string; total: number; n: number }[];
      budgets: { name: string; plan: number; spent: number }[];
    }>(
      `with pay as (select * from payments where status = 'verified' and ${Y('created_at')} = $1),
              exp as (select *, coalesce(decided_at, created_at) as day from expenses
                      where status = 'approved' and ${Y('coalesce(decided_at, created_at)')} = $1)
         select (select coalesce(sum(amount), 0)::int from pay) as inflow,
           (select coalesce(sum(amount), 0)::int from exp) as outflow,
           (select count(*)::int from payments where status = 'pending') as pending,
           (select coalesce(json_agg(b order by b.k), '[]') from (
              select k, to_char(k, 'Mon') as month, sum(i)::int as in, sum(o)::int as out from (
                select date_trunc('month', created_at at time zone '${TZ}') k, amount i, 0 o from pay
                union all select date_trunc('month', day at time zone '${TZ}'), 0, amount from exp) z
              group by k) b) as by_month,
           (select coalesce(json_agg(c order by c.total desc), '[]') from (
              select category, sum(amount)::int total from exp group by 1) c) as by_category,
           (select coalesce(json_agg(s order by s.total desc), '[]') from (
              select label, sum(amount)::int total, count(*)::int n from pay group by 1 order by 2 desc limit 8) s) as by_source,
           (select coalesce(json_agg(b order by b.name), '[]') from (
              select b.name, b.plan, b.spent_before + coalesce((select sum(amount) from expenses e
                where e.status = 'approved' and e.event = b.name), 0)::int as spent from budgets b) b) as budgets`,
    ),
    q<{
      total: number;
      available: number;
      jobs: number;
      posts: number;
      companies: { company: string; n: number }[];
    }>(
      `select (select count(*)::int from users where not system and role = 'alumni') as total,
           (select count(*)::int from users where not system and role = 'alumni' and available_for_questions) as available,
           (select count(*)::int from alumni_jobs where ${Y('posted_at')} = $1) as jobs,
           (select count(*)::int from blog_posts where status = 'published' and ${Y('published_at')} = $1) as posts,
           (select coalesce(json_agg(c order by c.n desc, c.company), '[]') from (
              select company, count(*)::int n from alumni_jobs where ${Y('posted_at')} = $1
              group by 1 order by 2 desc, 1 limit 8) c) as companies`,
    ),
    q<{
      people: { id: string; name: string; role: string; post: string | null }[];
      tasks_done: { id: string; name: string; n: number }[];
      helpers: { id: string; name: string; n: number }[];
      docs: number;
    }>(
      `select
           (select coalesce(json_agg(p order by p.name), '[]') from (
              select id, name, role, nullif(post, 'member') as post from users
              where not system and not suspended and role not in ('member', 'alumni', 'super_admin')
                 or (not system and not suspended and post is not null and post <> 'member')) p) as people,
           (select coalesce(json_agg(t order by t.n desc, t.name), '[]') from (
              select u.id, u.name, count(*)::int n from committee_tasks t join users u on u.id = t.who
              where t.col = 'Done' and ${Y('t.created_at')} = $1 group by 1, 2 order by 3 desc limit 10) t) as tasks_done,
           (select coalesce(json_agg(h order by h.n desc, h.name), '[]') from (
              select u.id, u.name, count(*)::int n from xp_history x join users u on u.id = x.user_id
              where x.kind = 'helper' and not u.system and ${Y('x.at')} = $1 group by 1, 2 order by 3 desc limit 10) h) as helpers,
           (select count(*)::int from documents where ${Y('created_at')} = $1) as docs`,
    ),
  ]);

  // Contest figures: one row per member per round.
  const gains = new Map<string, { id: string; name: string; delta: number; rounds: number }>();
  for (const r of contests) {
    const g = gains.get(r.id) ?? { id: r.id, name: r.name, delta: 0, rounds: 0 };
    g.delta += r.delta;
    g.rounds += 1;
    gains.set(r.id, g);
  }
  const best = contests.reduce<(typeof contests)[number] | null>(
    (b, r) => (r.rank > 0 && (!b || r.rank < b.rank) ? r : b),
    null,
  );
  const m = members[0]!;
  const mo = money[0]!;
  const ev = events.map(({ people: _p, ...e }) => e);
  const rated = events.filter((e) => e.rating !== null);
  return {
    year: y,
    years: Array.from({ length: now - first + 1 }, (_, i) => now - i),
    trend: {
      months: trend.map((t) => t.m),
      members: trend.map((t) => t.members),
      active: trend.map((t) => (t.members ? Math.round((t.active / t.members) * 100) : 0)),
      solves: trend.map((t) => t.solves),
    },
    membership: {
      total: m.total,
      joined: m.joined,
      suspended: m.suspended,
      alumni: m.alumni,
      activeRate: m.total ? Math.round((m.active / m.total) * 100) : 0,
      byBatch: m.by_batch,
      byDept: m.by_dept,
      bySquad: m.by_squad,
    },
    contests: {
      rounds: new Set(contests.map((r) => r.cid)).size,
      entries: contests.length,
      contestants: gains.size,
      solved: solvers.reduce((n, s) => n + s.n, 0),
      best: best && { id: best.id, name: best.name, contest: best.contest, rank: best.rank },
      gains: [...gains.values()].sort((a, b) => b.delta - a.delta).slice(0, 8),
      solvers: solvers.slice(0, 10),
      promotions,
      winners,
      icpc,
    },
    events: {
      list: ev,
      entries: events.reduce((n, e) => n + e.entries, 0),
      people: new Set(events.flatMap((e) => e.people)).size,
      certs: events.reduce((n, e) => n + e.certs, 0),
      rating: rated.length
        ? Math.round(
            (rated.reduce((n, e) => n + e.rating! * e.reviews, 0) /
              rated.reduce((n, e) => n + e.reviews, 0)) *
              10,
          ) / 10
        : null,
    },
    money: {
      inflow: mo.inflow,
      outflow: mo.outflow,
      pending: mo.pending,
      byMonth: mo.by_month.map(({ month, in: i, out }) => ({ month, in: i, out })),
      byCategory: mo.by_category,
      bySource: mo.by_source,
      budgets: mo.budgets,
    },
    alumni: alumni[0]!,
    officers: {
      people: officers[0]!.people,
      tasksDone: officers[0]!.tasks_done,
      helpers: officers[0]!.helpers,
      docs: officers[0]!.docs,
    },
  };
}
