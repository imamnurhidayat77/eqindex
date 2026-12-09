import test from 'node:test';
import assert from 'node:assert/strict';
import { groupNav } from '../nav-groups.mjs';

const tab = (href, group) => ({ href, label: href.slice(1), group, match: (p) => p.startsWith(href) });

test('tabs sharing a group fold into one dropdown at the first tab', () => {
  const out = groupNav([tab('/events'), tab('/horses', 'Horses'), tab('/series', 'Rankings'), tab('/stallions', 'Horses'), tab('/standings', 'Rankings'), tab('/eqx')]);
  assert.deepEqual(out.map((e) => e.label), ['events', 'Horses', 'Rankings', 'eqx']);
  assert.deepEqual(out[1].items.map((i) => i.href), ['/horses', '/stallions']);
  assert.equal(out[1].match('/stallions/abc'), true);
  assert.equal(out[1].match('/series'), false);
});

test('a group with one tab left stays a plain tab named after the group', () => {
  const out = groupNav([tab('/horses', 'Horses'), tab('/riders')]);
  assert.equal(out[0].items, undefined);
  assert.equal(out[0].href, '/horses');
  assert.equal(out[0].label, 'Horses');
});
