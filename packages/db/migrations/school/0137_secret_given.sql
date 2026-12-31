-- kind: expand
-- When the school itself made this person's password or PIN and handed it over (security.schoolGivesSecrets).
alter table users add column secret_given_at timestamptz;
