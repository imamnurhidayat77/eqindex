// Tells an organizer, by email and in the header bell, when Boss Media
// approves or rejects an event they submitted or an event they claimed.
// Never throws: a failed notification must not undo a decision that already
// happened (same rule as volunteerNotify).
const pool = require('../db');
const { sendMail } = require('./mailer');
const { orderUpdate } = require('./emailTemplates');
const { APP_URL } = require('../config');

const BELL_KIND = 'organizer';
const ORGANIZER_PATH = '/organizer';
const NOTE_PREVIEW = 200;

// Wording for each decision. Pure, so it is unit tested.
// kind: event-approved | event-rejected | claim-approved | claim-rejected
function organizerCopy(kind, { event, note } = {}) {
  const name = event || 'your event';
  const why = note ? ` Note from Boss Media: ${String(note).slice(0, NOTE_PREVIEW)}` : '';
  switch (kind) {
    case 'event-approved':
      return { eyebrow: 'Event approved', title: `${name} is live`,
        body: `Boss Media approved ${name}. It is now public, and you earn your share of every sale at it.${why}` };
    case 'event-rejected':
      return { eyebrow: 'Event not approved', title: `${name} was not approved`,
        body: `Boss Media did not approve ${name}, so it stays hidden.${why || ' Reply to this email if you think this is a mistake.'}` };
    case 'claim-approved':
      return { eyebrow: 'Claim approved', title: `${name} is now yours`,
        body: `Boss Media linked ${name} to your organization. It shows in My events, and you earn your share of its sales.${why}` };
    case 'claim-rejected':
      return { eyebrow: 'Claim not approved', title: `Your claim on ${name} was not approved`,
        body: `Boss Media did not link ${name} to your organization.${why || ' Reply to this email if you run this show.'}` };
    default:
      return null;
  }
}

// organizerId: organizers.id; refKey keeps one bell row per decision.
async function notifyOrganizer(kind, { organizerId, refKey, ...facts }) {
  const copy = organizerCopy(kind, facts);
  if (!copy || !organizerId) return;
  let user;
  try {
    const u = await pool.query(
      `SELECT u.id, u.name, u.email FROM organizers o JOIN users u ON u.id = o.user_id WHERE o.id = $1`, [organizerId]);
    user = u.rows[0];
  } catch (e) { console.error('[notify] organizer lookup failed:', e.message); return; }
  if (!user) return;
  try {
    await pool.query(
      `INSERT INTO notifications (user_id, kind, title, body, link, ref_key)
         VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, kind, ref_key) DO UPDATE SET
         title = EXCLUDED.title, body = EXCLUDED.body, link = EXCLUDED.link,
         count = 1, updated_at = NOW(), read_at = NULL`,
      [user.id, BELL_KIND, copy.title, copy.body, ORGANIZER_PATH, `${kind}:${refKey || 'none'}`]);
  } catch (e) { console.error('[notify] organizer bell failed:', e.message); }
  try {
    if (!user.email) return;
    const t = orderUpdate({ name: user.name, ...copy, link: `${APP_URL}${ORGANIZER_PATH}`, label: 'Open My events' });
    await sendMail({ to: user.email, subject: t.subject, text: t.text, html: t.html });
  } catch (e) { console.error('[notify] organizer email failed:', e.message); }
}

// Admins hear about new organizer events and claims waiting in
// Studio > Admin > Events. Same recipients as order alerts.
const REVIEW_PATH = '/studio/admin?section=events';
async function alertAdminsToReview({ title, body }) {
  try {
    const { adminEmails } = require('./orderNotify');
    const to = await adminEmails();
    if (!to.length) return;
    const t = orderUpdate({ eyebrow: 'Needs review', title, body, link: `${APP_URL}${REVIEW_PATH}`, label: 'Open Admin > Events' });
    for (const addr of to.filter(Boolean)) {
      await sendMail({ to: addr, subject: t.subject, text: t.text, html: t.html });
    }
  } catch (e) { console.error('[notify] admin review alert failed:', e.message); }
}

module.exports = { notifyOrganizer, organizerCopy, alertAdminsToReview };
