// The show-day ticket of an entry (migration 153): what the rider has paid
// for and where they start, plus what the show office has handed over. The
// QR on the ticket carries only the order ref; staff open it on the console,
// which checks they run that show. Each item can be checked in once.
const { estimatedTimes } = require('./liveScoring');

const ARRIVAL = 'arrival';
const ITEM_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NZ_TIME = { timeZone: 'Pacific/Auckland', hour: 'numeric', minute: '2-digit', weekday: 'short' };

// One line per class of the order: class number, start number and estimated time.
// classes: the order's live_classes rows; entries: live_entries of those classes.
function ticketClasses(orderId, classes, entries) {
  return classes.map((c) => {
    const inClass = entries.filter((e) => e.live_class_id === c.id);
    const mine = inClass.find((e) => e.entry_order_id === orderId);
    return {
      id: c.id, name: c.name, class_no: c.class_no ?? null, class_date: c.class_date, ring: c.ring || null, status: c.status,
      start_order: mine?.start_order ?? null, scratched: !!mine?.scratched,
      est_time: mine && !mine.scratched ? estimatedTimes(c, inClass)[mine.id] || null : null,
    };
  });
}

// Arrival first, then every paid extra, each with when it was checked in.
function ticketItems(extras, checkins) {
  const at = new Map(checkins.map((k) => [k.item, k.checked_at]));
  return [{ item: ARRIVAL, name: 'Arrival at the show office', checked_at: at.get(ARRIVAL) || null },
    ...extras.map((x) => ({ item: x.id, name: x.name, checked_at: at.get(x.id) || null }))];
}

// The item to check in, refused unless it is on this order.
function cleanItem(value, extras) {
  const v = String(value || '').toLowerCase();
  if (v === ARRIVAL) return v;
  if (ITEM_RE.test(v) && extras.some((x) => String(x.id).toLowerCase() === v)) return v;
  throw Object.assign(new Error('That is not part of this entry'), { status: 400 });
}

const usedMessage = (name, at) => `${name} was already checked in ${new Date(at).toLocaleString('en-NZ', NZ_TIME)}`;

// The whole ticket from the database. o = an order from orderByRef (has .extras).
async function loadTicket(db, o) {
  const classes = (await db.query(
    `SELECT lc.id, lc.name, lc.class_no, lc.class_date::TEXT AS class_date, lc.ring, lc.status,
            to_char(lc.starts_at, 'HH24:MI') AS starts_at, lc.delay_minutes, lc.interval_seconds
       FROM entry_order_classes oc JOIN live_classes lc ON lc.id = oc.live_class_id
      WHERE oc.order_id = $1 ORDER BY lc.class_date, lc.class_no NULLS LAST, lc.starts_at NULLS LAST, lc.name`, [o.id])).rows;
  const entries = (await db.query(
    'SELECT id, live_class_id, start_order, scratched, entry_order_id FROM live_entries WHERE live_class_id = ANY($1::UUID[])',
    [classes.map((c) => c.id)])).rows;
  const checkins = (await db.query('SELECT item, checked_at FROM entry_checkins WHERE order_id = $1', [o.id])).rows;
  return { classes: ticketClasses(o.id, classes, entries), items: ticketItems(o.extras, checkins) };
}

module.exports = { ARRIVAL, ticketClasses, ticketItems, cleanItem, usedMessage, loadTicket };
