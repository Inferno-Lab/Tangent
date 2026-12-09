-- Proposed retention (not applied). Today nothing ever deletes from message_log or metrics_minute (no delete in apps/ or
-- packages/), so both grow for ever. This is the SQL a daily job_queue handler would run (a 'registry.retention' kind next
-- to the sweep in apps/api/src/school/sweep.service.ts), in small batches so each statement holds its locks briefly.
-- The periods are a policy decision for the owner, not a technical one; the values below are the proposal.

-- message_log: 13 months. The longest reader is ops.ts:722 (this month and the 11 before it). It also holds every
-- recipient's address and the message body, which the privacy notice should not have to promise to keep for ever.
-- Repeat until it deletes 0 rows:
delete from message_log where id in (
  select id from message_log where created_at < date_trunc('month', now()) - interval '13 months' limit 5000);

-- metrics_minute: 35 days. Its readers look back at most two days (schools.ts:127-128, releases.ts:221).
delete from metrics_minute where (at, school_slug) in (
  select at, school_slug from metrics_minute where at < now() - interval '35 days' limit 5000);

-- Validation after a run (both must return 0):
-- select count(*) from message_log where created_at < date_trunc('month', now()) - interval '13 months';
-- select count(*) from metrics_minute where at < now() - interval '35 days';
