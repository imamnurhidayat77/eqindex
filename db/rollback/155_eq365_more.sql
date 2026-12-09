-- Rollback for 155. Reviews, saved listings, horse videos and every expert
-- or seller enquiry are lost (product enquiries stay).
DROP TABLE IF EXISTS public.eq365_saves;
DROP TABLE IF EXISTS public.eq365_reviews;
ALTER TABLE public.eq365_products DROP COLUMN IF EXISTS video_url;
DELETE FROM public.eq365_enquiries WHERE product_id IS NULL;
ALTER TABLE public.eq365_enquiries DROP CONSTRAINT IF EXISTS eq365_enquiries_product_kind;
DROP INDEX IF EXISTS public.eq365_enquiries_kind_idx;
ALTER TABLE public.eq365_enquiries DROP COLUMN IF EXISTS extra;
ALTER TABLE public.eq365_enquiries DROP COLUMN IF EXISTS kind;
ALTER TABLE public.eq365_enquiries ALTER COLUMN product_id SET NOT NULL;
