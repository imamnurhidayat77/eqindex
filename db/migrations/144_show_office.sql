-- 144: show office tools (Imam 2026-12-07, Equipe gap P0/P1):
--   refunds       money actually sent back to a rider (Stripe or by hand),
--                 one row per refund, entry_orders.refunded_cents the total
--   emails        when the entry confirmation and the start times went out
--   prize money   per class, cents per place (prize_cents[1] = 1st)
--   GST           the show's GST number for invoices (prices are GST inclusive)
-- Additive and safe to re-run. Rollback: db/rollback/144_show_office.sql
ALTER TABLE public.entry_orders ADD COLUMN IF NOT EXISTS refunded_cents INT NOT NULL DEFAULT 0 CHECK (refunded_cents >= 0);
ALTER TABLE public.entry_orders ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;
ALTER TABLE public.entry_orders ADD COLUMN IF NOT EXISTS times_sent_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.entry_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.entry_orders(id) ON DELETE CASCADE,
  amount_cents INT NOT NULL CHECK (amount_cents > 0),
  method TEXT NOT NULL CHECK (method IN ('stripe', 'manual')),
  stripe_refund_id TEXT,
  note TEXT CHECK (note IS NULL OR length(note) <= 300),
  actor TEXT NOT NULL CHECK (length(actor) <= 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS entry_refunds_order ON public.entry_refunds (order_id);
ALTER TABLE public.entry_refunds ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.live_classes ADD COLUMN IF NOT EXISTS prize_cents INT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.entry_settings ADD COLUMN IF NOT EXISTS gst_number TEXT CHECK (gst_number IS NULL OR length(gst_number) <= 20);
