-- kind: contract
-- The console is read in English only (AGENTS.md, 12 December 2026): it is no longer a surface the Languages page translates,
-- so the translations kept for it are dropped. Nothing reads them any more.
DELETE FROM "translations" WHERE "surface" = 'console';
