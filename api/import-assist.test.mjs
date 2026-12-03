// Unit: Import Assistant prompt fitting and the csv-rule mapper (no DB, no AI).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { fitPrompt } = require('./src/lib/ai.js');
const {
  csvRuleRecords, parseCsv, groundRecords, placingWarnings, isUsableSeriesPattern,
} = require('./src/lib/assist.js');

test('fitPrompt keeps the system head whole and the END of a long tail', () => {
  const head = 'SYSTEM RULES';
  const tail = `OLDEST ${'x'.repeat(20000)} NEWEST`;
  const out = fitPrompt(head, tail, 1000);
  assert.ok(out.startsWith(head));
  assert.ok(out.endsWith('NEWEST'));
  assert.ok(!out.includes('OLDEST'));
  assert.ok(out.length <= 1000);
});

test('fitPrompt leaves a short prompt untouched', () => {
  assert.equal(fitPrompt('sys', 'User: hi', 1000), 'sys\n\nUser: hi');
});

test('csvRuleRecords keeps quoted commas in one cell and maps header aliases', () => {
  const csv = 'Class,Rider,Horse,Finish Place\n"1.20m Open, Day 1","Smith, John",Bella,2\n';
  assert.deepEqual(csvRuleRecords(csv), [
    { class_name: '1.20m Open, Day 1', rider_name: 'Smith, John', horse_name: 'Bella', placing: '2' },
  ]);
});

test('csvRuleRecords returns null for text that is not a results CSV', () => {
  assert.equal(csvRuleRecords('Results for the Spring Show\nRider A on Horse B, 1st'), null);
  assert.equal(csvRuleRecords('class,rider,horse'), null); // header only
  assert.equal(csvRuleRecords(''), null);
});

test('parseCsv handles escaped quotes and CRLF', () => {
  assert.deepEqual(parseCsv('a,b\r\n"say ""hi""",2\r\n'), [['a', 'b'], ['say "hi"', '2']]);
});

test('groundRecords flags names missing from the source, tolerating splits and reordering', () => {
  const source = 'Class 4  1.10m\n1  Bella Ro-\nse   SMITH John\n2  Zéphyr  Ann Lee';
  const recs = [
    { horse_name: 'Bella Rose', rider_name: 'John Smith' }, // split horse, reordered rider
    { horse_name: 'Zephyr', rider_name: 'Ann Lee' }, // accent stripped
    { horse_name: 'Invented Horse', rider_name: 'Ann Lee' },
    { horse_name: 'Bella Rose', rider_name: 'Nobody Here' },
  ];
  assert.equal(groundRecords(recs, source), 2);
  assert.equal(recs[0].ungrounded, undefined);
  assert.equal(recs[1].ungrounded, undefined);
  assert.deepEqual(recs[2].ungrounded, ['horse']);
  assert.deepEqual(recs[3].ungrounded, ['rider']);
});

test('placingWarnings accepts ties, flags gaps and impossible ties', () => {
  const cls = (name, places) => places.map((p) => ({ class_name: name, placing: String(p) }));
  assert.deepEqual(placingWarnings([...cls('Tied', [1, 1, 3]), ...cls('Clean', [2, 1, 3])]), []);
  const w = placingWarnings([...cls('Gap', [1, 2, 4]), ...cls('Bad tie', [1, 1, 2])]);
  assert.equal(w.length, 2);
  assert.match(w[0], /Check placings in "Gap": 1, 2, 4/);
  assert.match(w[1], /"Bad tie": 1, 1, 2/);
  // eliminated rows and blank placings are ignored
  assert.deepEqual(placingWarnings([...cls('E', [1, 2]), { class_name: 'E', placing: '5', status: 'eliminated' }, { class_name: 'E' }]), []);
});

test('series memory patterns need at least 4 characters', () => {
  assert.equal(isUsableSeriesPattern('am'), false);
  assert.equal(isUsableSeriesPattern('  pro '), false);
  assert.equal(isUsableSeriesPattern('pro-am'), true);
});

test('EvoEvents sign-in wall (403) becomes plain PDF advice, flagged for callers', async () => {
  const { evoeventsRecords, SIGN_IN_MESSAGE } = require('./src/lib/evoeventsFetch.js');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('Sign in to see results', { status: 403 });
  try {
    await assert.rejects(() => evoeventsRecords('2135887670'), (e) => e.signIn === true && e.message === SIGN_IN_MESSAGE);
    assert.match(SIGN_IN_MESSAGE, /Save as PDF/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('did-not-finish codes in the faults cell become a status (Main Events SCNO 2026)', () => {
  const { notFinishedCodes } = require('./src/lib/assist.js');
  const recs = [
    { class_name: 'A', horse_name: 'H1', rider_name: 'R1', faults: '999' },
    { class_name: 'A', horse_name: 'H2', rider_name: 'R2', faults: '888' },
    { class_name: 'A', horse_name: 'H3', rider_name: 'R3', faults: '666', notes: 'x' },
    { class_name: 'A', horse_name: 'H4', rider_name: 'R4', faults: '52' },
    { class_name: 'A', horse_name: 'H5', rider_name: 'R5', faults: '999', status: 'R' },
  ];
  assert.equal(notFinishedCodes(recs), 4);
  assert.deepEqual(recs.map((r) => [r.status, r.faults]), [['E', undefined], ['R', undefined], ['W', undefined], [undefined, '52'], ['R', undefined]]);
  assert.match(recs[2].notes, /^x\. Faults cell read 666/);
});

test('show hunter and equitation classes are left out of a CSV import (Central HB 2026)', () => {
  const { splitNonJumping } = require('./src/lib/assist.js');
  const rows = [
    'JOHNSON LIVESTOCK INTRO Cat B Welcome Hunter 70cm',
    'ESNZ Open Equitation Series 1m Sponsored by CHRIS & GEORDIE HASWELL',
    'NRM Open Horse National Series HOYQ 1.10m',
    'BOP & WAIKATO SH EQUITATION SERIES 12 Yrs & under 70cm',
    'HUNTER FAMILY Rising Stars Pony 1.10-1.15m AM5 Art 238.2.2 Call Back',
    'CHB COVERS INTRO Horse 90cm A1 Art 238.1.1',
    'Open Horse 1.10m',
    'Open Horse 1.10m',
  ].map((class_name) => ({ class_name, horse_name: 'H', rider_name: 'R' }));
  const { keep, skipped } = splitNonJumping(rows);
  assert.deepEqual(keep.map((r) => r.class_name), [rows[4].class_name, rows[5].class_name, 'Open Horse 1.10m', 'Open Horse 1.10m']);
  assert.equal(skipped.length, 4);
});

test('style prize classes are left out as non-jumping', () => {
  const { splitNonJumping } = require('./src/lib/assist.js');
  const rows = ['11.1 - Stable Solutions 7 Year Old Style Prize (must enter class 11)', 'Open Horse 120cm Art 238.2.2', '*NRM Open Horse National Series 1.10m']
    .map((class_name) => ({ class_name, horse_name: 'H', rider_name: 'R' }));
  const { keep, skipped } = splitNonJumping(rows);
  assert.deepEqual(keep.map((r) => r.class_name), ['Open Horse 120cm Art 238.2.2']);
  assert.equal(skipped.length, 2);
});

// Real Main Events classes, SCNO Spring and Central HB 2026: the show hunter
// ring has plain names, no article and no faults or times.
test('Main Events classes with no article, series or scores are suspected show hunter', () => {
  const { suspectNonJumpingKeys } = require('./src/lib/assist.js');
  const me = 'https://main-events.com/event/12566/x/classlist/1/a';
  const row = (class_raw, extra = {}) => ({ class_raw, class_name: class_raw, class_date: '2026-10-04', rider_name: 'R', horse_name: 'H', placing: '1', source_url: me, ...extra });
  const keys = suspectNonJumpingKeys([
    row('SENLAC STATION INTRO Horse 60cm'),
    row('DONALD & JANEANE STRAWBRIDGE Class 1m'),
    row('CHB COVERS INTRO Horse 90cm', { class_rules: 'Art 238.1.1 A1' }),
    row('MAINLAND COACHWORK Junior Rider Series. As per series conditions.'),
    row('Open Horse 110cm', { faults: '4' }),
    row('Intro Horse 70cm', { source_url: 'https://online.equipe.com/shows/1' }),
  ]);
  assert.deepEqual(keys, ['SENLAC STATION INTRO Horse 60cm|2026-10-04', 'DONALD & JANEANE STRAWBRIDGE Class 1m|2026-10-04']);
});

test('same class name on the same day from two class pages stays two classes', () => {
  const { splitSameNameClasses } = require('./src/lib/assist.js');
  const rows = ['a', 'b', 'a'].map((p) => ({ class_name: 'Introductory Horse 60cm', class_date: '2026-10-04', source_url: `https://main-events.com/c/${p}` }));
  assert.equal(splitSameNameClasses(rows), 1);
  assert.deepEqual(rows.map((r) => r.class_name), ['Introductory Horse 60cm', 'Introductory Horse 60cm (2)', 'Introductory Horse 60cm']);
});

test('class name height beats a wrong Height column', () => {
  const { fixHeightsFromName, nameHeight } = require('./src/lib/assist.js');
  const rows = [
    { class_name: 'PEDERSEN SPREADERS Pony Mini Prix 1.10 to 1.15m AM5 Art 238.2.2 Call Back', height_cm: '100' },
    { class_name: 'LUKE’S ELECTRICAL INTRO Pony 75cm A1 Art 238.1.1', height_cm: '70' },
    { class_name: 'Dunstan Horsefeeds Amateur Rider 110-120cm Art 238.2.2', height_cm: '115' },
    { class_name: 'LIDDY MEMORIAL Pony 1m Art 261.5.1.2 DRAW ORDER.' },
  ];
  assert.equal(fixHeightsFromName(rows), 2);
  assert.deepEqual(rows.map((r) => Number(r.height_cm)), [115, 75, 115, 100]);
  assert.match(rows[0].notes, /said 100, set to 115/);
  assert.equal(nameHeight('Open Horse Art 238.2.2'), null);
  assert.deepEqual(nameHeight('Pony Grand Prix 1.20m-1.30m Art 261 5.1.2'), { lo: 120, hi: 130 });
  assert.deepEqual(nameHeight('Pro Am 1.20m - 1.30m'), { lo: 120, hi: 130 });
  assert.deepEqual(nameHeight('Open Pony 1m-1.05m'), { lo: 100, hi: 105 });
  assert.deepEqual(nameHeight('Horse 55-60cm one round'), { lo: 55, hi: 60 });
  assert.deepEqual(nameHeight('Open Pony 95m Art 238 2.2'), { lo: 95, hi: 95 });
  assert.deepEqual(nameHeight('Open Horse 1.10m Two phase Art 274 2.5.1'), { lo: 110, hi: 110 });
});

test('series typos seen live still get their key', () => {
  const { suggestSeriesKey } = require('./src/lib/seriesKeys.js');
  assert.equal(suggestSeriesKey('The Rider Shop Pony Grand Prox Series in conj with Tony Hutton'), 'pony-grand-prix-series');
  assert.equal(suggestSeriesKey('New Zealand Warmblood Assn 6 Yr Old Young Horse Series in conjun with The Point Butcher'), 'six-yo-series');
  assert.equal(suggestSeriesKey('ESNZ Pony Grad Prix Series 120-130cm Art 261.5.1.2'), 'pony-grand-prix-series');
  assert.equal(suggestSeriesKey('5-year-old Futurity – 1.05m'), null);
});
