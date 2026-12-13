// Pure rules of sponsor brands and the one volunteer list (migration 169).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const B = require('./src/lib/brands.js');
const H = require('./src/lib/showHelp.js');

const DAY = 86400000;
const NOW = Date.parse('2026-12-13T00:00:00Z');

test('brand key ignores case and runs of spaces', () => {
  assert.equal(B.brandKey('  Takapoto   Feeds '), 'takapoto feeds');
  assert.equal(B.brandKey('TAKAPOTO feeds'), B.brandKey('takapoto Feeds'));
  assert.notEqual(B.brandKey('Takapoto Feed'), B.brandKey('Takapoto Feeds'));
  assert.equal(B.brandKey(null), '');
});

test('organiser may edit a brand only while it is theirs alone and unclaimed', () => {
  assert.equal(B.organiserEditError(null, 0), null);
  assert.equal(B.organiserEditError({ name: 'X', kind: 'brand', user_id: null }, 0), null);
  assert.match(B.organiserEditError({ name: 'X', kind: 'brand', user_id: 'u1' }, 0), /runs its own/);
  assert.match(B.organiserEditError({ name: 'X', kind: 'official', user_id: null }, 0), /runs its own/);
  assert.match(B.organiserEditError({ name: 'X', kind: 'brand', user_id: null }, 2), /other organisers/);
});

test('invite: right email, verified, open, unclaimed brand', () => {
  const inv = { status: 'pending', email: 'Sam@Brand.test', created_at: new Date(NOW - DAY).toISOString() };
  const ok = { email: 'sam@brand.test', verified: true, brandUserId: null, now: NOW };
  assert.equal(B.inviteAcceptError(inv, ok), null);
  assert.match(B.inviteAcceptError(inv, { ...ok, email: 'other@brand.test' }), /another email/);
  assert.match(B.inviteAcceptError(inv, { ...ok, verified: false }), /Confirm your email/);
  assert.match(B.inviteAcceptError(inv, { ...ok, brandUserId: 'u9' }), /already has an account/);
  assert.match(B.inviteAcceptError({ ...inv, status: 'cancelled' }, ok), /no longer open/);
  assert.match(B.inviteAcceptError(inv, { ...ok, now: NOW + 14 * DAY }), /expired/);
  assert.match(B.inviteAcceptError(null, ok), /no longer open/);
});

test('merge: duplicate must be a made-up brand, accounts must not clash', () => {
  const a = { id: 'a', kind: 'brand', user_id: null };
  const o = { id: 'o', kind: 'official', user_id: 'u1' };
  assert.equal(B.mergeError(a, o), null);
  assert.match(B.mergeError(o, a), /EQMedia sponsor/);
  assert.match(B.mergeError(a, a), /two different/);
  assert.match(B.mergeError({ ...a, user_id: 'u2' }, o), /own account/);
  assert.equal(B.mergeError({ ...a, user_id: 'u1' }, o), null);
  assert.match(B.mergeError(undefined, o), /not found/);
});

test('one volunteer list: a person once, with every job, crew flag kept', () => {
  const rows = [
    { signup_id: 's1', job_id: 'j1', job_title: 'Gate', user_id: null, name: 'Ana', email: 'ANA@x.test', on_crew: false },
    { signup_id: 's2', job_id: 'j2', job_title: 'Scoring', user_id: null, name: 'Ana', email: 'ana@x.test', phone: '021', on_crew: false },
    { signup_id: 's3', job_id: 'j1', job_title: 'Gate', user_id: 'u1', name: 'Ben', email: 'ben@x.test', on_crew: true },
    { signup_id: null, job_id: null, job_title: null, user_id: 'u2', name: 'Cat', email: 'cat@x.test', on_crew: true },
  ];
  const list = H.groupVolunteers(rows);
  assert.equal(list.length, 3);
  assert.deepEqual(list[0].jobs.map((j) => j.title), ['Gate', 'Scoring']);
  assert.equal(list[0].phone, '021');
  assert.equal(list[1].on_crew, true);
  assert.deepEqual(list[2].jobs, []);
  assert.equal(list[2].on_crew, true);
  assert.deepEqual(H.groupVolunteers([]), []);
});
