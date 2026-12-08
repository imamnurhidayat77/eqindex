// Keeps the EQEvents demo show on the NZ clock (scripts/demo-eqevents.js seeds it).
// Only rows of the event marked external_show_id 'eqevents-demo', day 2 of that
// show, are touched: real shows, the World Cup Final and its demo entries are not.
// Off switch: env DEMO_CLOCK=off. No demo show in the database means no work.
// Loaded lazily and guarded: if the plan file is missing the API must still start.
let P = null;
try { P = require('../../scripts/demo-eqevents-plan.js'); } catch { /* demo clock stays off */ }

const nzNow = () => {
  const t = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { today: `${t.year}-${t.month}-${t.day}`, minutes: Number(t.hour) * 60 + Number(t.minute) };
};

// q: anything with .query (pool or client). Returns null when there is nothing to do.
async function retimeDemoShow(q, now = nzNow(), step = 10) {
  if (!P) return null;
  const ev = (await q.query(
    `SELECT id, (date_start + 1)::TEXT AS demo_day FROM events WHERE source = 'MANUAL' AND external_show_id = $1 LIMIT 1`,
    [P.DEMO_SHOW_ID])).rows[0];
  if (!ev || ev.demo_day !== now.today) return null;
  // Blocks of `step` minutes, so the times do not move on every request.
  const { shift, clamped } = P.anchorShift(Math.floor(now.minutes / step) * step);
  let moved = 0;
  for (const p of P.PROGRAMME.filter((x) => x.day === 1 && x.starts_at)) {
    moved += (await q.query(
      `UPDATE live_classes SET starts_at = $1 WHERE event_id = $2 AND class_no = $3 AND class_date = $4 AND starts_at IS DISTINCT FROM $1::TIME`,
      [P.hhmm(P.toMinutes(p.starts_at) + shift), ev.id, p.class_no, ev.demo_day])).rowCount;
  }
  return { event_id: ev.id, demo_day: ev.demo_day, shift_minutes: shift, clamped, classes_moved: moved };
}

// Express middleware: at most one check a minute per instance, never blocks or fails a request.
function demoClock(pool, { every = 60000 } = {}) {
  let last = 0;
  return (req, res, next) => {
    if (process.env.DEMO_CLOCK === 'off' || Date.now() - last < every) return next();
    last = Date.now();
    retimeDemoShow(pool).then(() => next(), () => next());
  };
}

module.exports = { retimeDemoShow, demoClock, nzNow };
