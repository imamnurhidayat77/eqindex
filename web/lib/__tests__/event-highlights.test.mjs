import test from 'node:test';
import assert from 'node:assert/strict';
import { classWinners, featuredClass, heightStats, initials, nameHue, seriesFlagLabel } from '../event-highlights.mjs';

const r = (place, extra = {}) => ({ finish_place: place, ...extra });
const g = (name, h, rounds) => ({ name, height_cm: h, rounds });

test('classWinners keeps classes with a 1st place and their podium in order', () => {
  const ws = classWinners([
    g('A', 120, [r(3), r(1), r(2), r(4)]),
    g('No winner', 110, [r(null), r(null)]),
  ]);
  assert.equal(ws.length, 1);
  assert.deepEqual(ws[0].podium.map((x) => x.finish_place), [1, 2, 3]);
});

test('featuredClass: highest class, Grand Prix wins a tie, then bigger field', () => {
  const ws = classWinners([
    g('Open 140', 140, [r(1)]),
    g('Grand Prix 140', 140, [r(1)]),
    g('Open 120', 120, [r(1), r(2), r(3)]),
  ]);
  assert.equal(featuredClass(ws).group.name, 'Grand Prix 140');
  assert.equal(featuredClass([]), null);
});

test('heightStats groups rounds by height with clear rate', () => {
  const s = heightStats([
    { height_cm: 120, clear_round: true }, { height_cm: 120, clear_round: false },
    { height_cm: 100, clear_round: true }, { height_cm: null },
  ]);
  assert.deepEqual(s.map((b) => [b.height_cm, b.rounds, Math.round(b.clear_pct)]), [[100, 1, 100], [120, 2, 50]]);
});

test('initials skip suffixes and brand codes', () => {
  assert.equal(initials('Makenzie Causer'), 'MC');
  assert.equal(initials('Enya NZPH'), 'E');
  assert.equal(initials('Charmed Escudo MSNZ'), 'CE');
  assert.equal(initials('Bartholomew Fitzgerald-Montgomery III'), 'BF');
  assert.equal(initials('Ōtaki Lad'), 'ŌL');
  assert.equal(initials(''), '?');
});

test('nameHue is stable and in range; series codes read as words', () => {
  assert.equal(nameHue('Tara Gower'), nameHue('Tara Gower'));
  assert.ok(nameHue('x') >= 0 && nameHue('x') < 360);
  assert.equal(seriesFlagLabel('PGP'), 'Pony Grand Prix');
  assert.equal(seriesFlagLabel('ZZ'), 'ZZ');
});
