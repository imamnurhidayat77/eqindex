-- Undo 138_live_scoring.sql. Drops the live scoring pilot tables, every
-- score and every online entry in them. Results already published to round_results stay.
DROP TABLE IF EXISTS entry_order_classes;
DROP TABLE IF EXISTS live_scores;
DROP TABLE IF EXISTS live_entries;
DROP TABLE IF EXISTS live_classes;
DROP TABLE IF EXISTS entry_orders;
DROP FUNCTION IF EXISTS live_scores_immutable();
