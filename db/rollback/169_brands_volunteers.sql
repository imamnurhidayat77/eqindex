-- Rollback of 169_brands_volunteers.sql. Brands made from sponsor forms
-- (kind 'brand') are deleted; their show logo rows keep their own copy.
DROP VIEW IF EXISTS public.show_volunteers;
DROP TABLE IF EXISTS public.brand_invites;
ALTER TABLE public.ambassador_briefs DROP COLUMN IF EXISTS sponsor_id;
DROP INDEX IF EXISTS public.show_sponsors_brand;
ALTER TABLE public.show_sponsors DROP COLUMN IF EXISTS sponsor_id;
DROP INDEX IF EXISTS public.sponsors_brand_key;
DELETE FROM public.sponsors WHERE kind = 'brand';
ALTER TABLE public.sponsors DROP COLUMN IF EXISTS merged_into;
ALTER TABLE public.sponsors DROP COLUMN IF EXISTS created_by;
ALTER TABLE public.sponsors DROP COLUMN IF EXISTS logo_updated_at;
ALTER TABLE public.sponsors DROP COLUMN IF EXISTS logo_mime;
ALTER TABLE public.sponsors DROP COLUMN IF EXISTS logo;
ALTER TABLE public.sponsors DROP COLUMN IF EXISTS about;
ALTER TABLE public.sponsors DROP CONSTRAINT IF EXISTS sponsors_kind_check;
ALTER TABLE public.sponsors ADD CONSTRAINT sponsors_kind_check CHECK (kind IN ('official', 'personal'));
DROP FUNCTION IF EXISTS public.brand_key(TEXT);
