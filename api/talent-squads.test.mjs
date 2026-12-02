import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { talentInput, bestLevels, matchSql } = require('./src/lib/talentSquads.js');

test('talentInput needs season, level and rider on create', () => {
  assert.ok(talentInput({}, { create: true }).error);
  assert.ok(talentInput({ season: '2026-27', level: 'squad', rider_name: 'A' }, { create: true }).error);
  assert.ok(talentInput({ season: '2026-2027', level: 'gold', rider_name: 'A' }, { create: true }).error);
  assert.ok(talentInput({ season: '2026-2027', level: 'squad', rider_name: '   ' }, { create: true }).error);
  assert.deepEqual(
    talentInput({ season: '2026-2027', level: 'futures', rider_name: ' Sophie   Scott ', horse_name: ' Normandy GHP ' }, { create: true }).values,
    { season: '2026-2027', level: 'futures', rider_name: 'Sophie Scott', horse_name: 'Normandy GHP' });
});

test('talentInput on edit returns only sent fields, blank horse clears it', () => {
  assert.deepEqual(talentInput({ horse_name: '' }).values, { horse_name: null });
  assert.deepEqual(talentInput({ level: 'identification' }).values, { level: 'identification' });
  assert.ok(talentInput({ rider_name: 'x'.repeat(121) }).error);
});

test('bestLevels keeps the highest squad per rider and horse', () => {
  const out = bestLevels([
    { kind: 'rider', id: 'r1', level: 'futures' },
    { kind: 'rider', id: 'r1', level: 'squad' },
    { kind: 'rider', id: 'r2', level: 'identification' },
    { kind: 'rider', id: 'r2', level: 'potential' },
    { kind: 'horse', id: 'h1', level: 'futures' },
  ]);
  assert.deepEqual(out, { riders: { r1: 'squad', r2: 'potential' }, horses: { h1: 'futures' } });
});

test('matchSql binds the name column into both name and alias checks', () => {
  const sql = matchSql('horse', 'm.horse_name');
  assert.equal(sql.match(/m\.horse_name/g).length, 2);
  assert.ok(!sql.includes('%s'));
});
