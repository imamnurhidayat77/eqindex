-- Series choice per live class (organiser console, Imam 2026-12-07):
-- a series_info key, 'none' for "not a series class", NULL = not chosen yet
-- (the importer then guesses from the class name, as for any other file).
-- Sign-off passes the key on with the results, so no series check stops it.
ALTER TABLE public.live_classes ADD COLUMN IF NOT EXISTS series_key TEXT;
ALTER TABLE public.live_classes DROP CONSTRAINT IF EXISTS live_classes_series_key_check;
ALTER TABLE public.live_classes ADD CONSTRAINT live_classes_series_key_check CHECK (series_key IS NULL OR length(series_key) BETWEEN 1 AND 80);
