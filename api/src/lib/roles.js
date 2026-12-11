// One account, several roles (migration 166). users.role is the PRIMARY role
// (login landing, older clients); user_roles holds the rest. An account's
// roles = user_roles + users.role, PUBLIC meaning "no role". ADMIN is one
// all-sites role and is always the primary role when held, so checks that
// read role === 'ADMIN' stay correct.

const ROLES = ['PUBLIC', 'RIDER', 'COACH', 'OWNER', 'BREEDER', 'PHOTOGRAPHER', 'ORGANIZER', 'SPONSOR', 'ADMIN'];
// Money/power roles: short idle timeout and TOTP MFA.
const POWER_ROLES = ['ADMIN', 'PHOTOGRAPHER', 'ORGANIZER', 'SPONSOR'];
// Which held role becomes the primary one: the first in this list.
const PRIMARY_ORDER = ['ADMIN', 'ORGANIZER', 'PHOTOGRAPHER', 'SPONSOR', 'OWNER', 'BREEDER', 'COACH', 'RIDER'];

// Every role of a user object ({ role, roles? }), PUBLIC left out.
function rolesOf(user) {
  if (!user) return [];
  return [...new Set([...(user.roles || []), user.role])].filter((r) => r && r !== 'PUBLIC');
}
const hasRole = (user, role) => rolesOf(user).includes(role);
// May act as `role`: holds it, or is ADMIN.
const canActAs = (user, role) => hasRole(user, role) || hasRole(user, 'ADMIN');
const holdsPowerRole = (user) => rolesOf(user).some((r) => POWER_ROLES.includes(r));
const primaryRole = (roles) => PRIMARY_ORDER.find((r) => roles.includes(r)) || 'PUBLIC';

// The roles and primary role after adding/removing some.
function nextRoles(user, { add = [], remove = [] } = {}) {
  const roles = [...new Set([...rolesOf(user), ...add])].filter((r) => r !== 'PUBLIC' && !remove.includes(r));
  return { roles, primary: primaryRole(roles) };
}

// Writes a user's roles: user_roles becomes exactly `roles`, users.role the
// primary. `db` is a pool or a client inside a transaction.
async function writeRoles(db, userId, { roles, primary }, actorId = null) {
  await db.query('DELETE FROM user_roles WHERE user_id = $1 AND NOT (role = ANY($2::text[]))', [userId, roles]);
  await db.query(
    `INSERT INTO user_roles (user_id, role, granted_by) SELECT $1, r, $3 FROM unnest($2::text[]) r
     ON CONFLICT DO NOTHING`, [userId, roles, actorId]);
  await db.query('UPDATE users SET role = $2 WHERE id = $1', [userId, primary]);
}

// The profile row a console role needs (organizers / photographers / official
// sponsors), made or reactivated as the approval flows do. Other roles: none.
const PROFILE_TABLE = { ORGANIZER: 'organizers', PHOTOGRAPHER: 'photographers', SPONSOR: 'sponsors' };
async function ensureRoleProfile(client, user, role) {
  const table = PROFILE_TABLE[role];
  if (!table) return;
  const kind = role === 'SPONSOR' ? " AND kind = 'official'" : '';
  const cur = (await client.query(
    `SELECT id, is_active FROM ${table} WHERE user_id = $1${kind} ORDER BY is_active DESC LIMIT 1`, [user.id])).rows[0];
  if (cur?.is_active) return;
  if (cur) { await client.query(`UPDATE ${table} SET is_active = true WHERE id = $1`, [cur.id]); return; }
  const name = user.name || user.email;
  if (role === 'PHOTOGRAPHER') {
    await client.query(
      'INSERT INTO photographers (user_id, name, contact_email, commission_rate, is_active) VALUES ($1, $2, $3, 0, true)',
      [user.id, name, user.email]);
  } else {
    await client.query(`INSERT INTO ${table} (user_id, name, contact_email, is_active) VALUES ($1, $2, $3, true)`, [user.id, name, user.email]);
  }
}

// Console roles a change takes away: their profiles are switched off.
const droppedProfileRoles = (before, after) =>
  before.filter((r) => PROFILE_TABLE[r] && !after.includes(r));

async function deactivateProfile(client, userId, role) {
  const kind = role === 'SPONSOR' ? " AND kind = 'official'" : '';
  await client.query(`UPDATE ${PROFILE_TABLE[role]} SET is_active = false WHERE user_id = $1 AND is_active${kind}`, [userId]);
}

// Loads a user's role state (FOR UPDATE inside a transaction), applies the
// change and writes it. Returns { id, name, email, role, roles } or null.
async function changeRoles(client, userId, change, actorId) {
  const u = (await client.query(
    `SELECT id, name, email, role, ARRAY(SELECT role FROM user_roles WHERE user_id = users.id) AS roles
     FROM users WHERE id = $1 FOR UPDATE`, [userId])).rows[0];
  if (!u) return null;
  const next = nextRoles(u, change);
  await writeRoles(client, userId, next, actorId);
  for (const r of droppedProfileRoles(rolesOf(u), next.roles)) await deactivateProfile(client, userId, r);
  return { id: u.id, name: u.name, email: u.email, role: next.primary, roles: next.roles };
}

// SQL for a user's roles array, for SELECTs that already read users AS `alias`.
const rolesSql = (alias = 'u') =>
  `ARRAY(SELECT DISTINCT r FROM unnest(array_append(ARRAY(SELECT role FROM user_roles WHERE user_id = ${alias}.id), ${alias}.role)) r WHERE r <> 'PUBLIC' ORDER BY r) AS roles`;

module.exports = {
  ROLES, POWER_ROLES, rolesOf, hasRole, canActAs, holdsPowerRole, primaryRole, nextRoles, writeRoles, changeRoles, rolesSql,
  ensureRoleProfile, droppedProfileRoles,
};
