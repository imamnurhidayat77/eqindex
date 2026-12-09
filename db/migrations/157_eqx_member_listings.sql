-- 157: EQX horse listings posted by members (Charles 2026-12-10: "post a
-- horse from the EQIndex and change its status, for sale or lease or
-- syndication"). An EQX listing is still an eq365_products row (market 'x')
-- tied to one EQIndex horse; submitted_by is the member who posted it and may
-- change or withdraw it. Status 'draft' = waiting for an admin to approve.
-- Additive and safe to re-run. Rollback: db/rollback/157_eqx_member_listings.sql
ALTER TABLE public.eq365_products ADD COLUMN IF NOT EXISTS submitted_by UUID REFERENCES public.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS eq365_products_submitted_by_idx ON public.eq365_products (submitted_by) WHERE submitted_by IS NOT NULL;
-- A horse has at most one open listing (waiting or live), so its EQX status is one value.
CREATE UNIQUE INDEX IF NOT EXISTS eq365_products_one_open_horse ON public.eq365_products (horse_id)
  WHERE market = 'x' AND horse_id IS NOT NULL AND status IN ('draft', 'live');

-- EQ365 is second-hand tack only and nothing is sold by card (Charles
-- 2026-12-10, "service provider, not product provider"): supplements, new
-- gear, sponsor deals (now on EQEvents) and horse listings not tied to an
-- EQIndex horse are archived; the rest become "contact the seller".
UPDATE public.eq365_products SET status = 'archived', updated_at = NOW()
WHERE status IN ('draft', 'live') AND (
  market = 'supplements'
  OR (market = 'market' AND condition IS DISTINCT FROM 'used')
  OR (market = 'x' AND horse_id IS NULL));
UPDATE public.eq365_products SET sale_mode = 'enquire', stock = NULL, shipping_cents = 0, updated_at = NOW()
WHERE market = 'market' AND sale_mode = 'buy';
UPDATE public.eq365_categories SET active = FALSE
WHERE market IN ('supplements', 'x') OR (market = 'market' AND slug IN ('sponsor-deals', 'floats-trucks'));
