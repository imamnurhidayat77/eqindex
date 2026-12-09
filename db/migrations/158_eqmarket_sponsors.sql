-- 158: EQMarket on EQEvents (Charles 2026-12-10): "a place where sponsors can
-- promote themselves and offer season and/or event deals". It is built from
-- the organisers' show sponsors (migration 143/152), so a sponsor shows up in
-- EQMarket because it sponsors shows. Two new optional fields per sponsor:
--  * about: a short line the sponsor promotes itself with;
--  * season_deal: an offer that runs all season (deal_text stays the offer
--    at the shows it sponsors).
-- Additive and safe to re-run. Rollback: db/rollback/158_eqmarket_sponsors.sql
ALTER TABLE public.show_sponsors ADD COLUMN IF NOT EXISTS about TEXT CHECK (about IS NULL OR length(about) <= 300);
ALTER TABLE public.show_sponsors ADD COLUMN IF NOT EXISTS season_deal TEXT CHECK (season_deal IS NULL OR length(season_deal) <= 300);
