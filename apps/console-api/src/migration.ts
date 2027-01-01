import { Body, Controller, Get, Header, HttpCode, Inject, Injectable, Param, Patch, Post, type OnModuleInit } from '@nestjs/common';
import { activeFeatures, activeModules } from '@tangent/config-engine';
import { fmtMoney, IMPORT_KINDS, ImportInput, type ImportRunRow, ReadinessMark, importKind, type EntitlementDoc, type ImportBatchRow, type ImportPreview, type MigrationView, type UploadRow, type ActionRow, tx } from '@tangent/contracts';
import { commitImport, exportAll, listBatches, newId, pg, previewImport, readTable, templateXlsx, undoBatch } from '@tangent/db';
import { ApiError, ZodPipe, alert, notFound } from '@tangent/nest-kit';
import { z } from 'zod';
import { importsSaid, type Registry } from '@tangent/tenancy';
import { Actions } from './actions.js';
import { Db, Me, Needs, type ConsoleUser } from './core.js';
import { ENV, type Env } from './env.js';
import { withSchoolDb } from './school-db.js';
import { REGISTRY } from './tokens.js';

const n = async (pool: pg.Pool, sql: string) => Number((await pool.query<{ n: string }>(sql)).rows[0]!.n);
/** An import this big runs in the background: the page does not wait for it, and the console shows it running, then done. */
const BIG_ROWS = 2000;
const BIG_BYTES = 1024 * 1024;

/** Tangent's onboarding team moves a school in: files in, checked, imported as batches that add up, and undone if wrong. */
@Injectable()
export class Migration implements OnModuleInit {
  private readonly queue = new Map<string, Promise<unknown>>();
  constructor(private readonly db: Db, private readonly actions: Actions, @Inject(ENV) private readonly env: Env, @Inject(REGISTRY) private readonly registry: Registry) {}

  onModuleInit(): void {
    // A run lives in the server that started it, so one still marked running when a server starts died with the last one (a
    // deploy, a crash): it is failed at once so its row stops saying Running and it can be run again. Its transaction rolled back.
    // ponytail: assumes one server runs imports; with several, record which server owns a run and fail only the dead one's.
    void this.db.pool.query("update import_runs set status = 'failed', error = 'The server restarted while it ran. Run it again.', done_at = now() where status = 'running'").catch(() => undefined);
    // Go live is the end of moving in: the school's Moving in page closes and the day is kept. Only with every item green.
    // A school's every record leaves Tangent only once a second person agrees (the rule is in Console settings); then the one
    // who asked downloads it for a day.
    this.actions.handle('school.export', async () => 'Approved: download it from the school’s Data tab within a day.');
    this.actions.handle('school.golive', async (schoolId, _params, by) => {
      const r = (await this.db.pool.query<{ name: string; slug: string; status: string; went_live_at: Date | null }>('select name, slug, status, went_live_at from schools where id = $1 and deleted_at is null', [schoolId])).rows[0];
      if (!r) throw new Error('That school is gone.');
      if (r.went_live_at) return `${r.name} went live on ${r.went_live_at.toISOString().slice(0, 10)} already.`;
      if (r.status !== 'live') throw new Error(`${r.name} is ${r.status}: it must be running before it goes live.`);
      const open = (await this.view(schoolId)).readiness.filter((x) => !x.done);
      if (open.length) throw new Error(`Not ready: ${open.map((x) => x.label.toLowerCase()).join('; ')}.`);
      await this.db.pool.query('update schools set went_live_at = now() where id = $1', [schoolId]);
      this.registry.invalidate(r.slug);
      await this.db.audit(by, 'school.went_live', 'school', schoolId, {});
      return `${r.name} is live. Its Moving in page has closed; records are added from each page now.`;
    });
  }

  private async school(id: string): Promise<{ entitlement: EntitlementDoc; kinds: string[]; checklist: Record<string, unknown>; modules: Set<string> }> {
    const r = (await this.db.pool.query<{ entitlement: EntitlementDoc; checklist: Record<string, unknown> }>('select entitlement, checklist from schools where id = $1 and deleted_at is null', [id])).rows[0];
    if (!r) throw notFound('That school');
    const mods = activeModules(r.entitlement);
    const modules = new Set(['core', ...mods, ...activeFeatures(r.entitlement, mods)]);
    return { entitlement: r.entitlement, kinds: IMPORT_KINDS.filter((k) => modules.has(k.module)).map((k) => k.key), checklist: r.checklist ?? {}, modules };
  }

  /** Go-live items the data cannot show (kept with the school's console checklist), and the old system's dues total. */
  async mark(user: ConsoleUser, id: string, m: ReadinessMark): Promise<MigrationView> {
    await this.school(id);
    const value = m.key === 'old_dues' ? m.amount : m.done;
    await this.db.pool.query("update schools set checklist = checklist || jsonb_build_object($2::text, $3::jsonb) where id = $1", [id, `golive.${m.key}`, JSON.stringify(value)]);
    await this.db.audit(user.email, 'migration.readiness', 'school', id, { key: m.key, value });
    return this.view(id);
  }

  private with<T>(id: string, fn: (pool: pg.Pool) => Promise<T>): Promise<T> {
    return withSchoolDb(this.db, this.env.SECRETS_KEY, id, fn);
  }

  private async kindFor(id: string, kind: string): Promise<{ entitlement: EntitlementDoc }> {
    const s = await this.school(id);
    if (!importKind(kind)) throw notFound('That kind of import');
    if (!s.kinds.includes(kind)) throw new ApiError('validation', tx('This school’s plan does not include {p0}. Change it on the school’s Plan and modules tab first.', { p0: importKind(kind)!.label.toLowerCase() }));
    return s;
  }

  async view(id: string): Promise<MigrationView> {
    const s = await this.school(id);
    return this.with(id, async (pool) => {
      const [batches, uploads, students, staff, staffInvited, classes, year, orphans, families, invited, signed, dues] = await Promise.all([
        listBatches(pool).then(importsSaid), this.uploads(pool),
        n(pool, "select count(*) n from students where status = 'active'"), n(pool, "select count(*) n from users where kind = 'staff' and status = 'active'"),
        n(pool, "select count(*) n from users where kind = 'staff' and status = 'active' and (invited_at is not null or password_hash is not null)"),
        n(pool, 'select count(*) n from classes'), n(pool, 'select count(*) n from academic_years where current'),
        n(pool, "select count(*) n from students s where s.status = 'active' and not exists (select 1 from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = s.id and sg.is_primary and g.phone is not null)"),
        n(pool, "select count(distinct sg.guardian_id) n from students s join student_guardians sg on sg.student_id = s.id and sg.is_primary where s.status = 'active'"),
        n(pool, "select count(distinct g.id) n from students s join student_guardians sg on sg.student_id = s.id and sg.is_primary join guardians g on g.id = sg.guardian_id join users u on u.id = g.user_id where s.status = 'active' and u.invited_at is not null"),
        n(pool, "select count(distinct g.id) n from students s join student_guardians sg on sg.student_id = s.id and sg.is_primary join guardians g on g.id = sg.guardian_id join users u on u.id = g.user_id where s.status = 'active' and u.last_login_at is not null"),
        n(pool, 'select count(*) n from fee_invoices'),
      ]);
      const [slots, outstanding] = await Promise.all([
        n(pool, 'select count(*) n from live_slots'),
        n(pool, 'select coalesce(sum(invoice_owed(i)), 0) n from fee_invoices i'),
      ]);
      const oldDues = typeof s.checklist['golive.old_dues'] === 'number' ? (s.checklist['golive.old_dues'] as number) : null;
      const ticked = (k: string) => s.checklist[`golive.${k}`] === true;
      const fees = s.kinds.includes('fee_dues');
      // Amounts in the school's own currency and way of writing them.
      const cur = (await this.db.pool.query<{ currency: string; locale: string }>('select currency, locale from schools where id = $1', [id])).rows[0];
      const owed = (n: number) => fmtMoney(n, cur?.currency, cur?.locale);
      const readiness = [
        { key: 'structure', label: 'The year and its classes are set up', done: year > 0 && classes > 0, detail: `${classes} classes${year ? '' : ', no current year'}` },
        { key: 'staff', label: 'Staff are in', done: staff > 1, detail: `${staff} staff` },
        { key: 'students', label: 'Every student has a family who can sign in', done: students > 0 && orphans === 0, detail: orphans ? `${orphans} students have no guardian phone` : `${students} students, ${families} families` },
        // Reconciled to the rupee: what is still owed here against the old system's own dues report.
        ...(fees ? [{ key: 'fees', label: 'Opening fee dues are in and match the old system', done: dues > 0 && oldDues !== null && outstanding === oldDues,
          detail: oldDues === null ? `${owed(outstanding)} owed here; type the old system’s total to compare` : outstanding === oldDues ? `${owed(outstanding)}, the same as the old system` : `${owed(outstanding)} here, ${owed(oldDues)} in the old system` }] : []),
        ...(s.modules.has('timetable') ? [{ key: 'timetable', label: 'The timetable is in', done: slots > 0, detail: `${slots} lessons a week` }] : []),
        { key: 'config_reviewed', label: 'Tangent has reviewed the school’s configuration', done: ticked('config_reviewed'), detail: ticked('config_reviewed') ? 'Done' : 'Not yet', manual: true },
        { key: 'staff_trained', label: 'The school’s staff are trained', done: ticked('staff_trained'), detail: ticked('staff_trained') ? 'Done' : 'Not yet', manual: true },
        { key: 'staff_invited', label: 'Staff have their invites', done: staff > 0 && staffInvited === staff, detail: `${staffInvited} of ${staff}` },
        { key: 'families_invited', label: 'Families are invited', done: families > 0 && invited === families, detail: `${invited} of ${families}` },
        { key: 'families_in', label: 'Most families have signed in', done: families > 0 && signed / families >= 0.8, detail: `${signed} of ${families}` },
      ];
      return { kinds: IMPORT_KINDS.filter((k) => s.kinds.includes(k.key)), batches, runs: await this.runs(id), uploads, readiness, dues: fees ? { outstanding, oldSystem: oldDues } : undefined, students, studentLimit: s.entitlement.limits.students };
    });
  }

  private async uploads(pool: pg.Pool): Promise<UploadRow[]> {
    const { rows } = await pool.query<{ id: string; file_name: string; note: string; rows: number; uploaded_by: string; at: Date; status: UploadRow['status']; batch_id: string | null; set_aside_reason: string }>(
      'select id, file_name, note, rows, uploaded_by, at, status, batch_id, set_aside_reason from import_uploads order by at desc limit 200');
    return rows.map((r) => ({ id: r.id, fileName: r.file_name, note: r.note, rows: r.rows, uploadedBy: r.uploaded_by, at: r.at.toISOString(), status: r.status, batchId: r.batch_id, setAsideReason: r.set_aside_reason ?? '' }));
  }

  async upload(id: string, uploadId: string): Promise<{ fileName: string; content: string }> {
    return this.with(id, async (pool) => {
      const r = (await pool.query<{ file_name: string; content: string }>('select file_name, content from import_uploads where id = $1', [uploadId])).rows[0];
      if (!r) throw notFound('That file');
      if (!r.content) throw new ApiError('conflict', 'This file is gone: it was cleared when past students were erased.');
      return { fileName: r.file_name, content: r.content };
    });
  }

  async setAside(id: string, uploadId: string, by: string, reason: string): Promise<UploadRow[]> {
    return this.with(id, async (pool) => {
      const r = (await pool.query<{ status: string }>('select status from import_uploads where id = $1', [uploadId])).rows[0];
      if (!r) throw notFound('That file');
      if (r.status === 'new' && reason.trim().length < 3) throw new ApiError('validation', 'Say why, so the school knows what to send instead.', { fields: { reason: 'Say why.' } });
      await pool.query("update import_uploads set status = case when status = 'set_aside' then 'new' else 'set_aside' end, set_aside_reason = case when status = 'set_aside' then '' else $2 end where id = $1 and status <> 'imported'", [uploadId, reason.trim()]);
      await this.db.audit(by, 'import.file_set_aside', 'school', id, { uploadId, reason });
      return this.uploads(pool);
    });
  }

  async preview(id: string, input: ImportInput): Promise<ImportPreview> {
    await this.kindFor(id, input.kind);
    return this.with(id, (pool) => previewImport(pool, input));
  }

  /**
   * Small imports apply at once; a big one starts in the background and its run is returned instead. Any number can be started:
   * the engine's lock in the school's database runs them one after another, in the order they came. While one is running a
   * small one goes to the background too, so the request never waits on the lock.
   */
  async commit(id: string, input: ImportInput, by: string): Promise<ImportBatchRow | { run: ImportRunRow }> {
    await this.kindFor(id, input.kind);
    // A big file is not read here just to count it (a whole extra pass in the request): its run says how many rows once done.
    const big = (input.csv?.length ?? 0) > BIG_BYTES;
    const rows = input.rows?.length ?? (big ? 0 : (() => { try { return Math.max(0, readTable(input.csv ?? '').length - 1); } catch { return 0; } })());
    const busy = (await this.db.pool.query("select 1 from import_runs where school_id = $1 and status = 'running'", [id])).rowCount;
    if (!busy && !big && rows <= BIG_ROWS) return this.commitNow(id, input, by);
    const runId = newId('run');
    await this.db.pool.query('insert into import_runs (id, school_id, kind, file_name, rows, by) values ($1,$2,$3,$4,$5,$6)', [runId, id, input.kind, input.fileName, rows, by]);
    // Runs take their turn in the order they came: each school's wait behind the last one (one process serves the console).
    // A run whose end cannot be written is marked failed, never left running for ever.
    const turn = (this.queue.get(id) ?? Promise.resolve())
      .then(() => this.commitNow(id, input, by))
      .then((b) => this.db.pool.query("update import_runs set status = 'done', batch_id = $2, created = $3, updated = $4, skipped = $5, rows = greatest(rows, $3::int + $4::int + $5::int), done_at = now() where id = $1", [runId, b.id, b.created, b.updated, b.skipped]))
      .catch((e: Error) => this.db.pool.query("update import_runs set status = 'failed', error = $2, done_at = now() where id = $1", [runId, e.message.slice(0, 500)]))
      .catch(() => undefined);
    this.queue.set(id, turn);
    void turn.then(() => { if (this.queue.get(id) === turn) this.queue.delete(id); });
    return { run: (await this.runs(id)).find((r) => r.id === runId)! };
  }

  async runs(id: string): Promise<ImportRunRow[]> {
    const { rows } = await this.db.pool.query('select * from import_runs where school_id = $1 order by started_at desc limit 20', [id]);
    return rows.map((r) => ({ id: r.id, kind: r.kind, fileName: r.file_name, rows: r.rows, status: r.status, created: r.created, updated: r.updated, skipped: r.skipped, error: r.error, by: r.by,
      startedAt: r.started_at.toISOString(), doneAt: r.done_at?.toISOString() ?? null }));
  }

  private async commitNow(id: string, input: ImportInput, by: string): Promise<ImportBatchRow> {
    const s = await this.kindFor(id, input.kind);
    return this.with(id, async (pool) => {
      if (input.kind === 'students') {
        const p = await previewImport(pool, input);
        const total = (await n(pool, "select count(*) n from students where status = 'active'")) + p.counts.create;
        if (total > s.entitlement.limits.students) throw new ApiError('validation', tx('This takes the school to {total, plural, one {# student} other {# students}}; its plan allows {students}. Raise the limit on the Plan and modules tab first.', { total, students: s.entitlement.limits.students }));
      }
      const batch = await commitImport(pool, input, by);
      await this.db.pool.query('update schools set students_count = $2 where id = $1', [id, await n(pool, "select count(*) n from students where status = 'active'")]);
      await this.db.audit(by, 'import.committed', 'school', id, { kind: input.kind, file: input.fileName, created: batch.created, updated: batch.updated, skipped: batch.skipped });
      return batch;
    });
  }

  async undo(id: string, batchId: string, by: string): Promise<ImportBatchRow[]> {
    // A running import becomes the newest batch; undoing under it would wait on its lock, then undo what is no longer the newest.
    if ((await this.db.pool.query("select 1 from import_runs where school_id = $1 and status = 'running'", [id])).rowCount) throw new ApiError('conflict', tx('Undo once the imports running now have finished.'));
    return this.with(id, async (pool) => {
      await undoBatch(pool, batchId);
      await pool.query("update import_uploads set status = 'new', batch_id = null where batch_id = $1", [batchId]);
      await this.db.pool.query('update schools set students_count = $2 where id = $1', [id, await n(pool, "select count(*) n from students where status = 'active'")]);
      await this.db.audit(by, 'import.undone', 'school', id, { batchId });
      return importsSaid(await listBatches(pool));
    });
  }

  requestExport(me: ConsoleUser, id: string): Promise<ActionRow> {
    return this.actions.request(me, { action: 'school.export', schoolId: id, params: {}, dryRun: false });
  }

  async exportAll(id: string, by: string): Promise<Buffer> {
    if (!(await this.actions.exportGrant(id, by))) throw new ApiError('forbidden', 'Ask to download it first: a second person approves it in Approvals.');
    const s = await this.school(id);
    const zip = await this.with(id, (pool) => exportAll(pool, s.kinds));
    await this.db.audit(by, 'school.exported', 'school', id);
    const name = (await this.db.pool.query<{ name: string }>('select name from schools where id = $1', [id])).rows[0]?.name ?? id;
    alert(`Console: ${by} downloaded every record of ${name}.`);
    return zip;
  }

}

@Controller('console/v1/schools/:id/import')
export class MigrationController {
  constructor(private readonly migration: Migration) {}

  @Get() @Needs('schools.read')
  view(@Param('id') id: string): Promise<MigrationView> {
    return this.migration.view(id);
  }

  @Patch('readiness') @Needs('schools.configure')
  mark(@Me() me: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(ReadinessMark)) body: ReadinessMark): Promise<MigrationView> {
    return this.migration.mark(me, id, body);
  }

  /** The kind's template as an .xlsx with dropdowns (CSV still imports; this is the friendlier sheet to fill). */
  @Get('template/:kind') @Needs('schools.read') @Header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  template(@Param('kind') kind: string): Buffer {
    if (!importKind(kind)) throw notFound('That kind of import');
    return templateXlsx(kind);
  }

  @Get('uploads/:uploadId') @Needs('schools.read')
  upload(@Param('id') id: string, @Param('uploadId') uploadId: string): Promise<{ fileName: string; content: string }> {
    return this.migration.upload(id, uploadId);
  }

  @Post('uploads/:uploadId/set-aside') @HttpCode(200) @Needs('schools.configure')
  setAside(@Me() me: ConsoleUser, @Param('id') id: string, @Param('uploadId') uploadId: string, @Body(new ZodPipe(z.object({ reason: z.string().max(200).default('') }))) b: { reason: string }): Promise<UploadRow[]> {
    return this.migration.setAside(id, uploadId, me.email, b.reason);
  }

  @Post('preview') @HttpCode(200) @Needs('schools.configure')
  preview(@Param('id') id: string, @Body(new ZodPipe(ImportInput)) body: ImportInput): Promise<ImportPreview> {
    return this.migration.preview(id, body);
  }

  @Post('commit') @HttpCode(200) @Needs('schools.configure')
  commit(@Me() me: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(ImportInput)) body: ImportInput): Promise<ImportBatchRow | { run: ImportRunRow }> {
    return this.migration.commit(id, body, me.email);
  }

  @Post('batches/:batchId/undo') @HttpCode(200) @Needs('schools.configure')
  undo(@Me() me: ConsoleUser, @Param('id') id: string, @Param('batchId') batchId: string): Promise<ImportBatchRow[]> {
    return this.migration.undo(id, batchId, me.email);
  }

  /** Asks to download every record of the school: done at once when the rules allow it, else it waits in Approvals. */
  @Post('export/request') @HttpCode(200) @Needs('schools.configure')
  requestExport(@Me() me: ConsoleUser, @Param('id') id: string): Promise<ActionRow> {
    return this.migration.requestExport(me, id);
  }

  @Get('export') @Needs('schools.configure') @Header('content-type', 'application/zip') @Header('content-disposition', 'attachment; filename="school-export.zip"')
  exportAll(@Me() me: ConsoleUser, @Param('id') id: string): Promise<Buffer> {
    return this.migration.exportAll(id, me.email);
  }

}
