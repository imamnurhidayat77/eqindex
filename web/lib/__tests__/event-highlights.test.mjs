import test from 'node:test';
import assert from 'node:assert/strict';
import { heightStats, initials, seriesFlagLabel, tidyName } from '../event-highlights.mjs';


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

test('series codes read as words', () => {
  assert.equal(seriesFlagLabel('PGP'), 'Pony Grand Prix');
  assert.equal(seriesFlagLabel('ZZ'), 'ZZ');
});

test('tidyName calms all-caps words but keeps short codes', () => {
  assert.equal(tidyName('Taupo WC - WORLD CUP ROUND 2'), 'Taupo WC - World Cup Round 2');
  assert.equal(tidyName('HAWKES BAY A&P SHOW'), 'Hawkes Bay A&P Show');
  assert.equal(tidyName('Brookby GP Spring Show'), 'Brookby GP Spring Show');
  assert.equal(tidyName(null), '');
});
