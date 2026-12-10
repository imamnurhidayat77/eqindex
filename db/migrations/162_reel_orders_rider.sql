-- 162: pre-book (reel) orders keep the rider (Imam 2026-12-10: the rider is
-- the one filmed). The EQMedia form already sent the rider but the API
-- dropped it. EQEvents entries pass rider + horse. Nullable: older orders have none.
ALTER TABLE reel_orders ADD COLUMN IF NOT EXISTS rider_name TEXT NULL;
