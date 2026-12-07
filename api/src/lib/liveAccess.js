// Who may run which live class (live scoring pilot).
// /admin/live/* is ADMIN only and sees every class. /organizer/live/* is for
// ORGANIZER accounts and only reaches classes of events their organization
// runs (events.organizer_id). An ADMIN on the organizer routes sees all.
const pool = require('../db');
const { needRole } = require('./auth');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN_BASE = '/admin/live';
const ORGANIZER_BASE = '/organizer/live';

const fail = (res, status, error) => res.status(status).json({ error });

// Sets req.liveOrg: the organizer id to scope to, or null for full access.
function organizerGate() {
  const role = needRole('ORGANIZER');
  return (req, res, next) => role(req, res, async () => {
    try {
      req.liveOrg = null;
      if (req.authUser.role === 'ADMIN') return next();
      const { rows } = await pool.query('SELECT id FROM organizers WHERE user_id = $1 AND is_active', [req.authUser.id]);
      if (!rows.length) return fail(res, 403, 'Your organiser profile is not active yet');
      req.liveOrg = rows[0].id;
      next();
    } catch (e) { next(e); }
  });
}

const adminGate = () => {
  const role = needRole('ADMIN');
  return (req, res, next) => role(req, res, () => { req.liveOrg = null; next(); });
};

// After the gate: a scoped user only reaches live classes of their own events.
// Someone else's class answers 404, the same as a class that does not exist.
async function ownClass(req, res, next) {
  try {
    if (!req.liveOrg) return next();
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) return fail(res, 404, 'Live class not found');
    const { rows } = await pool.query(
      'SELECT e.organizer_id FROM live_classes lc JOIN events e ON e.id = lc.event_id WHERE lc.id = $1', [id]);
    if (!rows.length || rows[0].organizer_id !== req.liveOrg) return fail(res, 404, 'Live class not found');
    next();
  } catch (e) { next(e); }
}

// Same check for an event id in the path.
async function ownEvent(req, res, next) {
  try {
    if (!req.liveOrg) return next();
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) return fail(res, 404, 'Show not found');
    const { rows } = await pool.query('SELECT organizer_id FROM events WHERE id = $1', [id]);
    if (!rows.length || rows[0].organizer_id !== req.liveOrg) return fail(res, 404, 'Show not found');
    next();
  } catch (e) { next(e); }
}

// Register one handler on both consoles. `own` = 'class' | 'event' | null.
function both(app, method, path, own, handler) {
  const check = own === 'class' ? [ownClass] : own === 'event' ? [ownEvent] : [];
  app[method](`${ADMIN_BASE}${path}`, adminGate(), handler);
  app[method](`${ORGANIZER_BASE}${path}`, organizerGate(), ...check, handler);
}

// Anyone on the organiser console (an admin too) signs off into Results review.
const isOrganizerRoute = (req) => req.path.startsWith(ORGANIZER_BASE);

module.exports = { ADMIN_BASE, ORGANIZER_BASE, adminGate, organizerGate, ownClass, ownEvent, both, isOrganizerRoute };
