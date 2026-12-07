ALTER TABLE public.live_classes DROP CONSTRAINT IF EXISTS live_classes_series_key_check;
ALTER TABLE public.live_classes DROP COLUMN IF EXISTS series_key;
