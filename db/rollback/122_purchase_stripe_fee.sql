-- Rollback 122: drop the recorded Stripe fee (reports fall back to the estimate).
ALTER TABLE public.purchases DROP COLUMN IF EXISTS stripe_fee_cents;
