-- Undo 121: volunteer bell rows are removed and grant keys dropped (grants stay).
DELETE FROM public.notifications WHERE kind = 'volunteer';
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('package-topup', 'photos-live', 'order-update'));
DROP INDEX IF EXISTS public.wallet_transactions_client_ref;
ALTER TABLE public.wallet_transactions DROP COLUMN IF EXISTS client_ref;
