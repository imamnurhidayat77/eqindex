// Unit: organiser console helpers (programme grouping, entry filters, CSV).
import test from 'node:test';
import assert from 'node:assert/strict';
import { programme, filterEntries, entryCounts, nextStep, toCsv, csvName, nzd, refundableOf, parsePrizes, prizesText, gstOf, shortClassName, unpaidFirst, unpaidSummary, filterClasses } from '../organizer.mjs';

test('nzd shows zero as an amount', () => {
  assert.equal(nzd(0), 'NZ$0.00');
  assert.equal(nzd(4550), 'NZ$45.50');
  assert.equal(nzd(null), 'NZ$0.00');
});

test('programme groups by day then ring, in time order', () => {
  const p = programme([
    { name: 'B', class_date: '2027-01-23', ring: 'Main', starts_at: '09:00' },
    { name: 'A2', class_date: '2027-01-22', ring: 'Main', starts_at: '13:00', class_no: 2 },
    { name: 'A1', class_date: '2027-01-22', ring: 'Main', starts_at: '09:00', class_no: 1 },
    { name: 'C', class_date: '2027-01-22', ring: null, starts_at: null },
  ]);
  assert.deepEqual(p.map((d) => d.day), ['2027-01-22', '2027-01-23']);
  assert.deepEqual(p[0].rings.map((r) => r.ring), ['Main', 'Main arena']);
  assert.deepEqual(p[0].rings[0].classes.map((c) => c.name), ['A1', 'A2']);
  assert.deepEqual(programme(null), []);
});

test('entry filters and counts', () => {
  const o = [
    { ref: 'EN-AAAAAA', status: 'paid', source: 'online', rider_name: 'Ann', horse_name: 'Blue', email: 'a@x.nz' },
    { ref: 'EN-BBBBBB', status: 'pending', source: 'office', rider_name: 'Bob', horse_name: 'Red', email: '' },
    { ref: 'EN-CCCCCC', status: 'cancelled', source: 'online', rider_name: 'Cat', horse_name: 'Sky', email: 'c@x.nz' },
  ];
  assert.deepEqual(filterEntries(o, 'unpaid').map((x) => x.rider_name), ['Bob']);
  assert.deepEqual(filterEntries(o, 'office').map((x) => x.rider_name), ['Bob']);
  assert.deepEqual(filterEntries(o, 'all', 'sky').map((x) => x.rider_name), ['Cat']);
  assert.deepEqual(filterEntries(o, 'all', 'en-aaa').map((x) => x.rider_name), ['Ann']);
  assert.deepEqual(entryCounts(o), { all: 3, paid: 1, unpaid: 1, office: 1, cancelled: 1 });
});

test('next step is the first one not done', () => {
  assert.equal(nextStep([{ key: 'a', done: true }, { key: 'b', done: false }]).key, 'b');
  assert.equal(nextStep([{ key: 'a', done: true }]), null);
});

test('csv escapes quotes, commas, newlines and formula starts', () => {
  const csv = toCsv([['a', 'Rider'], [(r) => r.n * 2, 'Double']], [{ a: 'Ann, "Jr"', n: 1 }, { a: '=HYPERLINK("x")', n: 2 }, { a: 'line\nbreak', n: 3 }]);
  assert.equal(csv, 'Rider,Double\r\n"Ann, ""Jr""",2\r\n"\'=HYPERLINK(""x"")",4\r\n"line\nbreak",6');
  assert.equal(csvName('Takapoto Summer', 'start list', '1.30m GP'), 'takapoto-summer-start-list-1-30m-gp.csv');
});

test('refundableOf: credit of scratched classes, capped, less refunds', () => {
  const o = { status: 'paid', total_cents: 9000, refunded_cents: 0, classes: [{ scratched: true, refund_due_cents: 4500 }, { scratched: false, refund_due_cents: 4500 }] };
  assert.equal(refundableOf(o), 4500);
  assert.equal(refundableOf({ ...o, refunded_cents: 4500 }), 0);
  assert.equal(refundableOf({ ...o, status: 'pending' }), 0);
});

test('prize money text <-> cents', () => {
  assert.deepEqual(parsePrizes('500, 300, $200 100'), [50000, 30000, 20000, 10000]);
  assert.deepEqual(parsePrizes(''), []);
  assert.deepEqual(parsePrizes('100, 0'), [10000]);
  assert.ok(Number.isNaN(parsePrizes('100, lots')));
  assert.equal(prizesText([50000, 2550]), '500, 25.5');
});

test('GST inside an inclusive amount is 3/23', () => {
  assert.equal(gstOf(11500), 1500);
  assert.equal(gstOf(0), 0);
});

test('a class chip drops the rules article and the series note', () => {
  assert.equal(shortClassName('Open Horse 1.20m, Art. 238.2.1'), 'Open Horse 1.20m');
  assert.equal(shortClassName('7 year old horses 1.30m, Special 2 Phase, Art. 274.2.5.1 (Non ESNZ Series, plus Style Prize)'), '7 year old horses 1.30m, Special 2 Phase');
  assert.equal(shortClassName('Young Rider 1.35m, Art. 238.2.2 (Non ESNZ Series)'), 'Young Rider 1.35m');
  assert.equal(shortClassName('1.10m Speed'), '1.10m Speed');
  assert.equal(shortClassName('(Special)'), '(Special)');
});

test('entries waiting for payment come first and are summed', () => {
  const orders = [
    { ref: 'a', status: 'paid', total_cents: 4000 },
    { ref: 'b', status: 'pending', total_cents: 26000 },
    { ref: 'c', status: 'cancelled', total_cents: 1000 },
    { ref: 'd', status: 'pending', total_cents: 27500 },
  ];
  assert.deepEqual(unpaidFirst(orders).map((o) => o.ref), ['b', 'd', 'a', 'c']);
  assert.deepEqual(unpaidSummary(orders), { count: 2, cents: 53500 });
  assert.deepEqual(unpaidSummary(null), { count: 0, cents: 0 });
  assert.equal(orders[0].ref, 'a'); // the list itself is not reordered in place
});

test('filterClasses: text matches number, name or ring; status narrows further', () => {
  const list = [
    { class_no: 1, name: 'Open Horse 1.20m', ring: 'Trinity Arena', status: 'official' },
    { class_no: 12, name: 'Open Pony 1.15m', ring: 'Flicket Arena', status: 'live' },
  ];
  assert.equal(filterClasses(list, '', '').length, 2);
  assert.deepEqual(filterClasses(list, 'pony', '').map((c) => c.class_no), [12]);
  assert.deepEqual(filterClasses(list, 'trinity', '').map((c) => c.class_no), [1]);
  assert.deepEqual(filterClasses(list, '12', 'live').map((c) => c.class_no), [12]);
  assert.equal(filterClasses(list, '', 'scheduled').length, 0);
});
