-- 139: online entries like a show office runs them (Equipe Entry comparison,
-- Imam 2026-12-07): class numbers, a place cap per class, one entry window
-- per show, show info, and extras (stabling, casual start, ...) on an entry.
-- Additive and safe to re-run. Rollback: db/rollback/139_entry_setup.sql
ALTER TABLE public.live_classes ADD COLUMN IF NOT EXISTS class_no INT;
ALTER TABLE public.live_classes ADD COLUMN IF NOT EXISTS max_entries INT;
ALTER TABLE public.live_classes DROP CONSTRAINT IF EXISTS live_classes_class_no_check;
ALTER TABLE public.live_classes ADD CONSTRAINT live_classes_class_no_check CHECK (class_no IS NULL OR class_no BETWEEN 1 AND 999);
ALTER TABLE public.live_classes DROP CONSTRAINT IF EXISTS live_classes_max_entries_check;
ALTER TABLE public.live_classes ADD CONSTRAINT live_classes_max_entries_check CHECK (max_entries IS NULL OR max_entries BETWEEN 1 AND 500);

-- One row per show. NULL opens_at = open now, NULL closes_at = open until each class starts.
CREATE TABLE IF NOT EXISTS public.entry_settings (
  event_id UUID PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
  opens_at TIMESTAMPTZ,
  closes_at TIMESTAMPTZ,
  info TEXT CHECK (info IS NULL OR length(info) <= 2000),
  contact_email TEXT CHECK (contact_email IS NULL OR length(contact_email) <= 200),
  change_fee_cents INT CHECK (change_fee_cents IS NULL OR change_fee_cents BETWEEN 0 AND 100000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (opens_at IS NULL OR closes_at IS NULL OR closes_at > opens_at)
);

-- Extras an entry can add. max_height_cm: picking it limits the entry to
-- classes up to that height (casual start for horses without an ESNZ start).
-- Removed extras stay (active FALSE) because paid orders point at them.
CREATE TABLE IF NOT EXISTS public.entry_extras (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  note TEXT CHECK (note IS NULL OR length(note) <= 200),
  price_cents INT NOT NULL CHECK (price_cents BETWEEN 0 AND 1000000),
  required BOOLEAN NOT NULL DEFAULT FALSE,
  max_height_cm INT CHECK (max_height_cm IS NULL OR max_height_cm BETWEEN 50 AND 200),
  sort INT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS entry_extras_event ON public.entry_extras (event_id) WHERE active;

-- What an order bought, with the price at the time.
CREATE TABLE IF NOT EXISTS public.entry_order_extras (
  order_id UUID NOT NULL REFERENCES public.entry_orders(id) ON DELETE CASCADE,
  extra_id UUID NOT NULL REFERENCES public.entry_extras(id),
  name TEXT NOT NULL,
  price_cents INT NOT NULL,
  PRIMARY KEY (order_id, extra_id)
);

ALTER TABLE public.entry_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entry_extras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entry_order_extras ENABLE ROW LEVEL SECURITY;
