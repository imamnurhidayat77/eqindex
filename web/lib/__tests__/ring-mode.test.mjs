import test from 'node:test';
import assert from 'node:assert/strict';
import { ringsOn, ringClasses, classNow, dayToOpen, actualPace, paceText } from '../organizer.mjs';

const classes = [
  { id: 'a', class_date: '2027-01-22', ring: null, starts_at: '08:00', status: 'official' },
  { id: 'b', class_date: '2027-01-22', ring: 'Main arena', starts_at: '10:00', status: 'scheduled' },
  { id: 'c', class_date: '2027-01-22', ring: 'Ring 2', starts_at: '09:00', status: 'live' },
  { id: 'd', class_date: '2027-01-23', ring: 'Ring 2', starts_at: '09:00', status: 'scheduled' },
];

test('rings of a day, classes per ring and the class to score now', () => {
  assert.deepEqual(ringsOn(classes, '2027-01-22'), [{ key: 'main arena', name: 'Main arena' }, { key: 'ring 2', name: 'Ring 2' }]);
  assert.deepEqual(ringClasses(classes, '2027-01-22', 'ring 2').map((c) => c.id), ['c']);
  assert.equal(classNow(ringClasses(classes, '2027-01-22', 'main arena')).id, 'b');
  assert.equal(classNow([{ status: 'official' }]), null);
});

test('day to open: today during the show, else the next or first day', () => {
  const days = ['2027-01-22', '2027-01-23'];
  assert.equal(dayToOpen(days, '2027-01-23'), '2027-01-23');
  assert.equal(dayToOpen(days, '2026-12-07'), '2027-01-22');
  assert.equal(dayToOpen(days, '2027-02-01'), '2027-01-22');
});

test('actual pace is the median gap between first rounds, breaks left out', () => {
  const at = (entry, min, round = 'r1') => ({ entry_id: entry, round, created_at: new Date(Date.UTC(2027, 0, 22, 9, 0, 0) + min * 1000).toISOString() });
  assert.equal(actualPace([at(1, 0), at(2, 100), at(3, 200)]), null);
  const h = [at(1, 0), at(2, 100), at(3, 190), at(4, 300), at(5, 2400), at(6, 2500), at(1, 2600, 'r2'), at(2, 50)];
  assert.equal(actualPace(h), 100);
  assert.equal(paceText(105), '1:45');
});
