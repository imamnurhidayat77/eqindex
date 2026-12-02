-- Profiles for ESNZ talent squad members with no results yet (Imam
-- 2026-12-03), so every squad rider and horse has a page with its fern.
-- Creates a rider or horse only when no record matches the squad name by
-- name, alias or the importer's normalized_name (upper case, letters, digits
-- and single spaces, same as normName in api/src/lib/assist.js). A later
-- import then lands on these same records instead of making duplicates.
-- Created ids are logged so the rollback removes only records that still
-- have no results. Safe to re-run.
-- Rollback: db/rollback/137_talent_squad_profiles.sql

CREATE OR REPLACE FUNCTION import_norm_name(p TEXT) RETURNS TEXT
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT btrim(regexp_replace(regexp_replace(upper(COALESCE(p, '')), '[^A-Z0-9 ]', '', 'g'), '\s+', ' ', 'g')) $$;

CREATE TABLE IF NOT EXISTS talent_profiles_137 (
  kind TEXT NOT NULL CHECK (kind IN ('rider', 'horse')),
  id UUID NOT NULL,
  PRIMARY KEY (kind, id)
);
ALTER TABLE talent_profiles_137 ENABLE ROW LEVEL SECURITY;

WITH wanted AS (
  SELECT DISTINCT ON (import_norm_name(rider_name)) btrim(regexp_replace(rider_name, '\s+', ' ', 'g')) AS name,
         import_norm_name(rider_name) AS norm
    FROM talent_squad_members ORDER BY import_norm_name(rider_name), rider_name
), missing AS (
  SELECT w.* FROM wanted w
   WHERE NOT EXISTS (SELECT 1 FROM riders r WHERE r.normalized_name = w.norm OR lower(btrim(r.name)) = lower(w.name))
     AND NOT EXISTS (SELECT 1 FROM rider_aliases a WHERE lower(btrim(a.alias)) = lower(w.name))
), ins AS (
  INSERT INTO riders (name, normalized_name) SELECT name, norm FROM missing RETURNING id
)
INSERT INTO talent_profiles_137 (kind, id) SELECT 'rider', id FROM ins;

WITH wanted AS (
  SELECT DISTINCT ON (import_norm_name(horse_name)) btrim(regexp_replace(horse_name, '\s+', ' ', 'g')) AS name,
         import_norm_name(horse_name) AS norm
    FROM talent_squad_members WHERE horse_name IS NOT NULL ORDER BY import_norm_name(horse_name), horse_name
), missing AS (
  SELECT w.* FROM wanted w
   WHERE NOT EXISTS (SELECT 1 FROM horses h WHERE h.normalized_name = w.norm OR lower(btrim(h.name)) = lower(w.name))
     AND NOT EXISTS (SELECT 1 FROM horse_aliases a WHERE lower(btrim(a.alias)) = lower(w.name))
), ins AS (
  INSERT INTO horses (name, normalized_name) SELECT name, norm FROM missing RETURNING id
)
INSERT INTO talent_profiles_137 (kind, id) SELECT 'horse', id FROM ins;
