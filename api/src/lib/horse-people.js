// Garage (migration 168): who is linked to a horse and what they may do.
// One primary owner per horse lists it on EQX; they can let a co-owner or
// agent manage the listing. horses.owner_id is kept equal to the primary
// owner's id, so older code that reads it keeps working.

const RELATIONS = ['owner', 'co_owner', 'agent'];
// What a primary owner can add someone as (owners come by transfer or claim).
const ADDABLE = ['co_owner', 'agent'];
const TRANSFER_DAYS = 14;
const DAY_MS = 864e5;

// Manage an EQX listing: the primary owner, or someone they allowed.
const canManageListing = (person) => !!person && (person.is_primary || person.can_manage_listing);

// More than one person says they own the horse: the primary owner plus
// anyone with a pending owner claim. (An approved owner claim made its
// claimant the primary owner, so it counts through them.) A horse in
// conflict cannot be newly listed, and its live listing waits paused.
function ownerConflict({ primaryUserId = null, claims = [] }) {
  const who = new Set(primaryUserId ? [String(primaryUserId)] : []);
  for (const c of claims) if (c.relation === 'owner' && c.status === 'pending') who.add(String(c.user_id));
  return who.size > 1;
}

const transferExpired = (t, now = Date.now()) =>
  t.status === 'pending' && now - new Date(t.created_at).getTime() >= TRANSFER_DAYS * DAY_MS;

// Why a transfer cannot be accepted by `uid` now, or null when it can.
function transferAcceptError(t, { uid, fromStillPrimary, now = Date.now() }) {
  if (!t || String(t.to_user) !== String(uid)) return 'Transfer not found';
  if (t.status !== 'pending' || transferExpired(t, now)) return 'This transfer is no longer open';
  if (!fromStillPrimary) return 'The sender is no longer this horse\'s primary owner, so the transfer was cancelled';
  return null;
}

// ---- Database helpers (db = pool or a client in a transaction) ----

const personOn = async (db, horseId, uid) => (uid ? (await db.query(
  'SELECT relation, is_primary, can_manage_listing FROM horse_people WHERE horse_id = $1 AND user_id = $2', [horseId, uid])).rows[0] || null : null);

// Make userId the primary owner. The old primary owner is removed, or stays
// as a co-owner when keepOld is set. Keeps horses.owner_id in step.
async function setPrimary(client, horseId, userId, { grantedBy = null, keepOld = false } = {}) {
  const old = (await client.query(
    'SELECT user_id FROM horse_people WHERE horse_id = $1 AND is_primary FOR UPDATE', [horseId])).rows[0];
  if (old && String(old.user_id) !== String(userId)) {
    if (keepOld) {
      await client.query(
        `UPDATE horse_people SET is_primary = FALSE, relation = 'co_owner', can_manage_listing = FALSE WHERE horse_id = $1 AND user_id = $2`,
        [horseId, old.user_id]);
    } else {
      await client.query('DELETE FROM horse_people WHERE horse_id = $1 AND user_id = $2', [horseId, old.user_id]);
    }
  }
  await client.query(
    `INSERT INTO horse_people (horse_id, user_id, relation, is_primary, can_manage_listing, granted_by)
     VALUES ($1, $2, 'owner', TRUE, TRUE, $3)
     ON CONFLICT (horse_id, user_id) DO UPDATE SET relation = 'owner', is_primary = TRUE, can_manage_listing = TRUE`,
    [horseId, userId, grantedBy]);
  await client.query('UPDATE horses SET owner_id = $2 WHERE id = $1', [horseId, userId]);
  return old?.user_id || null;
}

// An approved claim: an owner becomes the primary owner (replacing the one
// there), a co-owner or agent is added beside them. listingManager: the
// claim came with their own listing, so they may manage it.
async function approveClaim(client, claim, actorId, { listingManager = false } = {}) {
  if (claim.relation === 'owner') return setPrimary(client, claim.horse_id, claim.user_id, { grantedBy: actorId });
  await client.query(
    `INSERT INTO horse_people (horse_id, user_id, relation, can_manage_listing, granted_by) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (horse_id, user_id) DO UPDATE SET relation = EXCLUDED.relation,
       can_manage_listing = horse_people.can_manage_listing OR EXCLUDED.can_manage_listing
     WHERE NOT horse_people.is_primary`,
    [claim.horse_id, claim.user_id, claim.relation, listingManager, actorId]);
  return null;
}

// Horses (of horseIds) where owners conflict.
async function conflictedHorses(db, horseIds) {
  if (!horseIds.length) return new Set();
  const [people, claims] = await Promise.all([
    db.query('SELECT horse_id, user_id FROM horse_people WHERE is_primary AND horse_id = ANY($1::UUID[])', [horseIds]),
    db.query(`SELECT horse_id, user_id, relation, status FROM horse_claims WHERE status = 'pending' AND relation = 'owner' AND horse_id = ANY($1::UUID[])`, [horseIds]),
  ]);
  const primary = new Map(people.rows.map((p) => [String(p.horse_id), p.user_id]));
  return new Set(horseIds.filter((id) => ownerConflict({
    primaryUserId: primary.get(String(id)), claims: claims.rows.filter((c) => String(c.horse_id) === String(id)),
  })));
}

// Pause the horse's live EQX listing while owners conflict; put a listing
// paused that way back live once the conflict is settled. Returns conflict.
async function syncConflict(db, horseId) {
  const conflict = (await conflictedHorses(db, [horseId])).has(horseId);
  if (conflict) {
    await db.query(
      `UPDATE eq365_products SET status = 'archived', details = details || '{"paused": true, "conflict": true}'::JSONB, updated_at = NOW()
       WHERE market = 'x' AND horse_id = $1 AND status = 'live'`, [horseId]);
  } else {
    await db.query(
      `UPDATE eq365_products SET status = 'live', details = details - 'paused' - 'conflict', updated_at = NOW()
       WHERE market = 'x' AND horse_id = $1 AND status = 'archived' AND details->>'conflict' = 'true'`, [horseId]).catch((e) => {
      if (e.code !== '23505') throw e; // another listing went live meanwhile: this one stays paused
    });
  }
  return conflict;
}

// Pending transfers older than 14 days are marked expired.
const expireTransfers = (db) => db.query(
  `UPDATE horse_transfers SET status = 'expired', decided_at = NOW()
   WHERE status = 'pending' AND created_at < NOW() - make_interval(days => $1)`, [TRANSFER_DAYS]);

// SQL: the listing's agent shows "Listed via agent" (p = eq365_products).
const VIA_AGENT_SQL = `EXISTS (SELECT 1 FROM horse_people va WHERE va.horse_id = p.horse_id AND va.relation = 'agent'
  AND (va.user_id = p.submitted_by OR va.can_manage_listing))`;
// SQL: user $N may manage the EQX listing p through the Garage.
const managesSql = (param) => `(p.market = 'x' AND EXISTS (SELECT 1 FROM horse_people hp WHERE hp.horse_id = p.horse_id
  AND hp.user_id = ${param} AND (hp.is_primary OR hp.can_manage_listing)))`;

module.exports = {
  RELATIONS, ADDABLE, TRANSFER_DAYS, canManageListing, ownerConflict, transferExpired, transferAcceptError,
  personOn, setPrimary, approveClaim, conflictedHorses, syncConflict, expireTransfers, VIA_AGENT_SQL, managesSql,
};
