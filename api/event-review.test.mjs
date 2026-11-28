// Unit: duplicate-event matching and organizer decision wording (no DB).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { nameTokens, rankEventMatches } = require('./src/lib/eventMatch.js');
const { organizerCopy } = require('./src/lib/organizerNotify.js');

test('name tokens drop filler words and years', () => {
  assert.deepEqual(nameTokens('Wanganui A&P Show 2026'), ['wanganui']);
  assert.deepEqual(nameTokens('Horse of the Year Show'), ['year']);
  assert.deepEqual(nameTokens(''), []);
});

test('a renamed copy of a real show is found, unrelated shows are not', () => {
  const rows = [
    { id: 'a', name: 'Wanganui A&P Show', date_start: '2026-11-14' },
    { id: 'b', name: 'Rotorua Spring Classic', date_start: '2026-11-14' },
    { id: 'c', name: 'Wanganui Summer Series', date_start: '2027-01-20' },
  ];
  const out = rankEventMatches('Wanganui Show', '2026-11-15', rows);
  assert.deepEqual(out.map((r) => r.id), ['a', 'c']);
});

test('same weekend with no shared word shows only when the venue is near', () => {
  const rows = [
    { id: 'x', name: 'Spring Classic', date_start: '2026-11-14', near: true },
    { id: 'y', name: 'Autumn Classic', date_start: '2026-11-14', near: false },
  ];
  assert.deepEqual(rankEventMatches('Brookby Open', '2026-11-14', rows).map((r) => r.id), ['x']);
});

test('pg DATE objects work as dates', () => {
  const out = rankEventMatches('Kihikihi Horse Trials', new Date(2026, 9, 3), [
    { id: 'k', name: 'Kihikihi Horse Trials', date_start: new Date(2026, 9, 3) },
  ]);
  assert.equal(out[0].id, 'k');
});

test('decision wording reads as sentences and unknown kinds send nothing', () => {
  for (const k of ['event-approved', 'event-rejected', 'claim-approved', 'claim-rejected']) {
    const c = organizerCopy(k, { event: 'Summer Show' });
    assert.ok(c.title && c.body && !/undefined|null/.test(c.title + c.body), k);
  }
  assert.match(organizerCopy('event-rejected', { event: 'X', note: 'Duplicate of Y' }).body, /Note from Boss Media: Duplicate of Y$/);
  assert.equal(organizerCopy('nope', {}), null);
  assert.match(organizerCopy('claim-approved', {}).title, /your event/);
});
