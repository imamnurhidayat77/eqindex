-- Rollback 164: entries, start list rows and saved entrants go back to names only.
-- Re-apply 113_horse_merge.sql and 129_rider_merge.sql first, so the merge
-- functions stop touching the columns dropped here.
ALTER TABLE public.saved_entrants DROP CONSTRAINT IF EXISTS saved_entrants_link_kind_check;
ALTER TABLE public.entry_orders DROP COLUMN IF EXISTS horse_id, DROP COLUMN IF EXISTS rider_id;
ALTER TABLE public.live_entries DROP COLUMN IF EXISTS horse_id, DROP COLUMN IF EXISTS rider_id;
ALTER TABLE public.saved_entrants DROP COLUMN IF EXISTS horse_id, DROP COLUMN IF EXISTS rider_id;
