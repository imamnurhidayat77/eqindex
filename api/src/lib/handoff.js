// One login across the EQIndex and EQEvents sites (migration 151).
// Site A (logged in) mints a code for site B; B's browser trades code + state
// for a session on B. Pure checks live here so they can be unit tested.
const crypto = require('crypto');

const HANDOFF_SECONDS = 60;
// state: random value B keeps in an httpOnly cookie, hex or base64url.
const STATE_RE = /^[A-Za-z0-9_-]{32,128}$/;
const CODE_RE = /^[a-f0-9]{64}$/;

const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const newCode = () => crypto.randomBytes(32).toString('hex');

const originOf = (raw) => { try { return raw ? new URL(raw).origin : ''; } catch { return ''; } };

// `to` must be one of our own web origins, never the site asking.
function cleanMintRequest(body, allowed, fromOrigin) {
  const state = String(body?.state || '');
  const to = originOf(body?.to);
  if (!STATE_RE.test(state)) return { error: 'need a valid state' };
  if (!to || !allowed.includes(to)) return { error: 'unknown site' };
  if (to === fromOrigin) return { error: 'already on that site' };
  return { state, to };
}

// A used-up row is valid only for the browser that started it (state) on the
// site it was minted for (origin).
function redeemable(row, { state, origin }) {
  if (!row) return false;
  return row.state_hash === sha256(state) && row.target_origin === origin;
}

module.exports = { HANDOFF_SECONDS, STATE_RE, CODE_RE, sha256, newCode, originOf, cleanMintRequest, redeemable };
