-- Rollback 166: back to one role per account (users.role, the primary role,
-- was kept up to date throughout, so nothing else needs restoring). Extra
-- roles granted since 166 are lost.
DROP TABLE IF EXISTS user_roles;
