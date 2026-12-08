-- 153: show-day check-in from the entry ticket (QR = order ref).
-- One row per thing handed over on the day: 'arrival' (the rider checked in
-- at the office) or one paid extra (stabling, truck site, BBQ ticket...).
-- The primary key makes every item usable once. Undo deletes the row.
-- Safe to re-run. Rollback: db/rollback/153_entry_checkins.sql
CREATE TABLE IF NOT EXISTS public.entry_checkins (
  order_id UUID NOT NULL REFERENCES public.entry_orders(id) ON DELETE CASCADE,
  item TEXT NOT NULL CHECK (item = 'arrival' OR item ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checked_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  PRIMARY KEY (order_id, item)
);
ALTER TABLE public.entry_checkins ENABLE ROW LEVEL SECURITY;
