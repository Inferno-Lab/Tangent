-- kind: expand
-- The vault: the founders' passwords, keys and secret files, every one sealed with SECRETS_KEY (only its kind, folder, dates and
-- owner are readable, for reminders), with each earlier version kept. The cockpit: payments towards Tangent's own invoices,
-- cancelled invoices and disputes, the reminders sent, and the sales tracker. Reminders remember the last one sent, so a
-- daily job that ran late still sends it once.
CREATE TABLE IF NOT EXISTS "vault_items" (
  "id" text PRIMARY KEY NOT NULL,
  "kind" text NOT NULL,
  "folder" text DEFAULT '' NOT NULL,
  "sealed" text NOT NULL,
  "expires_on" date,
  "rotate_days" integer,
  "owner_id" text REFERENCES "console_users"("id") ON DELETE SET NULL,
  "favorite" boolean DEFAULT false NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "secret_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "reminded_days" integer,
  "created_by" text NOT NULL,
  "updated_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "deleted_at" timestamp with time zone
);
CREATE TABLE IF NOT EXISTS "vault_versions" (
  "id" text PRIMARY KEY NOT NULL,
  "item_id" text NOT NULL REFERENCES "vault_items"("id") ON DELETE CASCADE,
  "version" integer NOT NULL,
  "sealed" text NOT NULL,
  "changed_by" text NOT NULL,
  "at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "vault_versions_item" ON "vault_versions" ("item_id", "version" DESC);
CREATE TABLE IF NOT EXISTS "vault_files" (
  "id" text PRIMARY KEY NOT NULL,
  "item_id" text NOT NULL REFERENCES "vault_items"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "mime" text NOT NULL,
  "size" integer NOT NULL,
  "sealed" text NOT NULL,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "vault_files_item" ON "vault_files" ("item_id");

CREATE TABLE IF NOT EXISTS "invoice_payments" (
  "id" text PRIMARY KEY NOT NULL,
  "invoice_id" text NOT NULL REFERENCES "invoices"("id") ON DELETE CASCADE,
  "amount" numeric(16,3) NOT NULL,
  "paid_on" date NOT NULL,
  "reference" text NOT NULL,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "invoice_payments_invoice" ON "invoice_payments" ("invoice_id");
-- An invoice marked paid before payments were recorded one by one is one payment of its whole amount.
INSERT INTO "invoice_payments" ("id", "invoice_id", "amount", "paid_on", "reference", "created_by")
SELECT 'ipy_' || "id", "id", "amount", coalesce("paid_on", "created_at"::date), coalesce("paid_ref", ''), 'migration'
FROM "invoices" WHERE "status" = 'paid' ON CONFLICT DO NOTHING;
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "cancelled_at" timestamp with time zone;
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "cancel_note" text;
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "dispute_note" text;
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "reminders" jsonb DEFAULT '[]'::jsonb NOT NULL;

CREATE TABLE IF NOT EXISTS "deals" (
  "id" text PRIMARY KEY NOT NULL,
  "school_name" text NOT NULL,
  "contact_name" text DEFAULT '' NOT NULL,
  "contact_email" text DEFAULT '' NOT NULL,
  "contact_phone" text DEFAULT '' NOT NULL,
  "country" text DEFAULT '' NOT NULL,
  "source" text DEFAULT '' NOT NULL,
  "students" integer DEFAULT 0 NOT NULL,
  "stage" text DEFAULT 'contact' NOT NULL,
  "next_step" text DEFAULT '' NOT NULL,
  "next_on" date,
  "plan" text DEFAULT '' NOT NULL,
  "modules" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "discount_pct" numeric(5,2) DEFAULT 0 NOT NULL,
  "notes" text DEFAULT '' NOT NULL,
  "lost_reason" text DEFAULT '' NOT NULL,
  "draft_id" text,
  "school_id" text,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "schools" ADD COLUMN IF NOT EXISTS "renewal_reminded" integer;

-- The school API's own registry login (tools/registry-api-role.sql) gets new tables by default: never these.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tangent_api') THEN
    REVOKE ALL ON "vault_items", "vault_versions", "vault_files", "invoice_payments", "deals" FROM tangent_api;
  END IF;
END $$;
