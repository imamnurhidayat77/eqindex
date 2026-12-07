// Emails to riders about their show entry: the confirmation when an entry is
// paid, and their start times when the office sends them. Never throws: a
// failed email must not undo a payment or stop the other riders' emails.
const pool = require('../db');
const { sendMail } = require('./mailer');
const { orderUpdate } = require('./emailTemplates');
const { entryBase } = require('./entries');
const L = require('./liveScoring');

const orderLink = (o) => `${entryBase()}/enter/order/${o.ref}?t=${o.token}`;
const nzd = (c) => `NZ$${((Number(c) || 0) / 100).toFixed(2)}`;

// Pure copy, unit tested.
function confirmationCopy(o, eventName) {
  const classes = (o.classes || []).map((c) => `${c.name}${c.hc ? ' (HC)' : ''}`).join(', ');
  return {
    eyebrow: 'Entry confirmed', title: `You are entered: ${eventName}`,
    body: `${o.rider_name} on ${o.horse_name} is entered in ${classes || 'your classes'}. Paid ${nzd(o.total_cents)}, reference ${o.ref}. `
      + 'Start times come out closer to the day. Use the link to see your entry, change horse or withdraw.',
  };
}

// starts: [{ name, class_date, ring, est_time, start_order }]
function startTimesCopy(o, eventName, starts) {
  const lines = starts.map((s) => `${s.class_date} ${s.est_time || 'time to come'} · ${s.name}${s.ring ? ` (${s.ring})` : ''} · no. ${s.start_order}`);
  return {
    eyebrow: 'Start times', title: `Your start times: ${eventName}`,
    body: `${o.rider_name} on ${o.horse_name}: ${lines.join('. ')}. Times are estimates and move if a ring runs late, the live page always has the latest.`,
  };
}

// To the show office when a rider says they sent the bank transfer.
function riderPaidCopy(o, eventName, owingCents) {
  return {
    eyebrow: 'Bank transfer to check', title: `${o.rider_name} says they paid: ${eventName}`,
    body: `${o.rider_name} on ${o.horse_name} says they sent ${nzd(owingCents)} by bank transfer, reference ${o.group_ref || o.ref}. `
      + 'Check your account, then mark the entry paid in Entries. Nothing changes until you do.',
  };
}

// officeEmail: the show's contact email. Never throws.
async function sendRiderPaid(o, eventName, owingCents, officeEmail) {
  if (!officeEmail || !officeEmail.includes('@')) return false;
  try {
    const t = orderUpdate({ name: 'show office', ...riderPaidCopy(o, eventName, owingCents),
      link: `${entryBase()}/organizer/shows/${o.event_id}?tab=entries`, label: 'Open Entries' });
    await sendMail({ to: officeEmail, subject: t.subject, text: t.text, html: t.html });
    return true;
  } catch (e) { console.error('[entry] rider-paid email failed:', e.message); return false; }
}

async function send(o, copy, label) {
  const t = orderUpdate({ name: o.rider_name, ...copy, link: orderLink(o), label });
  await sendMail({ to: o.email, subject: t.subject, text: t.text, html: t.html });
}

// After markEntryPaid. Office entries without a real email are skipped.
async function sendEntryConfirmation(o, eventName) {
  if (!o?.email || !o.email.includes('@')) return false;
  try {
    await send(o, confirmationCopy(o, eventName), 'See your entry');
    await pool.query('UPDATE entry_orders SET confirmed_at = NOW() WHERE id = $1', [o.id]);
    return true;
  } catch (e) { console.error('[entry-mail] confirmation failed:', e.message); return false; }
}

// Every paid entry of the show still on a start list. Returns { sent, failed }.
async function sendStartTimes(eventId, eventName) {
  const { rows: orders } = await pool.query(
    `SELECT id, ref, token, rider_name, horse_name, email FROM entry_orders WHERE event_id = $1 AND status = 'paid' AND email LIKE '%@%'`, [eventId]);
  const { rows: classes } = await pool.query(
    `SELECT id, name, ring, class_date::TEXT AS class_date, to_char(starts_at, 'HH24:MI') AS starts_at, delay_minutes, interval_seconds
       FROM live_classes WHERE event_id = $1 AND status <> 'official'`, [eventId]);
  const { rows: entries } = await pool.query(
    `SELECT le.id, le.live_class_id, le.start_order, le.scratched, le.entry_order_id FROM live_entries le
       JOIN live_classes lc ON lc.id = le.live_class_id WHERE lc.event_id = $1`, [eventId]);
  const times = {};
  for (const c of classes) Object.assign(times, L.estimatedTimes(c, entries.filter((e) => e.live_class_id === c.id)));
  const byId = new Map(classes.map((c) => [c.id, c]));
  let sent = 0, failed = 0;
  for (const o of orders) {
    const starts = entries.filter((e) => e.entry_order_id === o.id && !e.scratched && byId.has(e.live_class_id))
      .map((e) => ({ ...byId.get(e.live_class_id), est_time: times[e.id], start_order: e.start_order }))
      .sort((a, b) => `${a.class_date}${a.est_time}`.localeCompare(`${b.class_date}${b.est_time}`));
    if (!starts.length) continue;
    try {
      await send(o, startTimesCopy(o, eventName, starts), 'See your entry');
      await pool.query('UPDATE entry_orders SET times_sent_at = NOW() WHERE id = $1', [o.id]);
      sent += 1;
    } catch (e) { failed += 1; console.error('[entry-mail] start times failed:', e.message); }
  }
  return { sent, failed };
}

module.exports = { confirmationCopy, startTimesCopy, riderPaidCopy, sendRiderPaid, sendEntryConfirmation, sendStartTimes, orderLink };
