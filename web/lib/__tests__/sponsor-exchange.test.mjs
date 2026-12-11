// Sponsor Exchange display helpers (lib/sponsor-exchange.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followers, ordinal, toQuery } from '../sponsor-exchange.mjs';

test('followers reads like people write it', () => {
  assert.equal(followers(950), '950');
  assert.equal(followers(2400), '2.4k');
  assert.equal(followers(12000), '12k');
  assert.equal(followers(3_200_000), '3.2m');
  assert.equal(followers(null), '');
});

test('ordinal places', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st']);
});

test('toQuery leaves blank filters out', () => {
  assert.equal(toQuery({ level: 'pony', region: '', offer: null, min_rating: 900 }), 'level=pony&min_rating=900');
});

test('briefProblem names the field to fix, same rules as the API', async () => {
  const { briefProblem } = await import('../sponsor-exchange.mjs');
  const ok = { brand_name: 'Hoof Co', title: 'Ambassador', levels: ['pony'], asks: 'Posts', period_start: '2027-01-01', period_end: '2027-03-01', apply_by: '2026-12-20' };
  assert.equal(briefProblem(ok, '2026-12-11'), '');
  assert.match(briefProblem({ ...ok, levels: [] }, '2026-12-11'), /level/);
  assert.match(briefProblem({ ...ok, period_end: '2026-12-01' }, '2026-12-11'), /after the start/);
  assert.match(briefProblem({ ...ok, apply_by: '2026-12-01' }, '2026-12-11'), /past/);
});
