-- Undo migration 130 (breeders master list). horses.breeder keeps its
-- current text (spellings aligned by 130 stay aligned); only the master list, its trigger and helpers go.
DROP TRIGGER IF EXISTS horses_breeder_master ON horses;
DROP FUNCTION IF EXISTS horses_breeder_master();
DROP INDEX IF EXISTS horses_breeder_norm_idx;
DROP TABLE IF EXISTS breeders;
DROP FUNCTION IF EXISTS breeder_norm(TEXT);
