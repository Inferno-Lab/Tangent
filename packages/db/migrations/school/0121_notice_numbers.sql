-- kind: expand
-- A circular's number where the school numbers them (feature notices.numbered, docs/module-plan.md §5.12): taken from the
-- notices.number series when the notice is published, and kept when it is corrected and sent again.
ALTER TABLE "notices" ADD COLUMN IF NOT EXISTS "number" text;
