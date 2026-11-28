-- 122: the real Stripe card fee per purchase. One Stripe charge can pay for a
-- whole cart, so its fee is shared across the cart's purchases in proportion to
-- what each put on the card. The fee comes out of the photographer's share;
-- the platform and organizer keep their full rate of gross (Imam, 2026-11-29).
-- NULL = not recorded (older rows, or Stripe had no balance transaction yet):
-- reports then fall back to an estimate. 0 = no card charge (paid by balance).
-- Safe to re-run.
ALTER TABLE public.purchases ADD COLUMN IF NOT EXISTS stripe_fee_cents INT
  CHECK (stripe_fee_cents IS NULL OR stripe_fee_cents >= 0);
