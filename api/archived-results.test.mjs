// Unit: archive of bulk-deleted results (migration 133), no DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildArchive } from './scripts/archive-deleted-backup.mjs';

const require = createRequire(import.meta.url);
const { planRestore } = require('./src/lib/archivedResults.js');

const round = (id, horse_id, rider_id) => ({ id, row: { id, horse_id, rider_id } });

test('planRestore: brings back archived horses/riders a round needs, skips rounds it cannot satisfy', () => {
  const plan = planRestore(
    [round('r1', 'h-live', 'd-live'), round('r2', 'h-arch', 'd-arch'), round('r3', 'h-gone', 'd-live'), round('r4', 'h-arch', 'd-live')],
    { liveHorses: new Set(['h-live']), liveRiders: new Set(['d-live']), archivedHorses: new Set(['h-arch']), archivedRiders: new Set(['d-arch']) });
  assert.deepEqual(plan.rounds.map((r) => r.id), ['r1', 'r2', 'r4']);
  assert.deepEqual(plan.horses, ['h-arch']);
  assert.deepEqual(plan.riders, ['d-arch']);
  assert.deepEqual(plan.skipped, ['r3']);
});

test('buildArchive: each person keeps only its own aliases, marks and media', () => {
  const { results, people } = buildArchive({
    round_results: [{ id: 'r1', event_id: 'e', class_id: 'c', horse_id: 'h1', rider_id: 'd1' }],
    horses: [{ id: 'h1' }, { id: 'h2' }],
    horse_aliases: [{ horse_id: 'h1', alias: 'A' }, { horse_id: 'h2', alias: 'B' }],
    horse_not_duplicates: [{ a_id: 'h1', b_id: 'hx' }],
    media_horse_unlinked: [{ id: 'm1', horse_id: 'h2' }],
    riders: [{ id: 'd1' }],
    rider_aliases: [{ rider_id: 'd1', alias: 'R' }],
  }, 'pony-2026-12-03');
  assert.equal(results[0].class_id, 'c');
  assert.equal(results[0].batch, 'pony-2026-12-03');
  const h1 = people.find((p) => p.id === 'h1'), h2 = people.find((p) => p.id === 'h2'), d1 = people.find((p) => p.id === 'd1');
  assert.deepEqual(h1.aliases.map((a) => a.alias), ['A']);
  assert.equal(h1.not_duplicates.length, 1);
  assert.deepEqual(h2.media, ['m1']);
  assert.equal(d1.kind, 'rider');
  assert.deepEqual(d1.aliases.map((a) => a.alias), ['R']);
});
