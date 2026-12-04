// Finance → member questions to the treasurer. A member writes in their own thread; whoever fully verifies payments
// (the Treasurer, the Super Admin) replies; a role that only views payments (the President) can read the threads.
import { can, canFully } from '@fecpc/contracts';
import { Fail, type Db } from './db.ts';
import { audit, need, type Actor, type Handler, type In } from './rules.ts';

export type FinanceMessage = {
  id: number;
  mine: boolean;
  from: string;
  body: string;
  at: string;
  read: boolean;
};

const memberOf = (a: Actor, i: In) => (typeof i.member === 'string' && i.member ? i.member : a.id);

async function thread(c: Db, a: Actor, member: string): Promise<FinanceMessage[]> {
  return (
    await c.query(
      `select m.id::int, m.from_user = $2 as mine,
         case when m.from_user = m.member then u.name else coalesce(u.name, 'Treasurer') end as "from",
         m.body, m.created_at as at, m.read_at is not null as read
       from finance_messages m left join users u on u.id = m.from_user
       where m.member = $1 order by m.id desc limit 200`,
      [member, a.id],
    )
  ).rows.reverse() as FinanceMessage[];
}

/** Opening a thread reads what the other side sent. */
async function markRead(c: Db, member: string, asMember: boolean) {
  await c.query(
    `update finance_messages set read_at = now() where member = $1 and read_at is null and
       ${asMember ? 'from_user is distinct from member' : 'from_user = member'}`,
    [member],
  );
}

async function officerFor(c: Db, a: Actor, member: string) {
  need(can(a.roles, 'payments.verify'), 'Only the treasurer reads members’ messages.');
  const u = (await c.query(`select name from users where id = $1 and not system`, [member]))
    .rows[0];
  if (!u) throw new Fail(404, 'That member does not exist.');
  return u.name as string;
}

export const financeMessageHandlers: Record<string, Handler<unknown>> = {
  async financeMessage(c, a, _p, i) {
    need(!a.system, 'This is an operator account, not a member. It cannot do that.');
    const body = String(i.body ?? '')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .trim();
    if (!body || body.length > 1000)
      throw new Fail(400, 'Write a message of up to 1000 characters.');
    const member = memberOf(a, i);
    if (member !== a.id) {
      await officerFor(c, a, member);
      need(canFully(a.roles, 'payments.verify'), 'Only the treasurer replies to members.');
    }
    await c.query(`insert into finance_messages (member, from_user, body) values ($1, $2, $3)`, [
      member,
      a.id,
      body,
    ]);
    return thread(c, a, member);
  },
  /** Treasury → Member dues → Remind: one message per member, each with their own amount, in their thread. */
  async remindDues(c, a, _p, i) {
    need(canFully(a.roles, 'payments.verify'), 'Only the treasurer sends reminders.');
    const items = Array.isArray(i.items) ? (i.items as { member?: unknown; body?: unknown }[]) : [];
    if (!items.length || items.length > 300) throw new Fail(400, 'Pick between 1 and 300 members.');
    for (const x of items) {
      const body = String(x.body ?? '').trim();
      if (!body || body.length > 1000)
        throw new Fail(400, 'Write a message of up to 1000 characters.');
      const member = typeof x.member === 'string' ? x.member : '';
      await officerFor(c, a, member);
      await c.query(`insert into finance_messages (member, from_user, body) values ($1, $2, $3)`, [
        member,
        a.id,
        body,
      ]);
    }
    await audit(
      c,
      a,
      `sent dues reminders to ${items.length} member${items.length === 1 ? '' : 's'}`,
    );
  },
  async financeThread(c, a, _p, i) {
    const member = memberOf(a, i);
    if (member !== a.id) await officerFor(c, a, member);
    await markRead(c, member, member === a.id);
    return thread(c, a, member);
  },
  async financeThreads(c, a) {
    need(can(a.roles, 'payments.verify'), 'Only the treasurer reads members’ messages.');
    return (
      await c.query(
        `select m.member as id, u.name, last.body as last, last.created_at as at, last.from_user = m.member as "fromMember",
           count(*) filter (where m.from_user = m.member and m.read_at is null)::int as unread
         from finance_messages m join users u on u.id = m.member
         cross join lateral (select body, created_at, from_user from finance_messages l
           where l.member = m.member order by l.id desc limit 1) last
         group by m.member, u.name, last.body, last.created_at, last.from_user
         order by last.created_at desc limit 200`,
      )
    ).rows;
  },
};
