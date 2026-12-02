// Regression test: a classified-but-not-finished round (e.g. retired in the
// jump-off but officially 2nd) must keep its placing alongside the status.
// Run: node --test src/lib/evoevents.test.mjs  (no DB, no network)
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEvoEvents } from './evoevents.js';

const text = [
  '6 Treadlite Young Rider Series 1.25m Art 238 2.2 Hide  View full',
  'RESULTS',
  'Back No  Horse  Rider  Place  Time',
  '12  Oaks Centurian  Sophia Maud  2  70.00  0  0  R',
  '13  Global PH Cupid  Ella McKay  1  68.00  0  0  0',
  '14  Amorcito  Bailey Benshaw  E  0  0',
  '15  Lonely Star  Jane Doe  R  0  0',
].join('\n');

test('retired-but-2nd keeps placing + status', () => {
  const { records } = parseEvoEvents(text);
  const sophia = records.find((r) => r.rider_name === 'Sophia Maud');
  assert.ok(sophia, 'sophia row parsed');
  assert.equal(sophia.placing, 2);
  assert.equal(sophia.status, 'retired');
  assert.equal(sophia.horse_name, 'Oaks Centurian');
});

test('finished winner untouched', () => {
  const { records } = parseEvoEvents(text);
  const ella = records.find((r) => r.rider_name === 'Ella McKay');
  assert.ok(ella, 'ella row parsed');
  assert.equal(ella.placing, 1);
  assert.ok(!ella.status, 'no status for finished round');
});

test('eliminated keeps placing when present, status set', () => {
  const { records } = parseEvoEvents(text);
  const elim = records.find((r) => r.rider_name === 'Bailey Benshaw');
  assert.ok(elim, 'eliminated row parsed');
  assert.equal(elim.status, 'eliminated');
});

test('bare retired with no placing stays unplaced', () => {
  const { records } = parseEvoEvents(text);
  const lone = records.find((r) => r.rider_name === 'Jane Doe');
  assert.ok(lone, 'lone retired row parsed');
  assert.equal(lone.status, 'retired');
  assert.ok(lone.placing === null || lone.placing === undefined);
});

// Excerpt of a real EvoEvents RESULTS WEB PAGE printed to PDF (public
// results, Wanganui A&P 2026), extracted line-aware like the browser does.
const WEB_EXPORT = [
  "Results  /  Wanganui A&P Show JUMPING ONLY Show 2026",
  "Wanganui A&P Show JUMPING ONLY Show 2026 — Results",
  "\t‹ Event details",
  "14 Nov 2026 – 15 Nov 2026 · 356 classes",
  "↻  Refresh",
  "CLASSES",
  "10",
  "YARDING WAITLIST  Hide",
  "No entries or results to show for this class yet.",
  "276",
  "JAN DAVIS Masters class Open Horse 1.05m - 1.10M Art 238.2.2  ✓  Approved  Hide",
  "✓  Results approved, 30 Nov, 11:39am",
  "FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)",
  "Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  Rnd 2 Time  Rnd 2 TP  Rnd 2 JP  Rnd 2 Total",
  "3  Joeseffy  Jillian Watson  1  81.5  0  0  0  1",
  "2  Dancing Queen MW  Carolyn Hinton  2  68.19  0  8  8  2",
  "5  Gael Force  Todd Gloyn  3  73.02  0  8  8  3",
  "4  A & P Firenze  Bev Mulder  4  100.5  18  4  22  4",
  "",
  "FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)",
  "Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  Rnd 2 Time  Rnd 2 TP  Rnd 2 JP  Rnd 2 Total",
  "1  Cahlua Xtreme  Todd Gloyn  0  0  E  E",
  "HELEN THE PHYSIO Open Horse 1.10m Art 238.2.2 Art 245.3 IJO. INCLUDES MAIN-EVENTS 1.10m SERIES  ✓  Approved",
  "277  Hide",
  "Sponsored by Helen the physio",
  "✓  Results approved, 30 Nov, 11:39am",
  "FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)",
  "Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  Rnd 2 Time  Rnd 2 TP  Rnd 2 JP  Rnd 2 Total",
  "105  Wicked Mr Fox  Paris Karl-Fields  1  73.08  0  0  0  1  35.86  0  0  0",
  "195  Cahlua Xtreme  Todd Gloyn  2  75.26  0  0  0  3  36.16  0  0  0",
  "148  Haupouri Jedi  Madeline Honeyfield  3  73.23  0  0  0  2  37.45  0  0  0",
  "201  A & P Cenricho  Zara Sutton  4  76.41  0  0  0  4  38.96  0  0  0",
  "87  Pure Silhouette  Vania Mason  5  67.24  0  4  4  5",
  "56  Waimamaku Nikau  Heather O''Neill  6  70.58  0  4  4  6",
  "89  Centaire Max  $  Vania Mason  7  71.99  0  4  4  7",
  "133  Audi Xtreme  Laine Cameron  8  74.31  0  4  4  8",
  "149  Kabo Silver Lining  Pippa Honeyfield  9  75.69  0  8  8  9",
  "134  Brooklyn 99  Laine Cameron  10  77.39  0  8  8  10",
  "29  Ragnar of Valhalla  Jess Mangan  11  79.65  0  8  8  11",
  "115  Tallyho Lancaster  Daniella Jelliman  12  80.8  0  12  12  12",
  "46  Grand Central  Lauryn Hamblyn  13  85.57  3  16  19  13",
  "66  Papanui Just a Diamond  Maria Miller  14  99.79  17  4  21  14",
  "77  Roany  Kirsty Fabish  15  96.89  14  8  22  15",
  "",
  "FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)",
  "Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  Rnd 2 Time  Rnd 2 TP  Rnd 2 JP  Rnd 2 Total",
  "138  WSJ Dakota  Daniel Webb  16  110.68  28  16  44  16",
  "142  Bess Believe It  Olivia Wilson  0  0  R  R",
  "290  THE RIDER SHOP Pony Grand Prix series 1.20-1.30m Art 261.5.1.2 Winners rug sponsored by CJ NEWLAND LOGGING  ✓  Approved  Hide",
  "✓  Results approved, 30 Nov, 11:39am",
  "FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)",
  "Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  Rnd 2 Time  Rnd 2 TP  Rnd 2 JP  Rnd 2 Total",
  "2  Tallyho Scoundrel  Daniella Jelliman  1  80.65  0  4  4  1",
  "1  MN Crusader  Tayla Jamieson  0  0  E  E",
  "291  Property Brokers Horse Grand Prix Series1.40-1.50m Art 261.5.1.2 Winners rug sponsored by INTEGRITY MOTORS  Hide",
  "",
  "No entries or results to show for this class yet.",
  "295  Intro Pony 70cm 274.2.5.1 special 2 phase  ✓  Approved  Hide",
  "✓  Results approved, 30 Nov, 11:39am",
  "FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)",
  "Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  Rnd 2 Time  Rnd 2 TP  Rnd 2 JP  Rnd 2 Total",
  "3  Scott Free  Vinnie Drought  1  28.59  0  0  0  1  37.81  0  0  0",
  "13  Hawkdun Red Dazzler  Zoe Williams  2  29.96  0  0  0  1  40.35  0  0  0",
  "1  Onika off Guard  Abbey Clapison  3  39.1  0  0  0  1  42.87  0  0  0",
  "8  Windsor Gangster  Harriet McAree  4  35.62  0  0  0  1  44.56  0  0  0",
  "7  Little Explorer  Georgia McAree  5  47.78  0  0  0  1  48.31  3  0  3",
  "4  Windermere Silvery Moon  Issy Fenton  6  38.13  0  0  0  1  41.09  0  4  4",
  "5  Mahoe Moon Jay  Jayla Fleming  7  38.65  0  4  4  9  44.31  0  0  4",
  "6  Oh My Choux Fly  Quinn Hamilton  8  34.97  0  0  0  1  44.34  0  4  4",
  "2  Patches n Cream  Vinnie Drought  9  29.37  0  0  0  1  46.44  1  4  5",
  "12  The Last Gladiator  Lilly Raithby  10  42.15  0  8  8  10  42.34  0  0  8",
  "11  Invictus KH  Grace O''Leary  11  67.88  20  0  20  11  0  0  E  E",
  "9  Grassendale Fever  Abbie Meyer  0  0  E  E",
  "10  Fun House  Mya Nickalls  0  0  E  E",
].join('\n');

const byClass = (records) => records.reduce((m, r) => ((m[r.class_name] ||= []).push(r), m), {});

test('web-page export: every title layout is recognised (number before, after, same line)', () => {
  const { records, classesFound, resultsSections, blocking } = parseEvoEvents(WEB_EXPORT);
  const counts = Object.fromEntries(Object.entries(byClass(records)).map(([k, v]) => [k.split(' ')[0], v.length]));
  assert.deepEqual(counts, { 276: 5, 277: 17, 290: 2, 295: 13 }); // waitlist + 291 have no results
  assert.equal(classesFound, 4);
  assert.equal(resultsSections, 4);
  assert.equal(blocking, null);
  assert.equal(Object.keys(byClass(records))[0], '276 JAN DAVIS Masters class Open Horse 1.05m - 1.10M Art 238.2.2');
});

test('web-page export: a class continued after a page break stays one class, no duplicates', () => {
  const { records } = parseEvoEvents(WEB_EXPORT);
  for (const [cls, rows] of Object.entries(byClass(records))) {
    const keys = rows.map((r) => `${r.horse_name}|${r.rider_name}`);
    assert.equal(new Set(keys).size, keys.length, `duplicate horse+rider in ${cls}`);
  }
  assert.ok(byClass(records)['277 HELEN THE PHYSIO Open Horse 1.10m Art 238.2.2 Art 245.3 IJO. INCLUDES MAIN-EVENTS 1.10m SERIES']
    .some((r) => r.horse_name === 'WSJ Dakota' && r.placing === 16)); // row after the repeated header
});

test('web-page export: round 2 columns map to round2_*, round-2 eliminations keep the placing', () => {
  const { records } = parseEvoEvents(WEB_EXPORT);
  const fox = records.find((r) => r.horse_name === 'Wicked Mr Fox');
  assert.equal(fox.placing, 1); assert.equal(fox.time, 73.08);
  // Class 277 is Art 238.2.2 IJO: its second round is a jump-off.
  assert.equal(fox.jumpoff_time, 35.86); assert.equal(fox.jumpoff_faults, 0);
  assert.equal(fox.format, 'Jump-off'); assert.equal(fox.round2_time, undefined);
  const invictus = records.find((r) => r.horse_name === 'Invictus KH');
  assert.equal(invictus.placing, 11);
  assert.equal(invictus.status, undefined);
  assert.equal(invictus.notes, 'Phase II: eliminated'); // 274.2.5.1 two-phase class
  assert.equal(invictus.rider_name, "Grace O'Leary"); // export's O''Leary unescaped
  const cahlua = records.find((r) => r.horse_name === 'Cahlua Xtreme' && r.class_name.startsWith('276'));
  assert.equal(cahlua.status, 'eliminated'); // round-1 elimination stays a status
});

test('web-page export: a two-phase Phase II keeps only its own penalties', () => {
  const { records } = parseEvoEvents(WEB_EXPORT);
  const pick = (h) => records.find((r) => r.horse_name === h);
  // 274.2.5.1 special 2 phase: "Rnd 2 Total" is the running total.
  const mahoe = pick('Mahoe Moon Jay');
  assert.equal(mahoe.format, 'Two-phase');
  assert.equal(mahoe.faults, 4); assert.equal(mahoe.round2_faults, 0);
  const gladiator = pick('The Last Gladiator');
  assert.equal(gladiator.faults, 8); assert.equal(gladiator.round2_faults, 0);
  assert.equal(pick('Patches n Cream').round2_faults, 5);
});

test('safety gate: a class title the parser misses blocks the file (structural, no approval needed)', () => {
  // Strip the 295 title's markers: its rows would fall under the empty 291.
  const broken = WEB_EXPORT.replace('295  Intro Pony 70cm 274.2.5.1 special 2 phase  ✓  Approved  Hide', '295  Intro Pony 70cm 274.2.5.1 special 2 phase');
  const { blocking } = parseEvoEvents(broken);
  assert.match(blocking, /did not match a class title|could not read/);
  assert.match(blocking, /Do not commit this file/);
  assert.doesNotMatch(blocking, /of \d+ classes with results/); // no more "42 of 6" style counts
  // and a file whose titles are all unreadable is refused outright
  const none = WEB_EXPORT.replace(/  ✓  Approved  Hide|  Hide$/gm, '').replace(/✓  Approved/g, '');
  assert.ok(parseEvoEvents(none).blocking);
});

// Excerpt of another EvoEvents results web page (public results, Show
// Jumping Canterbury Labour Weekend 2026): provisional classes next to an
// approved one, and a class number printed as "45  SJ map  Hide".
const PROVISIONAL_EXPORT = [
  "Results  /  Show Jumping Canterbury Forelock.Ai by Waimakariri Farm Labour Weekend Jumping Carnival",
  "Show Jumping Canterbury Forelock.Ai by Waimakariri Farm",
  "\t‹ Event details",
  "Labour Weekend Jumping Carnival — Results",
  "25 Oct 2026 – 26 Oct 2026 · 117 classes",
  "↻  Refresh",
  "SHOW JUMPING",
  "1  Open Horse 1.20m Article 238.2.1 A2  Hide",
  "\tRESULTS (PRELIMINARY IF LIVE)",
  "Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total",
  "\tJ1 JOHN LAWSON",
  "195  Haupouri Dakota NZPH  Molly Buist Brown  1  69.92  0  0  0",
  "28  Cascade  Lucinda Askin  2  76.29  0  0  0",
  "106  Miss Skyfall  Hayley Morris  3  76.38  0  0  0",
  "65  Double J Sunshine  Katharine Coleman  4  76.76  0  0  0",
  "161  My Lion Heart  Danielle Guiver  5  78.12  0  0  0",
  "159  Haupouri Chantilly NZPH  Amy Mcmullan  6  78.6  0  0  0",
  "242  Schweppes Xtreme  Francesca Bishell  7  80.41  0  0  0",
  "36  Sienna MVNZ  Grace Percy  8  82.16  0  0  0",
  "",
  "\tRESULTS (PRELIMINARY IF LIVE)",
  "Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total",
  "NZPH 7 Year Old Breeders Series in conj with DJ Hewitt Builders 1.30m art 238.2.2  ✓  Approved",
  "44  Hide",
  "Sponsored by DJ Hewitt Builders",
  "✓  Results approved, 26 Oct, 11:03am",
  "FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)",
  "Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  Rnd 2 Time  Rnd 2 TP  Rnd 2 JP  Rnd 2 Total",
  "195  SLE Limoncello  Molly Buist Brown  1  90.64  0  4  4  1",
  "280  Beaumont Ivan  Jessica Hore  2  92.42  3  8  8  2",
  "Equus Elite Horse Championship 1.25m Art 238.2.2",
  "45  SJ map  Hide",
  "Sponsored by Equus Elite",
  "",
  "Show Jumping course map",
  "FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)",
  "Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  Rnd 2 Time  Rnd 2 TP  Rnd 2 JP  Rnd 2 Total",
  "195  Haupouri Dakota NZPH  Molly Buist Brown  1  85.93  0  0  0  3  43.15  0  0  0",
  "43  LT Holst Diamond Queen  Becky Pinfold  2  84.65  0  0  0  1  44.62  0  0  0",
  "195  Vali  Molly Buist Brown  3  88.26  0  0  0  7  41.27  0  4  4",
  "211  PL Fox D''Amour  Maygen Gubb  4  87.27  0  0  0  4  42  0  4  4",
  "169  McMillans Swipe Right  Zara Hazledine  5  84.84  0  0  0  2  46.2  0  4  4",
  "240  Dublin VWNZ  Grace Roy  6  87.51  0  0  0  5  47.33  0  4  4",
  "21  Delphine NZPH  Cara Quinn  7  88.14  0  0  0  6  54.17  0  4  4",
  "65  Double J Sunshine  Katharine Coleman  8  78.8  0  4  4  8",
  "20  Global PH Florence  Peita Milne  9  85.27  0  4  4  9",
  "193  Endeavour T  Harriet Gardner  10  93.03  1  4  5  10",
  "184  LT Holst Chief  Sonya Benison  11  82.82  0  8  8  11",
].join('\n');

test('provisional web export: not blocked, approval kept per row, provisional classes listed', () => {
  const { records, blocking, provisional } = parseEvoEvents(PROVISIONAL_EXPORT);
  assert.equal(blocking, null); // missing "Results approved" is not a misfile
  const counts = Object.fromEntries(Object.entries(byClass(records)).map(([k, v]) => [k.split(' ')[0], [v.length, v[0].results_approved]]));
  assert.deepEqual(counts, { 1: [8, false], 44: [2, true], 45: [11, false] });
  assert.deepEqual(provisional.map((p) => [p.name.split(' ')[0], p.rows]), [['1', 8], ['45', 11]]);
});

test('"45  SJ map  Hide" carries the class number; missing it would be caught', () => {
  const { records } = parseEvoEvents(PROVISIONAL_EXPORT);
  assert.ok(records.some((r) => r.class_name === '45 Equus Elite Horse Championship 1.25m Art 238.2.2' && r.horse_name === 'Haupouri Dakota NZPH'));
  // Without the number line the title is in no known layout. It is still
  // taken as the next table's class (never filed under class 44), with a
  // warning to check the name in review, and the file is not refused.
  const noNumber = parseEvoEvents(PROVISIONAL_EXPORT.replace('45  SJ map  Hide', 'SJ map'));
  assert.equal(noNumber.blocking, null);
  assert.ok(noNumber.records.some((r) => r.class_name === 'Equus Elite Horse Championship 1.25m Art 238.2.2' && r.horse_name === 'Haupouri Dakota NZPH'));
  assert.ok(!noNumber.records.some((r) => /^44 /.test(r.class_name) && r.horse_name === 'Haupouri Dakota NZPH' && r.placing === 1 && r.rider_name === 'Molly Buist Brown' && r.time === 85.93));
  assert.ok(noNumber.warnings.some((w) => /unusual layout/.test(w)));
});

test('files without approval markers carry no approval state', () => {
  const { records, provisional } = parseEvoEvents(text);
  assert.equal(records[0].results_approved, undefined);
  assert.deepEqual(provisional, []);
});

// Older EvoEvents export (Feilding Spring Show 2026): the second round is
// headed "JO Time / JO Time Pen / JO Jump Pen / Final Total" for jump-off
// AND two-phase classes, and "Final Total" is a running total.
const OLD_JO_EXPORT = [
  'Results  /  Feilding Spring Show 2026',
  'Feilding Spring Show 2026 — Results  < Event details',
  '18 Sep 2026 – 20 Sep 2026 · 48 classes',
  '↻  Refresh',
  'CLASSES',
  '6  1.15m Open Horse Article 274.2.5.1  Hide  View full',
  '',
  'FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)',
  'Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  JO Time  JO Time Pen  JO Jump Pen  Final Total',
  '5  De Silver Lining  Elyza Mcdonald  1  42.39  0  0  0  1  35.88  0  0  0',
  "6  Brooklyn Lyric  Nicholas O''Leary  7  45.39  0  4  4  8  44.42  1  0  5",
  '8  My Razzle Dazzle  Phoebe Wilkie  9  60.15  11  0  11  10  39.03  0  4  15',
  '1  Kiwi Melody  Olivia Woodward  10  45.65  0  8  8  9  48.33  5  4  17',
  "11  D''vine Spellbound  Charlotte Sowry  0  0  E  E",
  '11  Dunstan Horsefeeds Amateur Rider Article 238.2.2  Hide  View full',
  'FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)',
  'Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  JO Time  JO Time Pen  JO Jump Pen  Final Total',
  '7  Donatello Braveheart  Vianne Downs  1  86.89  0  0  0  2  61.53  0  4  4',
  '3  MJK Pinot  Charlotte Wright  2  79.37  0  0  0  1  72.19  4  8  12',
  '1  Gothenburg  Charlotte Miles  3  82.07  0  4  4  3',
  '17  90cm Open Pony Article 274.2.5.1  Hide  View full',
  'FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)',
  'Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  JO Time  JO Time Pen  JO Jump Pen  Final Total',
  '10  Byzance Little Jett  Hebe Truebridge  1  46.3  0  0  0  1  34.09  0  0  0',
  '7  Pandoras Charm  Te Paea Hathaway  13  61.72  6  0  6  12  0  0  E  E',
].join('\n');

test('older "JO Time" export: second round read, placed by article, TP + JP', () => {
  const { records } = parseEvoEvents(OLD_JO_EXPORT);
  const pick = (h) => records.find((r) => r.horse_name === h);
  const kiwi = pick('Kiwi Melody'); // two-phase: Phase II = 5 + 4
  assert.equal(kiwi.format, 'Two-phase'); assert.equal(kiwi.round2_faults, 9); assert.equal(kiwi.round2_time, 48.33);
  assert.equal(kiwi.faults + kiwi.time_faults + kiwi.round2_faults, 17); // = Final Total
  assert.equal(pick('My Razzle Dazzle').round2_faults, 4);
  const pinot = pick('MJK Pinot'); // jump-off: JO = 4 + 8
  assert.equal(pinot.format, 'Jump-off'); assert.equal(pinot.jumpoff_faults, 12); assert.equal(pinot.round2_faults, undefined);
  assert.equal(pick('Donatello Braveheart').jumpoff_faults, 4);
  assert.equal(pick('Gothenburg').jumpoff_faults, undefined); // did not jump off
  const pandora = pick('Pandoras Charm'); // eliminated in Phase II, round 1 stands
  assert.equal(pandora.placing, 13); assert.equal(pandora.notes, 'Phase II: eliminated');
  assert.equal(pandora.round2_faults, undefined);
});

test('split titles: "33  Hide  View full" before, "2004  Hide" after the title', () => {
  const H = 'Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  JO Time  JO Time Pen  JO Jump Pen  Final Total';
  const text = [
    'Results  /  Feilding Spring Show 2026',
    '32  1.00m Open Pony Article 238.2.2 IJO  Hide  View full',
    'FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)', H,
    '2  Pony One  Rider One  1  70.1  0  0  0  1  40.1  0  0  0',
    '9  Double J Twist  LouLou McNelly  0  0  E  E',
    '33  Hide  View full',
    '1.00m Open Horse Article 238.2.2 IJO',
    'FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)', H,
    '14  Southcote Cornelius  Henry Martin  4  71.57  0  0  0  1  43.96  2  4  6',
    'Performance Hoofcare Rising Stars open to 7yo & 8 yo 1.30m',
    '2004  Hide',
    'Sponsored by Performance Hoofcare',
    'FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)', H,
    '5  Glenara Kodiac  Brooke Edgecombe  1  91.73  0  0  0  3  43.08  0  0  0',
  ].join('\n');
  const { records, blocking } = parseEvoEvents(text);
  assert.equal(blocking, null);
  const cls = (h) => records.find((r) => r.horse_name === h).class_name;
  assert.equal(cls('Double J Twist'), '32 1.00m Open Pony Article 238.2.2 IJO');
  assert.equal(cls('Southcote Cornelius'), '33 1.00m Open Horse Article 238.2.2 IJO');
  assert.equal(records.find((r) => r.horse_name === 'Southcote Cornelius').jumpoff_faults, 6);
  assert.equal(cls('Glenara Kodiac'), '2004 Performance Hoofcare Rising Stars open to 7yo & 8 yo 1.30m');
});

test('timetabled export: "9:20  1  Hide" titles, start times dropped, show hunter tables skipped', () => {
  const H1 = 'Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total';
  const H2 = `${H1}  Rnd 1 Place  Rnd 2 Time  Rnd 2 TP  Rnd 2 JP  Rnd 2 Total`;
  const text = [
    'Results  /  Show Jumping Waitemata GJ Gardner Homes GP Show',
    'SATURDAY 10 OCTOBER · RING 1',
    'Nelson Truman Open Horse 1m Art 238.2.1',
    '9:20  1  Hide',
    'Sponsored by Nelson Truman',
    '\tRESULTS (PRELIMINARY IF LIVE)', H1,
    '2  River Oaks Speed Bump  Briar Woolley  4  64.55  0  0  0',
    'Groom & Gallop Open Horse 1.10m Art 238 2.1',
    '2',
    '10:42  Hide',
    'Sponsored by Groom & Gallop',
    '\tRESULTS (PRELIMINARY IF LIVE)', H1,
    '30  River Oaks Speed Bump  Briar Woolley  7  61.95  0  0  0',
    '25',
    '12:40  Property Brokers Horse Grand Prix 1.40m - 1.50m Sponsored by GJ GARDNER HOMES Art 261.5.1.2  Hide',
    'FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)', H2,
    '8  Grand Horse  Some Rider  1  70.5  0  0  0  1  40.2  0  4  4',
    '51  Welcome Hunter Introductory 60cm Cat A  Hide',
    '\tSHOW HUNTER RESULTS',
    'Back No  Horse  Rider  SH Results  Place',
    '29  Afallons Royal Salute  Harriet McAree  79  1',
    '14:30  29  Mainland Coachwork Junior Rider Series 1.15m-1.25m Art 238 2.2  Hide',
    'FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)', H2,
    '4  Junior Horse  Junior Rider  1  71.1  0  0  0  1  39.9  0  0  0',
  ].join('\n');
  const { records, blocking } = parseEvoEvents(text);
  assert.equal(blocking, null);
  const cls = (h) => records.filter((r) => r.horse_name === h).map((r) => r.class_name);
  assert.deepEqual(cls('River Oaks Speed Bump'), ['1 Nelson Truman Open Horse 1m Art 238.2.1', '2 Groom & Gallop Open Horse 1.10m Art 238 2.1']);
  assert.deepEqual(cls('Grand Horse'), ['25 Property Brokers Horse Grand Prix 1.40m - 1.50m']);
  assert.equal(records.find((r) => r.horse_name === 'Grand Horse').jumpoff_faults, 4);
  assert.deepEqual(cls('Junior Horse'), ['29 Mainland Coachwork Junior Rider Series 1.15m-1.25m Art 238 2.2']);
  assert.deepEqual(cls('Afallons Royal Salute'), []); // show hunter row is not a jumping result
});

test('class number alone after an E/E row or "No entries" still starts the next class', () => {
  const H = 'Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  JO Time  JO Time Pen  JO Jump Pen  Final Total';
  const text = [
    'Results  /  PGG WRIGHTSON NELSON SPRING SHOW JUMPING',
    '224',
    'Open Horse 1.0m 238.2.2 IJO  Hide  View full',
    'No entries or results to show for this class yet.',
    '225',
    'Introductory Pony 60cm AM5 IJO  Hide  View full',
    'FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)', H,
    '3  Pony Sixty  Rider Sixty  1  70.1  0  0  0  1  40.1  0  0  0',
    '43  Revilo IOU  Brooke Backhouse-Smith  0  0  E  E',
    '227',
    'Introductory Pony 80cm AM5 IJO  Hide  View full',
    'FIRST ROUND RESULTS  FINAL ROUND RESULTS (PRELIMINARY IF LIVE)', H,
    '11  Memphis KHH  Poppy Rieter  1  94.24  0  0  0  1  60.89  0  4  4',
  ].join('\n');
  const { records } = parseEvoEvents(text);
  const cls = (h) => records.find((r) => r.horse_name === h).class_name;
  assert.equal(cls('Pony Sixty'), '225 Introductory Pony 60cm AM5 IJO');
  assert.equal(cls('Memphis KHH'), '227 Introductory Pony 80cm AM5 IJO');
  assert.equal(records.find((r) => r.horse_name === 'Memphis KHH').jumpoff_faults, 4);
});

test('a print cut off on the right is refused with a reprint hint', () => {
  const text = [
    'Results  /  Float Factory Central Districts Spring Fling 2026',
    '8  Open Horse 1m Art 274.2.5.1 Special Two Phase  Hide  View full',
    'FIRST ROUND RESULTS  FINAL ROUND RESULTS (PR',
    'Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total  Rnd 1 Place  JO Time  JO Time Pe',
    '16  SuperFreak  Libby Warner  1  50.15  0  0  0  1  37.3  0',
  ].join('\n');
  assert.match(parseEvoEvents(text).blocking, /cut off on the right/);
  assert.equal(parseEvoEvents(OLD_JO_EXPORT).blocking, null);
});

test('second-round warnings: missing second round, unplaced round, 0 without time', async () => {
  const { secondRoundWarnings } = await import('./secondRound.js');
  const w = secondRoundWarnings([
    { class_name: '8 Open Horse 1m Art 274.2.5.1', faults: 0, time_faults: 0 },
    { class_name: '8 Open Horse 1m Art 274.2.5.1', faults: 0, time_faults: 0 },
    { class_name: 'Pony Champs', faults: 0, round2_faults: 4, round2_time: 40 },
    { class_name: '9 Open Art 238.2.2', faults: 0, jumpoff_faults: 0 },
  ]);
  assert.equal(w.length, 3);
  assert.match(w[0], /article says two phases, but no second-round results/);
  assert.match(w[1], /set the format/);
  assert.match(w[2], /0 faults but no time/);
});

test('"Article 38.2.1" (typo) still reads as a class title', () => {
  const text = [
    'Results  /  Feilding Spring Show 2026',
    '29  80cm Horse Intro Article 238.2.2 IJO  Hide  View full',
    '\tRESULTS (PRELIMINARY IF LIVE)',
    'Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total',
    '1  Horse A  Rider A  1  60.1  0  0  0',
    '30  90cm Horse Intro Article 38.2.1  Hide  View full',
    '\tRESULTS (PRELIMINARY IF LIVE)',
    'Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total',
    '2  Horse B  Rider B  1  61.1  0  0  0',
  ].join('\n');
  const { records } = parseEvoEvents(text);
  assert.equal(records.find((r) => r.horse_name === 'Horse B').class_name, '30 90cm Horse Intro Article 38.2.1');
});

test('a lone "." cell reads as 0, never NaN or null faults', () => {
  const t = [
    '6 Treadlite Young Rider Series 1.25m Art 238 2.2 Hide  View full',
    'RESULTS',
    'Back No  Horse  Rider  Place  Time',
    '21  Royal Renegade  Sam Rider  3  71.20  0  .  0',
  ].join('\n');
  const r = parseEvoEvents(t).records.find((x) => x.rider_name === 'Sam Rider');
  assert.ok(r, 'row parsed');
  assert.equal(r.placing, 3);
  assert.equal(Number(r.faults), 0);
  assert.ok(!Number.isNaN(Number(r.time_faults ?? 0)));
});

test('prize "$" icon and split macron letters never become a rider', () => {
  const t = [
    '6 Treadlite Young Rider Series 1.25m Art 238 2.2 Hide  View full',
    'RESULTS',
    'Back No  Horse  Rider  Place  Time',
    '31  Centaire Max  $  Kathryn Loiselle  5  76.05  0  0  0',
    '32  Golden P  ā  ua  Shayde Hanover  2  70.10  0  0  0',
  ].join('\n');
  const { records } = parseEvoEvents(t);
  const kat = records.find((r) => r.horse_name === 'Centaire Max');
  assert.ok(kat, 'Centaire Max parsed');
  assert.equal(kat.rider_name, 'Kathryn Loiselle');
  assert.equal(kat.placing, 5);
  const gp = records.find((r) => /Golden/.test(r.horse_name));
  assert.ok(gp, 'Golden Pāua parsed');
  assert.equal(gp.horse_name, 'Golden Pāua');
  assert.equal(gp.rider_name, 'Shayde Hanover');
});

// Great Lake Jumping Taupo 2026 (World Cup R2) web-page print: timed titles
// with no rules words ("Practice Round"), the number on the line before the
// timed title, and "✓ Approved SJ plan" tails.
test('Taupo 2026: timed titles without rules words are titles, not misfiled tables', () => {
  const H = 'Back No  Horse  Rider  Est Time  Place  SJ Time  SJ Time Pen  SJ Jump Pen  SJ Total';
  const text = [
    '5',
    '16:30  Open Horse 1.20m Article 274.1.5.3  Hide',
    '\tRESULTS (PRELIMINARY IF LIVE)', H,
    '3  Double J Typhoon  Kimberly Carrington  1  33.48  0  0  0',
    '11:00  6  Practice Round - 80cm  Hide',
    '\tRESULTS (PRELIMINARY IF LIVE)', H,
    '1  Amano VL  Kelly Stewart',
    '11',
    '15:15  Practice Round - 1.20m  Hide',
    '\tRESULTS (PRELIMINARY IF LIVE)', H,
    '1  Lincoln Nzph  Lili-May Chamel',
    '15:00  30',
    'ClipMyHorse FEI Jumping World Cup TM Qualifier 1.50 - 1.60m Article 221.3.3.1  ✓  Approved  Hide',
    '✓  Results approved, 28 Nov, 3:51pm',
    '\tRESULTS (PRELIMINARY IF LIVE)', H,
    '150  Equine America Benrose Stellar  Sophie Scott  1  76.77  0  0  0',
    '8:30  12  Open Horse 1.15m Article 238.2.1  ✓  Approved  SJ plan  Hide',
    '\tRESULTS (PRELIMINARY IF LIVE)', H,
    '4  Tidy Horse  Some Rider  1  60.1  0  0  0',
  ].join('\n');
  const r = parseEvoEvents(text);
  assert.equal(r.blocking, null);
  const names = [...new Set(r.records.map((x) => x.class_name))];
  assert.deepEqual(names, [
    '5 Open Horse 1.20m Article 274.1.5.3',
    '30 ClipMyHorse FEI Jumping World Cup TM Qualifier 1.50 - 1.60m Article 221.3.3.1',
    '12 Open Horse 1.15m Article 238.2.1',
  ]);
  assert.ok(!names.some((n) => /⁣|SJ plan|Approved/.test(n)));
});

test('Brookby 2026: empty waitlist classes after the last results are not unreadable tables', () => {
  const src = PROVISIONAL_EXPORT + '\n' + [
    'OTHER CLASSES', '200', 'Waitlist Ring 1 Friday  Hide', '',
    'No entries or results to show for this class yet.',
    '201  Waitlist Ring 1 Saturday  Hide',
    'No entries or results to show for this class yet.',
    'OUR SPONSORS',
  ].join('\n');
  const out = parseEvoEvents(src);
  assert.equal(out.blocking, null);
  assert.ok(!out.warnings.some((w) => /unusual layout/.test(w)));
  assert.ok(!out.records.some((r) => /Waitlist/.test(r.class_name)));
});
