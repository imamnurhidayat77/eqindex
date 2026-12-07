-- 148: the show schedule like Equipe's (Imam 2026-12-07): each class can carry
-- its rules article ("238 2.1") and a short note ("Non ESNZ Series · plus
-- Style Prize"). Blank article = the schedule reads it from the class name.
-- Additive and safe to re-run. Rollback: db/rollback/148_class_article_note.sql
ALTER TABLE public.live_classes ADD COLUMN IF NOT EXISTS article TEXT CHECK (article IS NULL OR length(article) <= 40);
ALTER TABLE public.live_classes ADD COLUMN IF NOT EXISTS note TEXT CHECK (note IS NULL OR length(note) <= 200);
