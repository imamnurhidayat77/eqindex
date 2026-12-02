import test from 'node:test';
import assert from 'node:assert/strict';
import { divisionRange, seriesName, describeSeries, rulesChanges, generalRules, ordinal, listJoin } from '../scoring-summary.mjs';

test('divisionRange reads open ends and World Cup in plain words', () => {
  assert.equal(divisionRange({ key: 'development', min: null, max: 100 }), 'Under 100cm');
  assert.equal(divisionRange({ key: 'copper', min: 100, max: 120 }), '100 to under 120cm');
  assert.equal(divisionRange({ key: 'gold', min: 145, max: null }), '145cm and up');
  assert.equal(divisionRange({ key: 'world_cup', min: null, max: null }), 'World Cup classes, any height');
  assert.equal(divisionRange({ key: 'x', min: null, max: null }), 'Any height');
});

test('seriesName prefers stored names, then a readable fallback', () => {
  assert.equal(seriesName('grand-prix-series', { 'grand-prix-series': 'Grand Prix Series' }), 'Grand Prix Series');
  assert.equal(seriesName('six-yo-series', {}), '6 Year Old Series');
  assert.equal(seriesName('world-cup-series', {}), 'FEI World Cup NZ League');
});

test('ordinal and listJoin', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 16, 21].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '16th', '21st']);
  assert.equal(listJoin(['a', 'b', 'c']), 'a, b and c');
  assert.equal(listJoin(['a']), 'a');
});

const ez = { defaultScale: 'grand_prix', youngHorse: { enabled: true, firstClear: 4, doubleClearTotal: 6, seriesKeys: ['five-yo-series'] } };

test('describeSeries: show scale, override, sliding, multipliers', () => {
  const gp = describeSeries('grand-prix-series', { scale: 'show_rating', bestOf: 12, scaleOverride: [{ scale: 'premier', eventKinds: ['national_championship', 'hoy'], classNameContains: ['championship'] }] }, ez, {});
  assert.equal(gp.points, 'Premier scale at Premier shows, Grand Prix scale elsewhere');
  assert.equal(gp.counts, 'Best 12 results');
  assert.equal(gp.extras[0], 'Premier scale at National Championships and Horse of the Year, plus classes named "championship"');
  const pl = describeSeries('premier-league-series', { scale: 'premier', bestOf: null, sliding: [[4, 4], [15, 10]], multipliers: [{ mult: 2, eventKinds: ['national_championship'] }] }, ez, {});
  assert.equal(pl.counts, 'Best 10 of 15 rounds held, sliding down to best 4 of 4');
  assert.deepEqual(pl.extras, ['Points x2 at National Championships']);
});

test('describeSeries: young horse, World Cup table, breeder total', () => {
  const yh = describeSeries('five-yo-series', { scale: 'none', bestOf: 7, majorScale: 'grand_prix' }, ez, {});
  assert.equal(yh.points, 'No placing points, except Grand Prix scale at major shows');
  assert.match(yh.extras[0], /4 for a first round clear, 6 for a double clear/);
  const wc = describeSeries('world-cup-series', { table: [20, 17, 15], bestOf: 3, byRider: true, multipliers: [{ mult: 1.5, eventKinds: [], eventNameContains: ['final'] }] }, ez, {});
  assert.equal(wc.points, 'Own table: 20, 17, 15 for 1st to 3rd');
  assert.ok(wc.extras.includes('Points x1.5 at events named "final"'));
  const br = describeSeries('breeder-series', { seasonTotal: true, excludeSeries: ['stallion-series'] }, ez, {});
  assert.equal(br.counts, 'Whole season');
  assert.deepEqual(br.extras, ['Leaves out Stallion Series']);
});

test('generalRules respects switches', () => {
  const r = generalRules({ scope: 'series_only', placesCounted: 6, zeroFaultThreshold: 12, nominationRule: false });
  assert.equal(r.length, 4);
  assert.ok(r.includes('The top 6 places score.'));
});

test('rulesChanges lists additions, edits and removals, ignoring key order', () => {
  const prev = { divisions: [{ key: 'gold', label: 'Gold', min: 145, max: null, color: '#f' }], esnz: { scales: { grand_prix: [10, 8] }, series: { 'a-series': { bestOf: 12, scale: 'premier' }, 'b-series': { bestOf: 6 } } } };
  const cur = { divisions: [{ key: 'gold', label: 'Gold', min: 140, max: null, color: '#f' }, { key: 'world_cup', label: 'World Cup', min: null, max: null }], esnz: { scales: { grand_prix: [10, 8] }, series: { 'a-series': { scale: 'premier', bestOf: 12 }, 'world-cup-series': { bestOf: 3 } } } };
  assert.deepEqual(rulesChanges(prev, cur, {}), [
    'Gold range changed from 145cm and up to 140cm and up.',
    'Added division World Cup (World Cup classes, any height).',
    'Added FEI World Cup NZ League.',
    'Removed B Series.',
  ]);
  assert.deepEqual(rulesChanges(cur, cur, {}), ['No rule changes.']);
  assert.deepEqual(rulesChanges(null, cur, {}), ['First version for this season.']);
});
