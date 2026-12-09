-- Rollback for 157. Listings stay, only who posted them is forgotten.
-- The archiving of supplements, new gear and sponsor deals is NOT undone
-- (demo data only); reactivate rows in Admin > EQ365 if needed.
DROP INDEX IF EXISTS public.eq365_products_one_open_horse;
DROP INDEX IF EXISTS public.eq365_products_submitted_by_idx;
ALTER TABLE public.eq365_products DROP COLUMN IF EXISTS submitted_by;
UPDATE public.eq365_categories SET active = TRUE
WHERE market IN ('supplements', 'x') OR (market = 'market' AND slug IN ('sponsor-deals', 'floats-trucks'));
