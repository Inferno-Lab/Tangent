-- kind: expand
-- An erased school's address is free again: its record and what is kept by address (messages, errors, traffic) take a name of
-- their own, so a new school at that address starts clean. '~' is in no address a school can have.
UPDATE "message_log" x SET "school_slug" = s.slug || '~' || s.id FROM "schools" s WHERE s.deleted_at IS NOT NULL AND position('~' in s.slug) = 0 AND x.school_slug = s.slug;
--> statement-breakpoint
UPDATE "sandbox_messages" x SET "school_slug" = s.slug || '~' || s.id FROM "schools" s WHERE s.deleted_at IS NOT NULL AND position('~' in s.slug) = 0 AND x.school_slug = s.slug;
--> statement-breakpoint
UPDATE "error_reports" x SET "school_slug" = s.slug || '~' || s.id FROM "schools" s WHERE s.deleted_at IS NOT NULL AND position('~' in s.slug) = 0 AND x.school_slug = s.slug;
--> statement-breakpoint
UPDATE "metrics_minute" x SET "school_slug" = s.slug || '~' || s.id FROM "schools" s WHERE s.deleted_at IS NOT NULL AND position('~' in s.slug) = 0 AND x.school_slug = s.slug;
--> statement-breakpoint
UPDATE "change_requests" x SET "school_slug" = s.slug || '~' || s.id FROM "schools" s WHERE s.deleted_at IS NOT NULL AND position('~' in s.slug) = 0 AND x.school_slug = s.slug;
--> statement-breakpoint
UPDATE "schools" SET "slug" = "slug" || '~' || "id" WHERE "deleted_at" IS NOT NULL AND position('~' in "slug") = 0;
