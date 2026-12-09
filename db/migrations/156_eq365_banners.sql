-- 156: EQ365 home banners (Imam 2026-12-09: the home hero is a banner
-- carousel that can also carry sponsor ads). Admin-run, additive only.
-- The shop keeps working before this runs: the carousel then shows only
-- featured listings.

CREATE TABLE IF NOT EXISTS public.eq365_banners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  body TEXT CHECK (length(body) <= 160),
  button_label TEXT NOT NULL CHECK (length(button_label) BETWEEN 1 AND 24),
  -- A site path ("/eq365/market") or an https URL, checked by the API too.
  link_url TEXT NOT NULL CHECK (length(link_url) <= 300 AND (link_url LIKE '/%' OR link_url LIKE 'https://%')),
  -- Public bucket key (previews/eq365-banner-...), the URL is built at read time.
  image_key TEXT CHECK (length(image_key) <= 300),
  -- Set for a paid sponsor ad: the slide then says "Sponsored".
  sponsor_name TEXT CHECK (length(sponsor_name) <= 80),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  sort_order INT NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 999),
  active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS eq365_banners_live_idx ON public.eq365_banners (active, sort_order, created_at DESC);
