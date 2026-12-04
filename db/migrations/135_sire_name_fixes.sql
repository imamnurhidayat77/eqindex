-- Sire name fixes from Charles' review of the stallion list (2026-12-03).
-- Each wrong spelling becomes an alias of the right name, so future imports
-- land on the right name too (canonical_sire trigger, migration 114).
-- Every changed horse is logged in sire_fix_log_135 for undo
-- (db/rollback/135_sire_name_fixes.sql). Safe to re-run.

CREATE TEMP TABLE _fix (alias TEXT, canonical TEXT) ON COMMIT DROP;
INSERT INTO _fix (alias, canonical) VALUES
  -- Euro Sport stud prefix (Charles)
  ('Diamant B',                  'Euro Sport Diamant B'),
  ('ES Diamant B',               'Euro Sport Diamant B'),
  ('Eurosport Diament B',        'Euro Sport Diamant B'),
  ('ES Heartbreaker',            'Euro Sport Heartbreaker'),
  ('Eurosport Heartbreaker',     'Euro Sport Heartbreaker'),
  ('Darco Oblensky',             'Euro Sport Darco Obolensky'),
  ('Euro Sport Darco Oblensky',  'Euro Sport Darco Obolensky'),
  ('Euro Sport Darcy Obolensky', 'Euro Sport Darco Obolensky'),
  ('Euro Sport Centarvos',       'Euro Sport Centavos'),
  -- Eurocommerce Pennsylvania (Charles). Grant Pilot 1 held until Charles confirms.
  ('Pennsylvania',               'Eurocommerce Pennsylvania'),
  -- Typos highlighted by Charles
  ('Anamore',                    'Anamour'),
  ('Cabdulla du Tillard',        'Cabdula du Tillard'),
  ('Candyman',                   'Candyman GNZ'),
  ('Cartell GNZ',                'Cartel GNZ'),
  ('Centarian',                  'Centarion'),
  ('Contendro 1',                'Contendro I'),
  ('Corofino 2',                 'Corofino II'),
  ('Corofino OO',                'Corofino II'),
  ('Quool du Boig Margot',       'Quool du Bois Margot'),
  ('Quool du bois margot',       'Quool du Bois Margot'),
  ('Roc de Cames',               'Roc de Cambes');

-- Point any older alias rows of these spellings at the new canonical name,
-- then add the new aliases.
UPDATE sire_aliases a SET canonical_name = f.canonical
  FROM _fix f WHERE sire_key(a.canonical_name) = sire_key(f.alias)
    AND sire_key(f.alias) <> sire_key(f.canonical);
INSERT INTO sire_aliases (canonical_name, alias, normalized_alias)
  SELECT canonical, alias, upper(btrim(alias)) FROM _fix
  WHERE sire_key(alias) <> sire_key(canonical) OR alias <> canonical
ON CONFLICT (normalized_alias) DO UPDATE SET canonical_name = EXCLUDED.canonical_name;

CREATE TABLE IF NOT EXISTS sire_fix_log_135 (
  horse_id UUID PRIMARY KEY,
  old_sire TEXT,
  new_sire TEXT,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE sire_fix_log_135 ENABLE ROW LEVEL SECURITY;

CREATE TEMP TABLE _sire_fix ON COMMIT DROP AS
  SELECT h.id AS horse_id, h.sire AS old_sire, f.canonical AS new_sire
  FROM horses h JOIN _fix f ON sire_key(h.sire) = sire_key(f.alias)
  WHERE h.sire IS DISTINCT FROM f.canonical;
INSERT INTO sire_fix_log_135 (horse_id, old_sire, new_sire)
  SELECT horse_id, old_sire, new_sire FROM _sire_fix
  ON CONFLICT (horse_id) DO NOTHING;
UPDATE horses h SET sire = f.new_sire FROM _sire_fix f WHERE h.id = f.horse_id;
