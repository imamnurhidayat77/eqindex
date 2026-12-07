-- 143: sponsors for organiser shows (Imam 2026-12-07, like Equipe's sponsor
-- logos): one logo library per organiser (reused show after show), the
-- sponsors of each show with a level, and one sponsor per class ("presented by").
-- Logos are small images kept in the row (PNG/JPEG/WebP, max 500 KB) and served
-- by GET /show-sponsors/:id/logo. Not the Boss Media "sponsors" table (photo and
-- merch discounts), which stays separate.
-- Additive and safe to re-run. Rollback: db/rollback/143_show_sponsors.sql
CREATE TABLE IF NOT EXISTS public.show_sponsors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The organiser's library; event_id only for a show with no organiser linked.
  organizer_id UUID REFERENCES public.organizers(id) ON DELETE CASCADE,
  event_id UUID REFERENCES public.events(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  link_url TEXT CHECK (link_url IS NULL OR (length(link_url) <= 300 AND link_url ~* '^https?://')),
  logo BYTEA CHECK (logo IS NULL OR octet_length(logo) <= 512000),
  logo_mime TEXT CHECK (logo_mime IS NULL OR logo_mime IN ('image/png', 'image/jpeg', 'image/webp')),
  logo_updated_at TIMESTAMPTZ,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (organizer_id IS NOT NULL OR event_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS show_sponsors_org ON public.show_sponsors (organizer_id) WHERE active;
CREATE INDEX IF NOT EXISTS show_sponsors_event ON public.show_sponsors (event_id) WHERE active;

-- The sponsors shown on one show, by level, in order.
CREATE TABLE IF NOT EXISTS public.event_sponsors (
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  sponsor_id UUID NOT NULL REFERENCES public.show_sponsors(id) ON DELETE CASCADE,
  tier TEXT NOT NULL DEFAULT 'supporter' CHECK (tier IN ('naming', 'major', 'supporter')),
  sort INT NOT NULL DEFAULT 0,
  PRIMARY KEY (event_id, sponsor_id)
);

ALTER TABLE public.live_classes ADD COLUMN IF NOT EXISTS sponsor_id UUID REFERENCES public.show_sponsors(id) ON DELETE SET NULL;

ALTER TABLE public.show_sponsors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_sponsors ENABLE ROW LEVEL SECURITY;
