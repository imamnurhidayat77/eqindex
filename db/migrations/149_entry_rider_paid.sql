-- 149: "I've paid" on a bank transfer entry (Imam 2026-12-07). The rider says
-- they sent the money; the show office still checks its account and marks the
-- entry paid. Only a signal, never a payment. Additive and safe to re-run.
-- Rollback: db/rollback/149_entry_rider_paid.sql
ALTER TABLE public.entry_orders ADD COLUMN IF NOT EXISTS rider_paid_at TIMESTAMPTZ;
