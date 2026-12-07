-- Rollback of 139_entry_setup.sql
DROP TABLE IF EXISTS public.entry_order_extras;
DROP TABLE IF EXISTS public.entry_extras;
DROP TABLE IF EXISTS public.entry_settings;
ALTER TABLE public.live_classes DROP COLUMN IF EXISTS max_entries;
ALTER TABLE public.live_classes DROP COLUMN IF EXISTS class_no;
