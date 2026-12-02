-- Undo migration 136 (ESNZ talent squads).
DROP TABLE IF EXISTS talent_squad_members;
DROP INDEX IF EXISTS riders_lower_name_idx;
DROP INDEX IF EXISTS horses_lower_name_idx;
DROP INDEX IF EXISTS rider_aliases_lower_idx;
DROP INDEX IF EXISTS horse_aliases_lower_idx;
