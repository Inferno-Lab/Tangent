-- kind: expand
-- How a child rides (docs/module-plan.md §5.8): both ways, only to school or only home, and a drop at another stop or on another
-- route (a grandparent's house on Fridays' route). Nothing set: both ways from the same stop, as before.
ALTER TABLE "transport_assignments" ADD COLUMN IF NOT EXISTS "ways" text NOT NULL DEFAULT 'both' CHECK ("ways" IN ('both', 'to', 'from'));
ALTER TABLE "transport_assignments" ADD COLUMN IF NOT EXISTS "drop_route_id" text COLLATE "C" REFERENCES "transport_routes"("id") ON DELETE SET NULL;
ALTER TABLE "transport_assignments" ADD COLUMN IF NOT EXISTS "drop_stop_id" text COLLATE "C" REFERENCES "transport_stops"("id") ON DELETE SET NULL;
