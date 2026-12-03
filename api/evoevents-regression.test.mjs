// Regression set: real EvoEvents result prints (text extracted exactly like
// the admin Import Assistant does in the browser), parsed with the current
// reader and compared to test/fixtures/evoevents/expected.json.
// When a parser change moves these numbers on purpose, regenerate
// expected.json and review the diff; a "notes" entry explains known gaps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { parseEvoEvents } = require('./src/lib/evoevents.js');

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'test/fixtures/evoevents');
const expected = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const MIN_HEIGHT_CM = 50;
const MAX_HEIGHT_CM = 200;

const readFixture = (name) => {
  const buf = fs.readFileSync(path.join(DIR, name));
  return (name.endsWith('.gz') ? zlib.gunzipSync(buf) : buf).toString('utf8');
};
const letters = (s) => (String(s || '').match(/\p{L}/gu) || []).length;
const firstRow = (x) => ({
  class_name: x.class_name, placing: x.placing ?? null, rider_name: x.rider_name,
  horse_name: x.horse_name, faults: x.faults ?? null, time: x.time ?? null,
});

for (const [file, want] of Object.entries(expected)) {
  test(`evoevents regression: ${file}`, () => {
    const r = parseEvoEvents(readFixture(file));
    if (want.blocking === null) assert.equal(r.blocking || null, null);
    else assert.match(String(r.blocking || ''), new RegExp(want.blocking));

    const byClass = new Map();
    for (const x of r.records) if (!byClass.has(x.class_name)) byClass.set(x.class_name, x);
    assert.equal(r.records.length, want.records, 'record count');
    assert.equal(byClass.size, want.classes, 'class count');
    assert.deepEqual([...byClass.keys()].sort(), want.classNames);
    assert.deepEqual([...byClass.values()].map(firstRow), want.firstRows);

    // Sanity rules for every file: junk names (a "$" icon, a split macron
    // letter) and impossible heights must never reach the review screen.
    const shortNames = r.records.filter((x) => letters(x.rider_name) < 2 || letters(x.horse_name) < 2);
    assert.ok(shortNames.length <= (want.knownShortNames || 0),
      `names with fewer than 2 letters: ${JSON.stringify(shortNames.map((x) => `${x.rider_name} / ${x.horse_name}`))}`);
    assert.ok(![...byClass.keys()].some((c) => /waitlist/i.test(c)), 'a waitlist became a class');
    const badHeight = r.records.filter((x) => x.height_cm != null
      && (x.height_cm < MIN_HEIGHT_CM || x.height_cm > MAX_HEIGHT_CM));
    assert.equal(badHeight.length, 0, 'height_cm outside 50..200');
  });
}

// A cut-off table is left out only for a class that is not a series class.
test('evoevents: a cut-off series class still blocks the file', () => {
  const src = readFixture('egmont-ap-2026.txt')
    .replace('Open Pony Welcome Stakes 1.20m', 'Pony Grand Prix 1.20m');
  const r = parseEvoEvents(src);
  assert.match(String(r.blocking || ''), /cut off on the right/);
});
