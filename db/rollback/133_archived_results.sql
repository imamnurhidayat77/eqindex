-- Undo migration 133. The archive is lost: results not restored by then can
-- only come back from the JSON backup files.
DROP TABLE IF EXISTS archived_results;
DROP TABLE IF EXISTS archived_people;
