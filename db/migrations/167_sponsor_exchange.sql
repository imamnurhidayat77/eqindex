-- 167: Sponsor Exchange on EQMarket (plan 2026-12-09, P0). Riders who own a
-- claimed EQIndex profile put up a sponsor profile, brands post ambassador
-- briefs, riders apply. EQ only introduces and relays the first message:
-- no money, contracts or goods pass through EQ. Rules: api/src/lib/sponsorExchange.js.
-- Additive and safe to re-run. Rollback: db/rollback/167_sponsor_exchange.sql

-- One sponsor profile per rider, owned by the user with an approved claim.
-- status: pending (waiting for the first admin check), live, paused (rider
-- switched "Open to sponsors" off), rejected. reviewed_at is set once by the
-- first approval: later edits stay live without a new review.
CREATE TABLE IF NOT EXISTS public.rider_sponsor_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id UUID NOT NULL UNIQUE REFERENCES public.riders(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'live', 'paused', 'rejected')),
  pitch TEXT NOT NULL CHECK (length(pitch) BETWEEN 1 AND 600),
  region TEXT CHECK (region IS NULL OR length(region) <= 60),
  target_level TEXT CHECK (target_level IS NULL OR target_level IN ('pony', 'junior', 'young_rider', 'amateur', 'open')),
  -- What the rider offers a sponsor (checklist keys, lib/sponsorExchange.js OFFERS).
  offers TEXT[] NOT NULL DEFAULT '{}' CHECK (offers <@ ARRAY['logo_gear', 'social_posts', 'clinic', 'product_photos', 'stand_appearance']::TEXT[]),
  seeking TEXT NOT NULL DEFAULT 'mix' CHECK (seeking IN ('product', 'cash', 'discount', 'mix')),
  -- [{network: instagram|facebook|tiktok, url, followers}], followers self-reported.
  socials JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(socials) = 'array'),
  -- Under 18: brand messages go to the guardian, the rider is copied.
  is_junior BOOLEAN NOT NULL DEFAULT FALSE,
  guardian_email TEXT CHECK (guardian_email IS NULL OR length(guardian_email) <= 200),
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  reject_reason TEXT CHECK (reject_reason IS NULL OR length(reject_reason) <= 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (NOT is_junior OR guardian_email IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS rider_sponsor_profiles_user ON public.rider_sponsor_profiles (user_id);
CREATE INDEX IF NOT EXISTS rider_sponsor_profiles_status ON public.rider_sponsor_profiles (status, created_at);

-- A brand's "looking for ambassadors" brief. user_id is the member who posted
-- it and may change it; show_sponsor_id optionally ties it to the brand's
-- EQMarket sponsor (logo). Every new brief waits for an admin (pending).
-- A live brief closes on its own after apply_by (lib/sponsorExchange.js).
CREATE TABLE IF NOT EXISTS public.ambassador_briefs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  show_sponsor_id UUID REFERENCES public.show_sponsors(id) ON DELETE SET NULL,
  brand_name TEXT NOT NULL CHECK (length(brand_name) BETWEEN 1 AND 120),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  levels TEXT[] NOT NULL DEFAULT '{}' CHECK (levels <@ ARRAY['pony', 'junior', 'young_rider', 'amateur', 'open']::TEXT[]),
  region TEXT CHECK (region IS NULL OR length(region) <= 60),
  discipline TEXT NOT NULL DEFAULT 'show_jumping' CHECK (length(discipline) BETWEEN 1 AND 60),
  riders_wanted INT NOT NULL DEFAULT 1 CHECK (riders_wanted BETWEEN 1 AND 50),
  gives TEXT NOT NULL CHECK (gives IN ('product', 'cash', 'discount', 'mix')),
  gives_amount TEXT CHECK (gives_amount IS NULL OR length(gives_amount) <= 120),
  asks TEXT NOT NULL CHECK (length(asks) BETWEEN 1 AND 1000),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  apply_by DATE NOT NULL,
  requirements TEXT CHECK (requirements IS NULL OR length(requirements) <= 600),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'live', 'closed', 'rejected')),
  reject_reason TEXT CHECK (reject_reason IS NULL OR length(reject_reason) <= 300),
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (period_end >= period_start)
);
CREATE INDEX IF NOT EXISTS ambassador_briefs_user ON public.ambassador_briefs (user_id);
CREATE INDEX IF NOT EXISTS ambassador_briefs_status ON public.ambassador_briefs (status, apply_by);

-- A rider applying to a brief, once per brief. The brand moves it along.
CREATE TABLE IF NOT EXISTS public.ambassador_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brief_id UUID NOT NULL REFERENCES public.ambassador_briefs(id) ON DELETE CASCADE,
  rider_sponsor_profile_id UUID NOT NULL REFERENCES public.rider_sponsor_profiles(id) ON DELETE CASCADE,
  message TEXT CHECK (message IS NULL OR length(message) <= 1000),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'shortlisted', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brief_id, rider_sponsor_profile_id)
);
CREATE INDEX IF NOT EXISTS ambassador_applications_profile ON public.ambassador_applications (rider_sponsor_profile_id);

-- Same lockdown as every other public table (migration 034): the API
-- connects as the owner, PostgREST roles get nothing.
ALTER TABLE public.rider_sponsor_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ambassador_briefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ambassador_applications ENABLE ROW LEVEL SECURITY;
