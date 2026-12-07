-- Rollback of 142_entry_money.sql (the old height-limited extras stay inactive:
-- turn them back on by hand if needed).
ALTER TABLE public.entry_orders DROP COLUMN IF EXISTS office_fee_cents;
ALTER TABLE public.entry_order_classes DROP COLUMN IF EXISTS refund_due_cents;
ALTER TABLE public.entry_order_classes DROP COLUMN IF EXISTS late;
ALTER TABLE public.entry_order_classes DROP COLUMN IF EXISTS hc;
ALTER TABLE public.live_entries DROP COLUMN IF EXISTS hc;
ALTER TABLE public.live_classes DROP CONSTRAINT IF EXISTS live_classes_hc_fee_check;
ALTER TABLE public.live_classes DROP COLUMN IF EXISTS hc_fee_cents;
ALTER TABLE public.live_classes DROP COLUMN IF EXISTS hc_allowed;
ALTER TABLE public.entry_settings DROP CONSTRAINT IF EXISTS entry_settings_money_check;
ALTER TABLE public.entry_settings DROP COLUMN IF EXISTS refund_note;
ALTER TABLE public.entry_settings DROP COLUMN IF EXISTS refund_after_pct;
ALTER TABLE public.entry_settings DROP COLUMN IF EXISTS refund_before_pct;
ALTER TABLE public.entry_settings DROP COLUMN IF EXISTS late_fee_cents;
ALTER TABLE public.entry_settings DROP COLUMN IF EXISTS late_entries;
ALTER TABLE public.entry_settings DROP COLUMN IF EXISTS office_fee_cents;
