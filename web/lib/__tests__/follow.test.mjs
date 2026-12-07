import test from 'node:test';
import assert from 'node:assert/strict';
import { readFollows, toggleFollow, isFollowing, followQuery, followAlerts } from '../follow.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('toggleFollow adds and removes, ignoring case and spaces', () => {
  const s = memory();
  toggleFollow('rider', 'Ann  Smith', s);
  assert.ok(isFollowing(readFollows(s), 'rider', 'ann smith'));
  toggleFollow('rider', 'ANN SMITH', s);
  assert.deepEqual(readFollows(s), []);
});

test('followQuery splits riders and horses', () => {
  assert.equal(followQuery([{ kind: 'rider', name: 'Ann' }, { kind: 'horse', name: 'Yo Yo' }]), 'r=Ann&h=Yo+Yo');
});

test('followAlerts: result, on course, up soon', () => {
  const base = { entry_id: 'e', rider_name: 'Ann', horse_name: 'Yo', class_name: 'GP' };
  assert.deepEqual(followAlerts([base], [{ ...base, r1: {}, place: 2 }]).map((a) => a.body), ['GP: placed 2']);
  assert.deepEqual(followAlerts([base], [{ ...base, on_course: true }]).map((a) => a.body), ['On course now in GP']);
  assert.deepEqual(followAlerts([base], [{ ...base, on_deck: true, est_time: '13:05' }]).map((a) => a.body), ['Up soon in GP, about 13:05']);
  assert.deepEqual(followAlerts([], [base]), []);
});
