-- 121: volunteer grants tell the volunteer, and a retried grant is not paid twice.
-- Safe to re-run.

-- Bell rows for volunteers (added to a crew, balance received).
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('package-topup', 'photos-live', 'order-update', 'volunteer'));

-- Idempotency key the organizer's browser sends with each grant. The same key
-- from the same organizer can only ever create one grant.
ALTER TABLE public.wallet_transactions ADD COLUMN IF NOT EXISTS client_ref UUID;
CREATE UNIQUE INDEX IF NOT EXISTS wallet_transactions_client_ref
  ON public.wallet_transactions (user_id, client_ref) WHERE client_ref IS NOT NULL;
