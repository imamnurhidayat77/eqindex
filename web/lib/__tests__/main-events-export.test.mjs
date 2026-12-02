// Main Events bookmarklet mapper (public/main-events-export.js).
// Rows copied from a real class page (Northland Area Grand Prix Show,
// Labour Weekend 2026, class 1), including its data-entry quirks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../../public/main-events-export.js', import.meta.url), 'utf8');
const ctx = { __mainEventsNoRun: true };
vm.runInNewContext(src, ctx);
const { parseClass, toCsv, isoDate, heightCm, headerKey } = ctx.mainEventsExport;

const HEADERS = [
  ['Bk No', 'Sort by Back Number'], ['Status', 'Sort by Status (Pending, active, scratched)'],
  ['St Num', 'Sort by Start Number'], ['Name', 'Sort by Horse/Pony Name'], ['Sire', 'Sort by Sire'],
  ['Name', 'Sort by Rider Name'], ['Region', 'Sort by City/Town'], ['PL', ''], ['R1 F', ''], ['R1 T', ''],
  ['JO F', ''], ['JO Time', ''], ['Pts', ''], ['Notes', ''], ['$PM', ''],
].map(([text, title]) => ({ text, title }));
const row = (...c) => c;
const CLASS = {
  title: '1 - Tristram Northland-Welcome Stakes Horse 1.10 Art 238.2.1 - Part of main events series',
  info: { 'Start Date': '24 Oct 2026', Height: '1.10', Section: 'Showjumping' },
  headers: HEADERS,
  rows: [
    row('', '', '12', 'AS Carluccio', '-', 'Georgia Lawrie', 'Kumeu', '', '', '', '', '', '', '', ''),
    row('', '', '4', 'Golden Girl MVNZ', '-', 'Harley Ferguson', '-', '1', '0', '60.28', '60.28', '60.28', '6', '', '60'),
    row('', '', '6', 'My BFG', '-', 'Shanti aplin', '-', '4', '67.18', '67.18', '67.18', '67.18', '2', '', '20'),
    row('', '', '10', 'Pia DP', 'Eagle Rock', 'Isabelle Jameson', 'Whangarei', '3', '0', '65.55', '65.55', '65.55', '3', '', '30'),
    row('', 'Scratched', '9', 'Ragnar Xtreme', 'Cassiano', 'Cooper Lonergan', '-', '', '', '', '', '', '', '', ''),
    row('', '', '7', 'Cartendo', '-', 'Fiona Honeyman', '-', 'E', '', '', '', '', '', '', ''),
  ],
};

test('maps the Northland sample, dropping copied jump-off cells', () => {
  const out = parseClass(CLASS);
  assert.equal(out.records.length, 4);
  assert.equal(out.skipped, 2);
  const [gold, bfg, pia, elim] = out.records;
  assert.equal(gold.class_name, 'Tristram Northland-Welcome Stakes Horse 1.10 Art 238.2.1 - Part of main events series');
  assert.equal(gold.class_date, '2026-10-24');
  assert.equal(gold.height_cm, 110);
  assert.deepEqual([gold.horse_name, gold.rider_name, gold.placing, gold.faults, gold.time, gold.prize], ['Golden Girl MVNZ', 'Harley Ferguson', 1, 0, 60.28, 60]);
  assert.equal(gold.jumpoff_faults, undefined);
  assert.equal(gold.jumpoff_time, undefined);
  assert.equal(pia.sire, 'Eagle Rock');
  assert.equal(gold.sire, undefined);
});

test('a time typed into the faults cell is not stored as faults', () => {
  const bfg = parseClass(CLASS).records[1];
  assert.equal(bfg.faults, undefined);
  assert.equal(bfg.time, 67.18);
  assert.equal(bfg.placing, 4);
  assert.match(bfg.notes, /67\.18/);
  assert.equal(parseClass(CLASS).odd, 1);
});

test('status codes in the placing column', () => {
  const elim = parseClass(CLASS).records[3];
  assert.equal(elim.status, 'E');
  assert.equal(elim.placing, undefined);
});

test('a real jump-off is kept', () => {
  const out = parseClass({ ...CLASS, rows: [row('', '', '1', 'A', '-', 'B', '-', '1', '0', '70.1', '4', '38.2', '', '', '')] });
  assert.equal(out.records[0].jumpoff_faults, 4);
  assert.equal(out.records[0].jumpoff_time, 38.2);
});

test('helpers', () => {
  assert.equal(isoDate('3 Dec 2026'), '2026-12-03');
  assert.equal(heightCm('90cm'), 90);
  assert.equal(heightCm('1.05-1.10'), '');
  assert.equal(headerKey('R2 T', ''), 'round2_time');
  assert.equal(headerKey('Ph2 F', ''), 'round2_faults');
  assert.equal(headerKey('Pts', ''), null);
  const csv = toCsv([{ class_name: 'A, B', horse_name: 'H "x"', rider_name: 'R' }]);
  assert.equal(csv.split('\n')[1].startsWith('"A, B",,,"H ""x""",R'), true);
});

// Second layout, seen at Southern Canterbury A&P Spring Show 2026 (class 450,
// Art 274.1.5.3): Horse/Pony + Rider headers, Rank for every finisher, Pl only
// for prize places, and the phase 2 faults labelled "TOT F" beside "JO T".
test('Southern Canterbury layout: rank, TOT F + JO T', () => {
  const headers = ['St No', 'Horse/Pony', 'Sire', 'Rider', 'Rank', 'R1 F', 'R1 T', 'Qual?', 'R2 F', 'R2 T', 'TOT F', 'JO T', 'Pl', 'Pts', 'Notes', '$PM']
    .map((text) => ({ text: `${text} ⇅`, title: '' }));
  const out = parseClass({
    title: '450 - South Canterbury Open Horse Series 110cm Art 274.1.5.3',
    info: { 'Start Date': '10 Oct 2026', Height: '1.1', Section: 'ShowJumping' },
    headers,
    rows: [
      ['5', 'Allie Saab', '-', 'Candace Kingsbury', '10', '4', '51.8', '', '', '', '', '', '', '', '', ''],
      ['14', 'Chronos QSH', 'Eros K', 'Kate Perry', '3', '0', '55.42', '', '', '', '0', '31.41', '3', '0', '', '25'],
      ['8', 'Jackie O NZPH', '-', 'Tamara Silcock', '7', '0', '51.4', '', '', '', '4', '33.88', '', '', '', ''],
    ],
  });
  assert.equal(out.records.length, 3);
  const [allie, chronos, jackie] = out.records;
  assert.deepEqual([allie.placing, allie.faults, allie.time, allie.jumpoff_faults], [10, 4, 51.8, undefined]);
  assert.deepEqual([chronos.placing, chronos.jumpoff_faults, chronos.jumpoff_time, chronos.prize, chronos.sire], [3, 0, 31.41, 25, 'Eros K']);
  assert.deepEqual([jackie.placing, jackie.jumpoff_faults, jackie.jumpoff_time], [7, 4, 33.88]);
  assert.equal(chronos.height_cm, 110);
});

// Northland class 7 (Art 238.2.2): times typed under "F" and faults under "T".
test('swapped faults/time cells are put back', () => {
  const out = parseClass({ ...CLASS, title: '7 - Treadlite Young Rider- Art 238.2.2', rows: [
    row('', '', '6', 'Global PH Cupid', 'Colman', 'Ella McKay', 'Waipu', '2', '51.86', '0', '51.86', '0', '8', '', '70'),
    row('', '', '1', 'Schnapps MH', 'Stolzenberg', 'Mia Gilbert', 'Auckland', '3', '', '', '8', '', '6', '', '50'),
  ] });
  const [cupid, schnapps] = out.records;
  assert.deepEqual([cupid.placing, cupid.faults, cupid.time, cupid.notes], [2, 0, 51.86, undefined]);
  assert.deepEqual([schnapps.placing, schnapps.jumpoff_faults, schnapps.prize], [3, 8, 50]);
});

// Northland class 14 (Art 274.1.5.3): phase 2 time typed under "JO F", "JO Time" empty.
test('a time alone in the faults cell becomes the time', () => {
  const out = parseClass({ ...CLASS, title: '14 - Open Horse 95cm -Art 274.1.5.3-Two phase', rows: [
    row('', '', '10', 'Astek Galeno', 'Kinnordy Gym Bello', 'Charlotte van der Zwan', 'WHANGAREI', '6', '', '', '50.88', '', '0', '', '10'),
  ] });
  const [galeno] = out.records;
  assert.deepEqual([galeno.placing, galeno.jumpoff_faults, galeno.jumpoff_time, galeno.prize], [6, undefined, 50.88, 10]);
});

test('SCNO layout: "% Score" holds the faults, no times', () => {
  const headers = [
    ['Bk No', ''], ['Name', 'Sort by Horse/Pony Name'], ['Sire', ''], ['Name', 'Sort by Rider Name'],
    ['Region', ''], ['PL', ''], ['% Score', ''], ['Pts', ''], ['Notes', ''], ['$PM', ''],
  ].map(([text, title]) => ({ text, title }));
  const out = parseClass({
    title: '15 - Seahorse Supplements Pro-Am Rider Series in conj with RD1 Petroleum 120-130cm Art 238.2.2',
    info: { 'Start Date': '28 Nov 2026', Height: '1.25', Section: 'Showjumping' },
    headers,
    rows: [
      ['', 'Bounty GNZ', 'Candyman GNZ', 'Harriet Gardner', 'Waimate', '5', '4', '0', '', '0'],
      ['', 'Centi Jewel', 'Centavos', 'Molly Buist-Brown', '-', '1', '0', '10', '', '100'],
      ['', 'Endeavour T', 'ES Centavos', 'Harriet Gardner', 'Waimate', '6', '', '2', '', '0'],
    ],
  });
  assert.equal(out.records.length, 3);
  const [bounty, centi, endeavour] = out.records;
  assert.equal(bounty.placing, 5);
  assert.equal(bounty.faults, 4);
  assert.equal(centi.placing, 1);
  assert.equal(centi.faults, 0);
  assert.equal(centi.prize, 100);
  assert.equal(centi.height_cm, 125);
  assert.equal(endeavour.faults ?? null, null);
});

test('Central HB: cells pre-filled with 0 are not results, Pl still counts', () => {
  const headers = ['St No', 'Horse/Pony', 'Sire', 'Rider', 'Rank', 'R1 F', 'R1 T', 'Qual?', 'R2 F', 'R2 T',
    'TOT F', 'JO T', 'Pl', 'Pts', 'Notes', '$PM'].map((text) => ({ text, title: '' }));
  const out = parseClass({
    title: '3040 - MAINLAND COACHWORK Junior Rider Series. As per series conditions.',
    info: { Height: '1.25', Section: 'Showjumping & Show Hunter' },
    headers,
    rows: [
      ['6', 'Balboa NZPH', '', 'Isla Bowley', '', '', '0', '', '0', '0', '0', '', '1', '10', '', ''],
      ['10', 'Classic Encounter', 'Warpaint Amigo', 'Molly Presling', '', '', '0', '', '0', '0', '0', '', '5', '2', '', ''],
      ['9', 'Di Maggio', 'Corofino', 'Sophie Dickson', '', '', '0', '', '0', '0', '0', '', '', '', '', ''],
      ['', 'Halo', '', 'Ella Rouse', '', '', '', '', '', '', '', '', '', '', '', ''],
    ],
  });
  assert.equal(out.records.length, 2);
  assert.equal(out.skipped, 2);
  const [balboa, classic] = out.records;
  assert.equal(balboa.placing, 1);
  assert.equal(classic.placing, 5);
  for (const k of ['faults', 'time', 'round2_faults', 'round2_time', 'jumpoff_faults', 'jumpoff_time']) {
    assert.equal(balboa[k] ?? null, null, k);
  }
});

test('Canterbury A&P: TOT F is the jump-off faults, R2 F 0 alone is a placeholder', () => {
  const headers = ['St No', 'Horse/Pony', 'Sire', 'Rider', 'Pl', 'TOT F', 'JO T', 'R1 F', 'R1 T', 'Qual?', 'R2 F', 'Pts', 'Notes']
    .map((text) => ({ text, title: '' }));
  const out = parseClass({
    title: '3 - Treadlite Young Rider (Art 238.2.2) 1.25m - 1.35m, Sponsored by KATE HAMILTON.',
    info: { 'Start Date': '12 Nov 2026', Section: 'Showjumping' },
    headers,
    rows: [
      ['1', 'Dublin VWNZ', '', 'Grace Roy', '2', '23', '63.67', '4', '72.19', '', '0', '8', ''],
      ['2', 'McMillans Swipe Right', '', 'Zara Hazledine', '1', '0', '60.14', '4', '72.67', '', '0', '10', ''],
    ],
  });
  const [dublin, swipe] = out.records;
  assert.deepEqual([dublin.placing, dublin.faults, dublin.time, dublin.jumpoff_faults, dublin.jumpoff_time], [2, 4, 72.19, 23, 63.67]);
  assert.deepEqual([swipe.placing, swipe.faults, swipe.time, swipe.jumpoff_faults, swipe.jumpoff_time], [1, 4, 72.67, 0, 60.14]);
  assert.equal(swipe.round2_faults ?? null, null);
});

test('a placed row with no horse or rider name is listed, not imported', () => {
  const headers = ['St No', 'Horse/Pony', 'Sire', 'Rider', 'Rank', 'R1 F', 'R1 T', 'Qual?', 'R2 F', 'R2 T', 'TOT F', 'JO T', 'Pl', 'Pts', 'Notes', '$PM']
    .map((text) => ({ text, title: '' }));
  const out = parseClass({
    title: '14 - Seahorse Supplements in conj Prydes Easifeed Pro-Am Rider Series 120-130cm Art 238.2.2',
    info: { 'Start Date': '24 Oct 2026', Height: '1.25' },
    headers,
    rows: [['', '', '', '', '', '4', '77.01', '', '', '', '', '', '1', '10', '', '90']],
  });
  assert.equal(out.records.length, 0);
  assert.equal(out.nameless.length, 1);
  assert.match(out.nameless[0], /place 1/);
});

test('v12: every row carries the class page url for review links', () => {
  const url = 'https://www.main-events.com/event/12536/scno/classlist/1/x';
  const recs = parseClass(CLASS, url).records;
  assert.ok(recs.length > 0);
  assert.ok(recs.every((r) => r.source_url === url));
  assert.equal(parseClass(CLASS).records[0].source_url, undefined);
});
