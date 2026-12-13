-- kind: expand
-- Fees a school charges once, when a student is admitted (a registration or admission fee), and fee heads paid back when a
-- student leaves (a caution deposit): docs/module-plan.md §5.2.
ALTER TABLE "fee_structures" ADD COLUMN IF NOT EXISTS "at_joining" boolean NOT NULL DEFAULT false;
ALTER TABLE "fee_heads" ADD COLUMN IF NOT EXISTS "refundable" boolean NOT NULL DEFAULT false;
