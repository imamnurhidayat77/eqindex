-- Rollback 124. Pending events stay hidden (is_active FALSE): approve or
-- delete them by hand first, or they lose their review state.
DELETE FROM public.notifications WHERE kind = 'organizer';
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('package-topup', 'photos-live', 'order-update', 'volunteer'));
DROP TABLE IF EXISTS public.event_claims;
DROP INDEX IF EXISTS public.events_review_pending;
ALTER TABLE public.events DROP CONSTRAINT IF EXISTS events_review_status_check;
ALTER TABLE public.events DROP COLUMN IF EXISTS review_note;
ALTER TABLE public.events DROP COLUMN IF EXISTS review_status;
