-- 169: one sponsor brand for EQMedia and the shows, one volunteer list per
-- show (Fase 4). Additive and safe to re-run.
-- Rollback: db/rollback/169_brands_volunteers.sql
--
-- A. Brands. `sponsors` (migration 085) becomes the single brand record:
--  * kind 'brand': a brand made from an organiser's sponsor form. It is not
--    an EQMedia sponsor (every EQMedia query keeps kind = 'official'), so no
--    discount, logo baking or billing changes. Admins approve official ones.
--  * name, website, about and logo live on the brand. show_sponsors rows
--    (the organisers' logo libraries, migration 143) link to it with
--    sponsor_id and carry a copy the API keeps in step (lib/brands.js), so
--    every existing page and logo URL keeps working unchanged.
--  * user_id (085) is the brand's own account: an official sponsor, or a
--    member who took the brand over through a brand_invites row.
--  * merged_into: a duplicate an admin folded into another brand.
--  * Backfill: a library row links to a brand only when exactly one active
--    brand has the same name (case and spaces ignored). Others stay as they are.
-- B. Volunteers. show_volunteers is the one list of a show: the EQMedia crew
--    (event_volunteers, migration 082, the people who may receive credit)
--    and the job sign-ups (volunteer_signups, migration 152), a person on both
--    shown once per job with on_crew. Writes stay where they are, so grants
--    still check the crew only.

CREATE OR REPLACE FUNCTION public.brand_key(p_name TEXT) RETURNS TEXT
  LANGUAGE sql IMMUTABLE AS $$ SELECT lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g')) $$;

ALTER TABLE public.sponsors DROP CONSTRAINT IF EXISTS sponsors_kind_check;
ALTER TABLE public.sponsors ADD CONSTRAINT sponsors_kind_check CHECK (kind IN ('official', 'personal', 'brand'));
ALTER TABLE public.sponsors ADD COLUMN IF NOT EXISTS about TEXT CHECK (about IS NULL OR length(about) <= 300);
ALTER TABLE public.sponsors ADD COLUMN IF NOT EXISTS logo BYTEA CHECK (logo IS NULL OR octet_length(logo) <= 512000);
ALTER TABLE public.sponsors ADD COLUMN IF NOT EXISTS logo_mime TEXT CHECK (logo_mime IS NULL OR logo_mime IN ('image/png', 'image/jpeg', 'image/webp'));
ALTER TABLE public.sponsors ADD COLUMN IF NOT EXISTS logo_updated_at TIMESTAMPTZ;
ALTER TABLE public.sponsors ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.sponsors ADD COLUMN IF NOT EXISTS merged_into UUID REFERENCES public.sponsors(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS sponsors_brand_key ON public.sponsors (public.brand_key(name)) WHERE kind <> 'personal' AND is_active;

ALTER TABLE public.show_sponsors ADD COLUMN IF NOT EXISTS sponsor_id UUID REFERENCES public.sponsors(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS show_sponsors_brand ON public.show_sponsors (sponsor_id) WHERE sponsor_id IS NOT NULL;
ALTER TABLE public.ambassador_briefs ADD COLUMN IF NOT EXISTS sponsor_id UUID REFERENCES public.sponsors(id) ON DELETE SET NULL;

-- An organiser asks a brand to run its own profile. Accepted by a signed-in
-- member whose verified account email matches; pending ones expire (API).
CREATE TABLE IF NOT EXISTS public.brand_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sponsor_id UUID NOT NULL REFERENCES public.sponsors(id) ON DELETE CASCADE,
  email TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  invited_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  event_id UUID REFERENCES public.events(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'cancelled', 'expired')),
  accepted_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS brand_invites_pending ON public.brand_invites (sponsor_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS brand_invites_email ON public.brand_invites (lower(email)) WHERE status = 'pending';
ALTER TABLE public.brand_invites ENABLE ROW LEVEL SECURITY;

-- Backfill: exact name match to exactly one active brand.
UPDATE public.show_sponsors s SET sponsor_id = m.id
  FROM (SELECT brand_key(name) AS k, (array_agg(id))[1] AS id FROM public.sponsors
         WHERE kind <> 'personal' AND is_active AND merged_into IS NULL
         GROUP BY 1 HAVING COUNT(*) = 1) m
 WHERE s.sponsor_id IS NULL AND brand_key(s.name) = m.k;
UPDATE public.ambassador_briefs b SET sponsor_id = s.sponsor_id
  FROM public.show_sponsors s
 WHERE b.sponsor_id IS NULL AND s.id = b.show_sponsor_id AND s.sponsor_id IS NOT NULL;

CREATE OR REPLACE VIEW public.show_volunteers AS
  SELECT vs.event_id, vs.id AS signup_id, vs.job_id, j.title AS job_title, j.job_date, j.starts_at,
         COALESCE(vs.user_id, u.id) AS user_id, vs.name, vs.email, vs.phone, vs.note, vs.created_at,
         EXISTS (SELECT 1 FROM public.event_volunteers ev WHERE ev.event_id = vs.event_id AND ev.user_id = COALESCE(vs.user_id, u.id)) AS on_crew
    FROM public.volunteer_signups vs
    JOIN public.volunteer_jobs j ON j.id = vs.job_id
    LEFT JOIN public.users u ON vs.user_id IS NULL AND lower(u.email) = lower(vs.email)
  UNION ALL
  SELECT ev.event_id, NULL, NULL, NULL, NULL, NULL, ev.user_id, COALESCE(u.name, u.email), u.email, NULL, ev.note, ev.created_at, TRUE
    FROM public.event_volunteers ev
    JOIN public.users u ON u.id = ev.user_id
   WHERE NOT EXISTS (SELECT 1 FROM public.volunteer_signups vs
                      WHERE vs.event_id = ev.event_id AND (vs.user_id = ev.user_id OR lower(vs.email) = lower(u.email)));
