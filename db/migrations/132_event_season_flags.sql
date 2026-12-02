-- 132: Season page "Fix…" choices per event (Imam, 2026-12-03).
--   calendar_ok:         an admin checked the ESNZ calendar differences and
--                        keeps the event as it is, so the Season page stops
--                        flagging it.
--   no_results_expected: a show whose results are never published (small
--                        No Series shows), so it does not count as Awaiting results.
-- Additive, defaults keep every existing row as before. Safe to re-run.
-- Rollback: db/rollback/132_event_season_flags.sql
ALTER TABLE events ADD COLUMN IF NOT EXISTS calendar_ok BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE events ADD COLUMN IF NOT EXISTS no_results_expected BOOLEAN NOT NULL DEFAULT FALSE;
