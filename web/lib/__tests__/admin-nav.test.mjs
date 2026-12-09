import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_ITEMS, activeAdminHref, actionLabel } from '../admin-nav.js';
import { nzDateTime, timeAgo } from '../dates.js';

test('admin nav: every page listed once', () => {
  const hrefs = ADMIN_ITEMS.map((i) => i.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  assert.ok(hrefs.includes('/admin/results/review'), 'Results review stays in the nav');
});

test('activeAdminHref: longest match wins, unknown falls back to Overview', () => {
  assert.equal(activeAdminHref('/admin'), '/admin');
  assert.equal(activeAdminHref('/admin/horses'), '/admin/horses');
  assert.equal(activeAdminHref('/admin/horses/merge'), '/admin/horses/merge');
  assert.equal(activeAdminHref('/admin/results/review/42'), '/admin/results/review');
  assert.equal(activeAdminHref('/admin/events/7/results'), '/admin/events');
  assert.equal(activeAdminHref('/admin/horsesx'), '/admin');
  assert.equal(activeAdminHref(null), '/admin');
});

test('actionLabel: audit codes read as words', () => {
  assert.equal(actionLabel('horse.merge'), 'Horse merge');
  assert.equal(actionLabel('user.profile.name'), 'User profile name');
  assert.equal(actionLabel('import_batch.undo'), 'Import batch undo');
  assert.equal(actionLabel(''), 'Change');
});

test('nzDateTime / timeAgo: NZ time, honest fallbacks', () => {
  assert.equal(nzDateTime('2026-11-30T21:22:00Z'), '1 Dec, 10:22');
  assert.equal(nzDateTime(null), '');
  const now = Date.parse('2026-12-01T00:00:00Z');
  assert.equal(timeAgo('2026-11-30T23:59:30Z', now), 'just now');
  assert.equal(timeAgo('2026-11-30T23:15:00Z', now), '45m ago');
  assert.equal(timeAgo('2026-11-30T21:00:00Z', now), '3h ago');
  assert.equal(timeAgo('2026-11-28T00:00:00Z', now), '3d ago');
  assert.equal(timeAgo('2026-11-01T00:00:00Z', now), '1 Nov 2026');
  assert.equal(timeAgo('nope', now), '');
});

test('actorName: drops the trailing user id', async () => {
  const { actorName } = await import('../admin-nav.js');
  assert.equal(actorName('Boss Media <fc669e85-ed41-41e1-b22f-88a695aeab16>'), 'Boss Media');
  assert.equal(actorName('anonymous'), 'a visitor');
  assert.equal(actorName(null), 'system');
});

test('detailText: readable, bounded', async () => {
  const { detailText } = await import('../admin-nav.js');
  assert.equal(detailText({ rows: 470, source: 'EVOEVENTS' }), 'rows 470 · source EVOEVENTS');
  assert.equal(detailText({ total_cents: 15600, ids: [1, 2], x: null, o: { a: 1 } }), 'total cents 15600 · ids 2 items · o {…}');
  assert.equal(detailText({ session: 'cs_test_a0U6gpUW0MazhHRply2ziBCvF3EvDWoFGbJiEYWux' }), 'session cs_test_a0U6gpUW0MazhHRply2ziBCvF3EvDWo…');
  assert.equal(detailText(null), '');
});

test('isConsoleActivity: hides Boss Media actions from the EQIndex overview', async () => {
  const { isConsoleActivity } = await import('../admin-nav.js');
  for (const a of ['merch.order.paid', 'buyer.logo.upload', 'moments.upload', 'event.upload-code', 'sponsor.create', 'eq365.review.create']) {
    assert.equal(isConsoleActivity(a), false, a);
  }
  for (const a of ['result_draft.create', 'result.update', 'horse.merge', 'class.update', 'import.csv']) {
    assert.equal(isConsoleActivity(a), true, a);
  }
  assert.equal(isConsoleActivity(''), false);
});

test('adminCrumbs: section, page, then a detail crumb', async () => {
  const { adminCrumbs } = await import('../admin-nav.js');
  assert.deepEqual(adminCrumbs('/admin'), [{ label: 'Overview', href: '/admin' }]);
  assert.deepEqual(adminCrumbs('/admin/horses').map((c) => c.label), ['Records', 'Horses']);
  assert.deepEqual(adminCrumbs('/admin/events/42/results').map((c) => c.label), ['Records', 'Events', 'Edit results']);
  assert.deepEqual(adminCrumbs('/admin/results/review/abc').map((c) => c.label), ['Results', 'Review results', 'Draft']);
  assert.equal(adminCrumbs('/admin/results/review/abc')[1].href, '/admin/results/review');
});

test('merge riders has its own nav item', () => {
  assert.equal(activeAdminHref('/admin/riders/merge'), '/admin/riders/merge');
  assert.equal(activeAdminHref('/admin/riders'), '/admin/riders');
});
