-- 172: Web Push for PIX6 (Imam 2026-12-16). A logged-in player's browser
-- subscription (from PushManager.subscribe) so the API can send "class locks
-- soon" and "results are in". Two once-only marks on pick_six_classes make
-- each push go out a single time, whichever API instance gets there first.
-- Rerun-safe. Rollback: db/rollback/172_push_subscriptions.sql

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  -- The push service URL is the browser's address: one row per browser.
  endpoint TEXT NOT NULL UNIQUE CHECK (length(endpoint) <= 1000),
  p256dh TEXT NOT NULL CHECK (length(p256dh) <= 200),
  auth TEXT NOT NULL CHECK (length(auth) <= 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_sent_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions (user_id);
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;

ALTER TABLE pick_six_classes ADD COLUMN IF NOT EXISTS soon_pushed_at TIMESTAMPTZ;
ALTER TABLE pick_six_classes ADD COLUMN IF NOT EXISTS results_pushed_at TIMESTAMPTZ;
