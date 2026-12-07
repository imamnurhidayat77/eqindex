-- 142: entries and money like a show office runs them (Imam 2026-12-07,
-- "sesuai best practice"): an office fee per entry (one horse), late entries
-- with a surcharge per class, a scratch/refund policy, and HC (hors concours,
-- non-competing) per class entry instead of a height-limited "casual start" extra.
-- Additive and safe to re-run. Rollback: db/rollback/142_entry_money.sql
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS office_fee_cents INT;
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS late_entries BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS late_fee_cents INT;
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS refund_before_pct INT NOT NULL DEFAULT 100;
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS refund_after_pct INT NOT NULL DEFAULT 0;
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS refund_note TEXT;
ALTER TABLE public.entry_settings DROP CONSTRAINT IF EXISTS entry_settings_money_check;
ALTER TABLE public.entry_settings ADD CONSTRAINT entry_settings_money_check CHECK (
  (office_fee_cents IS NULL OR office_fee_cents BETWEEN 0 AND 100000)
  AND (late_fee_cents IS NULL OR late_fee_cents BETWEEN 0 AND 100000)
  AND refund_before_pct BETWEEN 0 AND 100 AND refund_after_pct BETWEEN 0 AND 100
  AND (refund_note IS NULL OR length(refund_note) <= 500));

-- HC per class: allowed or not, and its fee (NULL = the normal entry fee).
ALTER TABLE public.live_classes ADD COLUMN IF NOT EXISTS hc_allowed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.live_classes ADD COLUMN IF NOT EXISTS hc_fee_cents INT;
ALTER TABLE public.live_classes DROP CONSTRAINT IF EXISTS live_classes_hc_fee_check;
ALTER TABLE public.live_classes ADD CONSTRAINT live_classes_hc_fee_check CHECK (hc_fee_cents IS NULL OR hc_fee_cents BETWEEN 0 AND 100000);

-- An HC starter rides and is scored, but gets no placing and is not published.
ALTER TABLE public.live_entries ADD COLUMN IF NOT EXISTS hc BOOLEAN NOT NULL DEFAULT FALSE;

-- What each class line of an order was: HC, late, and the credit due after a scratch.
ALTER TABLE public.entry_order_classes ADD COLUMN IF NOT EXISTS hc BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.entry_order_classes ADD COLUMN IF NOT EXISTS late BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.entry_order_classes ADD COLUMN IF NOT EXISTS refund_due_cents INT;
ALTER TABLE public.entry_orders ADD COLUMN IF NOT EXISTS office_fee_cents INT NOT NULL DEFAULT 0;

-- Old "casual start" extras with a height limit become HC on the classes up
-- to that height (HC fee = class fee + the extra's price), then stop being offered.
UPDATE public.live_classes lc
   SET hc_allowed = TRUE,
       hc_fee_cents = LEAST(100000, COALESCE(lc.entry_fee_cents, 0) + x.price_cents)
  FROM public.entry_extras x
 WHERE x.event_id = lc.event_id AND x.active AND x.max_height_cm IS NOT NULL
   AND lc.height_cm IS NOT NULL AND lc.height_cm <= x.max_height_cm AND NOT lc.hc_allowed;
UPDATE public.entry_extras SET active = FALSE WHERE active AND max_height_cm IS NOT NULL;
