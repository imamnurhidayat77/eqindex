-- 160: Pick Six (Charles 2026-12-10), a free game on EQEvents. The organiser
-- features six live classes per show day. Per class a player picks five
-- horses and one White Knight; at lock the system fills scratched picks and
-- draws a Dark Horse per player, saved once in `final`. Points are never
-- stored: they are worked out from `final` and the official placings, so a
-- corrected result scores again without counting twice. Rerun-safe.
-- Rollback: db/rollback/160_pick_six.sql

-- A featured class. The day = the class date; at most six per show and day (API).
CREATE TABLE IF NOT EXISTS pick_six_classes (
  live_class_id UUID PRIMARY KEY REFERENCES live_classes(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  game_date DATE NOT NULL,
  -- Lock: 'start' = the class started in EQEvents, 'manual' = the organiser.
  locked_at TIMESTAMPTZ,
  lock_source TEXT CHECK (lock_source IS NULL OR lock_source IN ('start', 'manual')),
  locked_by TEXT CHECK (locked_by IS NULL OR length(locked_by) <= 200),
  -- Active start list at lock: [{id, horse_name, rider_name}].
  snapshot JSONB,
  cancelled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS pick_six_classes_day_idx ON pick_six_classes (event_id, game_date);

-- One player's entry in one featured class. submitted_at NULL = draft (never drawn).
CREATE TABLE IF NOT EXISTS pick_six_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  live_class_id UUID NOT NULL REFERENCES pick_six_classes(live_class_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- live_entries ids (the horse's class entry), at most five.
  picks UUID[] NOT NULL DEFAULT '{}' CHECK (cardinality(picks) <= 5),
  white_knight UUID,
  submitted_at TIMESTAMPTZ,
  -- Final lineup at lock: {picks: [...], dark_horse: {...} | null}. Written once.
  final JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (live_class_id, user_id)
);
CREATE INDEX IF NOT EXISTS pick_six_entries_user_idx ON pick_six_entries (user_id);

ALTER TABLE pick_six_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE pick_six_entries ENABLE ROW LEVEL SECURITY;
