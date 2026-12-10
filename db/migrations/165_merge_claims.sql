-- 165: merges keep claims (Imam 2026-12-11). Merging a duplicate horse used
-- to delete its horse_claims (ON DELETE CASCADE); now they move to the kept
-- horse. A user with a claim on both keeps one: the stronger status
-- (approved > pending > rejected, a tie keeps the kept horse's claim); the
-- other is stored in horse_merges.removed so unmerge puts it back. Riders
-- already moved rider_claims (129) but always kept the kept rider's claim;
-- now the stronger one wins there too.
-- Function bodies as in 164, plus the "migration 165" lines.
-- Safe to re-run (OR REPLACE). Rollback: db/rollback/165_merge_claims.sql

CREATE OR REPLACE FUNCTION merge_horse(p_from UUID, p_into UUID, p_actor UUID)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_from horses%ROWTYPE;
  v_into horses%ROWTYPE;
  v_moved JSONB := '{}'::JSONB;
  v_removed JSONB := '{}'::JSONB;
  v_filled JSONB := '{}'::JSONB;
  v_ids JSONB;
  v_clash INT;
  v_alias UUID;
  v_id UUID;
  f TEXT;
BEGIN
  IF p_from = p_into THEN RAISE EXCEPTION 'cannot merge a horse into itself'; END IF;
  SELECT * INTO v_from FROM horses WHERE id = p_from FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duplicate horse not found'; END IF;
  SELECT * INTO v_into FROM horses WHERE id = p_into FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'horse to keep not found'; END IF;

  -- Same horse + rider twice in one class would break the results table.
  SELECT COUNT(*) INTO v_clash FROM round_results a JOIN round_results b
    ON a.class_id = b.class_id AND a.rider_id = b.rider_id
    WHERE a.horse_id = p_from AND b.horse_id = p_into;
  IF v_clash > 0 THEN
    RAISE EXCEPTION 'both horses have a result in the same class with the same rider (% rows): fix those results first', v_clash;
  END IF;
  SELECT COUNT(*) INTO v_clash FROM packages a JOIN packages b
    ON a.event_id = b.event_id AND a.auto AND b.auto AND a.rider_id IS NULL AND b.rider_id IS NULL
    WHERE a.horse_id = p_from AND b.horse_id = p_into;
  IF v_clash > 0 THEN
    RAISE EXCEPTION 'both horses have an automatic photo package for the same event (% rows)', v_clash;
  END IF;

  -- Plain re-points (rows keyed by id).
  WITH m AS (UPDATE round_results SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('round_results', v_ids);
  WITH m AS (UPDATE health_records SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('health_records', v_ids);
  WITH m AS (UPDATE training_records SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('training_records', v_ids);
  WITH m AS (UPDATE media SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('media', v_ids);
  WITH m AS (UPDATE packages SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('packages', v_ids);
  WITH m AS (UPDATE credit_bundles SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('credit_bundles', v_ids);
  WITH m AS (UPDATE horse_aliases SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('horse_aliases', v_ids);
  WITH m AS (UPDATE correction_reports SET entity_id = p_into::TEXT
      WHERE entity_type = 'horse' AND entity_id = p_from::TEXT RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('correction_reports', v_ids);
  -- claimed_photos is keyed by (user_id, media_id).
  WITH m AS (UPDATE claimed_photos SET claimed_horse_id = p_into WHERE claimed_horse_id = p_from RETURNING user_id, media_id)
    SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id', user_id, 'media_id', media_id)), '[]') INTO v_ids FROM m;
  v_moved := v_moved || jsonb_build_object('claimed_photos', v_ids);
  -- EQEvents entries and saved horses (migration 164) follow the kept horse.
  WITH m AS (UPDATE entry_orders SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('entry_orders', v_ids);
  WITH m AS (UPDATE live_entries SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('live_entries', v_ids);
  WITH m AS (UPDATE saved_entrants SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('saved_entrants', v_ids);
  -- Claims (migration 165): a user who claimed both keeps one claim, the stronger
  -- (approved > pending > rejected; a tie keeps the kept horse's), on the kept horse.
  WITH d AS (
    DELETE FROM horse_claims c WHERE c.horse_id IN (p_from, p_into)
      AND EXISTS (SELECT 1 FROM horse_claims x WHERE x.horse_id IN (p_from, p_into) AND x.horse_id <> c.horse_id AND x.user_id = c.user_id
        AND (array_position(ARRAY['rejected', 'pending', 'approved'], x.status) > array_position(ARRAY['rejected', 'pending', 'approved'], c.status)
          OR (array_position(ARRAY['rejected', 'pending', 'approved'], x.status) = array_position(ARRAY['rejected', 'pending', 'approved'], c.status) AND c.horse_id = p_from)))
    RETURNING to_jsonb(c.*) AS r)
    SELECT COALESCE(jsonb_agg(r), '[]') INTO v_ids FROM d; v_removed := v_removed || jsonb_build_object('horse_claims', v_ids);
  WITH m AS (UPDATE horse_claims SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('horse_claims', v_ids);

  -- Watchlists: a user who already follows the kept horse keeps one row.
  WITH d AS (
    DELETE FROM watchlist_items w WHERE w.entity_type = 'horse' AND w.entity_id = p_from
      AND EXISTS (SELECT 1 FROM watchlist_items x WHERE x.user_id = w.user_id AND x.entity_type = 'horse' AND x.entity_id = p_into)
    RETURNING to_jsonb(w.*) AS r)
    SELECT COALESCE(jsonb_agg(r), '[]') INTO v_ids FROM d; v_removed := v_removed || jsonb_build_object('watchlist_items', v_ids);
  WITH d AS (
    DELETE FROM watchlist_items w WHERE w.entity_type = 'combination' AND w.horse_id = p_from
      AND EXISTS (SELECT 1 FROM watchlist_items x WHERE x.user_id = w.user_id AND x.entity_type = 'combination' AND x.horse_id = p_into AND x.rider_id = w.rider_id)
    RETURNING to_jsonb(w.*) AS r)
    SELECT COALESCE(v_removed->'watchlist_items', '[]') || COALESCE(jsonb_agg(r), '[]') INTO v_ids FROM d;
  v_removed := v_removed || jsonb_build_object('watchlist_items', v_ids);
  WITH m AS (UPDATE watchlist_items SET entity_id = p_into WHERE entity_type = 'horse' AND entity_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('watchlist_entity', v_ids);
  WITH m AS (UPDATE watchlist_items SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('watchlist_horse', v_ids);

  -- Old rank snapshots of the duplicate mean nothing once merged.
  WITH d AS (DELETE FROM ranking_snapshots s WHERE s.entity_type = 'horse' AND s.entity_id = p_from RETURNING to_jsonb(s.*) AS r)
    SELECT COALESCE(jsonb_agg(r), '[]') INTO v_ids FROM d; v_removed := v_removed || jsonb_build_object('ranking_snapshots', v_ids);

  -- Fill empty profile fields on the kept horse (curated values always win).
  FOREACH f IN ARRAY ARRAY['age','breed','gender','sire','dam','damsire','breeder','fei_id','year_of_birth','color','height','country','image_url','owner_id'] LOOP
    IF to_jsonb(v_into)->f IS NULL OR to_jsonb(v_into)->>f IS NULL THEN
      IF to_jsonb(v_from)->>f IS NOT NULL THEN
        v_filled := v_filled || jsonb_build_object(f, to_jsonb(v_from)->f);
      END IF;
    END IF;
  END LOOP;
  -- fei_id is UNIQUE: free it on the duplicate before copying.
  IF v_filled ? 'fei_id' THEN UPDATE horses SET fei_id = NULL WHERE id = p_from; END IF;
  -- Typed copy via jsonb_populate_record, so no per-column casts.
  FOR f IN SELECT jsonb_object_keys(v_filled) LOOP
    EXECUTE format('UPDATE horses SET %1$I = COALESCE(%1$I, (jsonb_populate_record(NULL::horses, $2)).%1$I) WHERE id = $1', f)
      USING p_into, v_filled;
  END LOOP;

  -- Old name becomes an alias so future imports land on the kept horse.
  -- (source MANUAL: the source CHECK only allows FEI/EQUIPE/ESNZ/CSV/MANUAL;
  -- horse_merges.alias_id marks it as ours for undo.)
  INSERT INTO horse_aliases (horse_id, alias, normalized_alias, source)
    VALUES (p_into, v_from.name, v_from.normalized_name, 'MANUAL')
    ON CONFLICT (normalized_alias, source) DO NOTHING
    RETURNING id INTO v_alias;

  DELETE FROM horses WHERE id = p_from;

  INSERT INTO horse_merges (from_id, into_id, from_slug, from_row, filled, moved, removed, alias_id, merged_by)
    VALUES (p_from, p_into, v_from.slug, to_jsonb(v_from), v_filled, v_moved, v_removed, v_alias, p_actor)
    RETURNING id INTO v_id;

  RETURN jsonb_build_object('merge_id', v_id, 'filled', v_filled,
    'moved', (SELECT jsonb_object_agg(k, jsonb_array_length(v)) FROM jsonb_each(v_moved) AS e(k, v)),
    'removed', (SELECT jsonb_object_agg(k, jsonb_array_length(v)) FROM jsonb_each(v_removed) AS e(k, v)));
END;
$$;

CREATE OR REPLACE FUNCTION unmerge_horse(p_merge UUID, p_actor UUID)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  m horse_merges%ROWTYPE;
  f TEXT;
BEGIN
  SELECT * INTO m FROM horse_merges WHERE id = p_merge FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'merge not found'; END IF;
  IF m.undone_at IS NOT NULL THEN RAISE EXCEPTION 'merge already undone'; END IF;
  IF NOT EXISTS (SELECT 1 FROM horses WHERE id = m.into_id) THEN
    RAISE EXCEPTION 'the kept horse was merged or deleted later: undo that first';
  END IF;

  -- Bring the duplicate back (fei_id restored after the kept horse lets go).
  INSERT INTO horses SELECT * FROM jsonb_populate_record(NULL::horses, m.from_row - 'fei_id');

  UPDATE round_results SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'round_results'))::UUID);
  UPDATE health_records SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'health_records'))::UUID);
  UPDATE training_records SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'training_records'))::UUID);
  UPDATE media SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'media'))::UUID);
  UPDATE packages SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'packages'))::UUID);
  UPDATE credit_bundles SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'credit_bundles'))::UUID);
  UPDATE horse_aliases SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'horse_aliases'))::UUID);
  UPDATE correction_reports SET entity_id = m.from_id::TEXT WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'correction_reports'))::UUID);
  UPDATE claimed_photos c SET claimed_horse_id = m.from_id
    FROM jsonb_array_elements(m.moved->'claimed_photos') x
    WHERE c.user_id = (x->>'user_id')::UUID AND c.media_id = (x->>'media_id')::UUID;
  UPDATE entry_orders SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'entry_orders'))::UUID);
  UPDATE live_entries SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'live_entries'))::UUID);
  UPDATE saved_entrants SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'saved_entrants'))::UUID);
  UPDATE horse_claims SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'horse_claims'))::UUID);
  INSERT INTO horse_claims SELECT * FROM jsonb_populate_recordset(NULL::horse_claims, COALESCE(m.removed->'horse_claims', '[]'))
    ON CONFLICT DO NOTHING;
  UPDATE watchlist_items SET entity_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'watchlist_entity'))::UUID);
  UPDATE watchlist_items SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'watchlist_horse'))::UUID);
  INSERT INTO watchlist_items SELECT * FROM jsonb_populate_recordset(NULL::watchlist_items, COALESCE(m.removed->'watchlist_items', '[]'))
    ON CONFLICT DO NOTHING;
  INSERT INTO ranking_snapshots SELECT * FROM jsonb_populate_recordset(NULL::ranking_snapshots, COALESCE(m.removed->'ranking_snapshots', '[]'))
    ON CONFLICT DO NOTHING;

  -- Give back the profile fields that were copied over (only if unchanged since).
  FOR f IN SELECT jsonb_object_keys(m.filled) LOOP
    EXECUTE format('UPDATE horses SET %I = NULL WHERE id = $1 AND %I::TEXT = $2', f, f)
      USING m.into_id, m.filled->>f;
  END LOOP;
  IF m.from_row ? 'fei_id' AND m.from_row->>'fei_id' IS NOT NULL THEN
    UPDATE horses SET fei_id = m.from_row->>'fei_id' WHERE id = m.from_id;
  END IF;
  IF m.alias_id IS NOT NULL THEN DELETE FROM horse_aliases WHERE id = m.alias_id; END IF;

  UPDATE horse_merges SET undone_at = NOW(), undone_by = p_actor WHERE id = p_merge;
  RETURN jsonb_build_object('restored', m.from_id);
END;
$$;

CREATE OR REPLACE FUNCTION merge_rider(p_from UUID, p_into UUID, p_actor UUID)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_from riders%ROWTYPE;
  v_into riders%ROWTYPE;
  v_moved JSONB := '{}'::JSONB;
  v_removed JSONB := '{}'::JSONB;
  v_filled JSONB := '{}'::JSONB;
  v_ids JSONB;
  v_clash INT;
  v_alias UUID;
  v_id UUID;
  v_ref RECORD;
  f TEXT;
BEGIN
  IF p_from = p_into THEN RAISE EXCEPTION 'cannot merge a rider into itself'; END IF;
  SELECT * INTO v_from FROM riders WHERE id = p_from FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duplicate rider not found'; END IF;
  SELECT * INTO v_into FROM riders WHERE id = p_into FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'rider to keep not found'; END IF;

  IF v_from.user_id IS NOT NULL AND v_into.user_id IS NOT NULL THEN
    RAISE EXCEPTION 'both riders are claimed by different accounts: unclaim one first';
  END IF;
  -- Same rider + horse twice in one class would break the results table.
  SELECT COUNT(*) INTO v_clash FROM round_results a JOIN round_results b
    ON a.class_id = b.class_id AND a.horse_id = b.horse_id
    WHERE a.rider_id = p_from AND b.rider_id = p_into;
  IF v_clash > 0 THEN
    RAISE EXCEPTION 'both riders have a result in the same class on the same horse (% rows): fix those results first', v_clash;
  END IF;
  SELECT COUNT(*) INTO v_clash FROM packages a JOIN packages b
    ON a.event_id = b.event_id AND a.auto AND b.auto AND a.horse_id IS NULL AND b.horse_id IS NULL
    WHERE a.rider_id = p_from AND b.rider_id = p_into;
  IF v_clash > 0 THEN
    RAISE EXCEPTION 'both riders have an automatic photo package for the same event (% rows)', v_clash;
  END IF;

  -- Plain re-points (rows keyed by id).
  WITH m AS (UPDATE round_results SET rider_id = p_into WHERE rider_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('round_results', v_ids);
  WITH m AS (UPDATE training_records SET rider_id = p_into WHERE rider_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('training_records', v_ids);
  WITH m AS (UPDATE media SET rider_id = p_into WHERE rider_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('media', v_ids);
  WITH m AS (UPDATE packages SET rider_id = p_into WHERE rider_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('packages', v_ids);
  WITH m AS (UPDATE credit_bundles SET rider_id = p_into WHERE rider_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('credit_bundles', v_ids);
  WITH m AS (UPDATE rider_aliases SET rider_id = p_into WHERE rider_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('rider_aliases', v_ids);
  WITH m AS (UPDATE correction_reports SET entity_id = p_into::TEXT
      WHERE entity_type = 'rider' AND entity_id = p_from::TEXT RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('correction_reports', v_ids);
  WITH m AS (UPDATE saved_comparisons SET a_id = p_into::TEXT WHERE type = 'rider' AND a_id::TEXT = p_from::TEXT AND b_id::TEXT <> p_into::TEXT RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('saved_comparisons_a', v_ids);
  WITH m AS (UPDATE saved_comparisons SET b_id = p_into::TEXT WHERE type = 'rider' AND b_id::TEXT = p_from::TEXT AND a_id::TEXT <> p_into::TEXT RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('saved_comparisons_b', v_ids);
  -- claimed_photos is keyed by (user_id, media_id).
  WITH m AS (UPDATE claimed_photos SET claimed_rider_id = p_into WHERE claimed_rider_id = p_from RETURNING user_id, media_id)
    SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id', user_id, 'media_id', media_id)), '[]') INTO v_ids FROM m;
  v_moved := v_moved || jsonb_build_object('claimed_photos', v_ids);
  -- EQEvents entries and saved riders (migration 164) follow the kept rider.
  WITH m AS (UPDATE entry_orders SET rider_id = p_into WHERE rider_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('entry_orders', v_ids);
  WITH m AS (UPDATE live_entries SET rider_id = p_into WHERE rider_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('live_entries', v_ids);
  WITH m AS (UPDATE saved_entrants SET rider_id = p_into WHERE rider_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('saved_entrants', v_ids);

  -- Rows with a (rider, other) key: drop the duplicate's row when the kept
  -- rider already has one, re-point the rest.
  -- (migration 165) a user who claimed both riders keeps the stronger claim (approved > pending > rejected; a tie keeps the kept rider's).
  WITH d AS (
    DELETE FROM rider_claims c WHERE c.rider_id IN (p_from, p_into)
      AND EXISTS (SELECT 1 FROM rider_claims x WHERE x.rider_id IN (p_from, p_into) AND x.rider_id <> c.rider_id AND x.user_id = c.user_id
        AND (array_position(ARRAY['rejected', 'pending', 'approved'], x.status) > array_position(ARRAY['rejected', 'pending', 'approved'], c.status)
          OR (array_position(ARRAY['rejected', 'pending', 'approved'], x.status) = array_position(ARRAY['rejected', 'pending', 'approved'], c.status) AND c.rider_id = p_from)))
    RETURNING to_jsonb(c.*) AS r)
    SELECT COALESCE(jsonb_agg(r), '[]') INTO v_ids FROM d; v_removed := v_removed || jsonb_build_object('rider_claims', v_ids);
  WITH m AS (UPDATE rider_claims SET rider_id = p_into WHERE rider_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('rider_claims', v_ids);
  WITH d AS (
    DELETE FROM coach_athletes c WHERE c.rider_id = p_from
      AND EXISTS (SELECT 1 FROM coach_athletes x WHERE x.rider_id = p_into AND x.coach_user_id = c.coach_user_id)
    RETURNING to_jsonb(c.*) AS r)
    SELECT COALESCE(jsonb_agg(r), '[]') INTO v_ids FROM d; v_removed := v_removed || jsonb_build_object('coach_athletes', v_ids);
  WITH m AS (UPDATE coach_athletes SET rider_id = p_into WHERE rider_id = p_from RETURNING coach_user_id)
    SELECT COALESCE(jsonb_agg(coach_user_id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('coach_athletes', v_ids);

  -- Watchlists: a user who already follows the kept rider keeps one row.
  WITH d AS (
    DELETE FROM watchlist_items w WHERE w.entity_type = 'rider' AND w.entity_id = p_from
      AND EXISTS (SELECT 1 FROM watchlist_items x WHERE x.user_id = w.user_id AND x.entity_type = 'rider' AND x.entity_id = p_into)
    RETURNING to_jsonb(w.*) AS r)
    SELECT COALESCE(jsonb_agg(r), '[]') INTO v_ids FROM d; v_removed := v_removed || jsonb_build_object('watchlist_items', v_ids);
  WITH d AS (
    DELETE FROM watchlist_items w WHERE w.entity_type = 'combination' AND w.rider_id = p_from
      AND EXISTS (SELECT 1 FROM watchlist_items x WHERE x.user_id = w.user_id AND x.entity_type = 'combination' AND x.rider_id = p_into AND x.horse_id = w.horse_id)
    RETURNING to_jsonb(w.*) AS r)
    SELECT COALESCE(v_removed->'watchlist_items', '[]') || COALESCE(jsonb_agg(r), '[]') INTO v_ids FROM d;
  v_removed := v_removed || jsonb_build_object('watchlist_items', v_ids);
  WITH m AS (UPDATE watchlist_items SET entity_id = p_into WHERE entity_type = 'rider' AND entity_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('watchlist_entity', v_ids);
  WITH m AS (UPDATE watchlist_items SET rider_id = p_into WHERE rider_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('watchlist_rider', v_ids);

  -- "Not a duplicate" marks on the duplicate mean nothing once merged.
  WITH d AS (DELETE FROM rider_not_duplicates n WHERE n.a_id = p_from OR n.b_id = p_from RETURNING to_jsonb(n.*) AS r)
    SELECT COALESCE(jsonb_agg(r), '[]') INTO v_ids FROM d; v_removed := v_removed || jsonb_build_object('rider_not_duplicates', v_ids);

  -- Old rank snapshots of the duplicate mean nothing once merged.
  WITH d AS (DELETE FROM ranking_snapshots s WHERE s.entity_type = 'rider' AND s.entity_id = p_from RETURNING to_jsonb(s.*) AS r)
    SELECT COALESCE(jsonb_agg(r), '[]') INTO v_ids FROM d; v_removed := v_removed || jsonb_build_object('ranking_snapshots', v_ids);

  -- Fill empty profile fields on the kept rider (curated values always win).
  FOREACH f IN ARRAY ARRAY['region','fei_id','first_name','last_name','nationality','image_url','bio','series_category','user_id'] LOOP
    IF to_jsonb(v_into)->>f IS NULL AND to_jsonb(v_from)->>f IS NOT NULL THEN
      v_filled := v_filled || jsonb_build_object(f, to_jsonb(v_from)->f);
    END IF;
  END LOOP;
  -- fei_id and user_id are UNIQUE: free them on the duplicate before copying.
  IF v_filled ? 'fei_id' THEN UPDATE riders SET fei_id = NULL WHERE id = p_from; END IF;
  IF v_filled ? 'user_id' THEN UPDATE riders SET user_id = NULL WHERE id = p_from; END IF;
  FOR f IN SELECT jsonb_object_keys(v_filled) LOOP
    EXECUTE format('UPDATE riders SET %1$I = COALESCE(%1$I, (jsonb_populate_record(NULL::riders, $2)).%1$I) WHERE id = $1', f)
      USING p_into, v_filled;
  END LOOP;
  -- A claimed account moving over brings its claim status with it.
  IF v_filled ? 'user_id' THEN UPDATE riders SET claim_status = v_from.claim_status WHERE id = p_into; END IF;

  -- Old name becomes an alias so future imports land on the kept rider.
  INSERT INTO rider_aliases (rider_id, alias, normalized_alias, source)
    VALUES (p_into, v_from.name, v_from.normalized_name, 'MANUAL')
    ON CONFLICT (normalized_alias, source) DO NOTHING
    RETURNING id INTO v_alias;

  -- Safety net: any other table that still points at the duplicate (added
  -- after this migration) stops the merge instead of losing data silently.
  FOR v_ref IN
    SELECT c.conrelid::regclass::TEXT AS tbl, a.attname AS col
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND c.confrelid = 'riders'::regclass
  LOOP
    EXECUTE format('SELECT COUNT(*) FROM %s WHERE %I = $1', v_ref.tbl, v_ref.col) INTO v_clash USING p_from;
    IF v_clash > 0 THEN
      RAISE EXCEPTION 'the duplicate rider is still used in %.% (% rows): merge cannot handle that yet', v_ref.tbl, v_ref.col, v_clash;
    END IF;
  END LOOP;

  DELETE FROM riders WHERE id = p_from;

  INSERT INTO rider_merges (from_id, into_id, from_slug, from_row, filled, into_claim_status, moved, removed, alias_id, merged_by)
    VALUES (p_from, p_into, v_from.slug, to_jsonb(v_from), v_filled, v_into.claim_status, v_moved, v_removed, v_alias, p_actor)
    RETURNING id INTO v_id;

  RETURN jsonb_build_object('merge_id', v_id, 'filled', v_filled,
    'moved', (SELECT jsonb_object_agg(k, jsonb_array_length(v)) FROM jsonb_each(v_moved) AS e(k, v)),
    'removed', (SELECT jsonb_object_agg(k, jsonb_array_length(v)) FROM jsonb_each(v_removed) AS e(k, v)));
END;
$$;

CREATE OR REPLACE FUNCTION unmerge_rider(p_merge UUID, p_actor UUID)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  m rider_merges%ROWTYPE;
  v_cols TEXT;
  f TEXT;
BEGIN
  SELECT * INTO m FROM rider_merges WHERE id = p_merge FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'merge not found'; END IF;
  IF m.undone_at IS NOT NULL THEN RAISE EXCEPTION 'merge already undone'; END IF;
  IF NOT EXISTS (SELECT 1 FROM riders WHERE id = m.into_id) THEN
    RAISE EXCEPTION 'the kept rider was merged or deleted later: undo that first';
  END IF;

  -- Give back the profile fields that were copied over (only if unchanged
  -- since), so the UNIQUE fei_id / user_id are free for the duplicate again.
  FOR f IN SELECT jsonb_object_keys(m.filled) LOOP
    EXECUTE format('UPDATE riders SET %I = NULL WHERE id = $1 AND %I::TEXT = $2', f, f)
      USING m.into_id, m.filled->>f;
  END LOOP;
  IF m.filled ? 'user_id' THEN
    UPDATE riders SET claim_status = COALESCE(m.into_claim_status, 'unclaimed') WHERE id = m.into_id AND user_id IS NULL;
  END IF;

  -- Bring the duplicate back. riders.full_name is a generated column, so
  -- insert only the stored ones.
  SELECT string_agg(format('%I', column_name), ', ' ORDER BY ordinal_position) INTO v_cols
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'riders' AND is_generated = 'NEVER';
  EXECUTE format('INSERT INTO riders (%1$s) SELECT %1$s FROM jsonb_populate_record(NULL::riders, $1)', v_cols)
    USING m.from_row;

  UPDATE round_results SET rider_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'round_results'))::UUID);
  UPDATE training_records SET rider_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'training_records'))::UUID);
  UPDATE media SET rider_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'media'))::UUID);
  UPDATE packages SET rider_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'packages'))::UUID);
  UPDATE credit_bundles SET rider_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'credit_bundles'))::UUID);
  UPDATE rider_aliases SET rider_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'rider_aliases'))::UUID);
  UPDATE correction_reports SET entity_id = m.from_id::TEXT WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'correction_reports'))::UUID);
  UPDATE saved_comparisons SET a_id = m.from_id::TEXT WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'saved_comparisons_a'))::UUID);
  UPDATE saved_comparisons SET b_id = m.from_id::TEXT WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'saved_comparisons_b'))::UUID);
  UPDATE claimed_photos c SET claimed_rider_id = m.from_id
    FROM jsonb_array_elements(m.moved->'claimed_photos') x
    WHERE c.user_id = (x->>'user_id')::UUID AND c.media_id = (x->>'media_id')::UUID;
  UPDATE entry_orders SET rider_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'entry_orders'))::UUID);
  UPDATE live_entries SET rider_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'live_entries'))::UUID);
  UPDATE saved_entrants SET rider_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'saved_entrants'))::UUID);
  UPDATE rider_claims SET rider_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'rider_claims'))::UUID);
  UPDATE coach_athletes SET rider_id = m.from_id
    WHERE rider_id = m.into_id AND coach_user_id IN (SELECT (jsonb_array_elements_text(m.moved->'coach_athletes'))::UUID);
  UPDATE watchlist_items SET entity_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'watchlist_entity'))::UUID);
  UPDATE watchlist_items SET rider_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(m.moved->'watchlist_rider'))::UUID);
  INSERT INTO rider_claims SELECT * FROM jsonb_populate_recordset(NULL::rider_claims, COALESCE(m.removed->'rider_claims', '[]'))
    ON CONFLICT DO NOTHING;
  INSERT INTO coach_athletes SELECT * FROM jsonb_populate_recordset(NULL::coach_athletes, COALESCE(m.removed->'coach_athletes', '[]'))
    ON CONFLICT DO NOTHING;
  INSERT INTO watchlist_items SELECT * FROM jsonb_populate_recordset(NULL::watchlist_items, COALESCE(m.removed->'watchlist_items', '[]'))
    ON CONFLICT DO NOTHING;
  INSERT INTO ranking_snapshots SELECT * FROM jsonb_populate_recordset(NULL::ranking_snapshots, COALESCE(m.removed->'ranking_snapshots', '[]'))
    ON CONFLICT DO NOTHING;
  INSERT INTO rider_not_duplicates SELECT * FROM jsonb_populate_recordset(NULL::rider_not_duplicates, COALESCE(m.removed->'rider_not_duplicates', '[]'))
    WHERE EXISTS (SELECT 1 FROM riders WHERE id = a_id) AND EXISTS (SELECT 1 FROM riders WHERE id = b_id)
    ON CONFLICT DO NOTHING;
  IF m.alias_id IS NOT NULL THEN DELETE FROM rider_aliases WHERE id = m.alias_id; END IF;

  UPDATE rider_merges SET undone_at = NOW(), undone_by = p_actor WHERE id = p_merge;
  RETURN jsonb_build_object('restored', m.from_id);
END;
$$;
