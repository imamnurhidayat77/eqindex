-- Live scoring pilot (Charles 2026-12-07, ESNZ spec 6.2 / 10.1).
-- Ring-side officials score a show-jumping class as it runs. The public live
-- page shows provisional placings; sign-off locks the class and its results
-- are published into the normal results tables through POST /admin/import.
--
-- live_classes   one class being run live (start time, interval, delay, state)
-- live_entries   its start list, in start order
-- live_scores    append-only scoring events: an amendment is a new row with a
--                reason, the latest row per entry + round is the current score
-- entry_orders   a rider's online entry for one horse into one or more live
--                classes of a show, paid by Stripe Checkout. Once paid, the
--                rider joins the start list of each class (live_entries).
--
-- Safe to re-run (IF NOT EXISTS / OR REPLACE). Rollback: db/rollback/138_live_scoring.sql

CREATE TABLE IF NOT EXISTS live_classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  class_date DATE NOT NULL,
  ring TEXT CHECK (ring IS NULL OR length(ring) <= 60),
  height_cm INT CHECK (height_cm IS NULL OR height_cm BETWEEN 50 AND 200),
  -- none = one round, jump_off = clears jump off, two_phase = clears go on to Phase II
  format TEXT NOT NULL DEFAULT 'none' CHECK (format IN ('none', 'jump_off', 'two_phase')),
  -- Local (NZ) time the first rider starts. Estimated times count from here.
  starts_at TIME,
  interval_seconds INT NOT NULL DEFAULT 120 CHECK (interval_seconds BETWEEN 15 AND 1800),
  delay_minutes INT NOT NULL DEFAULT 0 CHECK (delay_minutes BETWEEN -600 AND 600),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'official')),
  current_entry_id UUID,
  signed_off_by TEXT,
  signed_off_at TIMESTAMPTZ,
  -- Set once the official results are saved into round_results.
  published_at TIMESTAMPTZ,
  published_batch_id UUID,
  -- Equipe class section the start list came from, if any.
  external_section_id TEXT,
  -- Online entries: fee per horse (NULL = no online entry) and the switch.
  entry_fee_cents INT CHECK (entry_fee_cents IS NULL OR entry_fee_cents BETWEEN 0 AND 100000),
  entries_open BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS live_classes_event_idx ON live_classes (event_id);
CREATE INDEX IF NOT EXISTS live_classes_date_idx ON live_classes (class_date);
DROP TRIGGER IF EXISTS live_classes_updated_at ON live_classes;
CREATE TRIGGER live_classes_updated_at BEFORE UPDATE ON live_classes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS live_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  live_class_id UUID NOT NULL REFERENCES live_classes(id) ON DELETE CASCADE,
  start_order INT NOT NULL CHECK (start_order >= 1),
  rider_name TEXT NOT NULL CHECK (length(rider_name) BETWEEN 1 AND 120),
  horse_name TEXT NOT NULL CHECK (length(horse_name) BETWEEN 1 AND 120),
  scratched BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (live_class_id, start_order) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS live_entries_class_idx ON live_entries (live_class_id);

CREATE TABLE IF NOT EXISTS live_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- RESTRICT: a scored entry can be scratched, never deleted.
  entry_id UUID NOT NULL REFERENCES live_entries(id) ON DELETE RESTRICT,
  -- r1 = first round / Phase I, r2 = jump-off or Phase II (per class format)
  round TEXT NOT NULL CHECK (round IN ('r1', 'r2')),
  faults NUMERIC(6,2) CHECK (faults IS NULL OR faults BETWEEN 0 AND 999),
  time_faults NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (time_faults BETWEEN 0 AND 999),
  time_seconds NUMERIC(7,2) CHECK (time_seconds IS NULL OR time_seconds BETWEEN 0 AND 9999),
  status TEXT NOT NULL DEFAULT 'finished'
    CHECK (status IN ('finished', 'eliminated', 'retired', 'withdrawn')),
  reason TEXT CHECK (reason IS NULL OR length(reason) <= 300),
  actor TEXT NOT NULL,
  -- Retry key from the scoring tablet: the same key twice saves once.
  client_key TEXT UNIQUE CHECK (client_key IS NULL OR length(client_key) <= 80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS live_scores_entry_idx ON live_scores (entry_id, round, created_at DESC);

-- Scoring events are immutable: corrections are new rows.
CREATE OR REPLACE FUNCTION live_scores_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'live_scores rows cannot be changed or deleted, add an amendment instead';
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS live_scores_immutable_trg ON live_scores;
CREATE TRIGGER live_scores_immutable_trg BEFORE UPDATE OR DELETE ON live_scores
  FOR EACH ROW EXECUTE FUNCTION live_scores_immutable();

-- Same lockdown as every other public table (migration 034): the API
-- connects as the owner, PostgREST roles get nothing.
CREATE TABLE IF NOT EXISTS entry_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ref TEXT NOT NULL UNIQUE CHECK (ref ~ '^EN-[A-Z0-9]{6}$'),
  -- Secret for the rider's order page link (no account needed).
  token TEXT NOT NULL CHECK (length(token) >= 32),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  rider_name TEXT NOT NULL CHECK (length(rider_name) BETWEEN 1 AND 120),
  horse_name TEXT NOT NULL CHECK (length(horse_name) BETWEEN 1 AND 120),
  email TEXT NOT NULL CHECK (length(email) <= 200),
  phone TEXT CHECK (phone IS NULL OR length(phone) <= 40),
  total_cents INT NOT NULL CHECK (total_cents >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'cancelled')),
  stripe_session_id TEXT,
  stripe_payment_intent TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS entry_orders_event_idx ON entry_orders (event_id, created_at DESC);

CREATE TABLE IF NOT EXISTS entry_order_classes (
  order_id UUID NOT NULL REFERENCES entry_orders(id) ON DELETE CASCADE,
  live_class_id UUID NOT NULL REFERENCES live_classes(id) ON DELETE RESTRICT,
  -- Fee at the time of entry: a later fee change never re-prices an order.
  fee_cents INT NOT NULL CHECK (fee_cents >= 0),
  PRIMARY KEY (order_id, live_class_id)
);

ALTER TABLE live_entries ADD COLUMN IF NOT EXISTS entry_order_id UUID REFERENCES entry_orders(id) ON DELETE SET NULL;

ALTER TABLE live_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE entry_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE entry_order_classes ENABLE ROW LEVEL SECURITY;
