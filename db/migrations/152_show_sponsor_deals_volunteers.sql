-- 152: sponsor deals and volunteer jobs for organiser shows (Charles 2026-12-08,
-- "full end to end" email). Additive and safe to re-run.
-- Rollback: db/rollback/152_show_sponsor_deals_volunteers.sql
--  * show_sponsors.deal_text / contact: the sponsor's offer to riders and how
--    to reach them, shown on the show's sponsor page.
--  * live_classes.sponsor_price_cents: a class open for sponsorship at that
--    price (shown while the class has no sponsor).
--  * sponsor_enquiries: a business asking to sponsor the show or one class.
--  * volunteer_jobs / volunteer_signups: jobs the show needs people for, and
--    who put their hand up. Reward is plain text (credits, product, ...).
ALTER TABLE public.show_sponsors ADD COLUMN IF NOT EXISTS deal_text TEXT CHECK (deal_text IS NULL OR length(deal_text) <= 300);
ALTER TABLE public.show_sponsors ADD COLUMN IF NOT EXISTS contact TEXT CHECK (contact IS NULL OR length(contact) <= 160);
ALTER TABLE public.live_classes ADD COLUMN IF NOT EXISTS sponsor_price_cents INT CHECK (sponsor_price_cents IS NULL OR sponsor_price_cents BETWEEN 0 AND 10000000);

CREATE TABLE IF NOT EXISTS public.sponsor_enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  live_class_id UUID REFERENCES public.live_classes(id) ON DELETE SET NULL,
  class_name TEXT, -- kept for the record if the class is deleted
  business TEXT NOT NULL CHECK (length(business) BETWEEN 1 AND 120),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  email TEXT NOT NULL CHECK (length(email) <= 200),
  phone TEXT CHECK (phone IS NULL OR length(phone) <= 40),
  offer_cents INT CHECK (offer_cents IS NULL OR offer_cents BETWEEN 0 AND 10000000),
  message TEXT CHECK (message IS NULL OR length(message) <= 1000),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'agreed', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sponsor_enquiries_event ON public.sponsor_enquiries (event_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.volunteer_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  job_date DATE,
  starts_at TIME,
  ends_at TIME,
  people_needed INT NOT NULL DEFAULT 1 CHECK (people_needed BETWEEN 1 AND 200),
  reward TEXT CHECK (reward IS NULL OR length(reward) <= 160),
  note TEXT CHECK (note IS NULL OR length(note) <= 300),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS volunteer_jobs_event ON public.volunteer_jobs (event_id) WHERE active;

CREATE TABLE IF NOT EXISTS public.volunteer_signups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES public.volunteer_jobs(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  email TEXT NOT NULL CHECK (length(email) <= 200),
  phone TEXT CHECK (phone IS NULL OR length(phone) <= 40),
  note TEXT CHECK (note IS NULL OR length(note) <= 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS volunteer_signups_once ON public.volunteer_signups (job_id, lower(email));
CREATE INDEX IF NOT EXISTS volunteer_signups_event ON public.volunteer_signups (event_id, created_at);

ALTER TABLE public.sponsor_enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.volunteer_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.volunteer_signups ENABLE ROW LEVEL SECURITY;
