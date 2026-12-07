-- Rider accounts: saved riders and horses per login, and entries that belong
-- to an account. A cart of several rider/horse entries is paid once: its
-- orders share group_ref (the lead order's ref); payment lives on the lead.
CREATE TABLE IF NOT EXISTS saved_entrants (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('rider', 'horse')),
  name       TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS saved_entrants_unique ON saved_entrants (user_id, kind, lower(name));

ALTER TABLE entry_orders ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE entry_orders ADD COLUMN IF NOT EXISTS group_ref TEXT;
CREATE INDEX IF NOT EXISTS entry_orders_user_idx ON entry_orders (user_id, created_at DESC) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entry_orders_group_idx ON entry_orders (group_ref) WHERE group_ref IS NOT NULL;
