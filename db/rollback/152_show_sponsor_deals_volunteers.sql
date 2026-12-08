-- Rollback of 152_show_sponsor_deals_volunteers.sql
DROP TABLE IF EXISTS public.volunteer_signups;
DROP TABLE IF EXISTS public.volunteer_jobs;
DROP TABLE IF EXISTS public.sponsor_enquiries;
ALTER TABLE public.live_classes DROP COLUMN IF EXISTS sponsor_price_cents;
ALTER TABLE public.show_sponsors DROP COLUMN IF EXISTS contact;
ALTER TABLE public.show_sponsors DROP COLUMN IF EXISTS deal_text;
