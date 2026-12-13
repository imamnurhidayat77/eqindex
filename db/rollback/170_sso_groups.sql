-- Rollback of 170_sso_groups.sql: logout ends only the site's own session again.
ALTER TABLE public.auth_handoffs DROP COLUMN IF EXISTS sso_group;
DROP INDEX IF EXISTS public.sessions_sso_group;
ALTER TABLE public.sessions DROP COLUMN IF EXISTS sso_group;
