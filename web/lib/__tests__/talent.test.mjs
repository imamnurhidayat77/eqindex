import test from 'node:test';
import assert from 'node:assert/strict';
import { talentFor, talentText, TALENT_LEVELS } from '../talent.js';

const talent = { season: { key: '2026-2027', label: '2026/27' }, riders: { r1: 'squad' }, horses: { h1: 'futures' } };

test('talentFor looks up riders and horses separately', () => {
  assert.equal(talentFor(talent, 'rider', 'r1').fern, 'Silver Fern');
  assert.equal(talentFor(talent, 'horse', 'h1').fern, 'Black Fern');
  assert.equal(talentFor(talent, 'horse', 'r1'), null);
  assert.equal(talentFor(null, 'rider', 'r1'), null);
  assert.equal(talentFor(talent, 'rider', undefined), null);
});

test('talentText names the squad and season', () => {
  assert.equal(talentText(TALENT_LEVELS[4], talent.season), 'ESNZ Talent Identification Squad 2026/27');
  assert.equal(talentText(TALENT_LEVELS[0], null), 'ESNZ High Performance Squad');
});
