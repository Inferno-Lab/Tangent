-- kind: expand
-- Whether a route's attendant is a woman (or a man) where the school's rule asks for one (transport.attendantGender, docs/module-plan.md §5.8).
-- A key of lists.genders; empty: not said. The attendant is often typed in by name rather than chosen from the staff, so the route keeps it.
ALTER TABLE "transport_routes" ADD COLUMN IF NOT EXISTS "attendant_gender" text NOT NULL DEFAULT '';
