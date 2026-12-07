-- Rollback of 140_organiser_console.sql
ALTER TABLE public.entry_orders DROP CONSTRAINT IF EXISTS entry_orders_note_check;
ALTER TABLE public.entry_orders DROP CONSTRAINT IF EXISTS entry_orders_payment_method_check;
ALTER TABLE public.entry_orders DROP CONSTRAINT IF EXISTS entry_orders_source_check;
ALTER TABLE public.entry_orders DROP COLUMN IF EXISTS note;
ALTER TABLE public.entry_orders DROP COLUMN IF EXISTS payment_method;
ALTER TABLE public.entry_orders DROP COLUMN IF EXISTS source;
DROP TABLE IF EXISTS public.show_notices;
DROP TABLE IF EXISTS public.show_team;
DROP TABLE IF EXISTS public.show_state;
