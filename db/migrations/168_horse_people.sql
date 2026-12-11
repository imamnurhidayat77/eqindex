-- 168: Garage (Imam 2026-12-11, Fase 2). A horse can have several people:
-- owners, co-owners and agents, one of them the primary owner.
--   horse_people: who is linked to a horse. The primary owner (at most one per
--     horse) lists it on EQX and may let a co-owner or agent manage the
--     listing (can_manage_listing). horses.owner_id stays the primary owner's
--     id (the API keeps it in step), so older code keeps working.
--   horse_transfers: the primary owner hands the horse to another member;
--     the receiver accepts, no admin. Pending ones expire after 14 days (the
--     API marks them expired).
--   horse_claims.esnz_unregistered: a claim needs an ESNZ number, or this
--     tick plus a note (the API checks it).
-- Backfill: every horses.owner_id becomes a primary owner row; approved
-- claims add their relation. merge_horse / unmerge_horse: bodies as in 165,
-- plus the "migration 168" lines (people and transfers follow the merge).
-- Safe to re-run. Rollback: db/rollback/168_horse_people.sql

ALTER TABLE horse_claims ADD COLUMN IF NOT EXISTS esnz_unregistered BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS horse_people (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  horse_id UUID NOT NULL REFERENCES horses(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  relation TEXT NOT NULL CHECK (relation IN ('owner', 'co_owner', 'agent')),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  can_manage_listing BOOLEAN NOT NULL DEFAULT FALSE,
  granted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (horse_id, user_id),
  CHECK (NOT is_primary OR relation = 'owner')
);
CREATE UNIQUE INDEX IF NOT EXISTS horse_people_primary_idx ON horse_people (horse_id) WHERE is_primary;
CREATE INDEX IF NOT EXISTS horse_people_user_idx ON horse_people (user_id);
ALTER TABLE horse_people ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS horse_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  horse_id UUID NOT NULL REFERENCES horses(id) ON DELETE CASCADE,
  from_user UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  keep_as_co_owner BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'cancelled', 'expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ,
  CHECK (from_user <> to_user)
);
CREATE UNIQUE INDEX IF NOT EXISTS horse_transfers_pending_idx ON horse_transfers (horse_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS horse_transfers_to_idx ON horse_transfers (to_user) WHERE status = 'pending';
ALTER TABLE horse_transfers ENABLE ROW LEVEL SECURITY;

-- Backfill (re-run adds nothing twice).
INSERT INTO horse_people (horse_id, user_id, relation, is_primary, can_manage_listing)
  SELECT id, owner_id, 'owner', TRUE, TRUE FROM horses WHERE owner_id IS NOT NULL
  ON CONFLICT DO NOTHING;
INSERT INTO horse_people (horse_id, user_id, relation, created_at)
  SELECT horse_id, user_id, relation, COALESCE(decided_at, created_at) FROM horse_claims WHERE status = 'approved'
  ON CONFLICT DO NOTHING;

-- Merge order: primary > owner > co-owner > agent.
CREATE OR REPLACE FUNCTION horse_person_rank(p_primary BOOLEAN, p_relation TEXT) RETURNS INT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_primary THEN 4 ELSE COALESCE(array_position(ARRAY['agent', 'co_owner', 'owner'], p_relation), 0) END
$$;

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
  -- Garage (migration 168): a person on both horses keeps one row, the
  -- stronger (primary > owner > co-owner > agent; a tie keeps the kept
  -- horse's). A primary owner moving onto a horse that has one becomes a plain
  -- owner. Transfers follow; a second pending one is cancelled.
  WITH d AS (
    DELETE FROM horse_people p WHERE p.horse_id IN (p_from, p_into)
      AND EXISTS (SELECT 1 FROM horse_people x WHERE x.horse_id IN (p_from, p_into) AND x.horse_id <> p.horse_id AND x.user_id = p.user_id
        AND (horse_person_rank(x.is_primary, x.relation) > horse_person_rank(p.is_primary, p.relation)
          OR (horse_person_rank(x.is_primary, x.relation) = horse_person_rank(p.is_primary, p.relation) AND p.horse_id = p_from)))
    RETURNING to_jsonb(p.*) AS r)
    SELECT COALESCE(jsonb_agg(r), '[]') INTO v_ids FROM d; v_removed := v_removed || jsonb_build_object('horse_people', v_ids);
  WITH m AS (UPDATE horse_people SET is_primary = FALSE WHERE horse_id = p_from AND is_primary
      AND EXISTS (SELECT 1 FROM horse_people x WHERE x.horse_id = p_into AND x.is_primary) RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('horse_people_demoted', v_ids);
  WITH m AS (UPDATE horse_people SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('horse_people', v_ids);
  WITH m AS (UPDATE horse_transfers SET status = 'cancelled', decided_at = NOW() WHERE horse_id = p_from AND status = 'pending'
      AND EXISTS (SELECT 1 FROM horse_transfers x WHERE x.horse_id = p_into AND x.status = 'pending') RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('horse_transfers_cancelled', v_ids);
  WITH m AS (UPDATE horse_transfers SET horse_id = p_into WHERE horse_id = p_from RETURNING id)
    SELECT COALESCE(jsonb_agg(id), '[]') INTO v_ids FROM m; v_moved := v_moved || jsonb_build_object('horse_transfers', v_ids);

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
  -- Garage (migration 168).
  UPDATE horse_people SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(COALESCE(m.moved->'horse_people', '[]')))::UUID);
  UPDATE horse_people SET is_primary = TRUE WHERE id IN (SELECT (jsonb_array_elements_text(COALESCE(m.moved->'horse_people_demoted', '[]')))::UUID);
  INSERT INTO horse_people SELECT * FROM jsonb_populate_recordset(NULL::horse_people, COALESCE(m.removed->'horse_people', '[]'))
    ON CONFLICT DO NOTHING;
  UPDATE horse_transfers SET horse_id = m.from_id WHERE id IN (SELECT (jsonb_array_elements_text(COALESCE(m.moved->'horse_transfers', '[]')))::UUID);
  UPDATE horse_transfers SET status = 'pending', decided_at = NULL WHERE status = 'cancelled'
    AND id IN (SELECT (jsonb_array_elements_text(COALESCE(m.moved->'horse_transfers_cancelled', '[]')))::UUID);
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
