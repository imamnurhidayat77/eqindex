-- ESNZ talent squads (Charles 2026-12-03). One row per line of the ESNZ squad
-- list for a season: the athlete, plus the horse for the High Performance
-- squads. Rows hold names, not ids: the public read matches them to riders
-- and horses by name or alias, so a squad member who has no results yet gets
-- the fern as soon as an import brings them in, and a merge never orphans a
-- row. Admin edits these in Admin > Talent squads.
-- Safe to re-run. Rollback: db/rollback/136_talent_squads.sql

CREATE TABLE IF NOT EXISTS talent_squad_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  season TEXT NOT NULL REFERENCES seasons(key) ON UPDATE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('squad', 'futures', 'potential', 'development', 'identification')),
  rider_name TEXT NOT NULL CHECK (length(btrim(rider_name)) BETWEEN 1 AND 120),
  horse_name TEXT CHECK (horse_name IS NULL OR length(btrim(horse_name)) BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE talent_squad_members ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX IF NOT EXISTS talent_squad_members_uniq
  ON talent_squad_members (season, level, lower(btrim(rider_name)), lower(btrim(COALESCE(horse_name, ''))));

-- Name lookups for the public read.
CREATE INDEX IF NOT EXISTS riders_lower_name_idx ON riders (lower(btrim(name)));
CREATE INDEX IF NOT EXISTS horses_lower_name_idx ON horses (lower(btrim(name)));
CREATE INDEX IF NOT EXISTS rider_aliases_lower_idx ON rider_aliases (lower(btrim(alias)));
CREATE INDEX IF NOT EXISTS horse_aliases_lower_idx ON horse_aliases (lower(btrim(alias)));

-- Seed: ESNZ squads 2026-27 as Charles sent them. "Liv Teixeria" on the ESNZ
-- list is spelled Liv Teixeira, as on her results.
INSERT INTO talent_squad_members (season, level, rider_name, horse_name)
SELECT '2026-2027', level, rider_name, horse_name FROM (VALUES
  ('squad', 'Katie Laurie', 'Django II'),
  ('squad', 'Luke Dee', 'Gangster WW'),
  ('futures', 'Josh Collins', 'Cornel'),
  ('futures', 'Katie Laurie', 'ZF Chacco Rio'),
  ('futures', 'Sharn Wordley', 'Brin D''Or De Haute'),
  ('futures', 'Sharn Wordley', 'Melen Z'),
  ('futures', 'Sophie Scott', 'Benrose Stellar'),
  ('futures', 'Sophie Scott', 'Normandy GHP'),
  ('futures', 'Uma O''Neill', 'Luigi D''Eclipse'),
  ('potential', 'Daniel Meech', NULL),
  ('potential', 'Emma Gillies', NULL),
  ('potential', 'Francesca Corich', NULL),
  ('potential', 'Hayley Morris', NULL),
  ('potential', 'Isabelle Jameson', NULL),
  ('potential', 'Jake Lambert', NULL),
  ('potential', 'Julie Davey', NULL),
  ('potential', 'Katie Meredith', NULL),
  ('potential', 'Kimberly Carrington', NULL),
  ('potential', 'Liam Rutland', NULL),
  ('potential', 'Logan Massie', NULL),
  ('potential', 'Makenzie Causer', NULL),
  ('potential', 'Molly Moffat', NULL),
  ('potential', 'Samantha Carrington', NULL),
  ('potential', 'Sofia Williams', NULL),
  ('potential', 'Tara Gower', NULL),
  ('potential', 'Tristan Thomas', NULL),
  ('development', 'Ben Weir', NULL),
  ('development', 'Chloe Armstrong', NULL),
  ('development', 'Georgia Bouzaid', NULL),
  ('development', 'Jakob Pascoe', NULL),
  ('development', 'Johanna Wylaars', NULL),
  ('development', 'Liv Teixeira', NULL),
  ('development', 'Oliver Croucher', NULL),
  ('development', 'Sophia Blackbourn', NULL),
  ('development', 'Tyla Hackett', NULL),
  ('identification', 'Adison Hall', NULL),
  ('identification', 'Cara Quinn', NULL),
  ('identification', 'Charlotte Conder', NULL),
  ('identification', 'Chloe Roylance', NULL),
  ('identification', 'Cole Sherborne', NULL),
  ('identification', 'Mitchell Cowan', NULL),
  ('identification', 'Molly Smith', NULL),
  ('identification', 'Samantha Gillies', NULL),
  ('identification', 'Samantha Wakeling', NULL)
) AS s(level, rider_name, horse_name)
WHERE EXISTS (SELECT 1 FROM seasons WHERE key = '2026-2027')
ON CONFLICT DO NOTHING;
