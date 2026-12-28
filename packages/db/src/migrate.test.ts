import { gzipSync } from 'node:zlib';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FILE_KINDS } from '@tangent/contracts';
import { ensureDatabase, startDevPostgres, type DevPostgres } from './dev.js';
import { loadMigrations, migrate, pendingMigrations } from './migrate.js';
import { backupDatabase, backupMigrations, bringForward, restoreDatabase } from './backup.js';
import { runIfDue } from './jobs.js';

let server: DevPostgres;
beforeAll(async () => {
  server = await startDevPostgres({ dataDir: path.join(mkdtempSync(path.join(tmpdir(), 'tangent-pg-')), 'data'), fresh: true, throwaway: true });
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe('migrations', () => {
  it('every migration file declares its kind', async () => {
    for (const set of ['school', 'registry'] as const) {
      const files = await loadMigrations(set);
      expect(files.length).toBeGreaterThan(0);
      for (const f of files) expect(['expand', 'backfill', 'contract']).toContain(f.kind);
    }
  });

  it('names only real migrations among those changed by the rename', async () => {
    const tags = new Set((await Promise.all((['school', 'registry'] as const).map(async (set) => (await loadMigrations(set)).filter((m) => m.ranAs).map((m) => `${set}/${m.tag}`)))).flat());
    expect(tags.size).toBe(6);
  });

  it('applies the school set once and is a no-op the second time', async () => {
    const url = await ensureDatabase(server.url, 'school_test_a');
    const pool = new pg.Pool({ connectionString: url, max: 2 });
    try {
      const first = await migrate(pool, 'school');
      expect(first.length).toBeGreaterThan(0);
      expect(await migrate(pool, 'school')).toEqual([]);
      expect(await pendingMigrations(pool, 'school')).toEqual([]);
      // A kind the code offers and the database refuses is an upload that fails for every school.
      const kinds = (await pool.query<{ d: string }>("select pg_get_constraintdef(oid) d from pg_constraint where conname = 'files_kind_check'")).rows[0]!.d;
      expect(FILE_KINDS.filter((k) => !kinds.includes(`'${k}'`))).toEqual([]);
      const { rows } = await pool.query("select count(*)::int as n from information_schema.tables where table_schema='public' and table_name in ('students','payments','settings')");
      expect(rows[0].n).toBe(3);
      // Money is exact in any currency's decimals (docs/one-shot-plan.md §3.9.8): never a float, never whole units only.
      const money = await pool.query<{ c: string; t: string }>(
        `select table_name || '.' || column_name c, data_type t from information_schema.columns where table_schema = 'public'
           and column_name ~ '(^|_)(amount|amounts|fee|fine|fines|refunded|price|cost|total|owed|paid|balance)$' and data_type <> 'numeric'
           and data_type not in ('jsonb', 'boolean', 'text', 'date', 'timestamp with time zone')
           -- Counts that happen to be called a total (photos in a zip), not money.
           and table_name || '.' || column_name not in ('photo_imports.total')`);
      expect(money.rows.map((r) => `${r.c}: ${r.t}`)).toEqual([]);
    } finally { await pool.end(); }
  });

  it('never runs a renumbered migration again, and keeps only today’s names', async () => {
    const pool = new pg.Pool({ connectionString: await ensureDatabase(server.url, 'school_test_renamed'), max: 2 });
    try {
      await migrate(pool, 'school');
      const files = await loadMigrations('school');
      const [last, prev] = [files.at(-1)!, files.at(-2)!];
      // A branch ran `last` under an older number, then was rebased: only the old name is recorded.
      await pool.query("update schema_migrations set tag = '0000_was_last' where tag = $1", [last.tag]);
      // And a dev database that already ran `prev` twice, under its old and new names (what renumbering did before).
      await pool.query("insert into schema_migrations (tag, kind, checksum) values ('0000_was_prev', $1, $2)", [prev.kind, prev.checksum]);
      expect(await migrate(pool, 'school')).toEqual([]);
      const tags = (await pool.query<{ tag: string }>('select tag from schema_migrations order by tag')).rows.map((r) => r.tag);
      expect(tags).toEqual(files.map((f) => f.tag));
    } finally { await pool.end(); }
  });

  it('never lets a delete take a school’s records or money with it', async () => {
    const pool = new pg.Pool({ connectionString: await ensureDatabase(server.url, 'school_test_keys'), max: 2 });
    try {
      await migrate(pool, 'school');
      const keys = (await pool.query<{ child: string; parent: string; rule: string; valid: boolean }>(
        `select conrelid::regclass::text child, confrelid::regclass::text parent, confdeltype rule, convalidated valid
           from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace`)).rows;
      // Promotion empties last year's classes and Setup may then delete one: only its configuration (timetable, bell times, scheduled reports) may go with it.
      expect(keys.filter((k) => k.parent === 'classes' && k.rule === 'c' && !['timetable_slots', 'period_times', 'report_schedules', 'class_subjects'].includes(k.child)).map((k) => k.child)).toEqual([]);
      // An invoice or a receipt is never removed by deleting the row it belongs to.
      expect(keys.filter((k) => ['fee_invoices', 'payments'].includes(k.child) && k.rule === 'c').map((k) => `${k.child} → ${k.parent}`)).toEqual([]);
      expect(keys.filter((k) => !k.valid).map((k) => `${k.child} → ${k.parent}`)).toEqual([]);
      // Every table has a primary key, but period_times, whose school-wide rows have no class by design.
      const noPk = await pool.query<{ t: string }>(`select c.relname t from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
        and c.relname <> 'period_times' and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'p')`);
      expect(noPk.rows.map((r) => r.t)).toEqual([]);
    } finally { await pool.end(); }
  });

  it('moves an existing school’s words into vocab.words and keeps the app languages it had, with Gujarati', async () => {
    const pool = new pg.Pool({ connectionString: await ensureDatabase(server.url, 'school_test_words'), max: 2 });
    try {
      await migrate(pool, 'school', { upTo: '0035_phones_e164' });
      await pool.query(`insert into meta (key, value) values ('seeded.mode', '"demo"') on conflict (key) do nothing`);
      await pool.query(`insert into settings (key, value, updated_by) values ('school.language', '"en"', 'x'), ('vocab.student', '"Pupil"', 'x'), ('vocab.class', '"Class"', 'x'), ('vocab.classes', '""', 'x')`);
      await migrate(pool, 'school');
      const v = Object.fromEntries((await pool.query<{ key: string; value: unknown }>('select key, value from settings')).rows.map((r) => [r.key, r.value]));
      expect(v['vocab.words']).toEqual({ en: { student: { one: 'Pupil' } } });
      expect(v['app.languages']).toEqual(['en', 'hi', 'gu', 'mr']);
      expect(Object.keys(v).filter((k) => /^vocab\.(student|class)/.test(k))).toEqual([]);
    } finally { await pool.end(); }
  });

  it('applies the registry set', async () => {
    const url = await ensureDatabase(server.url, 'registry_test');
    const pool = new pg.Pool({ connectionString: url, max: 2 });
    try {
      await migrate(pool, 'registry');
      const { rows } = await pool.query("select count(*)::int as n from information_schema.tables where table_name='schools'");
      expect(rows[0].n).toBe(1);
      // Two servers checking the same job at once: exactly one runs it, and nobody runs it again until it is due.
      let runs = 0;
      const job = () => runIfDue(pool, 'backups', 60_000, async () => { runs++; });
      expect((await Promise.all([job(), job()])).filter(Boolean)).toHaveLength(1);
      expect(await job()).toBe(false);
      await pool.query("update jobs set last_run_at = now() - interval '2 minutes'");
      expect(await job()).toBe(true);
      expect(runs).toBe(2);
    } finally { await pool.end(); }
  });

  it('refuses a database name that is not safe', async () => {
    await expect(ensureDatabase(server.url, 'x; drop database postgres')).rejects.toThrow(/Unsafe/);
  });
});

describe('backups', () => {
  it('puts a school back exactly as it was, dates and JSON included', async () => {
    const pool = new pg.Pool({ connectionString: await ensureDatabase(server.url, 'school_backup'), max: 2 });
    try {
      await migrate(pool, 'school');
      await pool.query("insert into academic_years (id, label, starts_on, ends_on, current) values ('ay1', '2026-27', '2026-04-01', '2027-03-31', true)");
      await pool.query("insert into classes (id, year_id, name, grade, section) values ('c8a', 'ay1', 'Class 8 A', 8, 'A')");
      await pool.query("insert into students (id, admission_no, name, class_id, dob) values ('s1', '2026/0501', 'Tara Joshi', 'c8a', '2013-05-02'), ('s2', '2026/0502', 'Vir Joshi', 'c8a', '2015-01-31')");
      await pool.query(`insert into settings (key, value) values ('notify.rules', '{"fees.reminder":{"sms":true}}')`);
      // A title's trigger makes its copies; a restore puts the saved copies back and must not make them again.
      await pool.query("insert into library_books (id, title, copies) values ('bk1', 'Malgudi Days', 2)");
      const snap = async () => (await pool.query("select (select json_agg(s order by id) from students s) st, (select json_agg(c) from classes c) cl, (select json_agg(a) from academic_years a) ay, (select value from settings where key = 'notify.rules') rules, (select json_agg(c order by accession) from library_copies c) cp")).rows[0];
      const before = await snap();
      const gz = await backupDatabase(pool);
      await pool.query("delete from students where id = 's2'");
      await pool.query("update classes set name = 'Renamed'");
      await pool.query("delete from settings");
      expect((await snap()).st).toHaveLength(1);
      const r = await restoreDatabase(pool, gz);
      expect(r.rows).toBeGreaterThanOrEqual(5);
      expect(await snap()).toEqual(before);
      expect(before.cp).toHaveLength(2);
      // The trigger is on again after the restore: a new title still gets its copies.
      await pool.query("insert into library_books (id, title, copies) values ('bk2', 'Swami and Friends', 1)");
      expect((await pool.query("select count(*)::int n from library_copies where book_id = 'bk2'")).rows[0].n).toBe(1);
      await pool.query("delete from library_books where id = 'bk2'");
      // Backups taken before the streaming format still come back.
      const migrations = (await pool.query('select tag from schema_migrations order by tag')).rows.map((m) => m.tag);
      const v1 = gzipSync(JSON.stringify({ version: 1, migrations, tables: { academic_years: before.ay, classes: before.cl, students: before.st } }));
      await pool.query("delete from students where id = 's2'");
      await restoreDatabase(pool, v1);
      expect((await snap()).st).toEqual(before.st);
    } finally {
      await pool.end();
    }
  });

  it('brings a backup from before a later migration forward, so it still restores after a deploy', async () => {
    const all = (await loadMigrations('school')).map((m) => m.tag);
    const old = new pg.Pool({ connectionString: await ensureDatabase(server.url, 'school_old'), max: 2 });
    const scratch = new pg.Pool({ connectionString: await ensureDatabase(server.url, 'school_scratch'), max: 2 });
    const live = new pg.Pool({ connectionString: await ensureDatabase(server.url, 'school_live'), max: 2 });
    try {
      await migrate(old, 'school', { upTo: all.at(-3) });
      await old.query("insert into academic_years (id, label, starts_on, ends_on, current) values ('ay1', '2026-27', '2026-04-01', '2027-03-31', true)");
      await old.query("insert into classes (id, year_id, name, grade, section) values ('c8a', 'ay1', 'Class 8 A', 8, 'A')");
      await old.query("insert into students (id, admission_no, name, class_id, dob) values ('s1', '2026/0501', 'Tara Joshi', 'c8a', '2013-05-02')");
      const gz = await backupDatabase(old);
      expect(await backupMigrations(gz)).toEqual(all.slice(0, -2));
      await migrate(live, 'school');
      await expect(restoreDatabase(live, gz)).rejects.toThrow(/different version/);
      await restoreDatabase(live, await bringForward(gz, scratch, all));
      expect((await live.query('select name from students')).rows).toEqual([{ name: 'Tara Joshi' }]);
      await expect(bringForward(gz, scratch, all.slice(0, 2))).rejects.toThrow(/newer or different/);
    } finally {
      await Promise.all([old.end(), scratch.end(), live.end()]);
    }
  // Three whole migration runs, longer with each new migration: past 60 s when the other packages test beside it.
  }, 180_000);
});
