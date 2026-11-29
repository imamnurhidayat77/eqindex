-- 125: Model B round scores precomputed (no scoring change).
-- modelb_round recomputed every round (config, starters per class, all
-- multipliers) on every read: /rankings/modelb/horses took ~1.4 s and each
-- horse/rider page ~0.6 s although the DB is tiny. The scores only change
-- when results, classes, events, excluded class types or the active scoring
-- version change, so they are now stored in a materialized view.
--
-- - modelb_round_calc: 112's formula, verbatim (the single source of truth)
-- - modelb_round_mat: the stored result, unique on round id
-- - modelb_round: now reads the stored rows. Same columns, so every view on
--   top (modelb_form/horse/rider/standings/rank_*) is untouched and live
-- - modelb_state.dirty: set by statement triggers on every table the formula
--   reads, so ANY write path (API, admin, ingest scripts, SQL console) marks
--   the scores stale. modelb_refresh_if_dirty() rebuilds them; the API calls
--   it before Model B reads (at most every few seconds, see lib/modelbFresh).
-- Safe to re-run.

-- Postgres 17 runs CREATE/REFRESH MATERIALIZED VIEW with search_path set to
-- pg_catalog only, so modelb_cfg() must name its schema itself or it can't
-- find scoring_versions while the stored scores are built.
ALTER FUNCTION modelb_cfg() SET search_path = public;

CREATE OR REPLACE VIEW modelb_round_calc AS
WITH k AS MATERIALIZED (
  SELECT c,
    COALESCE((c->>'elimMult')::NUMERIC, 0.05) AS elim,
    COALESCE((c->>'fieldMinBonus')::NUMERIC, 1.15) AS fmin,
    (c->>'placeK')::NUMERIC AS pk,
    (c->>'placeExp')::NUMERIC AS pe,
    COALESCE((c->>'fieldBase')::NUMERIC, 0.4) AS fb,
    COALESCE((c->>'fieldFull')::NUMERIC, 50) AS ff,
    COALESCE((c->>'diffK')::NUMERIC, 0.5) AS dk,
    COALESCE((c->>'dcBonus')::NUMERIC, 1.1) AS dc,
    (c->'lowHeight'->>'base')::NUMERIC AS lb,
    (c->'lowHeight'->>'fromCm')::NUMERIC AS lf,
    (c->'lowHeight'->>'perCm')::NUMERIC AS lp,
    COALESCE(
      (SELECT CASE WHEN value ~ '^\s*\[' THEN value::jsonb ELSE '[]'::jsonb END
       FROM admin_settings WHERE key = 'excluded_class_types'),
      '[]'::jsonb) AS excl
  FROM (SELECT modelb_cfg() AS c) cfg
),
hb AS MATERIALIZED (
  SELECT (e->>0)::NUMERIC AS cm, (e->>1)::NUMERIC AS pts
  FROM k, jsonb_array_elements(k.c->'heightBase') e
),
src AS (
  SELECT rr.id, rr.horse_id, rr.rider_id, rr.class_id,
    COALESCE(rr.height_cm, c.height_cm) AS hraw,
    COALESCE(NULLIF(c.field_size, 0), s.starters) AS field,
    s.clear_rate, rr.finish_place, rr.total_faults,
    rr.status, rr.time_seconds, rr.clear_round,
    rr.jumpoff_faults, rr.round2_faults,
    e.event_kind, e.tier, c.format
  FROM round_results rr
  JOIN classes c ON c.id = rr.class_id
  JOIN events e ON e.id = rr.event_id
  CROSS JOIN k
  JOIN LATERAL (
    SELECT COUNT(*)::INT AS starters,
      AVG(x.clear_round::INT)::NUMERIC AS clear_rate
    FROM round_results x WHERE x.class_id = rr.class_id
  ) s ON true
  -- = class_id_visible(): the inner join already drops a missing class.
  WHERE c.is_active IS NOT FALSE
    AND NOT (k.excl @> to_jsonb(COALESCE(c.class_type, '')))
),
m AS (
  SELECT src.*,
    CASE WHEN hraw IS NULL THEN NULL ELSE COALESCE(
      (SELECT hb.pts FROM hb WHERE hb.cm <= hraw ORDER BY hb.cm DESC LIMIT 1),
      k.lb + (hraw - k.lf) * k.lp) END AS base_v,
    CASE WHEN status <> 'finished' AND time_seconds IS NULL THEN k.elim
      WHEN total_faults IS NULL THEN NULL
      ELSE (k.c->'faults' ->> CASE WHEN total_faults <= 16
        THEN GREATEST(total_faults, 0)::INT::TEXT ELSE 'over16' END)::NUMERIC
    END AS perf_v,
    CASE WHEN field IS NULL OR field <= 1 THEN k.fmin
      WHEN finish_place IS NULL THEN 1.0
      ELSE 1 + k.pk * POWER(
        (field - LEAST(finish_place, field))::NUMERIC / (field - 1), k.pe)
    END AS place_v,
    (k.fb + (1 - k.fb) * LEAST(1, LN(GREATEST(COALESCE(field, 2), 2)) / LN(k.ff)))::NUMERIC AS field_v,
    (1 + k.dk * (0.5 - COALESCE(clear_rate, 0.5))) AS diff_v,
    CASE
      WHEN COALESCE(k.c->'eventProfiles'->'HOY', '[]') ? event_kind
        THEN (k.c->'eventMult'->>'HOY')::NUMERIC
      WHEN COALESCE(k.c->'eventProfiles'->'Finals', '[]') ? event_kind
        THEN (k.c->'eventMult'->>'Finals')::NUMERIC
      WHEN COALESCE(k.c->'eventProfiles'->'PremierTiers', '[]') ? tier
        THEN (k.c->'eventMult'->>'Premier')::NUMERIC
      ELSE (k.c->'eventMult'->>'Other')::NUMERIC
    END AS event_v,
    COALESCE((k.c->'classTypeMult'->>format)::NUMERIC, 1) AS class_v,
    CASE WHEN clear_round
      AND ((jumpoff_faults IS NOT NULL AND jumpoff_faults = 0)
        OR (round2_faults IS NOT NULL AND round2_faults = 0))
      THEN k.dc ELSE 1 END AS dc_v
  FROM src CROSS JOIN k
)
SELECT id, horse_id, rider_id, class_id,
  hraw::INT AS h,
  base_v AS base, perf_v AS perf, place_v AS place_m, field_v AS field_m,
  diff_v AS diff_m, event_v AS event_m, class_v AS class_m, dc_v AS dc_m,
  ROUND(base_v * perf_v * place_v * field_v * diff_v * event_v * class_v * dc_v, 1) AS modelb
FROM m;

CREATE MATERIALIZED VIEW IF NOT EXISTS modelb_round_mat AS SELECT * FROM modelb_round_calc;
CREATE UNIQUE INDEX IF NOT EXISTS modelb_round_mat_id ON modelb_round_mat (id);
CREATE INDEX IF NOT EXISTS modelb_round_mat_horse ON modelb_round_mat (horse_id);
CREATE INDEX IF NOT EXISTS modelb_round_mat_rider ON modelb_round_mat (rider_id);
CREATE INDEX IF NOT EXISTS modelb_round_mat_class ON modelb_round_mat (class_id);

-- Columns unchanged -> CREATE OR REPLACE is safe over dependent views.
CREATE OR REPLACE VIEW modelb_round AS SELECT * FROM modelb_round_mat;

CREATE TABLE IF NOT EXISTS modelb_state (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  dirty BOOLEAN NOT NULL DEFAULT FALSE,
  refreshed_at TIMESTAMPTZ
);
INSERT INTO modelb_state (id, dirty, refreshed_at) VALUES (TRUE, FALSE, NOW())
  ON CONFLICT (id) DO NOTHING;
-- Same lockdown as every public table (034): the app connects as postgres,
-- nothing should reach these through PostgREST.
ALTER TABLE modelb_state ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON modelb_state, modelb_round_mat, modelb_round_calc FROM anon, authenticated;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION modelb_mark_dirty() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  UPDATE modelb_state SET dirty = TRUE WHERE NOT dirty;
  RETURN NULL;
END $$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['round_results', 'classes', 'events', 'admin_settings', 'scoring_versions'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_modelb_dirty', t);
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION modelb_mark_dirty()', t || '_modelb_dirty', t);
  END LOOP;
END $$;

-- Returns TRUE when it rebuilt the scores. Clearing the flag first, in the
-- same transaction, is race-free: a write that commits during the rebuild
-- waits on this row lock and sets dirty again, so the next call catches it.
-- A second caller skips instead of queueing a duplicate rebuild.
CREATE OR REPLACE FUNCTION modelb_refresh_if_dirty() RETURNS BOOLEAN
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM modelb_state WHERE dirty) THEN RETURN FALSE; END IF;
  IF NOT pg_try_advisory_xact_lock(hashtext('modelb_refresh')) THEN RETURN FALSE; END IF;
  UPDATE modelb_state SET dirty = FALSE, refreshed_at = NOW();
  REFRESH MATERIALIZED VIEW CONCURRENTLY modelb_round_mat;
  RETURN TRUE;
END $$;
