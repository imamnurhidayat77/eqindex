-- 170: one session across all sites (Imam 2026-12-13, "biar satu sesi
-- semua"). A session made by a cross-site handoff (migration 151) joins the
-- sso_group of the session that minted the code, so logging out on any site
-- ends the sessions of that browser on every site (api /auth/logout).
-- Sessions from before this migration get a group the first time they mint.
-- Additive and safe to re-run. Rollback: db/rollback/170_sso_groups.sql
ALTER TABLE public.sessions ADD COLUMN IF NOT EXISTS sso_group UUID;
CREATE INDEX IF NOT EXISTS sessions_sso_group ON public.sessions (sso_group) WHERE sso_group IS NOT NULL;
ALTER TABLE public.auth_handoffs ADD COLUMN IF NOT EXISTS sso_group UUID;
