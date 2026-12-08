import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobTime, spotsLabel, jobsByDay } from '../get-involved.mjs';

test('job time reads naturally with or without times', () => {
  assert.equal(jobTime({ starts_at: '07:30', ends_at: '12:00' }), '07:30 to 12:00');
  assert.equal(jobTime({ starts_at: '07:30' }), 'From 07:30');
  assert.equal(jobTime({}), '');
});

test('spots left label', () => {
  assert.equal(spotsLabel({ people_needed: 3, spots_left: 3 }), '3 people needed');
  assert.equal(spotsLabel({ people_needed: 1, spots_left: 1 }), '1 person needed');
  assert.equal(spotsLabel({ people_needed: 3, spots_left: 1 }), '1 of 3 spot left');
  assert.equal(spotsLabel({ people_needed: 3, spots_left: 2 }), '2 of 3 spots left');
  assert.equal(spotsLabel({ people_needed: 3, spots_left: 0 }), 'Full');
});

test('jobs group by day in order, jobs without a day first', () => {
  const g = jobsByDay([{ id: 1, job_date: null }, { id: 2, job_date: '2027-01-22' }, { id: 3, job_date: '2027-01-22' }, { id: 4, job_date: '2027-01-23' }]);
  assert.deepEqual(g.map((d) => [d.day, d.jobs.map((j) => j.id)]), [[null, [1]], ['2027-01-22', [2, 3]], ['2027-01-23', [4]]]);
});
