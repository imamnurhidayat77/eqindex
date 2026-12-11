-- 166: one account, several roles (Imam 2026-12-11). users.role stays the
-- PRIMARY role (login landing page, older clients); user_roles holds every
-- role the account has, the primary included (except PUBLIC, which is "no
-- role"). An account's roles = user_roles plus users.role. ADMIN stays one
-- all-sites role and is always the primary role when held.
-- Safe to re-run. Rollback: db/rollback/166_user_roles.sql.

CREATE TABLE IF NOT EXISTS user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL
    CHECK (role IN ('RIDER','COACH','OWNER','BREEDER','PHOTOGRAPHER','ORGANIZER','SPONSOR','ADMIN')),
  granted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, role)
);
CREATE INDEX IF NOT EXISTS user_roles_role_idx ON user_roles (role);

-- Every account keeps the role it has today.
INSERT INTO user_roles (user_id, role)
SELECT id, role FROM users WHERE role <> 'PUBLIC'
ON CONFLICT DO NOTHING;
