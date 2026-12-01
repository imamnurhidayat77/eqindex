-- Breeders master list (Admin > Breeders). horses.breeder stays the free-text
-- column every public page reads; this table is the list it must come from.
-- A trigger on horses keeps the two in step: a breeder typed on a horse (admin
-- edit, import, Charles' sheet) snaps to the master spelling when the name
-- matches ignoring case and spaces, otherwise it is added to the master list.
-- Renames and deletes go through the API, which updates the horses too.
-- Safe to re-run. Rollback: db/rollback/130_breeders.sql

CREATE OR REPLACE FUNCTION breeder_norm(p TEXT) RETURNS TEXT
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT NULLIF(lower(regexp_replace(btrim(COALESCE(p, '')), '\s+', ' ', 'g')), '') $$;

CREATE TABLE IF NOT EXISTS breeders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  normalized_name TEXT NOT NULL UNIQUE,
  country TEXT,
  region TEXT,
  website TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE breeders ENABLE ROW LEVEL SECURITY;
DROP TRIGGER IF EXISTS breeders_updated_at ON breeders;
CREATE TRIGGER breeders_updated_at BEFORE UPDATE ON breeders
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS horses_breeder_norm_idx ON horses (breeder_norm(breeder));

-- Seed from the breeders already on horses. The most used spelling wins,
-- then Mixed Case over ALL CAPS or all lower case.
INSERT INTO breeders (name, normalized_name)
SELECT DISTINCT ON (n) b, n FROM (
  SELECT regexp_replace(btrim(breeder), '\s+', ' ', 'g') AS b, breeder_norm(breeder) AS n, COUNT(*) AS c
    FROM horses WHERE breeder_norm(breeder) IS NOT NULL GROUP BY 1, 2
) s
ORDER BY n, c DESC, (b = upper(b)), (b = lower(b)), b
ON CONFLICT (normalized_name) DO NOTHING;

-- Spelling variants on horses take the master spelling ("john  smith" and
-- "JOHN SMITH" become "John Smith"), so public breeder pages stop splitting them.
UPDATE horses h SET breeder = b.name
  FROM breeders b
 WHERE breeder_norm(h.breeder) = b.normalized_name AND h.breeder IS DISTINCT FROM b.name;

CREATE OR REPLACE FUNCTION horses_breeder_master() RETURNS TRIGGER
  LANGUAGE plpgsql AS $$
DECLARE
  n TEXT := breeder_norm(NEW.breeder);
  master TEXT;
BEGIN
  IF n IS NULL THEN
    NEW.breeder := NULL;
    RETURN NEW;
  END IF;
  SELECT name INTO master FROM breeders WHERE normalized_name = n;
  IF master IS NULL THEN
    master := left(regexp_replace(btrim(NEW.breeder), '\s+', ' ', 'g'), 200);
    INSERT INTO breeders (name, normalized_name) VALUES (master, n)
      ON CONFLICT (normalized_name) DO NOTHING;
  END IF;
  NEW.breeder := master;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS horses_breeder_master ON horses;
CREATE TRIGGER horses_breeder_master BEFORE INSERT OR UPDATE OF breeder ON horses
  FOR EACH ROW EXECUTE FUNCTION horses_breeder_master();
