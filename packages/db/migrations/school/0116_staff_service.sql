-- kind: expand
-- A member of staff's service book (docs/module-plan.md §5.10): qualifications, confirmation, increments and promotions with the
-- pay they bring, transfers, documents with when they run out, and notes, each dated and written by someone.
CREATE TABLE IF NOT EXISTS "staff_service" (
  "id" text COLLATE "C" PRIMARY KEY,
  "user_id" text COLLATE "C" NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('qualification', 'confirmation', 'increment', 'promotion', 'transfer', 'document', 'note')),
  "type_key" text COLLATE "C" NOT NULL DEFAULT '',
  "on_date" date,
  "until" date,
  "title" text NOT NULL DEFAULT '',
  "detail" text NOT NULL DEFAULT '',
  "amount" numeric(16,3),
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "staff_service_user" ON "staff_service" ("user_id", "on_date");
