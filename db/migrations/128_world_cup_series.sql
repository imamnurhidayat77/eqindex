-- 128: FEI Jumping World Cup NZ League as an EQIndex series.
-- Builds on the existing series key 'world-cup-series' (registered in prod
-- by hand). League rules (ESNZ/FEI NZ League 2026/27):
--   per rider, places 20/17/15/13/12 then -1 per place (16th = 1),
--   best 3 of 4 legs, Final points x1.5, no fault cut-off.
-- Engine changes (backwards compatible, only used when a series sets them):
--   esnz.series.<key>.table            own points table (array)
--   esnz.series.<key>.placesCounted    places that score for this series
--   esnz.series.<key>.zeroFaultThreshold  null = no fault cut-off
--   esnz.series.<key>.byRider          standings per rider, not rider+horse
--                                      (final ties: more wins, then 2nds, ...)
--   esnz.series.<key>.moveUp           riders not going for points (second
--                                      horse) give up their place (FEI 656.2)
--   multipliers[].eventKinds []        empty = any event kind
--   multipliers[].eventNameContains / classNameContains  narrow a multiplier
-- Idempotent: safe to re-run.

-- 1. Registry row (keep the display name already set in prod).
INSERT INTO series_info (series_key, display_name, auto_calc, qual_rules)
VALUES ('world-cup-series', 'FEI Jumping World Cup Series', TRUE,
  'FEI Jumping World Cup NZ League: per rider, 20/17/15/13/12 then one point less per place, best 3 of 4 legs, Final x1.5.')
ON CONFLICT (series_key) DO UPDATE SET auto_calc = TRUE,
  qual_rules = EXCLUDED.qual_rules, updated_at = NOW();

-- 2. Engine: per-series table / places / threshold + narrower multipliers.
CREATE OR REPLACE FUNCTION esnz_recalc_class_with(cid UUID, p JSONB, ver INT, tier_v TEXT, kind_v TEXT)
RETURNS VOID AS $$
DECLARE
  ez JSONB := COALESCE(p->'esnz', '{}');
  scope TEXT := COALESCE(ez->>'scope', 'series_only');
  places INT := COALESCE((ez->>'placesCounted')::INT, 6);
  threshold NUMERIC := (ez->>'zeroFaultThreshold')::NUMERIC;
  share BOOLEAN := COALESCE((ez->>'shareEqualPlacings')::BOOLEAN, TRUE);
  defscale TEXT := COALESCE(ez->>'defaultScale', 'grand_prix');
  yh JSONB := COALESCE(ez->'youngHorse', '{}');
  yh_on BOOLEAN := COALESCE((yh->>'enabled')::BOOLEAN, TRUE);
  yh_keys TEXT[] := COALESCE(ARRAY(SELECT jsonb_array_elements_text(yh->'seriesKeys')), ARRAY[]::TEXT[]);
  yh_first INT := COALESCE((yh->>'firstClear')::INT, 4);
  yh_double INT := COALESCE((yh->>'doubleClearTotal')::INT, 6);
  majors TEXT[] := COALESCE(ARRAY(SELECT jsonb_array_elements_text(ez->'majorKinds')),
    ARRAY['national_championship','series_final','islands','hoy','national_young_horse']);
  is_major BOOLEAN := kind_v = ANY(majors);
  nomRule BOOLEAN := COALESCE((ez->>'nominationRule')::BOOLEAN, TRUE);
  move_up BOOLEAN := FALSE;
  skey TEXT; cname TEXT; ename TEXT; cfg JSONB;
  scale_name TEXT; mult NUMERIC := 1;
  sc_arr JSONB; use_arr JSONB;
  mo JSONB; so JSONB;
  clear_on BOOLEAN;
  applyNom BOOLEAN;
BEGIN
  SELECT c.series_key, c.name, e.name INTO skey, cname, ename
    FROM classes c JOIN events e ON e.id = c.event_id WHERE c.id = cid;
  cfg := ez->'series'->COALESCE(skey, '');
  -- 128: per-series overrides (FEI World Cup league runs its own table,
  -- deeper placings and no fault cut-off).
  IF cfg ? 'placesCounted' THEN places := (cfg->>'placesCounted')::INT; END IF;
  IF cfg ? 'zeroFaultThreshold' THEN threshold := (cfg->>'zeroFaultThreshold')::NUMERIC; END IF;
  move_up := COALESCE((cfg->>'moveUp')::BOOLEAN, FALSE);

  -- scale resolution
  scale_name := COALESCE(cfg->>'scale', 'show_rating');
  IF scale_name = 'show_rating' THEN
    scale_name := CASE WHEN tier_v = 'Premier' THEN 'premier' ELSE defscale END;
  END IF;
  IF cfg ? 'scaleOverride' THEN
    FOR so IN SELECT * FROM jsonb_array_elements(cfg->'scaleOverride') LOOP
      IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(so->'eventKinds') k WHERE k = kind_v)
        AND (
          NOT (so ? 'classNameContains')
          OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(so->'classNameContains') pat
                     WHERE cname ILIKE '%' || pat || '%')
        ) THEN
        scale_name := so->>'scale'; EXIT;
      END IF;
    END LOOP;
  END IF;
  IF jsonb_typeof(cfg->'table') = 'array' THEN
    use_arr := cfg->'table'; -- own points table wins over named scales
  ELSIF scale_name IN ('grand_prix', 'premier') THEN
    use_arr := ez->'scales'->scale_name;
  ELSIF is_major AND cfg ? 'majorScale' AND (cfg->>'majorScale') IN ('grand_prix', 'premier') THEN
    -- e.g. young-horse at championship majors: placing per majorScale
    use_arr := ez->'scales'->(cfg->>'majorScale');
  ELSE
    use_arr := NULL; -- clear-only class
  END IF;
  -- multipliers (e.g. PL 2.0 nationals, 1.5 final/HOY)
  IF cfg ? 'multipliers' THEN
    FOR mo IN SELECT * FROM jsonb_array_elements(cfg->'multipliers') LOOP
      -- 128: empty eventKinds = any kind; optional eventNameContains /
      -- classNameContains narrow the match (e.g. World Cup league Final x1.5).
      IF (jsonb_array_length(COALESCE(mo->'eventKinds', '[]')) = 0
          OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(mo->'eventKinds') k WHERE k = kind_v))
        AND (NOT (mo ? 'eventNameContains') OR EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(mo->'eventNameContains') pat WHERE ename ILIKE '%' || pat || '%'))
        AND (NOT (mo ? 'classNameContains') OR EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(mo->'classNameContains') pat WHERE cname ILIKE '%' || pat || '%')) THEN
        mult := COALESCE((mo->>'mult')::NUMERIC, 1); EXIT;
      END IF;
    END LOOP;
  END IF;
  clear_on := yh_on AND (skey = ANY(yh_keys) OR COALESCE((cfg->>'clearRound')::BOOLEAN, FALSE));

  -- nomination applies in series classes with known start order
  applyNom := nomRule AND skey IS NOT NULL
    AND EXISTS (SELECT 1 FROM round_results x
                WHERE x.class_id = cid AND x.start_order IS NOT NULL);

  WITH firsts AS (
    SELECT rider_id, horse_id
    FROM (SELECT r2.rider_id, r2.horse_id,
            ROW_NUMBER() OVER (PARTITION BY r2.rider_id
                               ORDER BY r2.start_order, r2.id) AS rn
          FROM round_results r2
          WHERE r2.class_id = cid AND r2.start_order IS NOT NULL) t
    WHERE rn = 1
  ),
  base0 AS (
    SELECT rr.id, rr.finish_place, rr.nominated_manual,
      (rr.finish_place IS NULL
        OR (threshold IS NOT NULL AND rr.total_faults IS NOT NULL AND rr.total_faults >= threshold)
        OR (skey IS NULL AND scope = 'series_only')) AS out0,
      CASE WHEN applyNom
        AND EXISTS (SELECT 1 FROM round_results x
                    WHERE x.class_id = cid AND x.rider_id = rr.rider_id
                      AND x.start_order IS NOT NULL)
        THEN (f.horse_id IS NOT NULL) ELSE NULL END AS auto_nom,
      CASE WHEN rr.clear_round AND clear_on THEN
        CASE WHEN (rr.jumpoff_faults IS NOT NULL AND rr.jumpoff_faults = 0)
              OR (rr.round2_faults IS NOT NULL AND rr.round2_faults = 0)
          THEN yh_double ELSE yh_first END
      ELSE 0 END AS clear_pts
    FROM round_results rr
    LEFT JOIN firsts f ON f.rider_id = rr.rider_id AND f.horse_id = rr.horse_id
    WHERE rr.class_id = cid
  ),
  -- 128: moveUp (FEI Art. 656.2): riders not going for points (second,
  -- non-nominated horse) give up their place, those below move up. Without
  -- moveUp the scoring place is the official placing, as before.
  elig AS (
    SELECT b.*, (NOT b.out0 AND COALESCE(b.nominated_manual, b.auto_nom, TRUE)) AS for_points
    FROM base0 b
  ),
  ranked AS (
    SELECT e.*,
      CASE WHEN move_up AND e.for_points
        THEN (RANK() OVER (PARTITION BY e.for_points ORDER BY e.finish_place))::INT
        ELSE e.finish_place END AS place
    FROM elig e
  ),
  base AS (
    SELECT r.*, (r.out0 OR r.place > places) AS is_out,
      CASE WHEN use_arr IS NOT NULL AND r.place BETWEEN 1 AND places
        THEN COALESCE((use_arr->>(r.place - 1))::NUMERIC, 0) ELSE 0 END AS place_val
    FROM ranked r
  ),
  ties AS (
    SELECT place AS fp, COUNT(*)::INT AS k
    FROM base WHERE NOT is_out AND place IS NOT NULL AND (NOT move_up OR for_points)
    GROUP BY 1
  ),
  pools AS (
    SELECT t.fp, t.k,
      COALESCE((
        SELECT SUM(COALESCE((use_arr->>(g.i - 1))::NUMERIC, 0))
        FROM generate_series(t.fp, t.fp + t.k - 1) AS g(i)
      ), 0) AS pool
    FROM ties t
  ),
  shared AS (
    SELECT fp, FLOOR(pool / k + 0.5) AS val FROM pools WHERE k > 0
  )
  UPDATE round_results rr SET
    nominated_auto = b.auto_nom,
    points = CASE WHEN b.is_out
        OR NOT COALESCE(rr.nominated_manual, b.auto_nom, TRUE) THEN 0 ELSE
      FLOOR(COALESCE(CASE WHEN share THEN sh.val END, b.place_val) * mult + 0.5)::INT
      + b.clear_pts END,
    points_version = ver
  FROM base b
  LEFT JOIN shared sh ON sh.fp = b.place
  WHERE rr.id = b.id;
END;
$$ LANGUAGE plpgsql;

-- 3. World Cup config on every active esnz version: clone + activate
-- (same pattern as 052), so the change is versioned and auditable.
DO $$
DECLARE
  s RECORD; new_id UUID;
  wc JSONB := '{
    "byRider": true,
    "bestOf": 3,
    "scale": "none",
    "table": [20,17,15,13,12,11,10,9,8,7,6,5,4,3,2,1],
    "placesCounted": 16,
    "zeroFaultThreshold": null,
    "moveUp": true,
    "multipliers": [{"eventKinds": [], "eventNameContains": ["final"], "mult": 1.5}]
  }';
BEGIN
  FOR s IN SELECT * FROM scoring_versions
    WHERE status = 'active' AND (params->>'mode') = 'esnz'
      AND NOT (COALESCE(params->'esnz'->'series', '{}') ? 'world-cup-series')
  LOOP
    INSERT INTO scoring_versions (season, version, status, label, params)
    VALUES (s.season,
      (SELECT MAX(version) + 1 FROM scoring_versions WHERE season = s.season),
      'draft', 'FEI World Cup NZ League series',
      jsonb_set(s.params, '{esnz,series}',
        COALESCE(s.params->'esnz'->'series', '{}') || jsonb_build_object('world-cup-series', wc)))
    RETURNING id INTO new_id;
    UPDATE scoring_versions SET status = 'archived' WHERE id = s.id;
    UPDATE scoring_versions SET status = 'active', activated_at = NOW() WHERE id = new_id;
    INSERT INTO entity_audit (actor, action, entity_type, entity_id, detail)
    VALUES ('migration 128', 'scoring.activate', 'scoring', new_id::TEXT,
      jsonb_build_object('label', 'FEI World Cup NZ League series', 'replaces', s.id));
  END LOOP;
END $$;

-- 4. Rescore classes already tagged with the World Cup series.
SELECT esnz_recalc_class(c.id) FROM classes c WHERE c.series_key = 'world-cup-series';
