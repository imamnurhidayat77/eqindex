-- Duplicate venues on the Industry page (Imam 2026-12-10): the same ground
-- was imported under two spellings. Merge each duplicate into the kept venue:
-- its spelling becomes a venue_aliases row (imports resolve aliases, see
-- ensureVenue in api/src/routes/admin.js), its events move over, the
-- duplicate row goes. events.venue (the imported text) is left as it was.
-- Idempotent: a pair whose duplicate is already gone is skipped.

CREATE OR REPLACE FUNCTION venue_norm(t TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT NULLIF(trim(regexp_replace(regexp_replace(lower(trim(t)), '[^a-z0-9 ]', '', 'g'), '\s+', ' ', 'g')), '')
$$;

CREATE OR REPLACE FUNCTION merge_venue(dup_name TEXT, keep_name TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE dup UUID; keep UUID;
BEGIN
  SELECT id INTO dup FROM venues WHERE normalized_name = venue_norm(dup_name);
  SELECT id INTO keep FROM venues WHERE normalized_name = venue_norm(keep_name);
  IF dup IS NULL OR keep IS NULL OR dup = keep THEN RETURN; END IF;
  INSERT INTO venue_aliases (venue_id, alias, normalized_alias)
    SELECT keep, v.name, v.normalized_name FROM venues v WHERE v.id = dup
    ON CONFLICT (normalized_alias) DO UPDATE SET venue_id = EXCLUDED.venue_id;
  UPDATE venue_aliases SET venue_id = keep WHERE venue_id = dup;
  UPDATE events SET venue_id = keep WHERE venue_id = dup;
  UPDATE venues k SET region = COALESCE(k.region, d.region), country = COALESCE(k.country, d.country)
    FROM venues d WHERE k.id = keep AND d.id = dup;
  DELETE FROM venues WHERE id = dup;
END $$;

SELECT merge_venue('Woodhill Sands, Helensville', 'Woodhill Sands');
SELECT merge_venue('Feilding, Manawatu', 'Feilding');
-- Calendar venue rows with no results yet, same grounds as the imported name:
-- Hawke's Bay A&P Showgrounds in Hastings is now called Tomoana Showgrounds,
-- the Christchurch NEC is at McLeans Island, and the Waikato-region
-- "National Equestrian Centre" is the Taupo NEC.
SELECT merge_venue('Hawke''s Bay Showgrounds', 'Tomoana Showgrounds');
SELECT merge_venue('McLeans Island', 'Dunstan Horsefeeds NEC Chch');
SELECT merge_venue('National Equestrian Centre', 'Fiber Fresh NEC Taupo');
