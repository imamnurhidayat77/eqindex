// Settings an EQIndex admin sets in the console (table platform_settings, migration 145).
const { LiveInputError } = require('./liveScoring');

const DEFAULTS = { entry_application_fee_pct: 0, entry_platform_card: false };

async function getSetting(db, key) {
  const row = (await db.query('SELECT value FROM platform_settings WHERE key = $1', [key])).rows[0];
  return row ? row.value : DEFAULTS[key];
}

async function setSetting(db, key, value) {
  await db.query(
    `INSERT INTO platform_settings (key, value) VALUES ($1, $2::JSONB)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [key, JSON.stringify(value)]);
}

// Percent from 0 to 10 with up to two decimals; '' / null means "none" when allowNull.
function cleanFeePct(v, { allowNull = false } = {}) {
  if (v === null || v === undefined || String(v).trim() === '') {
    if (allowNull) return null;
    return 0;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 10) throw new LiveInputError('The fee must be a percent from 0 to 10');
  return Math.round(n * 100) / 100;
}

// EQIndex's cut of a card payment, in cents, off the entry total.
const applicationFeeCents = (total, pct) => Math.round((total * Number(pct || 0)) / 100);

module.exports = { getSetting, setSetting, cleanFeePct, applicationFeeCents, DEFAULTS };
