const pool = require('../db');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { SESSION_COOKIE, APP_URL, DEV_MAIL_SKIP } = require('../config');
const { getCookie, clearSessionCookie } = require('../lib/cookies');
const { asyncH } = require('../lib/async');
const { newSession, EMAIL_RE } = require('../lib/auth');
const { holdsPowerRole, rolesSql } = require('../lib/roles');
const { throttled } = require('../lib/ratelimit');
const { audit } = require('../lib/audit');
const { sendMail, emailConfigured } = require('../lib/mailer');
const totp = require('../lib/totp');
const handoff = require('../lib/handoff');
const { allowedOrigins } = require('../middleware/security');

// Reset tokens live 1 hour (enforced in SQL), single-use, sha256 at rest.
const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');

// Email unavailable: in dev with DEV_MAIL_SKIP=1, print the link and let
// the flow succeed (the token stays live so it can be used from console).
// Everywhere else the caller must fail closed — the emailed link IS the
// ownership proof, and internal config details never reach the client.
function devMailSkip(link) {
  if (emailConfigured() || !DEV_MAIL_SKIP) return false;
  console.log('[dev-mail-skip] auth link (email not configured):', link);
  return true;
}
// Email verification reuses password_resets (24h, single-use, sha256 at
// rest): following either link proves the inbox, so both mark the email
// verified. A forgot-password request replaces a pending verify link.
async function sendVerifyEmail(user) {
  if (!APP_URL) return false;
  await pool.query(`DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL`, [user.id]);
  const raw = crypto.randomBytes(32).toString('hex');
  await pool.query(
    `INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '24 hours')`,
    [user.id, sha256(raw)]);
  const link = `${APP_URL}/verify-email?token=${raw}`;
  if (devMailSkip(link)) return true;
  const t = require('../lib/emailTemplates').verifyEmail({ name: user.name, link });
  await sendMail({ to: user.email, subject: t.subject, text: t.text, html: t.html });
  return true;
}

const mailUnavailable = (res) => res.status(503).json({ error: 'we could not send that email — try again later or contact support' });

module.exports = function mountAuthRoutes(app) {
  // ---- Auth: register / login / logout / me ----
  app.post('/auth/register', asyncH(async (req, res) => {
    if (req.authUser) return res.status(409).json({ error: 'already logged in — log out first' });
    if (await throttled(pool, req.ip || 'x', 'register-ip', 20)) return res.status(429).json({ error: 'too many attempts, try later' });
    const { name, email, password, role } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!name || !String(name).trim() || !EMAIL_RE.test(cleanEmail)) {
      return res.status(400).json({ error: 'need {name, valid email}' });
    }
    if (!password || String(password).length < 8 || String(password).length > 72) {
      return res.status(400).json({ error: 'password must be 8-72 chars' });
    }
    const wantRole = ['PUBLIC', 'RIDER', 'COACH'].includes(role) ? role : 'PUBLIC';
    const exists = await pool.query('SELECT id, name, password_hash FROM users WHERE email = $1', [cleanEmail]);
    if (exists.rows.length) {
      const d = exists.rows[0];
      if (d.password_hash) return res.status(409).json({ error: 'email already registered' });
      // Password-less row (guest checkout): don't 409 — convert to a claim.
      // Same single-use 1-hour token as forgot-password; inbox owner wins.
      if (!APP_URL) {
        return res.status(503).json({ error: 'email not configured yet — contact support' });
      }
      await pool.query(`DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL`, [d.id]);
      const raw = crypto.randomBytes(32).toString('hex');
      await pool.query(
        `INSERT INTO password_resets (user_id, token_hash, expires_at)
          VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
        [d.id, sha256(raw)]
      );
      const link = `${APP_URL}/reset?token=${raw}`;
      if (devMailSkip(link)) {
        audit(req, 'auth.register.claim', 'user', d.id, { dev_mail_skip: true });
        return res.json({ data: { claim_sent: true } });
      }
      try {
        const t = require('../lib/emailTemplates').claimAccount({ name: d.name, link });
        await sendMail({ to: cleanEmail, subject: t.subject, text: t.text, html: t.html });
      } catch (e) {
        console.error('[register.claim] sendMail failed:', e.message);
        await pool.query(`DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL`, [d.id]);
        return mailUnavailable(res);
      }
      audit(req, 'auth.register.claim', 'user', d.id, {});
      return res.json({ data: { claim_sent: true } });
    }
    const hash = await bcrypt.hash(String(password), 12);
    const { rows } = await pool.query(
      'INSERT INTO users (name, email, role, password_hash) VALUES ($1,$2,$3,$4) RETURNING id, name, email, role',
      [String(name).trim().slice(0, 100), cleanEmail, wantRole, hash]);
    await newSession(res, req, rows[0].id);
    // Account works right away; the email gets confirmed in the background.
    sendVerifyEmail(rows[0]).catch((e) => console.error('[register.verify] sendMail failed:', e.message));
    res.status(201).json({ data: { ...rows[0], email_verified: false } });
  }));

  app.post('/auth/login', asyncH(async (req, res) => {
    if (req.authUser) return res.status(409).json({ error: 'already logged in — log out first' });
    if (await throttled(pool, req.ip || 'x', 'login-ip', 30)) return res.status(429).json({ error: 'too many attempts, try later' });
    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    // Behind the Vercel proxy req.ip is a shared, rotating egress IP, so one
    // account's logins are also locked per email: 10 tries / 15 min. Tradeoff
    // accepted: anyone can trigger a temporary lockout for a target email.
    if (cleanEmail && await throttled(pool, sha256(cleanEmail), 'login-email', 10, 15 * 60e3)) return res.status(429).json({ error: 'too many attempts, try later' });
    const { rows } = await pool.query(`SELECT u.*, ${rolesSql('u')} FROM users u WHERE u.email = $1`, [cleanEmail]);
    const u = rows[0];
    const ok = u && u.password_hash && await bcrypt.compare(String(password || ''), u.password_hash);
    if (!ok) return res.status(401).json({ error: 'invalid email or password' });
    if (u.totp_secret && u.totp_verified_at) {
      // Password OK, code pending: hand out a 5-minute single-use challenge,
      // never a session — the session is minted only after the TOTP verifies.
      const raw = crypto.randomBytes(32).toString('hex');
      await pool.query(
        `INSERT INTO mfa_challenges (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '5 minutes')`,
        [u.id, sha256(raw)]
      );
      return res.json({ data: { mfa_required: true, challenge: raw } });
    }
    await newSession(res, req, u.id);
    res.json({ data: { id: u.id, name: u.name, email: u.email, role: u.role, roles: u.roles } });
  }));

  // ---- TOTP MFA for money/power roles (ADMIN, PHOTOGRAPHER, ORGANIZER, SPONSOR) ----
  const mfaAllowed = (req, res) => {
    if (!req.authUser) { res.status(401).json({ error: 'login required' }); return false; }
    if (!holdsPowerRole(req.authUser)) {
      res.status(403).json({ error: 'MFA is available for admin, photographer, organizer and sponsor accounts' }); return false;
    }
    return true;
  };

  // Step 1: mint a secret (user scans it into their authenticator app,
  // then proves possession via /auth/mfa/verify).
  app.post('/auth/mfa/setup', asyncH(async (req, res) => {
    if (!mfaAllowed(req, res)) return;
    // Re-running setup would replace a working secret and switch MFA off
    // without the password. Turning it off (password) comes first.
    const cur = await pool.query('SELECT totp_verified_at FROM users WHERE id = $1', [req.authUser.id]);
    if (cur.rows[0]?.totp_verified_at) {
      return res.status(409).json({ error: 'two-factor is already on — turn it off with your password first' });
    }
    const secret = totp.generateSecret();
    await pool.query(
      'UPDATE users SET totp_secret = $1, totp_verified_at = NULL WHERE id = $2',
      [secret, req.authUser.id]
    );
    audit(req, 'auth.mfa.setup', 'user', req.authUser.id, {});
    res.json({ data: {
      secret,
      otpauth_url: totp.otpauthUrl({ issuer: 'Boss Media', account: req.authUser.email, secret }),
    } });
  }));

  app.get('/auth/mfa/status', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    const { rows } = await pool.query(
      'SELECT totp_verified_at IS NOT NULL AS enabled FROM users WHERE id = $1', [req.authUser.id]);
    res.json({ data: { enabled: !!rows[0]?.enabled, eligible: holdsPowerRole(req.authUser) } });
  }));

  // Step 2: prove possession — enforcement starts on next login.
  app.post('/auth/mfa/verify', asyncH(async (req, res) => {
    if (!mfaAllowed(req, res)) return;
    if (await throttled(pool, req.ip || 'x', 'mfa')) return res.status(429).json({ error: 'too many attempts, try later' });
    const { token } = req.body || {};
    const { rows } = await pool.query('SELECT totp_secret FROM users WHERE id = $1', [req.authUser.id]);
    if (!rows[0]?.totp_secret || !totp.verify(token, rows[0].totp_secret)) {
      return res.status(400).json({ error: 'wrong code — check your authenticator app time' });
    }
    await pool.query('UPDATE users SET totp_verified_at = NOW() WHERE id = $1', [req.authUser.id]);
    audit(req, 'auth.mfa.verify', 'user', req.authUser.id, {});
    res.json({ ok: true });
  }));

  // Disable requires the current password (so a hijacked session alone
  // cannot strip MFA).
  app.post('/auth/mfa/disable', asyncH(async (req, res) => {
    if (!mfaAllowed(req, res)) return;
    const { password } = req.body || {};
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.authUser.id]);
    if (!rows[0]?.password_hash || !(await bcrypt.compare(String(password || ''), rows[0].password_hash))) {
      return res.status(401).json({ error: 'password incorrect' });
    }
    await pool.query('UPDATE users SET totp_secret = NULL, totp_verified_at = NULL WHERE id = $1', [req.authUser.id]);
    audit(req, 'auth.mfa.disable', 'user', req.authUser.id, {});
    res.json({ ok: true });
  }));

  // Step 3 (login flow): trade a live challenge + TOTP code for a session.
  app.post('/auth/mfa/challenge', asyncH(async (req, res) => {
    if (req.authUser) return res.status(409).json({ error: 'already logged in — log out first' });
    if (await throttled(pool, req.ip || 'x', 'mfa')) return res.status(429).json({ error: 'too many attempts, try later' });
    const { challenge, token } = req.body || {};
    if (!challenge || typeof challenge !== 'string') return res.status(400).json({ error: 'need a valid challenge' });
    const { rows } = await pool.query(
      `SELECT c.id, c.user_id, c.attempts, u.totp_secret, u.totp_verified_at, u.name, u.email, u.role, ${rolesSql('u')}
         FROM mfa_challenges c JOIN users u ON u.id = c.user_id
        WHERE c.token_hash = $1 AND c.used_at IS NULL AND c.expires_at > NOW()`,
      [sha256(challenge)]
    );
    const row = rows[0];
    if (!row) return res.status(400).json({ error: 'challenge expired — sign in again' });
    if (row.attempts >= 5 || !row.totp_secret || !row.totp_verified_at || !totp.verify(token, row.totp_secret)) {
      await pool.query('UPDATE mfa_challenges SET attempts = attempts + 1 WHERE id = $1', [row.id]);
      return res.status(400).json({ error: 'wrong code — check your authenticator app time' });
    }
    await pool.query('UPDATE mfa_challenges SET used_at = NOW() WHERE id = $1', [row.id]);
    await pool.query('DELETE FROM mfa_challenges WHERE user_id = $1 AND id <> $2', [row.user_id, row.id]);
    await newSession(res, req, row.user_id);
    audit(req, 'auth.mfa.challenge', 'user', row.user_id, {});
    res.json({ data: { id: row.user_id, name: row.name, email: row.email, role: row.role, roles: row.roles } });
  }));

  // Ends this session and every session the same browser got on the sister
  // sites through a handoff (same sso_group, migration 170).
  app.post('/auth/logout', asyncH(async (req, res) => {
    const token = getCookie(req, SESSION_COOKIE);
    if (token) {
      const hash = crypto.createHash('sha256').update(token).digest('hex');
      await pool.query(
        `DELETE FROM sessions WHERE token_hash = $1
            OR sso_group = (SELECT sso_group FROM sessions WHERE token_hash = $1 AND sso_group IS NOT NULL)`, [hash]);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  }));

  // ---- One login across EQIndex and EQEvents (lib/handoff.js) ----
  // Both are called by the sites' own servers (web/proxy.js), which name
  // their site in Origin. Mint needs a session; redeem needs code + state.
  app.post('/auth/handoff', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    if (await throttled(pool, req.authUser.id, 'handoff-mint', 60)) return res.status(429).json({ error: 'too many attempts, try later' });
    const fromOrigin = handoff.originOf(req.headers.origin);
    const r = handoff.cleanMintRequest(req.body, allowedOrigins(), fromOrigin);
    if (r.error) return res.status(400).json({ error: r.error });
    const code = handoff.newCode();
    // The minting session's group (older sessions get one now): the session
    // made on the other site joins it, so one logout ends both.
    const group = (await pool.query(
      `UPDATE sessions SET sso_group = COALESCE(sso_group, gen_random_uuid())
        WHERE token_hash = $1 AND user_id = $2 RETURNING sso_group`,
      [handoff.sha256(getCookie(req, SESSION_COOKIE) || ''), req.authUser.id])).rows[0]?.sso_group || null;
    await pool.query(
      `INSERT INTO auth_handoffs (user_id, code_hash, state_hash, target_origin, expires_at, sso_group)
       VALUES ($1, $2, $3, $4, NOW() + make_interval(secs => $5), $6)`,
      [req.authUser.id, handoff.sha256(code), handoff.sha256(r.state), r.to, handoff.HANDOFF_SECONDS, group]);
    if (Math.random() < 0.05) pool.query(`DELETE FROM auth_handoffs WHERE expires_at < NOW() - INTERVAL '1 day'`).catch(() => {});
    res.json({ data: { code } });
  }));

  app.post('/auth/handoff/redeem', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip || 'x', 'handoff-redeem', 600)) return res.status(429).json({ error: 'too many attempts, try later' });
    const code = String(req.body?.code || '');
    const state = String(req.body?.state || '');
    if (!handoff.CODE_RE.test(code) || !handoff.STATE_RE.test(state)) return res.status(400).json({ error: 'link expired, log in again' });
    // Spend the code first (single use even when the checks below fail).
    const { rows } = await pool.query(
      `UPDATE auth_handoffs SET used_at = NOW()
        WHERE code_hash = $1 AND used_at IS NULL AND expires_at > NOW()
        RETURNING user_id, state_hash, target_origin, sso_group`,
      [handoff.sha256(code)]);
    const row = rows[0];
    if (!handoff.redeemable(row, { state, origin: handoff.originOf(req.headers.origin) })) {
      return res.status(400).json({ error: 'link expired, log in again' });
    }
    const u = await pool.query(`SELECT u.id, u.name, u.email, u.role, ${rolesSql('u')} FROM users u WHERE u.id = $1`, [row.user_id]);
    if (!u.rows.length) return res.status(400).json({ error: 'link expired, log in again' });
    // The session this browser had on the target site is replaced: end it.
    const had = getCookie(req, SESSION_COOKIE);
    if (had) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [handoff.sha256(had)]);
    await newSession(res, req, row.user_id, row.sso_group);
    audit(req, 'auth.handoff', 'user', row.user_id, { site: row.target_origin, replaced: !!had });
    res.json({ data: u.rows[0] });
  }));

  app.get('/auth/me', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'not logged in' });
    const { rows } = await pool.query('SELECT email_verified_at FROM users WHERE id = $1', [req.authUser.id]);
    res.json({ data: { ...req.authUser, email_verified: !!rows[0]?.email_verified_at } });
  }));

  app.post('/auth/verify-email', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip || 'x', 'verify-ip')) return res.status(429).json({ error: 'too many attempts, try later' });
    const token = req.body?.token;
    if (!token || typeof token !== 'string' || token.length > 256) {
      return res.status(400).json({ error: 'this link is invalid or expired — request a new one' });
    }
    const { rows } = await pool.query(
      `UPDATE password_resets SET used_at = NOW()
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() RETURNING user_id`,
      [sha256(token)]);
    if (!rows.length) return res.status(400).json({ error: 'this link is invalid or expired — request a new one' });
    await pool.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, NOW()) WHERE id = $1', [rows[0].user_id]);
    audit(req, 'auth.verify_email', 'user', rows[0].user_id, {});
    res.json({ ok: true });
  }));

  app.post('/auth/verify-email/resend', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    if (await throttled(pool, req.ip || 'x', 'verify-resend-ip')) return res.status(429).json({ error: 'too many attempts, try later' });
    const { rows } = await pool.query('SELECT id, name, email, email_verified_at FROM users WHERE id = $1', [req.authUser.id]);
    if (rows[0]?.email_verified_at) return res.json({ ok: true, already: true });
    try {
      if (!(await sendVerifyEmail(rows[0]))) return mailUnavailable(res);
    } catch (e) {
      console.error('[verify.resend] sendMail failed:', e.message);
      return mailUnavailable(res);
    }
    res.json({ ok: true });
  }));

  app.post('/auth/password', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    const { current, next } = req.body || {};
    if (!next || String(next).length < 8 || String(next).length > 72) {
      return res.status(400).json({ error: 'new password must be 8-72 chars' });
    }
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.authUser.id]);
    const u = rows[0];
    if (!u || !u.password_hash || !(await bcrypt.compare(String(current || ''), u.password_hash))) {
      return res.status(401).json({ error: 'current password incorrect' });
    }
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2',
      [await bcrypt.hash(String(next), 12), req.authUser.id]);
    await pool.query('DELETE FROM sessions WHERE user_id = $1', [req.authUser.id]);
    clearSessionCookie(req, res);
    audit(req, 'auth.password_change', 'user', req.authUser.id, {});
    res.json({ ok: true, relogin: true });
  }));

  // ---- Password reset via email (Resend). Responses are identical whether
  // the address exists or not, so accounts can't be enumerated.
  app.post('/auth/forgot', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip || 'x', 'forgot-ip')) return res.status(429).json({ error: 'too many attempts, try later' });
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(cleanEmail)) return res.status(400).json({ error: 'need a valid email' });
    // Per-email cap; same reply as success so the address isn't revealed.
    if (await throttled(pool, sha256(cleanEmail), 'forgot-email', 5, 60 * 60e3)) return res.json({ ok: true });
    if (!APP_URL) {
      console.error('[forgot] APP_URL unset — cannot build reset link');
      return res.status(503).json({ error: 'email not configured yet — contact support' });
    }
    const { rows } = await pool.query('SELECT id, name FROM users WHERE email = $1', [cleanEmail]);
    const u = rows[0];
    if (u) {
      // One live token per user: older unused tokens die with the new one.
      await pool.query(`DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL`, [u.id]);
      const raw = crypto.randomBytes(32).toString('hex');
      await pool.query(
        `INSERT INTO password_resets (user_id, token_hash, expires_at)
          VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
        [u.id, sha256(raw)]
      );
      const link = `${APP_URL}/reset?token=${raw}`;
      if (devMailSkip(link)) {
        audit(req, 'auth.forgot', 'user', u.id, { dev_mail_skip: true });
        return res.json({ ok: true });
      }
      try {
        const t = require('../lib/emailTemplates').resetPassword({ name: u.name, link });
        await sendMail({ to: cleanEmail, subject: t.subject, text: t.text, html: t.html });
      } catch (e) {
        // Don't leave a live token the user can never receive. Same reply as
        // an unknown address, so a mail outage can't reveal who has an account.
        console.error('[forgot] sendMail failed:', e.message);
        await pool.query(`DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL`, [u.id]);
        audit(req, 'auth.forgot.mail_failed', 'user', u.id, {});
        return res.json({ ok: true });
      }
      audit(req, 'auth.forgot', 'user', u.id, {});
    }
    res.json({ ok: true });
  }));

  app.post('/auth/reset', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip || 'x', 'reset-ip')) return res.status(429).json({ error: 'too many attempts, try later' });
    const { token, password } = req.body || {};
    if (!token || typeof token !== 'string' || token.length > 256) {
      return res.status(400).json({ error: 'need a valid reset token' });
    }
    if (!password || String(password).length < 8 || String(password).length > 72) {
      return res.status(400).json({ error: 'password must be 8-72 chars' });
    }
    const { rows } = await pool.query(
      `SELECT id, user_id FROM password_resets
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()`,
      [sha256(token)]
    );
    const row = rows[0];
    if (!row) return res.status(400).json({ error: 'this link is invalid or expired — request a new one' });
    // The emailed link proves the inbox, so the email is verified too.
    await pool.query('UPDATE users SET password_hash = $1, email_verified_at = COALESCE(email_verified_at, NOW()) WHERE id = $2',
      [await bcrypt.hash(String(password), 12), row.user_id]);
    await pool.query(`UPDATE password_resets SET used_at = NOW() WHERE id = $1`, [row.id]);
    // Force relogin everywhere, including attacker's sessions if any.
    await pool.query('DELETE FROM sessions WHERE user_id = $1', [row.user_id]);
    audit(req, 'auth.reset', 'user', row.user_id, {});
    res.json({ ok: true });
  }));
};
