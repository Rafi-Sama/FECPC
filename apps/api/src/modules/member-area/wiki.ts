// The wiki. Holders of full `wiki.edit` (Secretary, President) write pages; any member suggests an edit, and a
// reviewer gives points for it (merged: XP for the suggester) or declines it. Reading is the `toggle` on `done`.
import { canFully } from '@fecpc/contracts';
import { Fail, type Db } from './db.ts';
import { audit, need, pick, posInt, type Actor, type Handler } from './rules.ts';

const CATS = ['Contests', 'Practice', 'Setup', 'Club'] as const;
const KINDS = ['Fix', 'Add', 'Out of date'] as const;
const OPEN = 5;

const editor = (a: Actor) =>
  need(!a.system && canFully(a.roles, 'wiki.edit'), 'Only the Secretary or President can do that.');
const text = (v: unknown, min: number, max: number, what: string) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max)
    throw new Fail(400, `${what} must be ${min} to ${max} characters.`);
  return s;
};

/** Whether `id` (`wiki:<page>`) is a real page, for the `done` list. */
export const isWikiPage = async (c: Db, id: string) =>
  id.startsWith('wiki:') &&
  !!(await c.query(`select 1 from wiki_pages where id = $1`, [id.slice(5)])).rowCount;

export const wikiHandlers: Record<string, Handler> = {
  /** Creates a page (no `id`) or saves a new revision of one. `body` is one paragraph per line. */
  async wikiSave(c, a, _p, i) {
    editor(a);
    const title = text(i.title, 2, 80, 'The title'),
      cat = pick(i.cat, CATS, 'category'),
      body = String(i.body ?? '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
    if (!body.length || body.length > 40 || body.some((l) => l.length > 600))
      throw new Fail(400, 'Write 1 to 40 paragraphs, each up to 600 characters.');
    // Related pages: up to 5 real ones (the page itself is dropped below).
    const asked = Array.isArray(i.related) ? i.related.map(String).slice(0, 5) : [];
    const related: string[] = (
      await c.query(`select id from wiki_pages where id = any($1::text[])`, [asked])
    ).rows.map((r) => r.id);
    if (i.id === undefined || i.id === null) {
      const id = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);
      if (id.length < 2) throw new Fail(400, 'Give the title a few letters or digits.');
      const r = await c.query(
        `insert into wiki_pages (id, title, cat, body, by, related) values ($1, $2, $3, $4, $5, $6) on conflict do nothing`,
        [id, title, cat, JSON.stringify(body), a.id, related],
      );
      if (!r.rowCount) throw new Fail(409, 'A page with that title already exists.');
      await audit(c, a, `added wiki page "${title}"`);
      return `Added “${title}”.`;
    }
    const r = await c.query(
      `update wiki_pages set title = $2, cat = $3, body = $4, by = $5, related = $6, rev = rev + 1, at = now() where id = $1 returning rev`,
      [String(i.id), title, cat, JSON.stringify(body), a.id, related.filter((x) => x !== i.id)],
    );
    if (!r.rowCount) throw new Fail(404, 'That page does not exist.');
    await audit(c, a, `edited wiki page "${title}" (rev ${r.rows[0].rev})`);
    return `Saved rev ${r.rows[0].rev}.`;
  },
  /** Removes a page with its votes and suggestions. Members who read it keep that XP. */
  async wikiDelete(c, a, _p, i) {
    editor(a);
    const r = await c.query(`delete from wiki_pages where id = $1 returning title`, [String(i.id)]);
    if (!r.rowCount) throw new Fail(404, 'That page does not exist.');
    await c.query(`update wiki_pages set related = array_remove(related, $1)`, [String(i.id)]);
    await audit(c, a, `deleted wiki page "${r.rows[0].title}"`);
    return `Deleted “${r.rows[0].title}”.`;
  },
  /** "Was this useful?": 1, -1, or 0 to take the vote back. Earns no XP. */
  async wikiVote(c, a, _p, i) {
    need(!a.system, 'This is an operator account, not a member. It cannot do that.');
    const v = Number(i.value);
    if (![1, -1, 0].includes(v)) throw new Fail(400, 'Vote 1, -1 or 0.');
    const page = String(i.page);
    need(
      (await c.query(`select 1 from wiki_pages where id = $1`, [page])).rowCount,
      'That page does not exist.',
    );
    if (v === 0)
      await c.query(`delete from wiki_votes where page = $1 and user_id = $2`, [page, a.id]);
    else
      await c.query(
        `insert into wiki_votes values ($1, $2, $3) on conflict (page, user_id) do update set value = excluded.value`,
        [page, a.id, v],
      );
  },
  async wikiSuggest(c, a, _p, i) {
    need(!a.system, 'This is an operator account, not a member. It cannot do that.');
    const kind = pick(i.kind, KINDS, 'kind'),
      body = text(i.body, 5, 1000, 'The suggestion');
    need(
      (await c.query(`select 1 from wiki_pages where id = $1`, [String(i.page)])).rowCount,
      'That page does not exist.',
    );
    const open = (
      await c.query(
        `select count(*)::int n from wiki_suggestions where by = $1 and status = 'pending'`,
        [a.id],
      )
    ).rows[0].n;
    if (open >= OPEN)
      throw new Fail(429, `You have ${OPEN} suggestions waiting. Wait for a review first.`);
    await c.query(`insert into wiki_suggestions (page, by, kind, body) values ($1, $2, $3, $4)`, [
      String(i.page),
      a.id,
      kind,
      body,
    ]);
    return 'Suggestion sent. The Secretary or President will review it.';
  },
  /** `decision`: 'merge' gives the suggester points; 'decline' gives none. Each suggestion is decided once. */
  async wikiReview(c, a, _p, i) {
    editor(a);
    const merge = pick(i.decision, ['merge', 'decline'] as const, 'decision') === 'merge';
    const g = (
      await c.query(
        `update wiki_suggestions set status = $2, decided_by = $3, decided_at = now()
         where id = $1 and status = 'pending' and by <> $3 returning by`,
        [posInt(i.id, 'suggestion'), merge ? 'merged' : 'declined', a.id],
      )
    ).rows[0];
    // Never your own: points for it would be XP you gave yourself.
    if (!g)
      throw new Fail(404, 'That suggestion is your own, was already reviewed, or does not exist.');
    await audit(c, a, `${merge ? 'merged' : 'declined'} ${g.by}'s wiki suggestion #${i.id}`);
    return merge ? 'Points given.' : 'Suggestion declined.';
  },
};
