-- Rollback for 158. Sponsors lose their "about" line and season deal.
ALTER TABLE public.show_sponsors DROP COLUMN IF EXISTS season_deal;
ALTER TABLE public.show_sponsors DROP COLUMN IF EXISTS about;
