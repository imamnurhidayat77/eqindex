-- Undo migration 132 (Season page flags). The choices made with Fix… are lost.
ALTER TABLE events DROP COLUMN IF EXISTS calendar_ok;
ALTER TABLE events DROP COLUMN IF EXISTS no_results_expected;
