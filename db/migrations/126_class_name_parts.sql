-- Class names are cleaned at import (sponsor, class number and rules
-- article split off, see api/src/lib/className.js). raw_name keeps the
-- title exactly as the organiser printed it, rules the article text
-- ("Art 238.2.2 IJO"). sponsor and class_number already exist (012).
-- Safe to re-run. Apply BEFORE deploying the API that writes them.
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS raw_name TEXT;
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS rules TEXT;
-- Import looks classes up by their original title.
CREATE INDEX IF NOT EXISTS classes_event_raw_name_idx ON public.classes (event_id, raw_name);
