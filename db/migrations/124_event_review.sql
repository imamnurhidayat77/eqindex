-- 124: organizer events go through admin review (Imam, 2026-11-29).
-- An organizer either claims an event that already exists (event_claims) or
-- submits a new one, which waits as review_status 'pending' and stays hidden
-- (is_active FALSE) until an admin approves it. NULL review_status = a normal,
-- approved event, so every existing row is unaffected. Safe to re-run.
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS review_status TEXT;
ALTER TABLE public.events DROP CONSTRAINT IF EXISTS events_review_status_check;
ALTER TABLE public.events ADD CONSTRAINT events_review_status_check
  CHECK (review_status IS NULL OR review_status IN ('pending', 'rejected'));
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS review_note TEXT;
CREATE INDEX IF NOT EXISTS events_review_pending ON public.events (created_at) WHERE review_status = 'pending';

CREATE TABLE IF NOT EXISTS public.event_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  organizer_id UUID NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  requested_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  decided_note TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- One open claim per organizer per event.
CREATE UNIQUE INDEX IF NOT EXISTS event_claims_one_pending
  ON public.event_claims (event_id, organizer_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS event_claims_status ON public.event_claims (status, created_at);
ALTER TABLE public.event_claims ENABLE ROW LEVEL SECURITY;

-- Bell rows for organizers (event approved or rejected, claim decided).
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('package-topup', 'photos-live', 'order-update', 'volunteer', 'organizer'));
