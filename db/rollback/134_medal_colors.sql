-- Undo 134: put the old medal colours back.
-- Colour-only change to division medals in every scoring version. No points or
-- ranges change, so no recompute is needed. Only rows still on the old colour
-- are touched, so a colour an admin set by hand is kept. Safe to re-run.
WITH m(key, old_color, new_color) AS (VALUES
  ('development', '#6E7681', '#A0A0A0'),
  ('copper', '#D9643A', '#B87333'),
  ('bronze', '#9A7A3A', '#CD7F32'),
  ('silver', '#C9CED6', '#C0C0C0')
)
UPDATE scoring_versions v
SET params = jsonb_set(v.params, '{divisions}', (
  SELECT jsonb_agg(
    CASE WHEN m.key IS NULL THEN d ELSE jsonb_set(d, '{color}', to_jsonb(m.new_color)) END
    ORDER BY t.ord)
  FROM jsonb_array_elements(v.params->'divisions') WITH ORDINALITY AS t(d, ord)
  LEFT JOIN m ON m.key = d->>'key' AND upper(m.old_color) = upper(d->>'color')
))
WHERE jsonb_typeof(v.params->'divisions') = 'array'
  AND jsonb_array_length(v.params->'divisions') > 0;
