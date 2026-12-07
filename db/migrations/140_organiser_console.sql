-- 140: organiser console per Charles' ESNZ spec (6.1 event builder, 6.2 run
-- event, 10.1 scorer vs verifier). Show lifecycle (draft -> published ->
-- closed), the show team, public notices, office entries.
-- Additive and safe to re-run. Rollback: db/rollback/140_organiser_console.sql

-- One row per show run from the console. No row = a show from before this
-- migration: treated as published, combined roles.
CREATE TABLE IF NOT EXISTS public.show_state (
  event_id UUID PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
  cloned_from UUID REFERENCES public.events(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  published_by TEXT,
  closed_at TIMESTAMPTZ,
  closed_by TEXT,
  close_note TEXT CHECK (close_note IS NULL OR length(close_note) <= 1000),
  -- Small shows: the organiser may also score and sign off (ESNZ policy).
  combined_roles BOOLEAN NOT NULL DEFAULT TRUE,
  contact_name TEXT CHECK (contact_name IS NULL OR length(contact_name) <= 120),
  contact_phone TEXT CHECK (contact_phone IS NULL OR length(contact_phone) <= 40),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- People with a job on one show. Individual accounts, no shared logins.
CREATE TABLE IF NOT EXISTS public.show_team (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('scorer', 'verifier', 'entries')),
  added_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, user_id, role)
);
CREATE INDEX IF NOT EXISTS show_team_user_idx ON public.show_team (user_id);

-- Notices riders see on the entry page and the live page.
CREATE TABLE IF NOT EXISTS public.show_notices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 500),
  urgent BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS show_notices_event_idx ON public.show_notices (event_id, created_at DESC);

-- Entries taken by the show office (late, on the day) and how they were paid.
ALTER TABLE public.entry_orders ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'online';
ALTER TABLE public.entry_orders ADD COLUMN IF NOT EXISTS payment_method TEXT;
ALTER TABLE public.entry_orders ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE public.entry_orders DROP CONSTRAINT IF EXISTS entry_orders_source_check;
ALTER TABLE public.entry_orders ADD CONSTRAINT entry_orders_source_check CHECK (source IN ('online', 'office'));
ALTER TABLE public.entry_orders DROP CONSTRAINT IF EXISTS entry_orders_payment_method_check;
ALTER TABLE public.entry_orders ADD CONSTRAINT entry_orders_payment_method_check CHECK (payment_method IS NULL OR payment_method IN ('stripe', 'cash', 'bank', 'free'));
ALTER TABLE public.entry_orders DROP CONSTRAINT IF EXISTS entry_orders_note_check;
ALTER TABLE public.entry_orders ADD CONSTRAINT entry_orders_note_check CHECK (note IS NULL OR length(note) <= 300);
UPDATE public.entry_orders SET payment_method = 'stripe' WHERE status = 'paid' AND payment_method IS NULL AND stripe_session_id IS NOT NULL;

ALTER TABLE public.show_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.show_team ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.show_notices ENABLE ROW LEVEL SECURITY;
