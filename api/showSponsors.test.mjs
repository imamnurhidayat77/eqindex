// Unit: show and class sponsors (input checks). No DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const P = require('./src/lib/showSponsors.js');
const L = require('./src/lib/liveScoring.js');
const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';

test('cleanSponsor: name required, website gets https://', () => {
  assert.deepEqual(P.cleanSponsor({ name: '  Takapoto  Estate ', link_url: 'takapoto.co.nz' }, { create: true }),
    { name: 'Takapoto Estate', link_url: 'https://takapoto.co.nz' });
  assert.deepEqual(P.cleanSponsor({ link_url: '' }), { link_url: null });
  assert.throws(() => P.cleanSponsor({}, { create: true }), /name/);
  assert.throws(() => P.cleanSponsor({ link_url: 'not a site' }), /web address/);
});

test('cleanSponsorList: order, default level, no doubles', () => {
  assert.deepEqual(P.cleanSponsorList([{ sponsor_id: a, tier: 'naming' }, { sponsor_id: b, tier: 'x' }]),
    [{ sponsor_id: a, tier: 'naming', sort: 0 }, { sponsor_id: b, tier: 'supporter', sort: 1 }]);
  assert.throws(() => P.cleanSponsorList([{ sponsor_id: a }, { sponsor_id: a }]), /twice/);
  assert.throws(() => P.cleanSponsorList([{ sponsor_id: 'x' }]), /Unknown/);
});

test('checkLogo: only real PNG/JPEG/WebP under 500 KB', async () => {
  const png = Buffer.from('89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D4944415478DA63F8FFFF3F0005FE02FEA7D0A4E00000000049454E44AE426082', 'hex');
  assert.equal(await P.checkLogo({ buffer: png }), 'image/png');
  await assert.rejects(P.checkLogo({ buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>') }), /PNG, JPEG or WebP/);
  await assert.rejects(P.checkLogo({ buffer: Buffer.alloc(P.MAX_LOGO_BYTES + 1) }), /too big/);
  assert.equal(await P.checkLogo(null), null);
});

test('class sponsor: cleanClass and the official results', () => {
  assert.equal(L.cleanClass({ sponsor_id: a }).sponsor_id, a);
  assert.equal(L.cleanClass({ sponsor_id: '' }).sponsor_id, null);
  assert.throws(() => L.cleanClass({ sponsor_id: 'x' }), /sponsor/);
  const ranked = [{ state: 'placed', place: 1, entry: { rider_name: 'A', horse_name: 'B', start_order: 1 }, r1: { status: 'finished', faults: 0, time_faults: 0, time_seconds: 60 }, r2: null }];
  const [rec] = L.officialRecords({ name: '1.10m', class_date: '2027-01-22', format: 'none', sponsor_name: 'Takapoto Estate' }, ranked);
  assert.equal(rec.class_sponsor, 'Takapoto Estate');
});
