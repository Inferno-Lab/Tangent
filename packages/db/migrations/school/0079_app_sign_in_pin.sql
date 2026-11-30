-- kind: expand
-- Signing in to the app with a 6-digit PIN, where Tangent sets the school's app to PINs (app.signIn): kept hashed like a
-- password, with its own count of wrong tries (ten and the PIN stops working until it is set again after a one-time code).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "pin_hash" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "pin_failed" integer NOT NULL DEFAULT 0;
