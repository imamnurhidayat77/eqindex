-- Undo migration 137: remove the squad profiles it created that still have
-- no results. Profiles that have results since are kept.
DELETE FROM riders r USING talent_profiles_137 t
 WHERE t.kind = 'rider' AND t.id = r.id
   AND NOT EXISTS (SELECT 1 FROM round_results rr WHERE rr.rider_id = r.id);
DELETE FROM horses h USING talent_profiles_137 t
 WHERE t.kind = 'horse' AND t.id = h.id
   AND NOT EXISTS (SELECT 1 FROM round_results rr WHERE rr.horse_id = h.id);
DROP TABLE IF EXISTS talent_profiles_137;
DROP FUNCTION IF EXISTS import_norm_name(TEXT);
