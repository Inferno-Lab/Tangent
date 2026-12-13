-- kind: expand
-- What a rider pays (docs/module-plan.md §5.2): by their stop's band (a slab of distance) where the school charges that way, and
-- for the months they rode where the fee is a month's: a rider's day on the route says from when.
ALTER TABLE "transport_stops" ADD COLUMN IF NOT EXISTS "slab" text NOT NULL DEFAULT '';
ALTER TABLE "transport_assignments" ADD COLUMN IF NOT EXISTS "since" date;
