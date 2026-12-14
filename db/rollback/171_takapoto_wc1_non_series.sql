-- Undo migration 171: put the 10 series tags back as they were.
UPDATE classes c SET series_key = f.new_key
  FROM (VALUES
    ('35b5ea43-dae5-43fc-b3af-72aea07b4dc2'::uuid, NULL, 'five-yo-series'),
    ('2b75ddd2-739e-4e38-8938-d9837ff31737'::uuid, NULL, 'six-yo-series'),
    ('dc745a8d-47da-4b5f-a06f-e12eb080fbda'::uuid, NULL, 'seven-yo-series'),
    ('5bbadb8b-c750-4809-92af-fb5aab525723'::uuid, NULL, 'amateur-rider-series'),
    ('71e12778-bf87-4d46-9397-4c1c4b347797'::uuid, NULL, 'junior-rider-series'),
    ('a2f83345-7dd1-4ae2-be4f-fda33c3b2cd9'::uuid, NULL, 'pro-am-series'),
    ('cfef2593-083a-4962-b6ae-3ac4c84e1b3e'::uuid, NULL, 'young-rider-series'),
    ('cc11e8ea-0167-46a8-a6ee-6df0b8307c25'::uuid, NULL, 'grand-prix-series'),
    ('20087864-609c-4e73-ada2-1b15b1bfe7c3'::uuid, NULL, 'pony-grand-prix-series'),
    ('150d971f-a982-4f04-9cef-81d2c65ecdf6'::uuid, 'pro-am-series', 'amateur-rider-series')
  ) AS f(id, old_key, new_key)
 WHERE c.id = f.id AND c.series_key IS NOT DISTINCT FROM f.old_key;
