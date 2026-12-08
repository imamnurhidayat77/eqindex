// EQEvents demo show for presentations: a full Takapoto show with fictional
// riders, paid entries, start lists, one class live and finished classes.
//
//   node scripts/demo-eqevents.js seed --date 2026-12-09   (date = presentation day, NZ)
//   node scripts/demo-eqevents.js status
//   node scripts/demo-eqevents.js cleanup
//
// Safe by design:
// - The demo show is marked events.source = 'MANUAL', external_show_id =
//   'eqevents-demo'; entry refs start EN-DM; emails are @example.com.
// - Nothing goes into EQIndex results: no classes/round_results rows, so
//   rankings, standings and profiles never see it. Finished classes are
//   signed off on EQEvents only (no result draft, nothing to publish).
// - No email is sent, no Stripe call is made (card orders have no payment
//   intent, so a refund is recorded by hand).
// - seed first removes an earlier demo show, so running it again (for a new
//   date) is safe. Every id written is saved to backup-demo-eqevents/.
// - cleanup refuses to touch a demo show whose results were published into
//   EQIndex: undo that import in Results review first.
// Uses DATABASE_URL from api/.env.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('pg');
const P = require('./demo-eqevents-plan');

const ORGANISER_EMAIL = 'takapoto@eqindex.co.nz';
const REAL_SHOW_ID = '87bcf907-b285-4243-9cb8-8f57b08dcccb'; // Takapoto World Cup Final: organiser fallback only, never written
const TEAM = [['scorer@eqindex.co.nz', 'scorer'], ['verifier@eqindex.co.nz', 'verifier'], ['secretary@eqindex.co.nz', 'entries']];
const SHOW_NAME = 'Takapoto Summer Show';
const DESCRIPTION = 'Demo show with sample riders, horses and scores for the EQEvents presentation. Not a real event.';
const BACKUP_DIR = path.join(__dirname, '../../backup-demo-eqevents');
const NZ = "AT TIME ZONE 'Pacific/Auckland'";

const nzToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(new Date());

async function findDemo(c) {
  return (await c.query(
    `SELECT id, name, date_start::TEXT AS date_start FROM events WHERE source = 'MANUAL' AND external_show_id = $1`, [P.DEMO_SHOW_ID])).rows;
}

// Rows of a demo show, counted per table (also the cleanup safety check).
async function counts(c, eventId) {
  const q = async (sql) => Number((await c.query(sql, [eventId])).rows[0].n);
  return {
    live_classes: await q('SELECT COUNT(*) n FROM live_classes WHERE event_id = $1'),
    live_entries: await q('SELECT COUNT(*) n FROM live_entries le JOIN live_classes lc ON lc.id = le.live_class_id WHERE lc.event_id = $1'),
    live_scores: await q('SELECT COUNT(*) n FROM live_scores s JOIN live_entries le ON le.id = s.entry_id JOIN live_classes lc ON lc.id = le.live_class_id WHERE lc.event_id = $1'),
    entry_orders: await q('SELECT COUNT(*) n FROM entry_orders WHERE event_id = $1'),
    result_drafts: await q(`SELECT COUNT(*) n FROM result_drafts rd WHERE rd.event_id = $1
                              OR EXISTS (SELECT 1 FROM live_classes lc WHERE lc.event_id = $1 AND rd.filename LIKE '%[live ' || lc.id || ']')`),
    eqindex_classes: await q('SELECT COUNT(*) n FROM classes WHERE event_id = $1'),
    eqindex_results: await q('SELECT COUNT(*) n FROM round_results WHERE event_id = $1'),
  };
}

async function removeDemo(c, ev) {
  const n = await counts(c, ev.id);
  if (n.eqindex_classes || n.eqindex_results) {
    throw new Error(`"${ev.name}" has results published into EQIndex (${n.eqindex_classes} classes, ${n.eqindex_results} results). `
      + 'Undo that import in Admin > Results review first, then run cleanup again.');
  }
  // Scores are append-only (trigger); lift it for this transaction only.
  await c.query('ALTER TABLE live_scores DISABLE TRIGGER live_scores_immutable_trg');
  await c.query(`DELETE FROM live_scores WHERE entry_id IN (SELECT le.id FROM live_entries le JOIN live_classes lc ON lc.id = le.live_class_id WHERE lc.event_id = $1)`, [ev.id]);
  await c.query('ALTER TABLE live_scores ENABLE TRIGGER live_scores_immutable_trg');
  await c.query(`DELETE FROM result_drafts rd WHERE rd.status <> 'published' AND (rd.event_id = $1
                   OR EXISTS (SELECT 1 FROM live_classes lc WHERE lc.event_id = $1 AND rd.filename LIKE '%[live ' || lc.id || ']'))`, [ev.id]);
  await c.query('DELETE FROM live_entries WHERE live_class_id IN (SELECT id FROM live_classes WHERE event_id = $1)', [ev.id]);
  await c.query('DELETE FROM entry_orders WHERE event_id = $1', [ev.id]); // order classes, extras, refunds cascade
  await c.query('DELETE FROM events WHERE id = $1', [ev.id]); // classes, settings, extras, state, team, notices, sponsors cascade
  return n;
}

async function organiserId(c) {
  const own = await c.query(
    `SELECT o.id FROM organizers o JOIN users u ON u.id = o.user_id WHERE lower(u.email) = $1 ORDER BY o.is_active DESC, o.created_at LIMIT 1`, [ORGANISER_EMAIL]);
  if (own.rows[0]) return own.rows[0].id;
  const real = await c.query('SELECT organizer_id FROM events WHERE id = $1', [REAL_SHOW_ID]);
  if (real.rows[0]?.organizer_id) return real.rows[0].organizer_id;
  throw new Error(`No organiser found for ${ORGANISER_EMAIL}. Approve it in Admin > Organisers first.`);
}

// Demo names that already exist in EQIndex (should be none).
async function nameClashes(c, plan) {
  const norm = (s) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const riders = [...new Set(plan.orders.map((o) => norm(o.rider_name)))];
  const horses = [...new Set(plan.orders.map((o) => norm(o.horse_name)))];
  const r = await c.query('SELECT name FROM riders WHERE normalized_name = ANY($1::TEXT[])', [riders]);
  const h = await c.query('SELECT name FROM horses WHERE normalized_name = ANY($1::TEXT[])', [horses]);
  return [...r.rows.map((x) => `rider ${x.name}`), ...h.rows.map((x) => `horse ${x.name}`)];
}

async function seed(c, demoDay) {
  const plan = P.buildPlan(demoDay);
  const clashes = await nameClashes(c, plan);
  // A real rider or horse must never get made-up results on a public page.
  if (clashes.length) throw new Error(`these demo names belong to real EQIndex riders or horses, rename them in demo-eqevents-plan.js: ${clashes.join(', ')}`);
  const org = await organiserId(c);
  const made = { demo_day: demoDay, organizer_id: org, classes: {}, orders: {} };

  for (const ev of await findDemo(c)) {
    const removed = await removeDemo(c, ev);
    console.log(`removed earlier demo show ${ev.id} (${ev.date_start}):`, removed);
  }

  const season = Number(plan.firstDay.slice(5, 7)) >= 8
    ? `${plan.firstDay.slice(0, 4)}-${Number(plan.firstDay.slice(0, 4)) + 1}`
    : `${Number(plan.firstDay.slice(0, 4)) - 1}-${plan.firstDay.slice(0, 4)}`;
  const eventId = (await c.query(
    `INSERT INTO events (name, venue, date_start, date_end, season, slug, source, external_show_id, external_event_id,
                         organizer_id, is_active, event_type, status, description, no_results_expected)
     VALUES ($1, 'Takapoto Estate', $2, $3, $4, $5, 'MANUAL', $6, $7, $8, true, 'Show', 'Live', $9, true) RETURNING id`,
    [SHOW_NAME, plan.firstDay, plan.lastDay, season, `${P.DEMO_EVENT_ID}-demo-${plan.firstDay}`, P.DEMO_SHOW_ID, P.DEMO_EVENT_ID, org, DESCRIPTION])).rows[0].id;
  made.event_id = eventId;

  await c.query(
    `INSERT INTO show_state (event_id, published_at, published_by, contact_name, combined_roles)
     VALUES ($1, ($2::TIMESTAMP ${NZ}), 'Takapoto show office', 'Show office', true)`, [eventId, plan.entryWindow.opens_local]);
  await c.query(
    `INSERT INTO entry_settings (event_id, opens_at, closes_at, info, contact_email, change_fee_cents, pay_card, pay_bank,
                                 bank_account_name, bank_account_number, bank_note, bank_hold_days)
     VALUES ($1, ($2::TIMESTAMP ${NZ}), ($3::TIMESTAMP ${NZ}), $4, $5, 1000, true, true, 'Takapoto Estate (demo)', '00-0000-0000000-00',
             'Use your entry ref as the reference.', 3)`,
    [eventId, plan.entryWindow.opens_local, plan.entryWindow.closes_local,
      'Three days of jumping on two sand arenas. Stabling is required for every horse. This is a demo show.', ORGANISER_EMAIL]);
  const stabling = (await c.query(
    `INSERT INTO entry_extras (event_id, name, note, price_cents, required, sort) VALUES ($1, 'Stabling', 'Per horse, whole show', $2, true, 0) RETURNING id`,
    [eventId, P.STABLING_CENTS])).rows[0].id;
  await c.query(`INSERT INTO entry_extras (event_id, name, note, price_cents, sort) VALUES ($1, 'Truck site', 'Power included', 5000, 1)`, [eventId]);

  // Classes and start lists.
  const classIds = {}, entryIds = {};
  for (const cls of plan.classes) {
    const id = (await c.query(
      `INSERT INTO live_classes (event_id, name, class_date, ring, height_cm, format, starts_at, interval_seconds, delay_minutes, status,
                                 entry_fee_cents, entries_open, class_no, prize_cents, article, signed_off_by, signed_off_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,false,$12,$13,$14,$15,($16::TIMESTAMP ${NZ})) RETURNING id`,
      [eventId, cls.name, cls.class_date, cls.ring, cls.height_cm, cls.format, cls.starts_at, cls.interval_seconds, cls.delay_minutes,
        cls.state, cls.entry_fee_cents, cls.class_no, cls.prize_cents, cls.article,
        cls.state === 'official' ? 'Takapoto show office' : null, cls.signed_off_local])).rows[0].id;
    classIds[cls.class_no] = id;
    made.classes[cls.class_no] = id;
    for (const e of cls.entries) {
      const pair = plan.pairs[e.pair];
      entryIds[`${cls.class_no}|${e.start_order}`] = (await c.query(
        `INSERT INTO live_entries (live_class_id, start_order, rider_name, horse_name, scratched) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [id, e.start_order, pair.rider, pair.horse, e.scratched])).rows[0].id;
    }
    if (cls.current_start_order) {
      await c.query('UPDATE live_classes SET current_entry_id = $2 WHERE id = $1', [id, entryIds[`${cls.class_no}|${cls.current_start_order}`]]);
    }
  }

  // Scores, timestamped at the rider's slot.
  for (const cls of plan.classes) {
    for (const e of cls.entries) {
      for (const round of ['r1', 'r2']) {
        const s = e[round];
        if (!s) continue;
        await c.query(
          `INSERT INTO live_scores (entry_id, round, faults, time_faults, time_seconds, status, actor, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,($8::TIMESTAMP ${NZ}))`,
          [entryIds[`${cls.class_no}|${e.start_order}`], round, s.faults, s.time_faults, s.time_seconds, s.status, P.ACTOR,
            P.local(cls.class_date, s.at)]);
      }
    }
  }

  // Entry orders (paid ones linked to their starts, pending ones hold a place).
  for (const o of plan.orders) {
    const id = (await c.query(
      `INSERT INTO entry_orders (ref, token, event_id, rider_name, horse_name, email, total_cents, status, source, payment_method,
                                 paid_at, confirmed_at, created_at, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$9,$10,$11,($12::TIMESTAMP ${NZ}),($12::TIMESTAMP ${NZ}),
               COALESCE(($8::TIMESTAMP ${NZ}), NOW() - make_interval(hours => $13::INT)),'Demo entry')
       RETURNING id`,
      [o.ref, crypto.randomBytes(24).toString('hex'), eventId, o.rider_name, o.horse_name, o.email, o.total_cents,
        o.created_local || null, o.status, o.source, o.payment_method, o.paid_local || null, o.pending_hours_ago || 0])).rows[0].id;
    made.orders[o.ref] = id;
    for (const no of o.classes) {
      const cls = plan.classes.find((x) => x.class_no === no);
      await c.query('INSERT INTO entry_order_classes (order_id, live_class_id, fee_cents) VALUES ($1,$2,$3)', [id, classIds[no], cls.entry_fee_cents]);
    }
    await c.query(`INSERT INTO entry_order_extras (order_id, extra_id, name, price_cents) VALUES ($1,$2,'Stabling',$3)`, [id, stabling, P.STABLING_CENTS]);
    if (o.pair !== null) {
      await c.query(
        `UPDATE live_entries SET entry_order_id = $1 WHERE live_class_id = ANY($2::UUID[]) AND rider_name = $3 AND horse_name = $4`,
        [id, o.classes.map((no) => classIds[no]), o.rider_name, o.horse_name]);
    }
  }

  // Team accounts that exist (demo logins), and two notices for the live page.
  made.team = [];
  for (const [email, role] of TEAM) {
    const u = (await c.query('SELECT id FROM users WHERE lower(email) = $1', [email])).rows[0];
    if (!u) { console.warn(`note: no account ${email}, not added to the team`); continue; }
    await c.query(`INSERT INTO show_team (event_id, user_id, role, added_by) VALUES ($1,$2,$3,'demo seed') ON CONFLICT DO NOTHING`, [eventId, u.id, role]);
    made.team.push(`${email} (${role})`);
  }
  await c.query(
    `INSERT INTO show_notices (event_id, message, urgent, created_by, created_at) VALUES
       ($1, 'Arena 1 is running about 10 minutes behind this afternoon.', false, 'Show office', NOW() - INTERVAL '20 minutes'),
       ($1, 'Grand Prix course walk tomorrow at 12:00 in Arena 1.', false, 'Show office', NOW() - INTERVAL '3 hours')`, [eventId]);

  made.summary = await counts(c, eventId);
  return made;
}

async function main() {
  const [cmd, flag, value] = process.argv.slice(2);
  if (!['seed', 'status', 'cleanup'].includes(cmd)) {
    console.error('usage: node scripts/demo-eqevents.js seed [--date YYYY-MM-DD] | status | cleanup');
    process.exit(1);
  }
  const url = process.env.DATABASE_URL;
  const c = new Client({ connectionString: url, ssl: url.includes('supabase') ? { rejectUnauthorized: false } : undefined });
  await c.connect();
  try {
    if (cmd === 'status') {
      const shows = await findDemo(c);
      if (!shows.length) console.log('no demo show in the database');
      for (const ev of shows) console.log(ev.id, ev.name, ev.date_start, await counts(c, ev.id));
      return;
    }
    await c.query('BEGIN');
    let out;
    if (cmd === 'seed') {
      out = await seed(c, flag === '--date' ? value : nzToday());
    } else {
      out = { removed: [] };
      for (const ev of await findDemo(c)) out.removed.push({ id: ev.id, name: ev.name, rows: await removeDemo(c, ev) });
    }
    await c.query('COMMIT');
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const file = path.join(BACKUP_DIR, `${cmd}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify(out, null, 2));
    console.log(cmd === 'seed' ? `demo show ${out.event_id} for ${out.demo_day}:` : 'removed:', JSON.stringify(cmd === 'seed' ? out.summary : out.removed, null, 1));
    console.log(`ids saved in ${file}`);
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    console.error(`failed, nothing was changed: ${e.message}`);
    process.exitCode = 1;
  } finally {
    await c.end();
  }
}

if (require.main === module) main();
module.exports = { seed, removeDemo, counts, findDemo };
