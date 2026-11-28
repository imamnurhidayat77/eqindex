-- Rollback 123. Only safe before any order used balance: dropping the
-- column forgets what those orders took from wallets.
DROP INDEX IF EXISTS public.wallet_transactions_merch_order;
ALTER TABLE public.wallet_transactions DROP COLUMN IF EXISTS merch_order_id;
ALTER TABLE public.merch_orders DROP CONSTRAINT IF EXISTS merch_orders_balance_used_check;
ALTER TABLE public.merch_orders DROP COLUMN IF EXISTS balance_used_cents;
