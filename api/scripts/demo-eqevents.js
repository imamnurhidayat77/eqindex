// EQEvents demo data for presentations, two conditions:
// 1. "Takapoto Summer Show" (separate demo show around --date): one class
//    live, finished classes with results, classes still to come.
// 2. The real Takapoto World Cup Final (still to come): filled with demo
//    entries and start lists. Its classes, dates and own entries stay as they are.
//
//   node scripts/demo-eqevents.js seed --date 2026-12-09   (date = presentation day, NZ)
//     Seeding for today: the live class started about 15 minutes ago and the rest
//     follow from there, so run it shortly before presenting. --fixed-times keeps the
//     programme clock (live class at 13:00) instead.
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
const REAL_SHOW_ID = '87bcf907-b285-4243-9cb8-8f57b08dcccb'; // Takapoto World Cup Final: only EN-DM rows are added or removed
const TEAM = [['scorer@eqindex.co.nz', 'scorer'], ['verifier@eqindex.co.nz', 'verifier'], ['secretary@eqindex.co.nz', 'entries']];
const SHOW_NAME = 'Takapoto Summer Show';
const DESCRIPTION = 'Three days of show jumping at Takapoto Estate on two sand arenas, from 1.00m to the 1.45m Grand Prix.';
const BACKUP_DIR = path.join(__dirname, '../../backup-demo-eqevents');
const NZ = "AT TIME ZONE 'Pacific/Auckland'";

const nzToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(new Date());
// NZ clock now, in minutes after midnight.
const nzNowMinutes = () => {
  const t = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Pacific/Auckland', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return Number(t.hour) * 60 + Number(t.minute);
};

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

const hasTable = async (c, name) => (await c.query('SELECT to_regclass($1) AS t', [`public.${name}`])).rows[0].t !== null;

// Sponsor deals, classes open for sponsorship, volunteer jobs and sign-ups
// (migration 152). Skipped, with a note, where that migration is not applied yet.
async function addHelp(c, eventId, orgId, firstDay) {
  if (!(await hasTable(c, 'volunteer_jobs'))) { console.warn('note: migration 152 is not applied, sponsors and volunteers skipped'); return null; }
  const out = { sponsors: 0, priced_classes: 0, jobs: 0, signups: 0, enquiries: 0 };
  const classes = (await c.query('SELECT id, name, sponsor_id, sponsor_price_cents FROM live_classes WHERE event_id = $1 ORDER BY class_no', [eventId])).rows;
  let sort = 0;
  for (const sp of P.SPONSORS) {
    // One logo-library row per sponsor for the organiser, shared by both shows.
    // The row of the other demo show is reused; a real sponsor of that name is left alone and skipped.
    const found = (await c.query(
      `SELECT id, contact FROM show_sponsors WHERE organizer_id = $1 AND active AND lower(name) = lower($2) ORDER BY created_at LIMIT 1`, [orgId, sp.name])).rows[0];
    if (found && !String(found.contact || '').endsWith('@example.com')) continue;
    const id = found ? found.id : (await c.query(
      `INSERT INTO show_sponsors (organizer_id, name, link_url, deal_text, contact) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [orgId, sp.name, sp.link_url, sp.deal_text, sp.contact])).rows[0].id;
    await c.query('INSERT INTO event_sponsors (event_id, sponsor_id, tier, sort) VALUES ($1,$2,$3,$4)', [eventId, id, sp.tier, sort++]);
    out.sponsors += 1;
  }
  const asked = [];
  for (const [name, cents] of P.SPONSOR_ASKS) {
    const cls = classes.find((x) => x.name.startsWith(name) && !x.sponsor_id && x.sponsor_price_cents == null && !asked.includes(x.id));
    if (!cls) continue;
    await c.query('UPDATE live_classes SET sponsor_price_cents = $2 WHERE id = $1', [cls.id, cents]);
    asked.push(cls.id);
    out.priced_classes += 1;
  }
  for (const e of P.ENQUIRIES) {
    const cls = e.class_name && classes.find((x) => x.name.startsWith(e.class_name));
    await c.query(
      `INSERT INTO sponsor_enquiries (event_id, live_class_id, class_name, business, name, email, offer_cents, message, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [eventId, cls ? cls.id : null, cls ? cls.name : null, e.business, e.name, `${e.name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`, e.offer_cents, e.message, e.status]);
    out.enquiries += 1;
  }
  for (const j of P.jobsFor(firstDay)) {
    const id = (await c.query(
      `INSERT INTO volunteer_jobs (event_id, title, job_date, starts_at, ends_at, people_needed, reward) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [eventId, j.title, j.job_date, j.starts, j.ends, j.needed, j.reward])).rows[0].id;
    out.jobs += 1;
    for (const s of j.signups) {
      await c.query('INSERT INTO volunteer_signups (job_id, event_id, name, email) VALUES ($1,$2,$3,$4)', [id, eventId, s.name, s.email]);
      out.signups += 1;
    }
  }
  return out;
}

// Library rows the seed made: a demo sponsor name with an @example.com contact (any organiser or show).
// Rows of real sponsors are never touched. Their show links and class sponsors go with them.
async function clearDemoSponsors(c) {
  const names = P.SPONSORS.map((x) => x.name.toLowerCase());
  return (await c.query(`DELETE FROM show_sponsors WHERE lower(name) = ANY($1::TEXT[]) AND contact LIKE '%@example.com'`, [names])).rowCount;
}

// Demo help rows in the real show: found by @example.com, the demo note and the demo prices.
async function clearRealHelp(c) {
  if (!(await hasTable(c, 'volunteer_jobs'))) return {};
  const q = async (sql) => (await c.query(sql, [REAL_SHOW_ID])).rowCount;
  // (sponsor library rows are cleared below, after the jobs and enquiries)
  return {
    // No visible marker on a job: found by its demo title and reward text together.
    volunteer_jobs: (await c.query(
      `DELETE FROM volunteer_jobs v USING (SELECT unnest($2::TEXT[]) AS title, unnest($3::TEXT[]) AS reward) d
        WHERE v.event_id = $1 AND v.title = d.title AND v.reward = d.reward`,
      [REAL_SHOW_ID, P.JOBS.map((j) => j.title), P.JOBS.map((j) => j.reward)])).rowCount,
    sponsor_enquiries: await q(`DELETE FROM sponsor_enquiries WHERE event_id = $1 AND email LIKE '%@example.com'`),
    show_sponsors: await clearDemoSponsors(c),
    priced_classes: await q(`UPDATE live_classes SET sponsor_price_cents = NULL WHERE event_id = $1 AND sponsor_id IS NULL
                               AND sponsor_price_cents IN (${P.SPONSOR_ASKS.map(([, v]) => v).join(',')})`),
  };
}

// Demo rows in the real show: EN-DM orders and the starts they paid for.
async function clearRealShow(c) {
  const orders = `SELECT id FROM entry_orders WHERE event_id = $1 AND ref LIKE '${P.REF_PREFIX}%'`;
  const entries = `SELECT id FROM live_entries WHERE entry_order_id IN (${orders})`;
  await c.query('UPDATE live_classes SET current_entry_id = NULL WHERE event_id = $1 AND current_entry_id IN (' + entries + ')', [REAL_SHOW_ID]);
  await c.query('ALTER TABLE live_scores DISABLE TRIGGER live_scores_immutable_trg');
  const scores = await c.query(`DELETE FROM live_scores WHERE entry_id IN (${entries})`, [REAL_SHOW_ID]);
  await c.query('ALTER TABLE live_scores ENABLE TRIGGER live_scores_immutable_trg');
  const starts = await c.query(`DELETE FROM live_entries WHERE id IN (${entries})`, [REAL_SHOW_ID]);
  const gone = await c.query(`DELETE FROM entry_orders WHERE event_id = $1 AND ref LIKE '${P.REF_PREFIX}%'`, [REAL_SHOW_ID]);
  return { entry_orders: gone.rowCount, live_entries: starts.rowCount, live_scores: scores.rowCount, ...(await clearRealHelp(c)) };
}

// Fill the real show (still to come) with paid demo entries and start lists.
async function fillRealShow(c, today) {
  const ev = (await c.query('SELECT id, date_start::TEXT AS date_start FROM events WHERE id = $1', [REAL_SHOW_ID])).rows[0];
  if (!ev) { console.warn('note: Takapoto World Cup Final not found, skipped'); return null; }
  const rows = (await c.query(
    `SELECT lc.id, lc.class_no, lc.name, lc.class_date::TEXT AS class_date, to_char(lc.starts_at, 'HH24:MI') AS starts_at, lc.ring,
            lc.height_cm, lc.format, lc.entry_fee_cents, lc.interval_seconds, lc.status,
            (SELECT COALESCE(MAX(start_order), 0) FROM live_entries le WHERE le.live_class_id = lc.id)::INT AS last_start
       FROM live_classes lc WHERE lc.event_id = $1 AND lc.class_no IS NOT NULL ORDER BY lc.class_no`, [ev.id])).rows;
  const open = rows.filter((x) => x.status === 'scheduled');
  if (!open.length) return null;
  const dayOf = (d) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${ev.date_start}T00:00:00Z`)) / 86400000);
  const stablingRow = (await c.query(
    `SELECT id, price_cents FROM entry_extras WHERE event_id = $1 AND active AND required ORDER BY sort LIMIT 1`, [ev.id])).rows[0];
  const plan = P.buildPlan(P.addDays(ev.date_start, 1), {
    allScheduled: true, ordersBefore: today, stablingCents: stablingRow ? stablingRow.price_cents : 0,
    programme: open.map((x) => ({ ...x, day: dayOf(x.class_date), entry_fee_cents: x.entry_fee_cents || 0 })),
    startAfter: Object.fromEntries(open.map((x) => [x.class_no, x.last_start])),
  });
  const ids = Object.fromEntries(open.map((x) => [x.class_no, x.id]));
  await insertOrders(c, ev.id, plan, ids, stablingRow?.id || null, stablingRow?.price_cents || 0, true);
  const org = (await c.query('SELECT organizer_id FROM events WHERE id = $1', [ev.id])).rows[0].organizer_id || (await organiserId(c));
  plan.help = await addHelp(c, ev.id, org, ev.date_start);
  return plan;
}

// Entry orders + their class lines, extras and (paid ones) the starts.
async function insertOrders(c, eventId, plan, classIds, stablingId, stablingCents, withStarts) {
  const made = {};
  for (const o of plan.orders) {
    const id = (await c.query(
      `INSERT INTO entry_orders (ref, token, event_id, rider_name, horse_name, email, total_cents, status, source, payment_method,
                                 paid_at, confirmed_at, created_at, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$9,$10,$11,($12::TIMESTAMP ${NZ}),($12::TIMESTAMP ${NZ}),
               COALESCE(($8::TIMESTAMP ${NZ}), NOW() - make_interval(hours => $13::INT)),NULL)
       RETURNING id`,
      [o.ref, crypto.randomBytes(24).toString('hex'), eventId, o.rider_name, o.horse_name, o.email, o.total_cents,
        o.created_local || null, o.status, o.source, o.payment_method, o.paid_local || null, o.pending_hours_ago || 0])).rows[0].id;
    made[o.ref] = id;
    for (const no of o.classes) {
      const cls = plan.classes.find((x) => x.class_no === no);
      await c.query('INSERT INTO entry_order_classes (order_id, live_class_id, fee_cents) VALUES ($1,$2,$3)', [id, classIds[no], cls.entry_fee_cents]);
    }
    if (stablingId) {
      await c.query('INSERT INTO entry_order_extras (order_id, extra_id, name, price_cents) VALUES ($1,$2,$3,$4)', [id, stablingId, 'Stabling', stablingCents]);
    }
  }
  if (withStarts) {
    for (const cls of plan.classes) {
      for (const e of cls.entries) {
        const pair = plan.pairs[e.pair];
        await c.query(
          `INSERT INTO live_entries (live_class_id, start_order, rider_name, horse_name, scratched, entry_order_id) VALUES ($1,$2,$3,$4,$5,$6)`,
          [classIds[cls.class_no], e.start_order, pair.rider, pair.horse, e.scratched, made[e.order_ref]]);
      }
    }
  }
  return made;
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

async function seed(c, demoDay, { fixedTimes = false } = {}) {
  // Seeding for today: the live class started a few minutes ago, whatever the clock says.
  const anchored = !fixedTimes && demoDay === nzToday() ? P.anchorShift(nzNowMinutes()) : null;
  if (anchored) console.log(`times anchored to now (${anchored.shift >= 0 ? '+' : ''}${anchored.shift} min)${anchored.clamped ? ', limited to stay inside the day' : ''}`);
  const plan = P.buildPlan(demoDay, { shiftMinutes: anchored ? anchored.shift : 0 });
  const clashes = await nameClashes(c, plan);
  // A real rider or horse must never get made-up results on a public page.
  if (clashes.length) throw new Error(`these demo names belong to real EQIndex riders or horses, rename them in demo-eqevents-plan.js: ${clashes.join(', ')}`);
  const org = await organiserId(c);
  const made = { demo_day: demoDay, organizer_id: org, classes: {}, orders: {} };

  for (const ev of await findDemo(c)) {
    const removed = await removeDemo(c, ev);
    console.log(`removed earlier demo show ${ev.id} (${ev.date_start}):`, removed);
  }
  // Earlier demo entries, jobs and sponsors in the World Cup Final go before anything is added.
  const cleared = await clearRealShow(c);
  if (cleared.entry_orders) console.log('removed earlier demo entries from the World Cup Final:', cleared);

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
      'Three days of jumping on two sand arenas. Stabling is required for every horse.', ORGANISER_EMAIL]);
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

  // Pick Six (migration 160): feature the demo day's last six classes (the
  // live one and the ones still to come stay open to play). No demo players:
  // a class that already started locks with nobody in it.
  if (await hasTable(c, 'pick_six_classes')) {
    const six = plan.classes.filter((x) => x.class_date === demoDay)
      .sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at))).slice(-6);
    for (const cls of six) {
      await c.query('INSERT INTO pick_six_classes (live_class_id, event_id, game_date) VALUES ($1, $2, $3)', [classIds[cls.class_no], eventId, demoDay]);
    }
    made.pick_six = six.length;
  } else console.warn('note: migration 160 is not applied, Pick Six skipped');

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
  made.orders = await insertOrders(c, eventId, plan, classIds, stabling, P.STABLING_CENTS, false);
  for (const o of plan.orders.filter((x) => x.pair !== null)) {
    await c.query(
      `UPDATE live_entries SET entry_order_id = $1 WHERE live_class_id = ANY($2::UUID[]) AND rider_name = $3 AND horse_name = $4`,
      [made.orders[o.ref], o.classes.map((no) => classIds[no]), o.rider_name, o.horse_name]);
  }

  // Team accounts that exist (demo logins), and two notices for the live page.
  made.team = [];
  for (const [email, role] of TEAM) {
    const u = (await c.query('SELECT id FROM users WHERE lower(email) = $1', [email])).rows[0];
    if (!u) { console.warn(`note: no account ${email}, not added to the team`); continue; }
    await c.query(`INSERT INTO show_team (event_id, user_id, role, added_by) VALUES ($1,$2,$3,'Show office') ON CONFLICT DO NOTHING`, [eventId, u.id, role]);
    made.team.push(`${email} (${role})`);
  }
  await c.query(
    `INSERT INTO show_notices (event_id, message, urgent, created_by, created_at) VALUES
       ($1, 'Arena 1 is running about 10 minutes behind this afternoon.', false, 'Show office', NOW() - INTERVAL '20 minutes'),
       ($1, 'Grand Prix course walk tomorrow at 12:00 in Arena 1.', false, 'Show office', NOW() - INTERVAL '3 hours')`, [eventId]);

  made.help = await addHelp(c, eventId, org, plan.firstDay);
  made.summary = await counts(c, eventId);

  // Condition 2: the real World Cup Final, still to come.
  const wc = await fillRealShow(c, nzToday());
  made.world_cup_final = wc ? {
    event_id: REAL_SHOW_ID, orders: wc.orders.length, paid: wc.orders.filter((o) => o.status === 'paid').length,
    starts: wc.classes.reduce((n, x) => n + x.entries.length, 0), refs: wc.orders.map((o) => o.ref), help: wc.help,
  } : null;
  return made;
}

// Move the demo day of the Summer Show to the NZ clock. Nothing is deleted or recreated, so ids and open tabs stay valid.
// (The API does the same by itself every few minutes, see src/lib/demoClock.js.)
async function retime(c) {
  const r = await require('../src/lib/demoClock').retimeDemoShow(c, { today: nzToday(), minutes: nzNowMinutes() }, 1);
  if (!r) throw new Error(`no demo show for today in NZ (${nzToday()}), run seed --date ${nzToday()}`);
  return r;
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const date = args.includes('--date') ? args[args.indexOf('--date') + 1] : null;
  const fixedTimes = args.includes('--fixed-times');
  if (!['seed', 'status', 'cleanup', 'retime'].includes(cmd)) {
    console.error('usage: node scripts/demo-eqevents.js seed [--date YYYY-MM-DD] [--fixed-times] | retime | status | cleanup');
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
      const wc = (await c.query(`SELECT COUNT(*)::INT n FROM entry_orders WHERE event_id = $1 AND ref LIKE '${P.REF_PREFIX}%'`, [REAL_SHOW_ID])).rows[0].n;
      console.log(`World Cup Final: ${wc} demo entry orders`);
      return;
    }
    await c.query('BEGIN');
    let out;
    if (cmd === 'seed') {
      out = await seed(c, date || nzToday(), { fixedTimes });
    } else if (cmd === 'retime') {
      out = await retime(c);
    } else {
      out = { removed: [] };
      for (const ev of await findDemo(c)) out.removed.push({ id: ev.id, name: ev.name, rows: await removeDemo(c, ev) });
      out.removed.push({ id: REAL_SHOW_ID, name: 'Takapoto World Cup Final (demo entries only)', rows: await clearRealShow(c) });
    }
    await c.query('COMMIT');
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const file = path.join(BACKUP_DIR, `${cmd}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify(out, null, 2));
    if (cmd === 'seed') {
      console.log(`demo show ${out.event_id} for ${out.demo_day}:`, JSON.stringify(out.summary, null, 1));
      const wc = out.world_cup_final;
      console.log(wc ? `World Cup Final: ${wc.orders} demo entries (${wc.paid} paid), ${wc.starts} starts added` : 'World Cup Final: nothing added');
      console.log('sponsors and volunteers: Summer Show', JSON.stringify(out.help), '| World Cup Final', JSON.stringify(wc?.help));
    } else if (cmd === 'retime') {
      console.log(`times moved to now (+${out.shift_minutes} min${out.clamped ? ', clamped' : ''}), ${out.classes_moved} classes`);
    } else console.log('removed:', JSON.stringify(out.removed, null, 1));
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
module.exports = { seed, removeDemo, counts, findDemo, clearRealShow, fillRealShow };
