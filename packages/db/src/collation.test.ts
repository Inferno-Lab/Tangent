import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureDatabase, startDevPostgres, type DevPostgres } from './dev.js';
import { migrate, type MigrationSet } from './migrate.js';

// Key columns compare byte by byte on every server (school 0092, registry 0030): a key is a primary or foreign key column, or a
// text column named like one. A new one added without COLLATE "C" falls back to the server's locale and slows every join on it.
const KEY_NAME = '(^id$|_id$|_ids$|^key$|_key$|^slug$|_slug$|^signature$)';

let server: DevPostgres;
beforeAll(async () => {
  server = await startDevPostgres({ dataDir: path.join(mkdtempSync(path.join(tmpdir(), 'tangent-pg-')), 'data'), fresh: true, throwaway: true });
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe.each(['school', 'registry'] as MigrationSet[])('%s key columns', (set) => {
  it('all compare in COLLATE "C"', async () => {
    const pool = new pg.Pool({ connectionString: await ensureDatabase(server.url, `collation_${set}`), max: 2 });
    try {
      await migrate(pool, set);
      const { rows } = await pool.query<{ col: string; coll: string }>(
        `select c.relname || '.' || a.attname as col, coalesce(co.collname, 'default') as coll
         from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
         left join pg_collation co on co.oid = a.attcollation and a.attcollation <> 100
         where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'schema_migrations' and a.attnum > 0 and not a.attisdropped
           and a.atttypid in ('text'::regtype, 'text[]'::regtype)
           and (a.attname ~ $1 or exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype in ('p', 'f') and a.attnum = any(k.conkey)))
         order by 1`, [KEY_NAME]);
      expect(rows.length).toBeGreaterThan(50);
      expect(rows.filter((r) => r.coll !== 'C').map((r) => r.col)).toEqual([]);
    } finally { await pool.end(); }
  });
});

describe('roll numbers', () => {
  it('sort as numbers, not as text', async () => {
    const pool = new pg.Pool({ connectionString: await ensureDatabase(server.url, 'collation_rolls'), max: 2 });
    try {
      await migrate(pool, 'school');
      const { rows } = await pool.query<{ r: string }>(
        `select r from unnest(array['10', '2', '1', '12A', '9']::text[]) r order by r collate "default"`);
      expect(rows.map((x) => x.r)).not.toEqual(['1', '2', '9', '10', '12A']);
      const sorted = await pool.query<{ r: string }>(
        `with v(r) as (select unnest(array['10', '2', '1', '12A', '9']::text[])) select r::text from v order by (r collate "numeric")`);
      expect(sorted.rows.map((x) => x.r)).toEqual(['1', '2', '9', '10', '12A']);
      const col = await pool.query<{ coll: string }>(
        "select co.collname coll from pg_attribute a join pg_collation co on co.oid = a.attcollation where a.attrelid = 'students'::regclass and a.attname = 'roll_no'");
      expect(col.rows[0]?.coll).toBe('numeric');
    } finally { await pool.end(); }
  });
});
