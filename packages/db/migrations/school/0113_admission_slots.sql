-- kind: expand
CREATE TABLE IF NOT EXISTS "admission_slots" (
  "id" text COLLATE "C" PRIMARY KEY,
  "stage" text COLLATE "C" NOT NULL,
  "grade" integer,
  "starts_at" timestamptz NOT NULL,
  "place" text DEFAULT '' NOT NULL,
  "seats" integer NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "admission_slots_stage" ON "admission_slots" ("stage", "starts_at");
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "slot_id" text COLLATE "C" REFERENCES "admission_slots"("id") ON DELETE SET NULL;
