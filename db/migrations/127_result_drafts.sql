-- 127: results review before publishing (Charles, 2026-11-30).
-- An import is saved as a draft first. Admins review it class by class,
-- edit rows, approve classes, and only then publish them through the normal
-- import (POST /admin/import), so nothing reaches public pages before that.
--   records:   the mapped rows, same shape the import accepts
--   approved:  class keys ("<original title>|<date>") approved for publishing
--   published: class keys already published (read-only from then on)
--   skipped:   class keys the reviewer chose not to publish
--   version:   optimistic lock, bumped on every save
-- Additive and safe to re-run. Rollback: db/rollback/127_result_drafts.sql
CREATE TABLE IF NOT EXISTS result_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID REFERENCES events(id) ON DELETE SET NULL,
  event JSONB,
  source TEXT NOT NULL DEFAULT 'OTHER'
    CHECK (source IN ('EQUIPE', 'EVOEVENTS', 'MAIN_EVENTS', 'ORGANISER', 'OTHER')),
  filename TEXT,
  records JSONB NOT NULL DEFAULT '[]'::JSONB,
  approved JSONB NOT NULL DEFAULT '[]'::JSONB,
  published JSONB NOT NULL DEFAULT '[]'::JSONB,
  skipped JSONB NOT NULL DEFAULT '[]'::JSONB,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'published', 'discarded')),
  batch_id UUID,
  version INT NOT NULL DEFAULT 1,
  created_by UUID,
  created_by_name TEXT,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS result_drafts_open_idx ON result_drafts (created_at DESC) WHERE status = 'open';
ALTER TABLE result_drafts ENABLE ROW LEVEL SECURITY;
