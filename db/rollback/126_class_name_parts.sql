-- Rollback 126. Run the class-name backfill rollback first if it was
-- applied (it restores name from raw_name), or the original titles are lost.
DROP INDEX IF EXISTS public.classes_event_raw_name_idx;
ALTER TABLE public.classes DROP COLUMN IF EXISTS rules;
ALTER TABLE public.classes DROP COLUMN IF EXISTS raw_name;
