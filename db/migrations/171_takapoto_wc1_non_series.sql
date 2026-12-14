-- Series tag fixes found by checking every 2026-27 tagged class against the
-- ESNZ show dates card flags (events.series_flags), 2026-12-15:
-- 1. Takapoto WC Round 1 (13-15 Nov 2026) is flagged WC only, and Equipe
--    titles its other classes "(Non ESNZ Series)". 9 of them were tagged to a
--    series from their names and scored series points. Untag them. The World
--    Cup Qualifier keeps world-cup-series.
-- 2. Wairarapa A & P Show 31 Oct 2026: "Pro-Amateur Rider Series" was tagged
--    Amateur Rider (two Amateur Rider classes at one show). It is Pro-Am.
-- Undo: db/rollback/171_takapoto_wc1_non_series.sql. Safe to re-run.
UPDATE classes c SET series_key = f.new_key
  FROM (VALUES
    ('35b5ea43-dae5-43fc-b3af-72aea07b4dc2'::uuid, 'five-yo-series', NULL::text),
    ('2b75ddd2-739e-4e38-8938-d9837ff31737'::uuid, 'six-yo-series', NULL::text),
    ('dc745a8d-47da-4b5f-a06f-e12eb080fbda'::uuid, 'seven-yo-series', NULL::text),
    ('5bbadb8b-c750-4809-92af-fb5aab525723'::uuid, 'amateur-rider-series', NULL::text),
    ('71e12778-bf87-4d46-9397-4c1c4b347797'::uuid, 'junior-rider-series', NULL::text),
    ('a2f83345-7dd1-4ae2-be4f-fda33c3b2cd9'::uuid, 'pro-am-series', NULL::text),
    ('cfef2593-083a-4962-b6ae-3ac4c84e1b3e'::uuid, 'young-rider-series', NULL::text),
    ('cc11e8ea-0167-46a8-a6ee-6df0b8307c25'::uuid, 'grand-prix-series', NULL::text),
    ('20087864-609c-4e73-ada2-1b15b1bfe7c3'::uuid, 'pony-grand-prix-series', NULL::text),
    ('150d971f-a982-4f04-9cef-81d2c65ecdf6'::uuid, 'amateur-rider-series', 'pro-am-series')
  ) AS f(id, old_key, new_key)
 WHERE c.id = f.id AND c.series_key IS NOT DISTINCT FROM f.old_key;
