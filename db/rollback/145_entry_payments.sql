ALTER TABLE public.entry_orders DROP COLUMN IF EXISTS stripe_account;
ALTER TABLE public.entry_orders DROP COLUMN IF EXISTS card_fee_cents;
ALTER TABLE public.entry_settings DROP CONSTRAINT IF EXISTS entry_settings_pay_check;
ALTER TABLE public.entry_settings DROP COLUMN IF EXISTS bank_hold_days, DROP COLUMN IF EXISTS bank_note, DROP COLUMN IF EXISTS bank_account_number,
  DROP COLUMN IF EXISTS bank_account_name, DROP COLUMN IF EXISTS card_fee_fixed_cents, DROP COLUMN IF EXISTS card_fee_pct,
  DROP COLUMN IF EXISTS pay_bank, DROP COLUMN IF EXISTS pay_card;
ALTER TABLE public.organizers DROP COLUMN IF EXISTS stripe_payouts_enabled, DROP COLUMN IF EXISTS stripe_charges_enabled, DROP COLUMN IF EXISTS stripe_account_id;
ALTER TABLE public.organizers DROP CONSTRAINT IF EXISTS organizers_application_fee_check;
ALTER TABLE public.organizers DROP COLUMN IF EXISTS application_fee_pct;
DROP TABLE IF EXISTS public.platform_settings;
