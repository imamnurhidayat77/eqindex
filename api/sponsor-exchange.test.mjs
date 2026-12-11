// Sponsor Exchange (migration 167): the rules (src/lib/sponsorExchange.js) and
// the route guards with a fake DB, mailer and rate limiter (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const stub = (path, exports) => {
  const id = require.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};

const RIDER = '11111111-1111-4111-8111-111111111111';
const PROFILE = '22222222-2222-4222-8222-222222222222';
const BRIEF = '33333333-3333-4333-8333-333333333333';
const USER = '44444444-4444-4444-8444-444444444444';

// ---- Fake database: just enough SQL shapes for the guarded routes ----
const db = { claims: [], profile: null, brief: null, inserts: [] };
const query = async (sql, params = []) => {
  if (/FROM rider_claims c WHERE c.user_id/.test(sql)) return { rows: db.claims.map((rider_id) => ({ rider_id })) };
  if (/SELECT id, status, reviewed_at FROM rider_sponsor_profiles/.test(sql)) return { rows: db.profile ? [db.profile] : [] };
  if (/INSERT INTO rider_sponsor_profiles/.test(sql)) { db.inserts.push(params); return { rows: [{ id: PROFILE, status: params[2] }] }; }
  if (/FROM ambassador_briefs WHERE user_id = \$1 AND status IN/.test(sql)) return { rows: db.brief ? [db.brief] : [] };
  if (/JOIN users u ON u.id = p.user_id\s+WHERE p.id = \$1 AND p.status = 'live'/.test(sql)) return { rows: db.profile ? [db.profile] : [] };
  if (/SELECT b\.\*, u.email AS brand_email FROM ambassador_briefs/.test(sql)) return { rows: db.brief ? [db.brief] : [] };
  if (/SELECT email FROM users WHERE role = 'ADMIN'/.test(sql)) return { rows: [] };
  return { rows: [], rowCount: 0 };
};
stub('./src/db.js', { query, connect: async () => ({ query, release() {} }) });
const sent = [];
stub('./src/lib/mailer.js', { sendMail: async (m) => { sent.push(m); }, emailConfigured: () => true });
stub('./src/lib/audit.js', { audit: () => {} });
let hits = 0;
stub('./src/lib/ratelimit.js', { throttled: async (_pool, _key, _bucket, limit) => ++hits > limit });

const S = require('./src/lib/sponsorExchange.js');
const routes = {};
const fakeApp = {};
for (const m of ['get', 'post', 'put', 'delete']) fakeApp[m] = (path, ...h) => { routes[`${m.toUpperCase()} ${path}`] = h.at(-1); };
require('./src/routes/sponsorExchange.js')(fakeApp);

// Runs one route; resolves with { status, body } or the error passed to next.
function call(route, { params = {}, body = {}, user = { id: USER, email: 'brand@example.com', role: 'PUBLIC' } } = {}) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200, headers: {},
      status(c) { this.statusCode = c; return this; },
      set(k, v) { this.headers[k] = v; return this; },
      setHeader(k, v) { this.headers[k] = v; },
      json(b) { resolve({ status: this.statusCode, body: b }); },
    };
    const req = { params, body, query: {}, headers: {}, authUser: user, ip: '127.0.0.1' };
    routes[route](req, res, (err) => resolve({ status: err.status || 500, body: { error: err.message } }));
  });
}

const goodProfile = { pitch: 'Young rider aiming for the 1.30m series this season.', offers: ['social_posts', 'bogus'], seeking: 'product' };

test('cleanProfile: pitch required, unknown offers dropped, junior needs a guardian email', () => {
  const p = S.cleanProfile(goodProfile);
  assert.deepEqual(p.offers, ['social_posts']);
  assert.equal(p.guardian_email, null);
  assert.throws(() => S.cleanProfile({ ...goodProfile, pitch: ' ' }), /pitch is required/);
  assert.equal(S.cleanProfile({ ...goodProfile, pitch: 'x'.repeat(900) }).pitch.length, S.PITCH_MAX);
  assert.throws(() => S.cleanProfile({ ...goodProfile, is_junior: true }), /guardian email/);
  assert.equal(S.cleanProfile({ ...goodProfile, is_junior: true, guardian_email: 'Mum@Example.com' }).guardian_email, 'mum@example.com');
  assert.throws(() => S.cleanProfile({ ...goodProfile, socials: [{ network: 'instagram', url: 'http://insecure.example' }] }), /https/);
  assert.throws(() => S.cleanProfile({ ...goodProfile, socials: [{ network: 'instagram', url: 'https://instagram.com/x', followers: -3 }] }), /whole number/);
});

test('profileStatus: first time waits for review, later edits stay live, off pauses', () => {
  assert.equal(S.profileStatus({ open: true, reviewed: false }), 'pending');
  assert.equal(S.profileStatus({ open: true, reviewed: true }), 'live');
  assert.equal(S.profileStatus({ open: false, reviewed: true }), 'paused');
});

test('contactRecipients: a junior message goes to the guardian with the rider copied', () => {
  assert.deepEqual(S.contactRecipients({ is_junior: true, guardian_email: 'mum@example.com' }, 'kid@example.com'), { to: 'mum@example.com', cc: 'kid@example.com' });
  assert.deepEqual(S.contactRecipients({ is_junior: false }, 'rider@example.com'), { to: 'rider@example.com', cc: undefined });
});

const brief = { brand_name: 'Hoof Co', title: 'Junior ambassador', levels: ['junior', 'nope'], gives: 'product', asks: 'Two posts a month',
  period_start: '2027-01-01', period_end: '2027-06-30', apply_by: '2026-12-20' };

test('cleanBrief: levels, dates and the apply-by deadline', () => {
  const v = S.cleanBrief(brief, { today: '2026-12-11', create: true });
  assert.deepEqual(v.levels, ['junior']);
  assert.throws(() => S.cleanBrief({ ...brief, levels: [] }, { today: '2026-12-11' }), /at least one level/);
  assert.throws(() => S.cleanBrief({ ...brief, period_end: '2026-12-31' }, { today: '2026-12-11' }), /after the start/);
  assert.throws(() => S.cleanBrief({ ...brief, apply_by: '2026-12-01' }, { today: '2026-12-11', create: true }), /past/);
  assert.throws(() => S.cleanBrief({ ...brief, apply_by: 'soon' }, { today: '2026-12-11' }), /must be a date/);
});

test('briefIsOpen: a live brief closes after its apply-by date (NZ date)', () => {
  const b = { status: 'live', apply_by: '2026-12-20' };
  assert.equal(S.briefIsOpen(b, '2026-12-20'), true);
  assert.equal(S.briefIsOpen(b, '2026-12-21'), false);
  assert.equal(S.briefStatus(b, '2026-12-21'), 'closed');
  assert.equal(S.briefIsOpen({ ...b, status: 'pending' }, '2026-12-01'), false);
  // 11:30 UTC on 20 Dec is already 21 Dec in Auckland.
  assert.equal(S.nzToday(new Date('2026-12-20T11:30:00Z')), '2026-12-21');
});

test('publicProfile never carries the guardian email or the owner', () => {
  const out = S.publicProfile({ id: PROFILE, rider_id: RIDER, user_id: USER, guardian_email: 'mum@example.com', rider_email: 'kid@example.com', pitch: 'x', is_junior: true });
  assert.equal(JSON.stringify(out).includes('example.com'), false);
  assert.equal('user_id' in out, false);
});

test('route: a sponsor profile needs an approved claim on the rider', async () => {
  db.claims = [];
  const r = await call('PUT /api/sponsor-exchange/profiles/:riderId', { params: { riderId: RIDER }, body: goodProfile });
  assert.equal(r.status, 403);
  assert.match(r.body.error, /Claim this rider/);
  db.claims = [RIDER];
  const ok = await call('PUT /api/sponsor-exchange/profiles/:riderId', { params: { riderId: RIDER }, body: { ...goodProfile, open: true } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.status, 'pending');
  assert.equal(db.inserts.at(-1)[1], USER, 'owner comes from the session');
});

test('route: signed out callers are refused', async () => {
  const r = await call('PUT /api/sponsor-exchange/profiles/:riderId', { params: { riderId: RIDER }, body: goodProfile, user: null });
  assert.equal(r.status, 401);
});

test('route: only a brand with an approved brief can message a rider', async () => {
  db.brief = null;
  const r = await call('POST /api/sponsor-exchange/riders/:id/contact', { params: { id: PROFILE }, body: { message: 'We would love to sponsor you.' } });
  assert.equal(r.status, 403);
});

test('route: a junior contact goes to the guardian, reply-to the brand, never the rider alone', async () => {
  db.brief = { id: BRIEF, brand_name: 'Hoof Co', title: 'Junior ambassador' };
  db.profile = { id: PROFILE, rider_id: RIDER, rider_name: 'Kid Rider', status: 'live', is_junior: true, guardian_email: 'mum@example.com', rider_email: 'kid@example.com' };
  hits = 0; sent.length = 0;
  const r = await call('POST /api/sponsor-exchange/riders/:id/contact', { params: { id: PROFILE }, body: { message: 'We would love to sponsor you.' } });
  assert.equal(r.status, 201);
  assert.match(r.body.data.ref, /^SX-[0-9A-F]{8}$/);
  assert.equal(sent[0].to, 'mum@example.com');
  assert.equal(sent[0].cc, 'kid@example.com');
  assert.equal(sent[0].replyTo, 'brand@example.com');
  assert.match(sent[0].text, /market\/report\?ref=SX-/);
});

test('route: a brand can send 20 first messages a day, the 21st is refused', async () => {
  hits = 0;
  for (let i = 0; i < S.FIRST_CONTACTS_PER_DAY; i += 1) {
    const ok = await call('POST /api/sponsor-exchange/riders/:id/contact', { params: { id: PROFILE }, body: { message: 'We would love to sponsor you.' } });
    assert.equal(ok.status, 201);
  }
  const r = await call('POST /api/sponsor-exchange/riders/:id/contact', { params: { id: PROFILE }, body: { message: 'We would love to sponsor you.' } });
  assert.equal(r.status, 429);
});

test('route: applying to a brief past its deadline is refused', async () => {
  db.brief = { id: BRIEF, status: 'live', apply_by: '2020-01-01', title: 'Old brief', brand_email: 'brand@example.com' };
  hits = 0;
  const r = await call('POST /api/sponsor-exchange/briefs/:id/apply', { params: { id: BRIEF }, body: { profile_id: PROFILE } });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /closed/);
});

test('dateKey: a DATE read as local midnight keeps its day', () => {
  assert.equal(S.dateKey(new Date(2026, 11, 31)), '2026-12-31');
  assert.equal(S.dateKey('2026-12-31'), '2026-12-31');
  assert.equal(S.briefIsOpen({ status: 'live', apply_by: new Date(2026, 11, 31) }, '2026-12-31'), true);
});
