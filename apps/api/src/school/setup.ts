import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Put } from '@nestjs/common';
import { SETUP_KINDS, SetupSave, importKind, schoolCountry, schoolToday, schoolZone, tx, type SetupSection } from '@tangent/contracts';
import { commitImport, exportRows, previewImport } from '@tangent/db';
import { maySetUp } from '@tangent/config-engine';
import { ApiError, ZodPipe, forbidden, notFound } from '@tangent/nest-kit';
import { Core, CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { AuditService, SettingsService } from './support.js';
import { HubService } from './hub.service.js';
import { billFee, feeOf } from './billing.js';

// `kept`: what to say when the row is held by its records rather than by people still in it (`peopleIn` finds those people:
// a delete blocked by several keys reports whichever fires first, and that order changes whenever a key is made again).
const REMOVE: Record<string, { sql: string; inUse: string; kept?: string; peopleIn?: string }> = {
  years: { sql: 'delete from academic_years where id = $1', inUse: tx('Classes still belong to this year. Move them to another year first.'),
    kept: tx('This year keeps its fees and results, so it stays.'), peopleIn: 'select 1 from classes where year_id = $1 limit 1' },
  terms: { sql: 'delete from terms where id = $1', inUse: tx('Something still uses this term.') },
  holidays: { sql: "delete from events where id = $1 and kind = 'holiday'", inUse: tx('Something still uses this holiday.') },
  classes: { sql: 'delete from classes where id = $1', inUse: tx('Students are still in this class. Move them to another class first.'),
    kept: tx('This class keeps its attendance, marks and homework, so it stays with its year.'), peopleIn: 'select 1 from students where class_id = $1 limit 1' },
  subjects: { sql: 'delete from subjects where id = $1', inUse: tx('The timetable, homework, exams or syllabus still use this subject.') },
  class_subjects: { sql: 'delete from class_subjects where id = $1', inUse: '' },
  options: { sql: 'delete from option_choices where id = $1', inUse: '' },
  periods: { sql: "delete from periods where idx::text = $1", inUse: tx('The timetable still uses this period. Move those lessons first.') },
  fee_structures: { sql: 'delete from fee_structures where id = $1', inUse: tx('Something still uses this fee.') },
};
const LOCKED: Record<string, string> = {
  'calendar.schoolEdits': tx('Tangent keeps your years, terms and holidays. Ask Tangent to change them.'),
  'classes.schoolEdits': tx('Tangent keeps your classes, subjects and periods. Ask Tangent to change them.'),
  'feeStructures.schoolEdits': tx('Tangent keeps your fee structures. Ask Tangent to change them.'),
};

/** Classes and calendar: the school edits its own structure through the import engine, so a typed row gets the same checks (and undo) as a file. */
@Injectable()
export class SetupService {
  constructor(private readonly audit: AuditService, private readonly settings: SettingsService, private readonly hubs: HubService) {}

  /**
   * The country's public holidays in the current school year (which may span two calendar years), from the Public holidays
   * connection, each marked when the school already has a holiday that day. The school picks which to add (Year → Holidays).
   */
  async publicHolidays(t: TenantCtx): Promise<{ date: string; name: string; have: boolean }[]> {
    const country = schoolCountry();
    if (!country) throw new ApiError('validation', tx('Set the school’s country first (School profile).'));
    const y = (await t.pool.query<{ s: string; e: string }>('select starts_on::text s, ends_on::text e from academic_years where current limit 1')).rows[0];
    const today = schoolToday();
    const [from, to] = y ? [y.s, y.e] : [`${today.slice(0, 4)}-01-01`, `${today.slice(0, 4)}-12-31`];
    const r = await this.hubs.hub.resolve('holidays', t.info.id, t.info.slug).catch(() => null);
    if (!r?.adapter.holidays) throw new ApiError('school_unavailable', tx('Public holidays are not connected for this school yet. Ask Tangent to connect them (Integrations → Public holidays).'));
    const years = [...new Set([Number(from.slice(0, 4)), Number(to.slice(0, 4))])];
    const found = (await Promise.all(years.map((n) => r.adapter.holidays!(r.ctx, country, n)))
      .catch((e: Error) => { throw new ApiError('school_unavailable', tx('The public holidays could not be read: {message}', { message: e.message })); })).flat();
    const have = new Set((await t.pool.query<{ d: string }>("select (starts_at at time zone $1)::date::text d from events where kind = 'holiday'", [schoolZone()])).rows.map((x) => x.d));
    const seen = new Set<string>();
    return found.filter((h) => h.date >= from && h.date <= to && !seen.has(`${h.date}|${h.name}`) && seen.add(`${h.date}|${h.name}`))
      .sort((a, b) => a.date.localeCompare(b.date)).map((h) => ({ ...h, have: have.has(h.date) }));
  }

  async sections(t: TenantCtx): Promise<SetupSection[]> {
    const { modules, features } = await this.settings.effective(t);
    const out: SetupSection[] = [];
    for (const s of SETUP_KINDS) {
      const kind = importKind(s.key)!;
      if (kind.module !== 'core' && !modules.includes(kind.module) && !features.includes(kind.module)) continue;
      const rows = (await exportRows(t.pool, s.key)) as SetupSection['rows'];
      out.push({ kind: s.key, label: kind.label, locked: (await this.settings.value<boolean>(t, s.lock, true)) === false, columns: kind.columns, rows });
    }
    return out;
  }

  /** A part of setup the person may change: the school's calendar and classes with setup.write, a module's own with its setup permission (fees.setup). */
  private async open(t: TenantCtx, key: string, perms: readonly string[]): Promise<void> {
    const s = SETUP_KINDS.find((k) => k.key === key);
    const kind = importKind(key);
    if (!s || !kind) throw notFound('That part of setup');
    if (!maySetUp(key, perms)) throw forbidden(tx('You are not allowed to change this.'));
    const on = await this.settings.effective(t);
    if (kind.module !== 'core' && !on.modules.includes(kind.module) && !on.features.includes(kind.module)) throw new ApiError('locked', 'This feature is not part of your school’s plan.');
    if ((await this.settings.value<boolean>(t, s.lock, true)) === false) throw forbidden(LOCKED[s.lock]!);
  }

  async save(t: TenantCtx, key: string, row: Record<string, string>, user: { id: string; name: string; permissions: readonly string[] }): Promise<SetupSection[]> {
    await this.open(t, key, user.permissions);
    const input = { kind: key, rows: [row], fileName: 'School setup' };
    const check = (await previewImport(t.pool, input)).rows[0];
    // A row with nothing typed in it is no row at all.
    if (!check) {
      const fields = Object.fromEntries(importKind(key)!.columns.filter((c) => c.required).map((c) => [c.key, tx('{column} is empty.', { column: c.label })]));
      throw new ApiError('validation', Object.values(fields).join(' '), { fields });
    }
    if (check.errors.length) {
      // What belongs to no one field (the same row twice) is said for the whole form.
      const rest = check.errors.filter((e) => !Object.values(check.fields ?? {}).includes(e));
      throw new ApiError('validation', check.errors.join(' '), { fields: { ...check.fields, ...(rest.length ? { _: rest.join(' ') } : {}) } });
    }
    await commitImport(t.pool, input, user.name);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'setup.saved', entity: key, detail: { added: check.action === 'create' } });
    return this.sections(t);
  }

  async remove(t: TenantCtx, key: string, id: string, user: { id: string; name: string; permissions: readonly string[] }): Promise<SetupSection[]> {
    await this.open(t, key, user.permissions);
    if (key === 'subjects' && (await t.pool.query('select 1 from option_choices where $1 = any(subject_ids)', [id])).rowCount) throw new ApiError('conflict', tx('Students choose this subject as an option. Take it off the option first.'));
    if (key === 'fee_structures' && (await feeOf(t, id))?.status === 'archived') throw new ApiError('conflict', tx('{year} is over: its fees are kept as they were.', { year: (await feeOf(t, id))!.label! }));
    try {
      const { rowCount } = await t.pool.query(REMOVE[key]!.sql, [id]);
      if (!rowCount) throw notFound('That row');
    } catch (err) {
      const { code } = err as { code?: string };
      if (code === '23503') {
        const r = REMOVE[key]!;
        const byRecords = !!r.peopleIn && !(await t.pool.query(r.peopleIn, [id])).rowCount;
        throw new ApiError('conflict', (byRecords && r.kept) || r.inUse);
      }
      throw err;
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'setup.removed', entity: key, entityId: id });
    return this.sections(t);
  }

  /** Bills every active student the fee is for, once: a student who already has it this year is left alone. */
  async apply(t: TenantCtx, id: string, user: { id: string; name: string }): Promise<{ created: number }> {
    const fee = await feeOf(t, id);
    if (!fee) throw notFound('That fee');
    if (fee.status === 'archived') throw new ApiError('conflict', tx('{year} is over: its fees are kept as they were.', { year: fee.label! }));
    // Next year's fee is for the grade a student moves up to, so it waits until they have.
    if (fee.status === 'draft' && !(await t.pool.query('select 1 from promotion_runs where to_year = $1 and undone_at is null', [fee.year_id])).rowCount) {
      throw new ApiError('conflict', tx('Promote students into {year} first, so each is billed for their new grade.', { year: fee.label! }));
    }
    const created = await billFee(t, this.settings, fee);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'fee.assigned', entity: 'fee_structure', entityId: id, detail: { count: created, title: fee.title, amount: fee.amount } });
    return { created };
  }
}

@Controller('v1/setup')
@Core()
export class SetupController {
  constructor(private readonly setup: SetupService) {}

  @Get() @Require('students.read')
  sections(@Tenant() t: TenantCtx): Promise<SetupSection[]> {
    return this.setup.sections(t);
  }

  @Get('holidays/public') @Require('setup.write')
  publicHolidays(@Tenant() t: TenantCtx): Promise<{ date: string; name: string; have: boolean }[]> {
    return this.setup.publicHolidays(t);
  }

  // Each kind belongs to a module (fee structures to fees); `open` checks it and who may change it, since the kind is in the path.
  @Put(':kind')
  save(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('kind') kind: string, @Body(new ZodPipe(SetupSave)) body: SetupSave): Promise<SetupSection[]> {
    return this.setup.save(t, kind, body.row, u);
  }

  @Delete(':kind/:id')
  remove(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('kind') kind: string, @Param('id') id: string): Promise<SetupSection[]> {
    return this.setup.remove(t, kind, id, u);
  }

  @Post('fee_structures/:id/apply') @HttpCode(200) @RequireModule('fees') @Require('fees.collect')
  apply(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<{ created: number }> {
    return this.setup.apply(t, id, u);
  }
}
