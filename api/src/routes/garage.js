// Garage (migration 168), the "My horses" section of the account page.
// A horse's primary owner adds co-owners and agents by their account email,
// lets them manage the EQX listing, and hands the horse to another member
// (USEF style: the receiver accepts, no admin; pending ones expire after 14
// days, either side can cancel). The horse list itself is GET /me/horses
// (routes/entries.js). Who acts always comes from the session.
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { EMAIL_RE, needUser } = require('../lib/auth');
const { throttled } = require('../lib/ratelimit');
const { UUID_RE } = require('../lib/liveScoring');
const { pickEntryBase } = require('../lib/entries');
const { WEB_ORIGINS, APP_URL } = require('../config');
const HP = require('../lib/horse-people');
const { mail } = require('./eq365');

const CHANGES_PER_10_MIN = 30;
const refuse = (status, message) => Object.assign(new Error(message), { status });
const send = (res, e) => {
  if (!e.status) throw e;
  res.status(e.status).json({ error: e.message });
};

module.exports = function mountGarageRoutes(app) {
  const accountLink = (req) => `${pickEntryBase((req.headers.origin || req.headers.referer) || '', { webOrigins: WEB_ORIGINS, appUrl: APP_URL })}/account`;

  // Signed in, not too fast, and the primary owner of :horseId.
  async function asPrimary(req) {
    const uid = req.authUser?.id;
    if (await throttled(pool, `${uid}`, 'garage', CHANGES_PER_10_MIN)) throw refuse(429, 'Too many changes, please wait a few minutes');
    if (!UUID_RE.test(req.params.horseId)) throw refuse(404, 'Horse not found');
    const horse = (await pool.query('SELECT id, name FROM horses WHERE id = $1', [req.params.horseId])).rows[0];
    if (!horse) throw refuse(404, 'Horse not found');
    if (!(await HP.personOn(pool, horse.id, uid))?.is_primary) throw refuse(403, 'Only the horse\'s primary owner can do that');
    return { uid, horse };
  }
  // The member with this account email (never yourself).
  async function memberByEmail(raw, uid) {
    const email = String(raw || '').trim().toLowerCase().slice(0, 254);
    if (!EMAIL_RE.test(email)) throw refuse(400, 'Enter the email address of their EQIndex account');
    const u = (await pool.query('SELECT id, name, email FROM users WHERE LOWER(email) = $1', [email])).rows[0];
    if (!u) throw refuse(404, 'No EQIndex account uses that email. Ask them to sign up with it first.');
    if (String(u.id) === String(uid)) throw refuse(400, 'That is your own account');
    return u;
  }
  const route = (fn) => asyncH(async (req, res) => {
    if (!needUser(req, res)) return;
    try { await fn(req, res); } catch (e) { send(res, e); }
  });

  // Add a co-owner or agent, optionally allowed to manage the EQX listing.
  app.post('/me/horses/:horseId/people', route(async (req, res) => {
    const { uid, horse } = await asPrimary(req);
    const relation = String(req.body?.relation || '');
    if (!HP.ADDABLE.includes(relation)) throw refuse(400, 'Choose co-owner or agent');
    const who = await memberByEmail(req.body?.email, uid);
    const manage = req.body?.can_manage_listing === true;
    const row = (await pool.query(
      `INSERT INTO horse_people (horse_id, user_id, relation, can_manage_listing, granted_by) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (horse_id, user_id) DO NOTHING RETURNING id`, [horse.id, who.id, relation, manage, uid])).rows[0];
    if (!row) throw refuse(409, `${who.name || who.email} is already linked to ${horse.name}`);
    audit(req, 'horse.people.add', 'horse', horse.id, { user: who.id, relation, can_manage_listing: manage });
    res.status(201).json({ data: { user_id: who.id, name: who.name, email: who.email, relation, can_manage_listing: manage } });
  }));

  // Let a co-owner or agent manage the EQX listing, or stop them.
  app.patch('/me/horses/:horseId/people/:userId', route(async (req, res) => {
    const { horse } = await asPrimary(req);
    if (!UUID_RE.test(req.params.userId) || typeof req.body?.can_manage_listing !== 'boolean') throw refuse(400, 'Nothing to change');
    const manage = req.body.can_manage_listing;
    const row = (await pool.query(
      'UPDATE horse_people SET can_manage_listing = $3 WHERE horse_id = $1 AND user_id = $2 AND NOT is_primary RETURNING user_id',
      [horse.id, req.params.userId, manage])).rows[0];
    if (!row) throw refuse(404, 'That person is not linked to this horse');
    audit(req, 'horse.people.listing', 'horse', horse.id, { user: row.user_id, can_manage_listing: manage });
    res.json({ data: { user_id: row.user_id, can_manage_listing: manage } });
  }));

  // The primary owner removes someone; anyone else may remove themselves.
  app.delete('/me/horses/:horseId/people/:userId', route(async (req, res) => {
    const uid = req.authUser.id;
    if (!UUID_RE.test(req.params.horseId) || !UUID_RE.test(req.params.userId)) throw refuse(404, 'Not found');
    const self = req.params.userId === uid;
    if (!self) await asPrimary(req);
    const row = (await pool.query(
      'DELETE FROM horse_people WHERE horse_id = $1 AND user_id = $2 AND NOT is_primary RETURNING relation',
      [req.params.horseId, req.params.userId])).rows[0];
    if (!row) throw refuse(self ? 409 : 404, self ? 'The primary owner hands the horse over with a transfer instead' : 'That person is not linked to this horse');
    audit(req, 'horse.people.remove', 'horse', req.params.horseId, { user: req.params.userId, relation: row.relation, self });
    res.json({ ok: true });
  }));

  // Start a transfer of ownership to another member.
  app.post('/me/horses/:horseId/transfer', route(async (req, res) => {
    const { uid, horse } = await asPrimary(req);
    const to = await memberByEmail(req.body?.email, uid);
    const keep = req.body?.keep_as_co_owner === true;
    await HP.expireTransfers(pool);
    const t = (await pool.query(
      `INSERT INTO horse_transfers (horse_id, from_user, to_user, keep_as_co_owner) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING RETURNING id, created_at`, [horse.id, uid, to.id, keep])).rows[0];
    if (!t) throw refuse(409, `${horse.name} already has a transfer waiting. Cancel it first.`);
    audit(req, 'horse.transfer.request', 'horse', horse.id, { transfer: t.id, to: to.id, keep_as_co_owner: keep });
    const from = (await pool.query('SELECT name, email FROM users WHERE id = $1', [uid])).rows[0];
    await mail(to.email, `${from.name || from.email} wants to transfer ${horse.name} to you`, [
      `Hi ${to.name || 'there'},`,
      `${from.name || from.email} wants to make you the owner of ${horse.name} on EQIndex. Accept or decline in My horses within ${HP.TRANSFER_DAYS} days:`,
      accountLink(req)]);
    res.status(201).json({ data: { id: t.id, to_name: to.name, to_email: to.email, keep_as_co_owner: keep, created_at: t.created_at } });
  }));

  // The receiver accepts: they become the primary owner.
  app.post('/me/transfers/:id/accept', route(async (req, res) => {
    const uid = req.authUser.id;
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Transfer not found');
    const client = await pool.connect();
    let t;
    try {
      await client.query('BEGIN');
      t = (await client.query('SELECT * FROM horse_transfers WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      const fromStillPrimary = !!t && !!(await HP.personOn(client, t.horse_id, t.from_user))?.is_primary;
      const why = HP.transferAcceptError(t, { uid, fromStillPrimary });
      if (why) {
        // A stale request is closed so it stops showing.
        if (t && t.status === 'pending' && String(t.to_user) === String(uid)) {
          await client.query(`UPDATE horse_transfers SET status = $2, decided_at = NOW() WHERE id = $1`,
            [t.id, HP.transferExpired(t) ? 'expired' : 'cancelled']);
          await client.query('COMMIT');
        } else await client.query('ROLLBACK');
        throw refuse(t && String(t.to_user) === String(uid) ? 409 : 404, why);
      }
      await HP.setPrimary(client, t.horse_id, uid, { grantedBy: t.from_user, keepOld: t.keep_as_co_owner });
      await client.query(`UPDATE horse_transfers SET status = 'accepted', decided_at = NOW() WHERE id = $1`, [t.id]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally { client.release(); }
    audit(req, 'horse.transfer.accept', 'horse', t.horse_id, { transfer: t.id, from: t.from_user, keep_as_co_owner: t.keep_as_co_owner });
    const info = (await pool.query(
      'SELECT h.name AS horse, f.name, f.email, r.name AS receiver FROM horses h, users f, users r WHERE h.id = $1 AND f.id = $2 AND r.id = $3',
      [t.horse_id, t.from_user, uid])).rows[0];
    if (info) {
      await mail(info.email, `${info.receiver || 'The receiver'} accepted ${info.horse}`, [
        `Hi ${info.name || 'there'},`,
        `${info.receiver || 'The receiver'} accepted your transfer: they are now ${info.horse}'s primary owner on EQIndex.`,
        t.keep_as_co_owner ? 'You stay on as a co-owner.' : 'You are no longer linked to the horse.']);
    }
    res.json({ ok: true });
  }));

  // Either side calls it off (the receiver's "Decline").
  app.post('/me/transfers/:id/cancel', route(async (req, res) => {
    const uid = req.authUser.id;
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Transfer not found');
    const t = (await pool.query(
      `UPDATE horse_transfers SET status = 'cancelled', decided_at = NOW()
       WHERE id = $1 AND status = 'pending' AND (from_user = $2 OR to_user = $2) RETURNING horse_id, from_user, to_user`,
      [req.params.id, uid])).rows[0];
    if (!t) throw refuse(404, 'Transfer not found or already closed');
    audit(req, 'horse.transfer.cancel', 'horse', t.horse_id, { transfer: req.params.id, by: String(t.to_user) === String(uid) ? 'receiver' : 'sender' });
    res.json({ ok: true });
  }));
};
