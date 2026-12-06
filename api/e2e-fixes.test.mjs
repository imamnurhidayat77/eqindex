// Fixes from the prod end-to-end test of 2026-12-05. No DB needed: pure
// helpers run for real, route wiring is checked in source like
// security-fixes.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const src = (p) => readFileSync(join(root, p), 'utf8');

test('sponsor-design checkout links logos on the transaction client, never the pool', () => {
  const media = src('src/routes/media.js');
  const helper = media.slice(media.indexOf('async function linkPurchaseLogos'), media.indexOf('function logoSig'));
  assert.match(helper, /async function linkPurchaseLogos\(db, /);
  assert.ok(!helper.includes('pool.query'), 'the purchase row is uncommitted: pool would hit the foreign key');
  const calls = media.match(/linkPurchaseLogos\([^)]*/g).filter((c) => !c.includes('(db,'));
  assert.equal(calls.length, 2);
  for (const c of calls) assert.match(c, /^linkPurchaseLogos\(client, /);
});

test('credit packs are only offered and sold when there are enough photos', () => {
  const media = src('src/routes/media.js');
  const list = media.slice(media.indexOf("app.get('/api/credit-packs'"), media.indexOf("app.post('/api/credit-orders'"));
  assert.match(list, /creditPhotoCount\(pack, .*\) < pack\.slots\) \{\s*return res\.json\(\{ data: \[\] \}\);/);
  const order = media.slice(media.indexOf("app.post('/api/credit-orders'"), media.indexOf("app.post('/api/credits/unlock'"));
  assert.match(order, /creditPhotoCount\(p, .*\) < p\.slots\) \{\s*return res\.status\(409\)/);
});

test('a plain credit unlock of a bought photo is refused, a sponsor design is not', () => {
  const media = src('src/routes/media.js');
  const unlock = media.slice(media.indexOf("app.post('/api/credits/unlock'"), media.indexOf("app.get('/api/my/credits'"));
  const guard = unlock.indexOf('if (!logoIds.length) {');
  assert.ok(guard > 0 && guard < unlock.indexOf("await client.query('BEGIN')"), 'checked before a slot is taken');
  assert.match(unlock.slice(guard), /status = 'paid' AND buyer_user_id = \$2[\s\S]*?status\(409\)[\s\S]*?already own this photo/);
});

test('approved organizer/sponsor rows take the organization or brand name', () => {
  const { applicationOrgName } = require('./src/lib/applicationName.js');
  const user = { name: 'Jo Bloggs' };
  assert.equal(applicationOrgName({ subject: 'Organizer application — Taupo Pony Club', name: 'Jo Bloggs' }, user), 'Taupo Pony Club');
  assert.equal(applicationOrgName({ subject: 'Sponsor application — Fiber Fresh', name: 'Jo' }, user), 'Fiber Fresh');
  assert.equal(applicationOrgName({ subject: 'sponsor application - Acme Ltd' }, user), 'Acme Ltd');
  assert.equal(applicationOrgName({ subject: 'Organizer application — applicant', name: 'Jo' }, user), 'Jo');
  assert.equal(applicationOrgName({ subject: 'Photographer application — Jo', name: 'Jo B' }, user), 'Jo B');
  assert.equal(applicationOrgName({ subject: '' }, user), 'Jo Bloggs');
  const admin = src('src/routes/admin.js');
  assert.ok(!admin.includes('c.name || user.name'), 'every approve path uses applicationOrgName');
});

test('payment notice says what happens next for photos, credits and pre-books', () => {
  const { paidNextStep } = require('./src/lib/orderNotify.js');
  assert.equal(paidNextStep([{}, {}]), 'Your downloads are ready.');
  assert.match(paidNextStep([{ credit_bundle_id: 'b' }]), /credits are ready/);
  assert.match(paidNextStep([{ reel_order_id: 'r' }]), /coverage is booked/);
  assert.equal(paidNextStep([{}, { reel_order_id: 'r' }]), 'Everything is in My media.');
});

test('forgot password answers the same when the mail fails', () => {
  const auth = src('src/routes/auth.js');
  const forgot = auth.slice(auth.indexOf("app.post('/auth/forgot'"), auth.indexOf("app.post('/auth/reset'"));
  assert.ok(!forgot.includes('mailUnavailable'), 'a 503 for known emails only would reveal who has an account');
});

test('a GET with a malformed id is a 404, not a "not saved" error', () => {
  const app = src('src/app.js');
  assert.match(app, /err\.code === '22P02' && req\.method === 'GET'\) return res\.status\(404\)/);
});
