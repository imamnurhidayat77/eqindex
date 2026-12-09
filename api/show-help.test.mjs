// Unit: sponsor enquiries, volunteer jobs and sign-ups, sponsor deal fields (migration 152). No DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const H = require('./src/lib/showHelp.js');
const SP = require('./src/lib/showSponsors.js');
const L = require('./src/lib/liveScoring.js');

const JOB = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';

test('a sponsor enquiry needs business, name and email, offer is in dollars', () => {
  const v = H.cleanEnquiry({ business: ' Takapoto  Estate ', name: 'Ann', email: 'ANN@Example.com', offer: '$1,250', message: 'Happy to\r\n\r\n\r\nhelp' });
  assert.equal(v.business, 'Takapoto Estate');
  assert.equal(v.email, 'ann@example.com');
  assert.equal(v.offer_cents, 125000);
  assert.equal(v.message, 'Happy to\n\nhelp');
  assert.equal(v.live_class_id, null);
  assert.throws(() => H.cleanEnquiry({ business: 'X', name: 'Ann', email: 'nope' }), /valid email/);
  assert.throws(() => H.cleanEnquiry({ name: 'Ann', email: 'a@b.nz' }), /Business name is required/);
  assert.throws(() => H.cleanEnquiry({ business: 'X', name: 'A', email: 'a@b.nz', offer: 'lots' }), /dollars/);
  assert.throws(() => H.cleanEnquiry({ business: 'X', name: 'A', email: 'a@b.nz', live_class_id: 'x' }), /Unknown class/);
  assert.throws(() => H.cleanEnquiry({ business: 'X', name: 'A', email: 'a@b.nz', phone: 'call me' }), /Phone/);
});

test('a volunteer job checks times and head count, partial edits only touch sent fields', () => {
  const v = H.cleanJob({ title: 'Gate steward', job_date: '2027-01-22', starts_at: '07:30', ends_at: '12:00', people_needed: 3, reward: 'Free lunch + $20 EQMedia credit' });
  assert.deepEqual(v, { title: 'Gate steward', job_date: '2027-01-22', starts_at: '07:30', ends_at: '12:00', people_needed: 3, reward: 'Free lunch + $20 EQMedia credit', note: null });
  assert.throws(() => H.cleanJob({ title: 'X', starts_at: '12:00', ends_at: '09:00' }), /after the start/);
  assert.throws(() => H.cleanJob({ title: 'X', people_needed: 0 }), /People needed/);
  assert.throws(() => H.cleanJob({ title: '' }), /Job is required/);
  assert.deepEqual(H.cleanJob({ people_needed: 5 }, { partial: true }), { people_needed: 5 });
  assert.throws(() => H.cleanJob({}, { partial: true }), /Nothing to change/);
});

test('a sign-up names the job, spots left never go below zero', () => {
  assert.equal(H.cleanSignup({ job_id: JOB, name: 'Bo', email: 'bo@x.nz' }).job_id, JOB);
  assert.throws(() => H.cleanSignup({ job_id: 'nope', name: 'Bo', email: 'bo@x.nz' }), /Pick a job/);
  assert.equal(H.spotsLeft({ people_needed: 2, taken: 1 }), 1);
  assert.equal(H.spotsLeft({ people_needed: 2, taken: 5 }), 0);
});

test('a sponsor carries a show deal and contact, a class can be offered for sponsorship', () => {
  assert.deepEqual(SP.cleanSponsor({ deal_text: ' 10% off  feed ', contact: '' }), { deal_text: '10% off feed', contact: null });
  assert.throws(() => SP.cleanSponsor({ deal_text: 'x'.repeat(301) }), /too long/);
  // EQMarket (migration 158): about line and season deal, same rules.
  assert.deepEqual(SP.cleanSponsor({ about: ' Feed  mill ', season_deal: '' }), { about: 'Feed mill', season_deal: null });
  assert.throws(() => SP.cleanSponsor({ season_deal: 'x'.repeat(301) }), /Season deal is too long/);
  assert.equal(L.cleanClass({ sponsor_price_cents: 25000 }).sponsor_price_cents, 25000);
  assert.equal(L.cleanClass({ sponsor_price_cents: '' }).sponsor_price_cents, null);
});
