-- Rollback 161: splits the merged venues apart again. Every alias becomes its
-- own venue, and events whose imported venue text matches it move back.
INSERT INTO venues (name, normalized_name)
  SELECT a.alias, a.normalized_alias FROM venue_aliases a
  WHERE a.normalized_alias IN ('woodhill sands helensville', 'feilding manawatu', 'hawkes bay showgrounds', 'mcleans island', 'national equestrian centre')
  ON CONFLICT (normalized_name) DO NOTHING;
UPDATE events e SET venue_id = v.id FROM venues v
  WHERE v.normalized_name IN ('woodhill sands helensville', 'feilding manawatu', 'hawkes bay showgrounds', 'mcleans island', 'national equestrian centre')
    AND venue_norm(e.venue) = v.normalized_name;
DELETE FROM venue_aliases WHERE normalized_alias IN ('woodhill sands helensville', 'feilding manawatu', 'hawkes bay showgrounds', 'mcleans island', 'national equestrian centre');
DROP FUNCTION IF EXISTS merge_venue(TEXT, TEXT);
DROP FUNCTION IF EXISTS venue_norm(TEXT);
