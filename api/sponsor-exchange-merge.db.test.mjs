// Integration: merging riders keeps Sponsor Exchange profiles and applications
// (migration 167), and unmerge puts them back. Needs a real Postgres with every
// migration applied. Skips unless SX_MERGE_TEST_DB is set, so it never touches prod:
//   SX_MERGE_TEST_DB=postgres://eq@localhost:55432/eqtest node --test sponsor-exchange-merge.db.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';

const DB = process.env.SX_MERGE_TEST_DB;
const skip = !DB && 'set SX_MERGE_TEST_DB to run';
let pool;

const q = async (sql, args = []) => (await pool.query(sql, args)).rows;
const tag = () => crypto.randomUUID().slice(0, 8);

async function rider() {
  const name = `Merge Test ${tag()}`;
  return (await q('INSERT INTO riders (name, normalized_name) VALUES ($1, lower($1)) RETURNING id', [name]))[0].id;
}
async function user() {
  return (await q(`INSERT INTO users (name, email) VALUES ('Merge Test', $1) RETURNING id`, [`sx-${tag()}@example.com`]))[0].id;
}
const profile = async (riderId, userId) =>
  (await q(`INSERT INTO rider_sponsor_profiles (rider_id, user_id, pitch) VALUES ($1, $2, 'Pitch') RETURNING id`, [riderId, userId]))[0].id;
const brief = async (userId) =>
  (await q(`INSERT INTO ambassador_briefs (user_id, brand_name, title, gives, asks, period_start, period_end, apply_by)
    VALUES ($1, 'Brand', 'Brief', 'product', 'Posts', CURRENT_DATE, CURRENT_DATE + 30, CURRENT_DATE + 10) RETURNING id`, [userId]))[0].id;
const apply = async (briefId, profileId) =>
  (await q(`INSERT INTO ambassador_applications (brief_id, rider_sponsor_profile_id, message) VALUES ($1, $2, 'Hi') RETURNING id`, [briefId, profileId]))[0].id;
const profileOf = async (riderId) => (await q('SELECT id FROM rider_sponsor_profiles WHERE rider_id = $1', [riderId]))[0]?.id;
const appsOf = async (profileId) => (await q('SELECT brief_id FROM ambassador_applications WHERE rider_sponsor_profile_id = $1 ORDER BY brief_id', [profileId])).map((r) => r.brief_id);

before(async () => { if (!skip) pool = new pg.Pool({ connectionString: DB }); });
after(async () => { await pool?.end(); });

test('the profile moves to a kept rider without one, and back on unmerge', { skip }, async () => {
  const [from, into, u, brand] = [await rider(), await rider(), await user(), await user()];
  const p = await profile(from, u);
  const b = await brief(brand);
  await apply(b, p);
  const merge = (await q('SELECT merge_rider($1, $2, NULL) AS r', [from, into]))[0].r;
  assert.equal(await profileOf(into), p);
  assert.deepEqual(await appsOf(p), [b]);
  await q('SELECT unmerge_rider($1, NULL)', [merge.merge_id]);
  assert.equal(await profileOf(from), p);
  assert.equal(await profileOf(into), undefined);
});

test('a kept rider with a profile keeps it and gains the new applications, one per brief', { skip }, async () => {
  const [from, into, u1, u2, brand] = [await rider(), await rider(), await user(), await user(), await user()];
  const pFrom = await profile(from, u1);
  const pInto = await profile(into, u2);
  const [shared, only] = [await brief(brand), await brief(brand)];
  await apply(shared, pFrom);
  await apply(only, pFrom);
  await apply(shared, pInto);
  const merge = (await q('SELECT merge_rider($1, $2, NULL) AS r', [from, into]))[0].r;
  assert.equal(await profileOf(into), pInto);
  assert.deepEqual(await appsOf(pInto), [shared, only].sort());
  assert.equal((await q('SELECT 1 FROM rider_sponsor_profiles WHERE id = $1', [pFrom])).length, 0);
  await q('SELECT unmerge_rider($1, NULL)', [merge.merge_id]);
  assert.equal(await profileOf(from), pFrom);
  assert.deepEqual(await appsOf(pFrom), [shared, only].sort());
  assert.deepEqual(await appsOf(pInto), [shared]);
});
