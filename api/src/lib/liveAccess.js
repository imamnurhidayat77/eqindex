// Who may run which show on the live / organiser console.
// /admin/live/* is ADMIN only and sees every show. /organizer/live/* is for
// the show's organiser (ORGANIZER account, events.organizer_id) and for the
// show team (migration 140, show_team): scorers record scores, verifiers sign
// classes off, entry secretaries manage entries. Owning a show does not give
// results authority by itself (ESNZ spec 6.2): the organiser scores and signs
// off only when the show allows combined roles (small shows) or when they are
// on the team in that role. An ADMIN on the organiser routes may do anything.
const pool = require('../db');
const { hasRole } = require('./roles');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN_BASE = '/admin/live';
const ORGANIZER_BASE = '/organizer/live';
// Org filter for team-only users: matches no organizer_id.
const NO_ORG = '00000000-0000-0000-0000-000000000000';
const TEAM_ROLES = ['scorer', 'verifier', 'entries'];
const ACTIONS = ['view', 'manage', 'entries', 'score', 'verify'];

const fail = (res, status, error) => res.status(status).json({ error });

// Pure rule: may this access do `action` on this show?
// access = { admin, org, team: Map(eventId -> Set(role)) }, ev = { id, organizer_id, combined_roles }
function allowed(access, ev, action) {
  if (!access || !ev) return false;
  if (access.admin) return true;
  const owner = !!access.org && ev.organizer_id === access.org;
  const roles = access.team?.get(ev.id) || new Set();
  const combined = owner && ev.combined_roles !== false;
  switch (action) {
    case 'view': return owner || roles.size > 0;
    case 'manage': return owner;
    case 'entries': return owner || roles.has('entries');
    case 'score': return combined || roles.has('scorer');
    case 'verify': return combined || roles.has('verifier');
    default: return false;
  }
}

// Which roles a person has on a show, for the console to show or hide controls.
function abilities(access, ev) {
  return Object.fromEntries(ACTIONS.map((a) => [a, allowed(access, ev, a)]));
}

async function loadAccess(db, user) {
  const access = { admin: user.role === 'ADMIN', org: null, team: new Map() };
  if (access.admin) return access;
  if (hasRole(user, 'ORGANIZER')) {
    const { rows } = await db.query('SELECT id FROM organizers WHERE user_id = $1 AND is_active', [user.id]);
    if (rows.length) access.org = rows[0].id;
  }
  const { rows } = await db.query('SELECT event_id, role FROM show_team WHERE user_id = $1', [user.id]);
  for (const r of rows) {
    if (!access.team.has(r.event_id)) access.team.set(r.event_id, new Set());
    access.team.get(r.event_id).add(r.role);
  }
  return access;
}

// Sets req.liveAccess, plus req.liveOrg (org filter: null = every show, admin
// only) and req.liveTeam (event ids the person is on the team of).
function organizerGate(db = pool) {
  return async (req, res, next) => {
    if (!req.authUser) return fail(res, 401, 'login required');
    try {
      const access = await loadAccess(db, req.authUser);
      if (!access.admin && !access.org && !access.team.size) {
        return fail(res, 403, hasRole(req.authUser, 'ORGANIZER')
          ? 'Your organiser profile is not active yet'
          : 'This console is for show organisers and their team');
      }
      req.liveAccess = access;
      req.liveOrg = access.admin ? null : (access.org || NO_ORG);
      req.liveTeam = [...access.team.keys()];
      next();
    } catch (e) { next(e); }
  };
}

function adminGate() {
  return (req, res, next) => {
    if (!req.authUser) return fail(res, 401, 'login required');
    if (req.authUser.role !== 'ADMIN') return fail(res, 403, 'ADMIN role required');
    req.liveAccess = { admin: true, org: null, team: new Map() };
    req.liveOrg = null;
    req.liveTeam = [];
    next();
  };
}

const SHOW_SQL = `SELECT e.id, e.organizer_id, COALESCE(s.combined_roles, true) AS combined_roles
  FROM events e LEFT JOIN show_state s ON s.event_id = e.id`;

async function showOfClass(db, id) {
  const { rows } = await db.query(`${SHOW_SQL} JOIN live_classes lc ON lc.event_id = e.id WHERE lc.id = $1`, [id]);
  return rows[0] || null;
}
async function showById(db, id) {
  const { rows } = await db.query(`${SHOW_SQL} WHERE e.id = $1`, [id]);
  return rows[0] || null;
}

// Checks after the gate. Someone else's show answers 404 (same as missing),
// your own show without the right role answers 403.
function guard(kind, action, db = pool) {
  const label = kind === 'class' ? 'Live class not found' : 'Show not found';
  return async (req, res, next) => {
    try {
      const id = String(req.params.id || '');
      if (!UUID_RE.test(id)) return fail(res, 404, label);
      const ev = kind === 'class' ? await showOfClass(db, id) : await showById(db, id);
      if (!ev) return fail(res, 404, label);
      req.liveShow = ev;
      if (!allowed(req.liveAccess, ev, 'view')) return fail(res, 404, label);
      if (!allowed(req.liveAccess, ev, action)) return fail(res, 403, NEED[action] || 'Not allowed on this show');
      next();
    } catch (e) { next(e); }
  };
}
const NEED = {
  manage: 'Only the show organiser can change this',
  entries: 'Only the organiser or the entry secretary can manage entries',
  score: 'Only a scorer on this show can record scores',
  verify: 'Only a verifier on this show can sign classes off or reopen them',
};

const ownClass = guard('class', 'view');
const ownEvent = guard('event', 'view');

// May the request do `action` on show `eventId`? For routes without the id in the path.
async function canShow(req, eventId, action, db = pool) {
  if (!UUID_RE.test(String(eventId || ''))) return false;
  const ev = await showById(db, eventId);
  return !!ev && allowed(req.liveAccess, ev, action);
}

// Register one handler on both consoles. `own` = 'class' | 'event' | null,
// `action` = what the organiser-side caller must be allowed to do.
function both(app, method, path, own, handler, action = 'manage') {
  const check = own ? [guard(own, action)] : [];
  app[method](`${ADMIN_BASE}${path}`, adminGate(), ...check, handler);
  app[method](`${ORGANIZER_BASE}${path}`, organizerGate(), ...check, handler);
}

// Anyone on the organiser console (an admin too) signs off into Results review.
const isOrganizerRoute = (req) => req.path.startsWith(ORGANIZER_BASE);

module.exports = {
  ADMIN_BASE, ORGANIZER_BASE, NO_ORG, TEAM_ROLES, ACTIONS, UUID_RE,
  adminGate, organizerGate, ownClass, ownEvent, guard, both, isOrganizerRoute,
  allowed, abilities, loadAccess, canShow, showById,
};
