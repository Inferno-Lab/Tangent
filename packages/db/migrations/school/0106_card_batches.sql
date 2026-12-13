-- kind: expand
-- Report cards made in bulk in the background (docs/module-plan.md §5.1): the classes asked for, in whose language, how far the
-- making has got, and the one PDF it made (kept as a file).
CREATE TABLE IF NOT EXISTS "card_batches" (
  "id" text COLLATE "C" PRIMARY KEY,
  "class_ids" text[] COLLATE "C" NOT NULL,
  "lang" text NOT NULL DEFAULT 'en',
  "status" text NOT NULL DEFAULT 'waiting',
  "class_count" integer NOT NULL DEFAULT 0,
  "done" integer NOT NULL DEFAULT 0,
  "file_id" text COLLATE "C" REFERENCES "files"("id") ON DELETE SET NULL,
  "error" text,
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "done_at" timestamptz
);
