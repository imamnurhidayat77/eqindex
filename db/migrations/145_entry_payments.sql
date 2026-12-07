-- 145: how riders pay for entries. Card payments go to the organiser's own
-- Stripe account (Connect, direct charges: EQIndex never holds the money);
-- bank transfer is the second option. A card fee can be passed on to the rider.
ALTER TABLE public.organizers ADD COLUMN IF NOT EXISTS stripe_account_id TEXT;
ALTER TABLE public.organizers ADD COLUMN IF NOT EXISTS stripe_charges_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.organizers ADD COLUMN IF NOT EXISTS stripe_payouts_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS pay_card BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS pay_bank BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS card_fee_pct NUMERIC(4,2) NOT NULL DEFAULT 0;
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS card_fee_fixed_cents INT NOT NULL DEFAULT 0;
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS bank_account_name TEXT;
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS bank_account_number TEXT;
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS bank_note TEXT;
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS bank_hold_days INT NOT NULL DEFAULT 3;
ALTER TABLE public.entry_settings DROP CONSTRAINT IF EXISTS entry_settings_pay_check;
ALTER TABLE public.entry_settings ADD CONSTRAINT entry_settings_pay_check
  CHECK (card_fee_pct BETWEEN 0 AND 10 AND card_fee_fixed_cents BETWEEN 0 AND 1000 AND bank_hold_days BETWEEN 1 AND 14);

-- card_fee_cents is on top of total_cents (what the show earns); stripe_account
-- is the account the card was charged on, kept so refunds and checks find it.
ALTER TABLE public.entry_orders ADD COLUMN IF NOT EXISTS card_fee_cents INT NOT NULL DEFAULT 0;
ALTER TABLE public.entry_orders ADD COLUMN IF NOT EXISTS stripe_account TEXT;

-- Platform-wide settings set by an admin (not env): the default EQIndex fee on
-- card entries and whether the platform Stripe account may take cards (demos).
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Per organiser override of that fee (percent of the entry total); NULL = the default.
ALTER TABLE public.organizers ADD COLUMN IF NOT EXISTS application_fee_pct NUMERIC(4,2);
ALTER TABLE public.organizers DROP CONSTRAINT IF EXISTS organizers_application_fee_check;
ALTER TABLE public.organizers ADD CONSTRAINT organizers_application_fee_check CHECK (application_fee_pct IS NULL OR application_fee_pct BETWEEN 0 AND 10);
