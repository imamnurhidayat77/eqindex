-- Rollback of 144_show_office.sql
ALTER TABLE public.entry_settings DROP COLUMN IF EXISTS gst_number;
ALTER TABLE public.live_classes DROP COLUMN IF EXISTS prize_cents;
DROP TABLE IF EXISTS public.entry_refunds;
ALTER TABLE public.entry_orders DROP COLUMN IF EXISTS times_sent_at;
ALTER TABLE public.entry_orders DROP COLUMN IF EXISTS confirmed_at;
ALTER TABLE public.entry_orders DROP COLUMN IF EXISTS refunded_cents;
