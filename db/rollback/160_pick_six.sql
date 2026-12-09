-- Rollback 160: drops the Pick Six game (every pick and drawn lineup is lost).
DROP TABLE IF EXISTS pick_six_entries;
DROP TABLE IF EXISTS pick_six_classes;
