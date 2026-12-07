-- Rollback of 143_show_sponsors.sql
ALTER TABLE public.live_classes DROP COLUMN IF EXISTS sponsor_id;
DROP TABLE IF EXISTS public.event_sponsors;
DROP TABLE IF EXISTS public.show_sponsors;
