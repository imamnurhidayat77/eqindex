-- Rollback 172: drops PIX6 push subscriptions (players must turn alerts on again).
ALTER TABLE pick_six_classes DROP COLUMN IF EXISTS soon_pushed_at;
ALTER TABLE pick_six_classes DROP COLUMN IF EXISTS results_pushed_at;
DROP TABLE IF EXISTS push_subscriptions;
