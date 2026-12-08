-- kind: backfill
-- Gujarati is whole now, like Hindi: a school that offers Hindi offers it too, right after it.
UPDATE "settings" SET "value" = (
  SELECT jsonb_agg(l.v ORDER BY l.n) FROM (
    SELECT v, n::numeric FROM jsonb_array_elements("settings"."value") WITH ORDINALITY x(v, n)
    UNION ALL SELECT '"gu"'::jsonb, n + 0.5 FROM jsonb_array_elements("settings"."value") WITH ORDINALITY y(v, n) WHERE v = '"hi"'
  ) l
), "updated_by" = 'system', "updated_at" = now()
WHERE "key" = 'app.languages' AND "value" ? 'hi' AND NOT "value" ? 'gu';
