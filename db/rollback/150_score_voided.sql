-- Rollback for 150. Fails while any voided row exists (rows are immutable), which is the safe outcome.
ALTER TABLE public.live_scores DROP CONSTRAINT IF EXISTS live_scores_status_check;
ALTER TABLE public.live_scores ADD CONSTRAINT live_scores_status_check
  CHECK (status IN ('finished', 'eliminated', 'retired', 'withdrawn'));
