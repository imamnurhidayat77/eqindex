// Plan for the EQEvents demo show (scripts/demo-eqevents-plan.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('./scripts/demo-eqevents-plan.js');
const L = require('./src/lib/liveScoring.js');
const O = require('./src/lib/showOffice.js');

const plan = P.buildPlan('2026-12-09');

test('same date gives the same show', () => {
  const again = P.buildPlan('2026-12-09');
  assert.deepEqual(again.orders.map((o) => o.ref), plan.orders.map((o) => o.ref));
  assert.equal(plan.firstDay, '2026-12-08');
  assert.equal(plan.lastDay, '2026-12-10');
});

test('one live class, finished classes, classes still to come', () => {
  const states = plan.classes.map((c) => c.state);
  assert.equal(states.filter((s) => s === 'live').length, 1);
  assert.ok(states.filter((s) => s === 'official').length >= 10);
  assert.ok(states.filter((s) => s === 'scheduled').length >= 10);
  assert.equal(plan.classes.length, 27);
});

test('every official class can be signed off, the live class has a rider on course', () => {
  for (const c of plan.classes) {
    assert.ok(c.entries.length >= 5, `class ${c.class_no} has a field`);
    const entries = c.entries.map((e) => ({ id: `${e.start_order}`, start_order: e.start_order, scratched: e.scratched, hc: false }));
    const scores = Object.fromEntries(c.entries.filter((e) => e.r1).map((e) => [`${e.start_order}`, { r1: e.r1, r2: e.r2 || null }]));
    const ranked = L.rankEntries(c.format, entries, scores);
    if (c.state === 'official') assert.deepEqual(L.signOffBlockers(c.format, ranked), [], `class ${c.class_no}`);
    if (c.state === 'live') {
      assert.ok(c.current_start_order);
      assert.ok(ranked.some((r) => r.state === 'to_go'));
      assert.ok(ranked.some((r) => r.place === 1));
    }
    if (c.state === 'scheduled') assert.ok(c.entries.every((e) => !e.r1));
  }
});

test('riders fit the class and nobody rides twice in one class', () => {
  for (const c of plan.classes) {
    const riders = c.entries.map((e) => plan.pairs[e.pair].rider);
    assert.equal(new Set(riders).size, riders.length, `class ${c.class_no}`);
    for (const e of c.entries) assert.ok(P.eligible(c, plan.pairs[e.pair]));
  }
});

test('orders: demo refs and emails, totals add up, paid ones match the start lists', () => {
  for (const o of plan.orders) {
    assert.match(o.ref, /^EN-DM[A-Z0-9]{4}$/);
    assert.match(o.email, /@example\.com$/);
    const fees = o.classes.reduce((s, no) => s + plan.classes.find((c) => c.class_no === no).entry_fee_cents, 0);
    assert.equal(o.total_cents, fees + P.STABLING_CENTS);
  }
  const pending = plan.orders.filter((o) => o.status === 'pending');
  assert.ok(pending.length >= 1 && pending.every((o) => o.payment_method === 'bank' && o.classes.length));
  const starts = plan.classes.reduce((s, c) => s + c.entries.length, 0);
  const lines = plan.orders.filter((o) => o.status === 'paid').reduce((s, o) => s + o.classes.length, 0);
  assert.equal(lines, starts);
});

test('rejects a bad date', () => {
  assert.throws(() => P.buildPlan('9 Dec'), /YYYY-MM-DD/);
});

test('a show still to come: entries and start lists after the riders already in, no scores', () => {
  const programme = P.PROGRAMME.map(({ pool, ...c }) => c);
  const wc = P.buildPlan('2027-01-23', { allScheduled: true, programme, startAfter: { 27: 8 }, ordersBefore: '2026-12-08', stablingCents: 15000 });
  assert.ok(wc.classes.every((c) => c.state === 'scheduled' && c.entries.every((e) => !e.r1)));
  const c27 = wc.classes.find((c) => c.class_no === 27);
  assert.ok(c27.entries.every((e) => e.start_order > 8));
  assert.ok(wc.orders.every((o) => !o.created_local || o.created_local < '2026-12-08'));
  assert.equal(P.poolOf('Open Pony 1.15m'), 'pony');
  assert.equal(P.poolOf('6 year old horses 1.20m, Special 2 Phase'), 'yh6');
});

test('no rider starts twice within the console clash gap, in either show', () => {
  const programme = P.PROGRAMME.map(({ pool, ...c }) => c);
  const shows = [plan, P.buildPlan('2027-01-23', { allScheduled: true, programme, ordersBefore: '2026-12-08' })];
  for (const show of shows) {
    const classes = show.classes.map((c) => ({ ...c, id: String(c.class_no), status: 'scheduled' }));
    const entries = show.classes.flatMap((c) => c.entries.map((e) => ({
      id: `${c.class_no}-${e.start_order}`, live_class_id: String(c.class_no), start_order: e.start_order, scratched: e.scratched,
      rider_name: show.pairs[e.pair].rider, horse_name: show.pairs[e.pair].horse })));
    assert.deepEqual(O.riderClashes(classes, entries), []);
  }
});

test('sponsor and volunteer demo rows are findable by cleanup and fit the migration 152 limits', () => {
  assert.ok(P.SPONSORS.every((s) => /@example\.com$/.test(s.contact) && s.contact.length <= 160 && (!s.deal_text || s.deal_text.length <= 300)));
  assert.ok(P.SPONSOR_ASKS.every(([, cents]) => cents % 1000 === 500));
  const jobs = P.jobsFor('2026-12-08');
  assert.equal(jobs.length, 4);
  for (const j of jobs) {
    assert.ok(j.signups.length <= j.needed && j.title.length <= 80 && j.reward.length <= 160);
    assert.ok(j.signups.every((s) => /@example\.com$/.test(s.email)));
  }
  assert.ok(jobs.some((j) => j.signups.length === 0) && jobs.some((j) => j.signups.length > 0));
  assert.equal(jobs[0].job_date, '2026-12-08');
  assert.ok(P.ENQUIRIES.every((e) => ['new', 'contacted', 'agreed', 'declined'].includes(e.status)));
});

test('anchorShift puts the live class just before now and keeps the day inside the clock', () => {
  const live = P.PROGRAMME.find((c) => c.class_no === P.LIVE_CLASS_NO);
  const { shift, clamped } = P.anchorShift(17 * 60 + 24);
  assert.equal(clamped, false);
  const at = P.toMinutes(live.starts_at) + shift;
  assert.ok(at < 17 * 60 + 24 && at > 17 * 60 + 24 - 30);
  assert.equal(P.anchorShift(3 * 60).clamped, true);
  const plan = P.buildPlan('2026-12-09', { shiftMinutes: shift });
  assert.equal(plan.classes.find((c) => c.class_no === P.LIVE_CLASS_NO).starts_at, P.hhmm(at));
});
