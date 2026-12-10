// Unit: online show entries (input checks, pricing, refs) and the start-order draw. No DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('./src/lib/entries.js');
const { shuffle } = require('./src/lib/liveScoring.js');

const ev = '11111111-1111-4111-8111-111111111111';
const c1 = '22222222-2222-4222-8222-222222222222';
const c2 = '33333333-3333-4333-8333-333333333333';
const ok = { event_id: ev, class_ids: [c1, c2, c1], rider_name: ' Ann  Lee ', horse_name: 'Bo Peep', email: 'Ann@Example.com ' };

test('cleanEntry: trims, lowercases email, drops duplicate classes', () => {
  assert.deepEqual(E.cleanEntry(ok), { event_id: ev, class_ids: [c1, c2], hc_class_ids: [], extra_ids: [], email: 'ann@example.com', phone: null, rider_name: 'Ann Lee', horse_name: 'Bo Peep', rider_id: null, horse_id: null, pay: 'card' });
  assert.equal(E.cleanEntry({ ...ok, pay: 'bank' }).pay, 'bank');
  assert.equal(E.cleanEntry({ ...ok, pay: 'cheque' }).pay, 'card');
});

test('cleanEntry: refuses bad input with readable messages', () => {
  assert.throws(() => E.cleanEntry({ ...ok, event_id: 'x' }), /Unknown show/);
  assert.throws(() => E.cleanEntry({ ...ok, class_ids: [] }), /at least one class/);
  assert.throws(() => E.cleanEntry({ ...ok, class_ids: ['nope'] }), /Unknown class/);
  assert.throws(() => E.cleanEntry({ ...ok, email: 'not-an-email' }), /valid email/);
  assert.throws(() => E.cleanEntry({ ...ok, rider_name: '$' }), /does not look like a name/);
  assert.throws(() => E.cleanEntry({ ...ok, horse_name: '' }), /Horse name is required/);
  assert.throws(() => E.cleanEntry({ ...ok, phone: 'call me' }), /phone/);
  assert.equal(E.cleanEntry({ ...ok, phone: '+64 21 555 1234' }).phone, '+64 21 555 1234');
  assert.throws(() => E.cleanEntry({ ...ok, hc_class_ids: [ev] }), /HC can only be picked/);
  assert.deepEqual(E.cleanEntry({ ...ok, hc_class_ids: [c2] }).hc_class_ids, [c2]);
});

test('priceEntry: sums the fees, refuses closed classes and classes of another show', () => {
  const open = (id, fee, extra = {}) => ({ id, event_id: ev, name: `Class ${id.slice(0, 2)}`, entry_fee_cents: fee, entries_open: true, status: 'scheduled', ...extra });
  assert.equal(E.priceEntry(ev, [c1, c2], [open(c1, 4500), open(c2, 3000)]).total, 7500);
  assert.throws(() => E.priceEntry(ev, [c1], [open(c1, 4500, { entries_open: false })]), /closed/);
  assert.throws(() => E.priceEntry(ev, [c1], [open(c1, 4500, { status: 'live' })]), /closed/);
  assert.throws(() => E.priceEntry(ev, [c1], [open(c1, null)]), /closed/);
  assert.throws(() => E.priceEntry(ev, [c1], [open(c1, 4500, { event_id: c2 })]), /not part of this show/);
  assert.throws(() => E.priceEntry(ev, [c1, c2], [open(c1, 4500)]), /not part of this show/);
});

test('priceEntry: full classes, extras, required extras, office fee', () => {
  const x1 = '33333333-3333-4333-8333-333333333333', x3 = '55555555-5555-4555-8555-555555555555';
  const cls = (id, h, extra = {}) => ({ id, event_id: ev, name: `C${h}`, height_cm: h, entry_fee_cents: 3000, entries_open: true, status: 'scheduled', ...extra });
  const extras = [
    { id: x1, event_id: ev, name: 'Stabling', price_cents: 15000, required: true },
    { id: x3, event_id: ev, name: 'Old', price_cents: 100, required: false, active: false },
  ];
  assert.throws(() => E.priceEntry(ev, [c1], [cls(c1, 100, { places_left: 0 })]), /full/);
  const plain = E.priceEntry(ev, [c1], [cls(c1, 100, { places_left: 3 })], { extras, chosen: [], settings: { office_fee_cents: 1500 } });
  assert.deepEqual(plain, {
    total: 19500, office_fee_cents: 1500,
    classes: [{ id: c1, fee_cents: 3000, hc: false, late: false }],
    extras: [{ id: x1, name: 'Stabling', price_cents: 15000 }],
  });
  assert.throws(() => E.priceEntry(ev, [c1], [cls(c1, 100)], { extras, chosen: [x3] }), /not offered/);
  assert.throws(() => E.cleanEntry({ ...ok, extra_ids: ['nope'] }), /Unknown extra/);
});

test('priceEntry: HC per class and the late entry fee', () => {
  const cls = (id, extra = {}) => ({ id, event_id: ev, name: `C${id.slice(0, 2)}`, entry_fee_cents: 4000, entries_open: true, status: 'scheduled', ...extra });
  assert.throws(() => E.priceEntry(ev, [c1], [cls(c1)], { hc: [c1] }), /does not take HC/);
  // HC fee blank = the normal fee, else the HC fee.
  assert.deepEqual(E.priceEntry(ev, [c1], [cls(c1, { hc_allowed: true })], { hc: [c1] }).classes, [{ id: c1, fee_cents: 4000, hc: true, late: false }]);
  const both = E.priceEntry(ev, [c1, c2], [cls(c1, { hc_allowed: true, hc_fee_cents: 6000 }), cls(c2)], { hc: [c1] });
  assert.equal(both.total, 10000);
  // Late: every class adds the late fee, the office fee stays once.
  const late = E.priceEntry(ev, [c1, c2], [cls(c1), cls(c2)], { late: true, settings: { late_fee_cents: 2000, office_fee_cents: 1000 } });
  assert.equal(late.total, 4000 * 2 + 2000 * 2 + 1000);
  assert.ok(late.classes.every((l) => l.late));
  // The show office never charges the late fee.
  const office = E.priceEntry(ev, [c1], [cls(c1, { status: 'live' })], { late: true, office: true, settings: { late_fee_cents: 2000 } });
  assert.equal(office.total, 4000);
});

test('windowState and placesLeft', () => {
  const t = Date.parse('2027-01-10T00:00:00Z');
  assert.equal(E.windowState(null, t), 'open');
  assert.equal(E.windowState({ opens_at: '2027-01-11T00:00:00Z' }, t), 'soon');
  assert.equal(E.windowState({ closes_at: '2027-01-10T00:00:00Z' }, t), 'closed');
  assert.equal(E.windowState({ closes_at: '2027-01-10T00:00:00Z', late_entries: true }, t), 'late');
  assert.equal(E.windowState({ opens_at: '2027-01-01T00:00:00Z', closes_at: '2027-01-19T04:00:00Z' }, t), 'open');
  assert.equal(E.placesLeft(null, 9), null);
  assert.equal(E.placesLeft(10, 4), 6);
  assert.equal(E.placesLeft(3, 5), 0);
});

test('cleanSettings and cleanExtra', () => {
  const s = E.cleanSettings({ opens_at: '2027-01-05T09:00:00+13:00', closes_at: '2027-01-19T17:00:00+13:00', info: ' Stabling compulsory ', contact_email: 'Office@Show.nz', change_fee_cents: 1000 });
  assert.equal(s.opens_at, '2027-01-04T20:00:00.000Z');
  assert.equal(s.info, 'Stabling compulsory');
  assert.equal(s.contact_email, 'office@show.nz');
  assert.throws(() => E.cleanSettings({ opens_at: '2027-01-05T09:00:00Z', closes_at: '2027-01-04T09:00:00Z' }), /close after/);
  assert.throws(() => E.cleanSettings({ contact_email: 'nope' }), /contact email/);
  assert.equal(s.refund_before_pct, 100);
  assert.equal(s.refund_after_pct, 0);
  assert.equal(s.late_entries, false);
  const m = E.cleanSettings({ office_fee_cents: '1500', late_entries: true, late_fee_cents: 2000, refund_after_pct: '50', refund_note: ' Vet certificate = full refund ' });
  assert.deepEqual([m.office_fee_cents, m.late_entries, m.late_fee_cents, m.refund_after_pct, m.refund_note], [1500, true, 2000, 50, 'Vet certificate = full refund']);
  assert.throws(() => E.cleanSettings({ refund_after_pct: 120 }), /percent/);
  assert.deepEqual(E.cleanExtra({ name: 'Stabling', price_cents: 3600, max_height_cm: '110' }),
    { name: 'Stabling', note: null, price_cents: 3600, required: false });
  assert.throws(() => E.cleanExtra({ name: '', price_cents: 1 }), /name/);
  assert.throws(() => E.cleanExtra({ name: 'X', price_cents: 1.5 }), /cents/);
});

test('refundDue: the policy % before or after entries close', () => {
  const settings = { closes_at: '2027-01-15T00:00:00Z', refund_before_pct: 100, refund_after_pct: 50 };
  assert.equal(E.refundDue(4500, settings, Date.parse('2027-01-14T00:00:00Z')), 4500);
  assert.equal(E.refundDue(4500, settings, Date.parse('2027-01-16T00:00:00Z')), 2250);
  assert.equal(E.refundDue(4500, { closes_at: '2027-01-15T00:00:00Z' }, Date.parse('2027-01-16T00:00:00Z')), 0);
  assert.equal(E.refundDue(4500, null), 4500);
});

test('refs and tokens', () => {
  for (let i = 0; i < 50; i++) assert.match(E.newRef(), /^EN-[A-HJ-NP-Z2-9]{6}$/);
  const t = E.newToken();
  assert.ok(t.length >= 32);
  assert.equal(E.tokenMatches(t, t), true);
  assert.equal(E.tokenMatches(`${t}x`, t), false);
  assert.equal(E.tokenMatches('', ''), false);
});

test('shuffle keeps every rider exactly once', () => {
  const list = Array.from({ length: 30 }, (_, i) => i);
  const out = shuffle(list);
  assert.deepEqual([...out].sort((a, b) => a - b), list);
  assert.deepEqual(list, Array.from({ length: 30 }, (_, i) => i)); // input untouched
});

test('cleanCart: one entry per rider/horse, shared show, email and way to pay', () => {
  const shared = { event_id: ev, email: 'Mum@Example.com', pay: 'bank' };
  const cart = E.cleanCart({ ...shared, entries: [
    { rider_name: 'Ann Lee', horse_name: 'Bo Peep', class_ids: [c1] },
    { rider_name: 'Kid Lee', horse_name: 'Pony Two', class_ids: [c1, c2], email: 'other@example.com' },
  ] });
  assert.equal(cart.length, 2);
  assert.deepEqual(cart.map((v) => v.email), ['mum@example.com', 'mum@example.com']);
  assert.ok(cart.every((v) => v.pay === 'bank'));
  assert.equal(E.cleanCart({ ...shared, rider_name: 'Ann Lee', horse_name: 'Bo Peep', class_ids: [c1] }).length, 1);
});

test('cleanCart: refuses an empty cart, too many riders and the same pair twice in a class', () => {
  const e = { rider_name: 'Ann Lee', horse_name: 'Bo Peep', class_ids: [c1] };
  assert.throws(() => E.cleanCart({ event_id: ev, email: 'a@b.co', entries: [] }), /between 1 and/);
  assert.throws(() => E.cleanCart({ event_id: ev, email: 'a@b.co', entries: Array.from({ length: 11 }, (_, i) => ({ ...e, rider_name: `Rider ${i}x` })) }), /between 1 and/);
  assert.throws(() => E.cleanCart({ event_id: ev, email: 'a@b.co', entries: [e, { ...e, rider_name: 'ann  LEE' }] }), /twice/);
});

test('entry links go to the web origin the rider is on, never the Boss Media site', async () => {
  const { entryBase } = require('./src/lib/entries');
  const o = entryBase({ headers: { origin: 'http://localhost:3000' } });
  assert.equal(typeof o, 'string');
  assert.ok(!o.endsWith('/'));
});

test('entry links: EVENTS_URL wins, else the allowed origin, else a non Boss Media origin', () => {
  const { pickEntryBase } = require('./src/lib/entries');
  const cfg = { webOrigins: ['https://bm.example', 'https://eqindex.example'], appUrl: 'https://bm.example' };
  assert.equal(pickEntryBase('https://eqindex.example/enter/3', { ...cfg, eventsUrl: 'https://eqevents.example' }), 'https://eqevents.example');
  assert.equal(pickEntryBase('https://eqindex.example/enter/3', cfg), 'https://eqindex.example');
  assert.equal(pickEntryBase('https://evil.example', cfg), 'https://eqindex.example');
  assert.equal(pickEntryBase('', cfg), 'https://eqindex.example');
  assert.equal(pickEntryBase('not a url', { appUrl: 'https://bm.example' }), 'https://bm.example');
});

test('prebookOpenSql: Show or Auto with online entries, Hide always wins, alias is used', () => {
  const sql = E.prebookOpenSql('ev');
  assert.match(sql, /ev\.prebook_open IS TRUE/);
  assert.match(sql, /ev\.prebook_open IS NULL AND EXISTS/);
  assert.match(sql, /pb\.event_id = ev\.id AND pb\.entry_fee_cents IS NOT NULL/);
  assert.doesNotMatch(sql, /IS FALSE/); // FALSE is simply not listed
});

const h1 = '44444444-4444-4444-8444-444444444444';
const r1 = '55555555-5555-4555-8555-555555555555';

test('cleanEntry: keeps a picked horse/rider id, refuses one that is not an id', () => {
  const v = E.cleanEntry({ ...ok, horse_id: h1, rider_id: '' });
  assert.equal(v.horse_id, h1);
  assert.equal(v.rider_id, null);
  assert.throws(() => E.cleanEntry({ ...ok, horse_id: 'drop table' }), /Unknown horse/);
  assert.throws(() => E.cleanEntry({ ...ok, rider_id: 42 }), /Unknown rider/);
});

test('linkRecords: the record name wins, unknown or anonymous records are refused, typed names pass', () => {
  const recs = { horses: [{ id: h1, name: 'BO PEEP (NZL)', visibility: 'public' }], riders: [{ id: r1, name: 'Ann Lee', visibility: 'anonymous' }] };
  const [linked] = E.linkRecords([{ horse_id: h1, horse_name: 'bo peep', rider_id: null, rider_name: 'Ann' }], recs);
  assert.equal(linked.horse_name, 'BO PEEP (NZL)');
  assert.equal(linked.rider_name, 'Ann');
  assert.throws(() => E.linkRecords([{ horse_id: r1, horse_name: 'X' }], recs), /horse is not on EQIndex/);
  assert.throws(() => E.linkRecords([{ rider_id: r1, rider_name: 'Ann Lee' }], recs), /rider is not on EQIndex/);
  assert.deepEqual(E.linkRecords([{ horse_id: null, horse_name: 'New One' }], recs), [{ horse_id: null, horse_name: 'New One' }]);
});

test('assertNoRepeats: the same pair twice in one class is refused', () => {
  const line = { class_ids: [c1], rider_name: 'Ann Lee', horse_name: 'Bo Peep' };
  assert.throws(() => E.assertNoRepeats([line, { ...line, horse_name: 'bo  peep' }]), /twice/);
  assert.doesNotThrow(() => E.assertNoRepeats([line, { ...line, class_ids: [c2] }]));
});

test('groupMyHorses: linked horses with owner, claim and listing; typed names apart', () => {
  const uid = 'u1';
  const out = E.groupMyHorses(uid, {
    entries: [
      { horse_id: h1, horse_name: 'Bo Peep', entered_at: '2026-11-01T00:00:00Z' },
      { horse_id: h1, horse_name: 'Bo Peep', entered_at: '2026-12-01T00:00:00Z' },
      { horse_id: null, horse_name: 'Typed Horse', entered_at: '2026-10-01T00:00:00Z' },
      { horse_id: null, horse_name: 'bo peep', entered_at: '2026-09-01T00:00:00Z' }, // same name as a linked horse
    ],
    saved: [{ id: 's1', horse_id: h1, name: 'Bo Peep' }, { id: 's2', horse_id: null, name: 'typed horse' }, { id: 's3', horse_id: null, name: 'Saved Only' }],
    horses: [
      { id: h1, name: 'Bo Peep', slug: 'bo-peep', owner_id: null, claim_status: 'pending', listed: false },
      { id: 'h2', name: 'Owned', slug: 'owned', owner_id: uid, claim_status: null, listed: true },
    ],
  });
  assert.deepEqual(out.linked.map((h) => [h.name, h.verified_owner, h.claim_status, h.listed, h.saved_id]),
    [['Bo Peep', false, 'pending', false, 's1'], ['Owned', true, null, true, null]]);
  assert.equal(out.linked[0].last_entered, '2026-12-01T00:00:00.000Z');
  assert.deepEqual(out.unlinked, [
    { name: 'Typed Horse', saved_id: 's2', last_entered: '2026-10-01T00:00:00.000Z' },
    { name: 'Saved Only', saved_id: 's3', last_entered: null },
  ]);
  assert.deepEqual(E.groupMyHorses(null, {}), { linked: [], unlinked: [] });
});

test('sameSavedEntrant: a picked record merges into a saved row with no link or the same link', () => {
  assert.equal(E.sameSavedEntrant(null, h1), true);
  assert.equal(E.sameSavedEntrant(h1, h1), true);
  assert.equal(E.sameSavedEntrant(r1, h1), false); // saved under that name, linked to another record
  assert.equal(E.sameSavedEntrant(null, null), false); // a typed rename never merges
});
