// Tells a volunteer, by email and in the header bell, when an organizer adds
// them to an event crew and when they receive balance. One bell row per event
// per kind of news, updated in place. Never throws: a failed notification must
// not undo a roster change or a grant that already happened.
const pool = require('../db');
const { sendMail } = require('./mailer');
const { orderUpdate } = require('./emailTemplates');
const { APP_URL } = require('../config');

const BELL_KIND = 'volunteer';
const WALLET_PATH = '/account';
const NOTE_PREVIEW = 160;
const nzd = (cents) => `NZ$${(Number(cents || 0) / 100).toFixed(2)}`;

// Wording for each message. Pure, so it is unit tested.
function volunteerCopy(kind, { organizer, event, amountCents, note } = {}) {
  const from = organizer || 'An event organizer';
  const at = event ? ` at ${event}` : '';
  if (kind === 'added') {
    return {
      eyebrow: 'Event crew',
      title: `You’re on the crew${at}`,
      body: `${from} added you as a volunteer${at}. When they share their event commission with you, it lands in your Boss Media balance to spend on photos.`,
    };
  }
  if (kind === 'grant') {
    const thanks = note ? ` Note: ${String(note).slice(0, NOTE_PREVIEW)}` : '';
    return {
      eyebrow: 'Balance received',
      title: `${nzd(amountCents)} from ${from}`,
      body: `${from} shared ${nzd(amountCents)} with you for volunteering${at}. It is in your balance now and buys photos at checkout. It can’t be cashed out.${thanks}`,
    };
  }
  return null;
}

async function notifyVolunteer(kind, { userId, eventId, ...facts }) {
  const copy = volunteerCopy(kind, facts);
  if (!copy || !userId) return;
  try {
    await pool.query(
      `INSERT INTO notifications (user_id, kind, title, body, link, ref_key)
         VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, kind, ref_key) DO UPDATE SET
         title = EXCLUDED.title, body = EXCLUDED.body, link = EXCLUDED.link,
         count = 1, updated_at = NOW(), read_at = NULL`,
      [userId, BELL_KIND, copy.title, copy.body, WALLET_PATH, `${kind}:${eventId || 'none'}`]);
  } catch (e) { console.error('[notify] volunteer bell failed:', e.message); }
  try {
    const u = await pool.query('SELECT name, email FROM users WHERE id = $1', [userId]);
    if (!u.rows[0]?.email) return;
    const t = orderUpdate({ name: u.rows[0].name, ...copy, link: `${APP_URL}${WALLET_PATH}`, label: 'See your balance' });
    await sendMail({ to: u.rows[0].email, subject: t.subject, text: t.text, html: t.html });
  } catch (e) { console.error('[notify] volunteer email failed:', e.message); }
}

module.exports = { notifyVolunteer, volunteerCopy };
