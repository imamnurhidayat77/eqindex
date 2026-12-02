-- 133: archive of results deleted in bulk, so an admin can put a class back
-- from Admin > Events > Edit results without a script (Imam, 2026-12-03).
-- First use: the pony clean-up of 2026-12-03 (314 pony-only horses, their
-- 1,226 results and 194 riders), loaded with api/scripts/archive-deleted-backup.mjs.
--   archived_results: one deleted round_results row each, by class.
--   archived_people:  a deleted horse or rider row, with the rows that went
--                     with it (aliases, not-duplicate marks, media tags).
-- Restoring re-inserts the rows with their original ids and stamps restored_at.
-- Additive, safe to re-run. Rollback: db/rollback/133_archived_results.sql
CREATE TABLE IF NOT EXISTS archived_results (
  id UUID PRIMARY KEY,                 -- the round_results id
  batch TEXT NOT NULL,                 -- which clean-up deleted it
  event_id UUID,
  class_id UUID NOT NULL,
  horse_id UUID,
  rider_id UUID,
  row JSONB NOT NULL,                  -- full round_results row
  archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  restored_at TIMESTAMPTZ,
  restored_by UUID
);
CREATE INDEX IF NOT EXISTS archived_results_class_idx ON archived_results (class_id) WHERE restored_at IS NULL;
CREATE INDEX IF NOT EXISTS archived_results_event_idx ON archived_results (event_id) WHERE restored_at IS NULL;
ALTER TABLE archived_results ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS archived_people (
  kind TEXT NOT NULL CHECK (kind IN ('horse', 'rider')),
  id UUID NOT NULL,                    -- the horses / riders id
  batch TEXT NOT NULL,
  row JSONB NOT NULL,                  -- full horses / riders row
  aliases JSONB NOT NULL DEFAULT '[]', -- horse_aliases / rider_aliases rows
  not_duplicates JSONB NOT NULL DEFAULT '[]', -- *_not_duplicates rows
  media JSONB NOT NULL DEFAULT '[]',   -- media ids whose horse tag was cleared
  archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  restored_at TIMESTAMPTZ,
  PRIMARY KEY (kind, id)
);
ALTER TABLE archived_people ENABLE ROW LEVEL SECURITY;
