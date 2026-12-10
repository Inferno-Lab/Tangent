-- kind: expand
-- Every key column compares byte by byte (COLLATE "C"), whatever locale the server was created with (docs/database-audit/stage3, C1).
-- Ids, keys, slugs and provider references are machine text: byte order changes no equality or uniqueness, but under a libc
-- locale (en_US.UTF-8 on many hosts, C.UTF-8 on dev) each comparison went through strcoll; a day's roll join measured 2-3.5x slower.
-- Names and other human text keep the database's collation. text to text is binary compatible, so no table is rewritten; the
-- indexes on these columns are rebuilt, 93 columns in 43 tables.
-- packages/db/src/collation.test.ts fails the build when a key column is added without COLLATE "C".
set local lock_timeout = '5s';

ALTER TABLE "actions"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C";
ALTER TABLE "blueprints"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "key" TYPE text COLLATE "C";
ALTER TABLE "builds"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C";
ALTER TABLE "cells"
  ALTER COLUMN "key" TYPE text COLLATE "C",
  ALTER COLUMN "connection_id" TYPE text COLLATE "C";
ALTER TABLE "change_requests"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C",
  ALTER COLUMN "school_slug" TYPE text COLLATE "C";
ALTER TABLE "compliance_items"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C";
ALTER TABLE "config_templates"
  ALTER COLUMN "id" TYPE text COLLATE "C";
ALTER TABLE "config_versions"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C";
ALTER TABLE "console_audit"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "entity_id" TYPE text COLLATE "C";
ALTER TABLE "console_otp"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "user_id" TYPE text COLLATE "C";
ALTER TABLE "console_sessions"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "user_id" TYPE text COLLATE "C";
ALTER TABLE "console_settings"
  ALTER COLUMN "key" TYPE text COLLATE "C";
ALTER TABLE "console_users"
  ALTER COLUMN "id" TYPE text COLLATE "C";
ALTER TABLE "deals"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "draft_id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C";
ALTER TABLE "error_reports"
  ALTER COLUMN "fingerprint" TYPE text COLLATE "C",
  ALTER COLUMN "school_slug" TYPE text COLLATE "C";
ALTER TABLE "flags"
  ALTER COLUMN "key" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C";
ALTER TABLE "import_runs"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C",
  ALTER COLUMN "batch_id" TYPE text COLLATE "C";
ALTER TABLE "incidents"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C";
ALTER TABLE "integration_connections"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C";
ALTER TABLE "integration_hook_events"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "connection_id" TYPE text COLLATE "C";
ALTER TABLE "integration_routes"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C",
  ALTER COLUMN "connection_id" TYPE text COLLATE "C",
  ALTER COLUMN "fallback_id" TYPE text COLLATE "C";
ALTER TABLE "integration_templates"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "connection_id" TYPE text COLLATE "C",
  ALTER COLUMN "message_key" TYPE text COLLATE "C",
  ALTER COLUMN "provider_template_id" TYPE text COLLATE "C",
  ALTER COLUMN "dlt_template_id" TYPE text COLLATE "C";
ALTER TABLE "invoice_payments"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "invoice_id" TYPE text COLLATE "C";
ALTER TABLE "invoices"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C";
ALTER TABLE "job_queue"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C";
ALTER TABLE "jobs"
  ALTER COLUMN "name" TYPE text COLLATE "C";
ALTER TABLE "message_log"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_slug" TYPE text COLLATE "C",
  ALTER COLUMN "message_key" TYPE text COLLATE "C",
  ALTER COLUMN "connection_id" TYPE text COLLATE "C",
  ALTER COLUMN "provider_message_id" TYPE text COLLATE "C";
ALTER TABLE "metrics_minute"
  ALTER COLUMN "school_slug" TYPE text COLLATE "C";
ALTER TABLE "migration_runs"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C";
ALTER TABLE "plans"
  ALTER COLUMN "key" TYPE text COLLATE "C";
ALTER TABLE "provision_runs"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C",
  ALTER COLUMN "blueprint_key" TYPE text COLLATE "C";
ALTER TABLE "releases"
  ALTER COLUMN "id" TYPE text COLLATE "C";
ALTER TABLE "restore_drills"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C";
ALTER TABLE "sandbox_files"
  ALTER COLUMN "key" TYPE text COLLATE "C";
ALTER TABLE "sandbox_messages"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_slug" TYPE text COLLATE "C";
ALTER TABLE "school_backups"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C",
  ALTER COLUMN "storage_key" TYPE text COLLATE "C";
ALTER TABLE "schools"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "slug" TYPE text COLLATE "C",
  ALTER COLUMN "plan" TYPE text COLLATE "C",
  ALTER COLUMN "cell" TYPE text COLLATE "C";
ALTER TABLE "support_sessions"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "school_id" TYPE text COLLATE "C";
ALTER TABLE "translations"
  ALTER COLUMN "lang" TYPE text COLLATE "C",
  ALTER COLUMN "surface" TYPE text COLLATE "C",
  ALTER COLUMN "key" TYPE text COLLATE "C";
ALTER TABLE "vault_files"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "item_id" TYPE text COLLATE "C";
ALTER TABLE "vault_items"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "owner_id" TYPE text COLLATE "C";
ALTER TABLE "vault_versions"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "item_id" TYPE text COLLATE "C";
ALTER TABLE "wizard_drafts"
  ALTER COLUMN "id" TYPE text COLLATE "C";
