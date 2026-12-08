-- kind: expand
-- The Test inbox shows an email as it would arrive: who it is from (the school's name, colour and contact) beside its text.
ALTER TABLE "sandbox_messages" ADD COLUMN IF NOT EXISTS "mail" jsonb;
