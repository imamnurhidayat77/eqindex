DROP INDEX IF EXISTS entry_orders_group_idx;
DROP INDEX IF EXISTS entry_orders_user_idx;
ALTER TABLE entry_orders DROP COLUMN IF EXISTS group_ref;
ALTER TABLE entry_orders DROP COLUMN IF EXISTS user_id;
DROP TABLE IF EXISTS saved_entrants;
