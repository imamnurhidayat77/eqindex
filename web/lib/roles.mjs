// One account, several roles (API migration 166): /auth/me sends `role` (the
// primary role) and `roles` (every role held). Older responses only have
// `role`, so both are read. PUBLIC means "no role".
export const ROLES = ['PUBLIC', 'RIDER', 'COACH', 'OWNER', 'BREEDER', 'PHOTOGRAPHER', 'ORGANIZER', 'SPONSOR', 'ADMIN'];

export function rolesOf(user) {
  if (!user) return [];
  return [...new Set([...(user.roles || []), user.role])].filter((r) => r && r !== 'PUBLIC');
}
export const hasRole = (user, role) => rolesOf(user).includes(role);
// Holds `role`, or is ADMIN (which may do everything).
export const canActAs = (user, role) => hasRole(user, role) || hasRole(user, 'ADMIN');
export const roleName = (r) => r.charAt(0) + r.slice(1).toLowerCase();
