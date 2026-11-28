-- 123: account balance (volunteer grants, organizer share) can pay for a
-- merch order, fully or partly. balance_used_cents is what the order took
-- from the buyer's wallet. Stripe is charged total_cents minus that. The
-- wallet row carries merch_order_id so the ledger can name the order.
-- Re-runnable.

ALTER TABLE public.merch_orders ADD COLUMN IF NOT EXISTS balance_used_cents INT NOT NULL DEFAULT 0;
ALTER TABLE public.merch_orders DROP CONSTRAINT IF EXISTS merch_orders_balance_used_check;
ALTER TABLE public.merch_orders ADD CONSTRAINT merch_orders_balance_used_check
  CHECK (balance_used_cents >= 0 AND balance_used_cents <= total_cents);

ALTER TABLE public.wallet_transactions ADD COLUMN IF NOT EXISTS merch_order_id UUID
  REFERENCES public.merch_orders(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS wallet_transactions_merch_order
  ON public.wallet_transactions (merch_order_id) WHERE merch_order_id IS NOT NULL;
