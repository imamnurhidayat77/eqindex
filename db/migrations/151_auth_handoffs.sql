-- 151: one login across EQIndex and EQEvents (two domains, cookies can't be shared).
-- The site you are logged in on mints a 60-second single-use code, bound to the
-- other site's origin and to a state value only that browser holds (cookie on
-- the other site). The other site trades code + state for its own session.
-- Codes and states are sha256 at rest. Safe to re-run.
-- Rollback: db/rollback/151_auth_handoffs.sql
CREATE TABLE IF NOT EXISTS public.auth_handoffs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  state_hash TEXT NOT NULL,
  target_origin TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS auth_handoffs_expires ON public.auth_handoffs (expires_at);
