-- 150: a scorer can remove a score (Imam 2026-12-07). Scores stay append-only:
-- removing adds a 'voided' row and the older rows stay in the history. Safe to re-run.
-- Rollback: db/rollback/150_score_voided.sql
ALTER TABLE public.live_scores DROP CONSTRAINT IF EXISTS live_scores_status_check;
ALTER TABLE public.live_scores ADD CONSTRAINT live_scores_status_check
  CHECK (status IN ('finished', 'eliminated', 'retired', 'withdrawn', 'voided'));
