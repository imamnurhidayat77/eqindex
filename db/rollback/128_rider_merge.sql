-- Undo migration 128 (rider merge). Merges already done stay merged:
-- undo them in Admin first if needed, the history is dropped here.
DROP FUNCTION IF EXISTS unmerge_rider(UUID, UUID);
DROP FUNCTION IF EXISTS merge_rider(UUID, UUID, UUID);
DROP TABLE IF EXISTS rider_not_duplicates;
DROP TABLE IF EXISTS rider_merges;
