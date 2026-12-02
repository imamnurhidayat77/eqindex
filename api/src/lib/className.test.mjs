// Class-name cleaning on real 2026-27 class titles.
// Run: node --test src/lib/className.test.mjs  (no DB, no network)
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanClassName, cleanRecordClassNames } from './className.js';
import { suggestSeriesKey } from './seriesKeys.js';

const CASES = [
  ['1029 STIRRUP & STONE PHOTOGRAPHY Intro Hack 65cm Art 238.2.1',
    { name: 'Intro Hack 65cm', sponsor: 'STIRRUP & STONE PHOTOGRAPHY', class_number: 1029, rules: 'Art 238.2.1' }],
  ['5 Open Horse 1.35m Art 238.2.2 A5 Kindly Sponsored by Float Factory',
    { name: 'Open Horse 1.35m', sponsor: 'Float Factory', class_number: 5, rules: 'Art 238.2.2 A5' }],
  ['28 NZ WARMBLOOD ASSOCIATION 6 Year Old Young Horse Series A1 1.20m ART 238.1.1',
    { name: '6 Year Old Young Horse Series 1.20m', sponsor: 'NZ WARMBLOOD ASSOCIATION', class_number: 28 }],
  ['Tauriko Classic Cars Horse 1.20m Championships - Article 238.2.2, Article 245.3 IJO',
    { name: 'Horse 1.20m Championships', sponsor: 'Tauriko Classic Cars', class_number: null }],
  ['6 Dunstan Horsefeeds Amateur Series in conj with CSJ Horsetrucks 1.10-1.20 Art 238.2.2 A5',
    { name: 'Amateur Series 1.10-1.20', sponsor: 'Dunstan Horsefeeds / CSJ Horsetrucks' }],
  ['1015 HORSE BUSINESS Introductory Hack 80cm Two Phase Art 274.1.5.2',
    { name: 'Introductory Hack 80cm Two Phase', sponsor: 'HORSE BUSINESS' }],
  ['9 Dunstan Horse feeds in conj with River Gorge Cottages Amateur Rider Series Art 238.2.2 1.10-1.20m',
    { name: 'Amateur Rider Series 1.10-1.20m', sponsor: 'Dunstan Horse feeds / River Gorge Cottages', class_number: 9 }],
  ['12 Dunstan Horse feeds in conj with River Gorge Cottages Pro Am Series Art 238.2.2 1.20-1.30m',
    { name: 'Pro Am Series 1.20-1.30m', sponsor: 'Dunstan Horse feeds / River Gorge Cottages' }],
  ['7 Seahorse Supplements in conj with ABC Trucks Pro Amateur Rider Series 1.20-1.30m Art 238.2.2',
    { name: 'Pro Amateur Rider Series 1.20-1.30m', sponsor: 'Seahorse Supplements / ABC Trucks' }],
  ['5 NRM Pro-Amateur Series sponsored by Jumps Ltd 1.20m',
    { name: 'Pro-Amateur Series 1.20m', sponsor: 'NRM / Jumps Ltd' }],
  ['8 Junior Rider 1.05m Kindly sponsored by Smith Farms Junior Series',
    { name: 'Junior Rider 1.05m Junior Series', sponsor: 'Smith Farms' }],
  ['7 Still Waters Sport Horses South Island Junior - Amateur Series 1.10m - 1.20m *EquiLise South Island Series* Article 238.2.2 A5',
    { name: 'South Island Junior - Amateur Series 1.10m - 1.20m', sponsor: 'Still Waters Sport Horses' }],
  ['18 Intro Horse 70cm Art 274.2.5.1 (Special 2 Phase)', { name: 'Intro Horse 70cm Special 2 Phase' }],
  ['30 Warren Farrier Introductory Horse 80cm Article 274.1.5.3: 2 Phase', { name: 'Introductory Horse 80cm 2 Phase' }],
  ['2035 Harrison Transport Pony Grand Prix Series Article 261 5.1.2',
    { name: 'Pony Grand Prix Series', rules: 'Article 261 5.1.2' }],
  ['11 Open Horse 1.10m Art 238.2.2 / 245.3 IJO (This class is part of the Main Events Series)', { name: 'Open Horse 1.10m' }],
  ['277 HELEN THE PHYSIO Open Horse 1.10m Art 238.2.2 Art 245.3 IJO. INCLUDES MAIN-EVENTS 1.10m SERIES', { name: 'Open Horse 1.10m' }],
  ['1025 PROPERTY BROKERS Horse Grand Prix Series Art 261.5.1.1 1.40-1.50m', { name: 'Horse Grand Prix Series 1.40-1.50m' }],
  ['2 KB Contracting & Quarries Ltd Riders Choice Open Horse 1.30m & 1.40m Article 238.2.1 A2',
    { name: 'Riders Choice Open Horse 1.30m & 1.40m', sponsor: 'KB Contracting & Quarries Ltd' }],
  ['7 Seahorse Supplements Pro Amateur Rider Series 1.20-1.30m Art238.2.2', { name: 'Pro Amateur Rider Series 1.20-1.30m' }],
  ['27 70cm Pony Intro Article 238.1.1', { name: '70cm Pony Intro', class_number: 27, sponsor: null }],
  ['Horse 1.25m (238.2.2) IJO', { name: 'Horse 1.25m', rules: '238.2.2 IJO' }],
  // Grades and ages are part of the class, not a sponsor.
  ['55 Cat A Championship HOYQ 70cm', { name: 'Cat A Championship HOYQ 70cm', sponsor: null, class_number: 55 }],
  ['58 ESNZ Cat B National Series HOYQ 80cm', { name: 'Cat B National Series HOYQ 80cm', sponsor: 'ESNZ' }],
  ['2031 Future Focus 6-Year Old Futurity', { name: '6-Year Old Futurity', sponsor: 'Future Focus', class_number: 2031 }],
  ['Horse 1.40m (238.2.1) 1.30m & 1.40m will be run in conjunction over the same course - you may enter one or the other',
    { name: 'Horse 1.40m', rules: '238.2.1' }],
  ['52 *Open Pony HOYQ 70cm Cat A', { name: 'Open Pony HOYQ 70cm Cat A', sponsor: null, class_number: 52 }],
  // Numbers that are part of the class stay.
  ['5 Year Old Young Horse Series', { name: '5 Year Old Young Horse Series', class_number: null }],
  // Clean input is untouched; an empty result falls back to the original.
  ['Grand Prix', { name: 'Grand Prix', sponsor: null, rules: null }],
  ['40', { name: '40' }],
];

for (const [raw, want] of CASES) {
  test(`clean: ${raw}`, () => {
    const got = cleanClassName(raw);
    assert.equal(got.raw_name, raw);
    for (const [k, v] of Object.entries(want)) assert.deepEqual(got[k], v, k);
  });
}

test('series key from the cleaned name matches the original', () => {
  for (const [raw] of CASES) {
    assert.equal(suggestSeriesKey(cleanClassName(raw).name), suggestSeriesKey(raw), raw);
  }
});

test('records keep the original and are not cleaned twice', () => {
  const recs = [
    { class_name: '5 Open Horse 1.35m Art 238.2.2 A5 Kindly Sponsored by Float Factory' },
    { class_name: 'My edited name', class_raw: '5 Open Horse 1.35m Art 238.2.2' },
    { class_name: 'Grand Prix' },
  ];
  cleanRecordClassNames(recs);
  assert.deepEqual(recs[0], {
    class_name: 'Open Horse 1.35m', class_raw: '5 Open Horse 1.35m Art 238.2.2 A5 Kindly Sponsored by Float Factory',
    class_sponsor: 'Float Factory', class_rules: 'Art 238.2.2 A5', class_no: '5',
  });
  assert.equal(recs[1].class_name, 'My edited name');
  assert.deepEqual(recs[2], { class_name: 'Grand Prix', class_raw: 'Grand Prix' });
});

test('a prefix is kept when only a height would be left (Equifest Pegasus)', () => {
  assert.equal(cleanClassName('Phase 1 - Pegasus Style Phase, 70cm').name, 'Phase 1 - Pegasus Style Phase, 70cm');
  assert.equal(cleanClassName('Phase 2 - Pegasus Power Phase, 1.00m').name, 'Phase 2 - Pegasus Power Phase, 1.00m');
  assert.equal(cleanClassName('Equifest Championship Horse 1.25m').name, 'Championship Horse 1.25m');
});
