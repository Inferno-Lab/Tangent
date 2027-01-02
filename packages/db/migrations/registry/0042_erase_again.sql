-- kind: backfill
-- Students erased before the erase reached everything (the log, requests, messages, files and accounts) have what was left cleared once.
-- A kind of its own, so a server of the older version cannot take it for a new erase, which needs two people.
INSERT INTO "job_queue" ("id", "school_id", "kind") SELECT 'job_again_' || "id", "id", 'retention.again' FROM "schools" WHERE "deleted_at" IS NULL AND "db_url_sealed" IS NOT NULL ON CONFLICT DO NOTHING;
