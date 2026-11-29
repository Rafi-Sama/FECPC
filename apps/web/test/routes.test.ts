import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPublic, legacyPath } from '../lib/routes.ts';

const go = (url: string) => {
  const u = new URL(url, 'http://x');
  return legacyPath(u.pathname, u.searchParams);
};

test('old /app links move to their new paths', () => {
  assert.equal(go('/app'), '/today');
  assert.equal(go('/app/'), '/today');
  assert.equal(go('/app/events/42'), '/club/events/42');
  assert.equal(go('/app/community?tab=ideas&post=3'), '/club/community/ideas?post=3');
  assert.equal(go('/app/community?tab=feed'), '/club/community');
  assert.equal(go('/app/career?tab=blogs&read=my-post'), '/club/alumni/blogs/my-post');
  assert.equal(go('/app/career?tab=jobs&job=7'), '/club/alumni/jobs/7');
  assert.equal(go('/app/career?tab=prep'), '/train/learn/interview-prep');
  assert.equal(go('/app/notifications'), '/inbox');
  assert.equal(go('/app/unknown'), '/today');
  assert.equal(go('/apply/abc'), null);
  assert.equal(go('/application'), null);
});

test('only the public pages are public', () => {
  for (const p of ['/', '/login', '/events', '/apply/tok', '/verify']) assert.ok(isPublic(p), p);
  for (const p of ['/today', '/club/events', '/run/admin', '/eventsx', '/nope'])
    assert.ok(!isPublic(p), p);
});
