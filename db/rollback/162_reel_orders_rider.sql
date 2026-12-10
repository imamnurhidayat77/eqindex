-- Rollback 162: drops the rider name of pre-book orders.
ALTER TABLE reel_orders DROP COLUMN IF EXISTS rider_name;
