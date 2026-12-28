import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Put, Query, type OnModuleInit } from '@nestjs/common';
import { DEFAULT_DAILY_ITEMS, DailyPut, DailyRef, addDays, dailyItemsFor, itemName, schoolInstant, schoolMinutes, schoolToday, tx, type DailyItem, type DailyPage, type FamilyDaily } from '@tangent/contracts';
import { enqueue, newId, type Job } from '@tangent/db';
import { ApiError, ZodPipe, notFound } from '@tangent/nest-kit';
import { CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, TenantService, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { allInClass, appStaff, classNamed, familiesOf, filesOf, filesThere, healthAlerts, notFuture, type Actor } from './early-years.js';
import { FamilyService } from './family.service.js';
import { FilesService } from './files.service.js';
import { HubService } from './hub.service.js';
import { AuditService, Messenger, SettingsService, mayTeach, maySee } from './support.js';

type Raw = { student_id: string; values: Record<string, string>; note: string; file_ids: string[]; sent_at: Date | null };

/**
 * The daily report (preschool plan §7.1): what the school asks of each day, filled for a class in a few taps, sent to families
 * by hand or at the school's own time.
 */
@Injectable()
export class DailyService implements OnModuleInit {
  constructor(private readonly settings: SettingsService, private readonly audit: AuditService, private readonly messenger: Messenger, private readonly hubs: HubService, private readonly tenants: TenantService) {}

  onModuleInit(): void {
    // Queued each morning for every school; one that sends by itself waits for its own time.
    this.hubs.handle('daily.send', async (job: Job) => {
      const s = await this.hubs.schoolPool(job.schoolId ?? '');
      if (!s) return 'School not found.';
      const t = await this.tenants.resolve(s.slug), at = await this.sendAt(t);
      if (!at || !(await this.settings.effective(t)).modules.includes('daily')) return 'off';
      if (schoolMinutes() < Number(at.slice(0, 2)) * 60 + Number(at.slice(3, 5))) {
        await enqueue(this.hubs.hub.o.pool as never, 'daily.send', s.id, {}, schoolInstant(schoolToday(), at));
        return `later, at ${at}`;
      }
      return `${await this.deliver(t, { id: '', name: 'Tangent' }, null, schoolToday())} sent`;
    });
  }

  private items(t: TenantCtx): Promise<DailyItem[]> { return this.settings.value<DailyItem[]>(t, 'daily.items', DEFAULT_DAILY_ITEMS); }
  private async sendAt(t: TenantCtx): Promise<string | null> {
    return (await this.settings.value<string>(t, 'daily.send', 'hand')) === 'time' ? this.settings.value<string>(t, 'daily.sendAt', '13:00') : null;
  }

  /** One class on one day. */
  async page(t: TenantCtx, who: Actor, classId: string, date: string): Promise<DailyPage> {
    await maySee(t, who, classId);
    const c = await classNamed(t, classId);
    const students = (await t.pool.query<{ id: string; name: string; roll_no: string; status: string | null }>(
      `select s.id, s.name, coalesce(s.roll_no, '') roll_no, (select a.status from attendance_days a where a.student_id = s.id and a.date = $2) status from students s where s.class_id = $1 and s.status = 'active'
       order by nullif(regexp_replace(coalesce(s.roll_no, ''), '\\D', '', 'g'), '')::numeric nulls last, s.name`, [classId, date])).rows;
    const ids = students.map((s) => s.id);
    const had = new Map((await t.pool.query<Raw>('select student_id, values, note, file_ids, sent_at from daily_reports where student_id = any($1) and on_date = $2', [ids, date])).rows.map((r) => [r.student_id, r]));
    const files = await filesOf(t, [...had.values()].flatMap((r) => r.file_ids)), alerts = await healthAlerts(t, this.settings, who, ids);
    return {
      classId, className: c.name, date, sendAt: await this.sendAt(t),
      items: dailyItemsFor(await this.items(t), c.grade).map((i) => ({ key: i.key, name: itemName(i), kind: i.kind, choices: i.choices.map((v) => ({ value: v, label: tx(v) })) })),
      students: students.map((s) => {
        const r = had.get(s.id);
        return { studentId: s.id, name: s.name, rollNo: s.roll_no, present: s.status === null ? null : s.status !== 'absent' && s.status !== 'leave', values: r?.values ?? {}, note: r?.note ?? '', files: files(r?.file_ids ?? []),
          alerts: alerts.get(s.id) ?? [], sentAt: r?.sent_at?.toISOString() ?? null };
      }),
    };
  }

  /** What an item takes: one of its choices, a count, a time, a tick or words. */
  private checked(items: DailyItem[], values: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, raw] of Object.entries(values)) {
      const i = items.find((x) => x.key === key), v = raw.trim();
      if (!v || !i) continue;
      const ok = i.kind === 'choice' ? i.choices.includes(v) : i.kind === 'number' ? /^\d{1,3}$/.test(v) : i.kind === 'time' ? /^([01]\d|2[0-3]):[0-5]\d$/.test(v) : i.kind === 'tick' ? v === 'yes' : true;
      if (!ok) throw new ApiError('validation', tx('“{value}” does not fit {item}.', { value: v, item: itemName(i) }), { fields: { [key]: tx('Choose again.') } });
      out[key] = v;
    }
    return out;
  }

  async put(t: TenantCtx, who: Actor, b: { classId: string; date: string; rows: { studentId: string; values: Record<string, string>; note?: string; fileIds?: string[] }[] }): Promise<DailyPage> {
    await mayTeach(t, who, b.classId);
    notFuture(b.date, schoolToday(), 'date');
    if (b.date < addDays(schoolToday(), -31)) throw new ApiError('validation', tx('A report can be written up to a month back.'), { fields: { date: tx('Pick a later day.') } });
    await allInClass(t, b.classId, b.rows.map((r) => r.studentId));
    const items = dailyItemsFor(await this.items(t), (await classNamed(t, b.classId)).grade);
    const had = new Map((await t.pool.query<{ student_id: string; file_ids: string[] }>('select student_id, file_ids from daily_reports where student_id = any($1) and on_date = $2', [b.rows.map((r) => r.studentId), b.date])).rows.map((r) => [r.student_id, r.file_ids]));
    if (b.rows.some((r) => r.fileIds?.some((f) => !had.get(r.studentId)?.includes(f))) && !(await this.settings.value<boolean>(t, 'daily.photos', true))) throw new ApiError('validation', tx('Your school does not add photos to the daily report.'));
    for (const r of b.rows) await filesThere(t, who, 'daily_photo', r.fileIds ?? [], had.get(r.studentId) ?? []);
    const rows = b.rows.map((r) => ({ id: newId('dly'), student: r.studentId, values: this.checked(items, r.values), note: r.note ?? null, files: r.fileIds ?? null }));
    await t.pool.query(
      `insert into daily_reports (id, student_id, on_date, values, note, file_ids, by_id, by_name)
       select x.id, x.student, $2, x.values, coalesce(x.note, ''), coalesce(x.files, '[]'), $3, $4 from jsonb_to_recordset($1::jsonb) as x(id text, student text, values jsonb, note text, files jsonb)
       on conflict (student_id, on_date) do update set values = excluded.values, by_id = excluded.by_id, by_name = excluded.by_name, updated_at = now(),
         note = coalesce((select y.note from jsonb_to_recordset($1::jsonb) as y(student text, note text) where y.student = excluded.student_id limit 1), daily_reports.note),
         file_ids = coalesce((select y.files from jsonb_to_recordset($1::jsonb) as y(student text, files jsonb) where y.student = excluded.student_id limit 1), daily_reports.file_ids)`,
      [JSON.stringify(rows), b.date, who.id, who.name]);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'daily.filled', entity: 'class', entityId: b.classId, detail: { date: b.date, children: rows.length } });
    return this.page(t, who, b.classId, b.date);
  }

  /** Sends what is written and not sent yet; an empty report never goes. */
  private async deliver(t: TenantCtx, by: { id: string; name: string }, classId: string | null, date: string): Promise<number> {
    const ids = (await t.pool.query<{ student_id: string }>(
      `update daily_reports d set sent_at = now() from students s where s.id = d.student_id and s.status = 'active' and d.on_date = $1 and ($2::text is null or s.class_id = $2) and d.sent_at is null
         and (d.values <> '{}' or d.note <> '' or d.file_ids <> '[]') returning d.student_id`, [date, classId])).rows.map((r) => r.student_id);
    if (!ids.length) return 0;
    await this.messenger.notify(t, 'daily.report', (await familiesOf(t, ids)).map((f) => ({ to: f.to, email: f.email, vars: { student: f.student } })));
    await this.audit.record(t, { actorId: by.id || null, actorName: by.name, action: 'daily.sent', entity: 'class', entityId: classId ?? '', detail: { date, children: ids.length } });
    return ids.length;
  }

  async send(t: TenantCtx, who: Actor, b: DailyRef): Promise<{ sent: number }> {
    await mayTeach(t, who, b.classId);
    const sent = await this.deliver(t, who, b.classId, b.date);
    if (!sent) throw new ApiError('conflict', tx('There is no new report to send for this day.'));
    return { sent };
  }

  async forChild(t: TenantCtx, children: string[], studentId: string): Promise<FamilyDaily> {
    if (!children.includes(studentId)) throw notFound(tx('That student'));
    const items = await this.items(t);
    const rows = (await t.pool.query<Raw & { on_date: string; by_name: string }>(
      'select student_id, values, note, file_ids, sent_at, on_date::text, by_name from daily_reports where student_id = $1 and sent_at is not null order by on_date desc limit 40', [studentId])).rows;
    const files = await filesOf(t, rows.flatMap((r) => r.file_ids));
    return { days: rows.map((r) => ({ date: r.on_date, sentAt: r.sent_at!.toISOString(), by: r.by_name, note: r.note, files: files(r.file_ids),
      items: items.filter((i) => r.values[i.key]).map((i) => ({ name: itemName(i), value: i.kind === 'tick' ? tx('Yes') : i.kind === 'choice' ? tx(r.values[i.key]!) : r.values[i.key]! })) })) };
  }

}

@Controller('v1/daily')
@RequireModule('daily')
export class DailyController {
  constructor(private readonly s: DailyService) {}

  @Get() @Require('daily.read')
  page(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(DailyRef)) q: DailyRef) { return this.s.page(t, u, q.classId, q.date); }

  @Put() @Require('daily.write')
  put(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(DailyPut)) b: Parameters<DailyService['put']>[2]) { return this.s.put(t, u, b); }

  @Post('send') @HttpCode(200) @Require('daily.write')
  send(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(DailyRef)) b: DailyRef) { return this.s.send(t, u, b); }
}

/** The app: a teacher fills and sends their class's day, a family reads their child's. */
@Controller('v1/f/daily')
@RequireModule('daily')
export class FamilyDailyController {
  constructor(private readonly s: DailyService, private readonly f: FamilyService, private readonly files: FilesService) {}

  @Get('class')
  async page(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(DailyRef)) q: DailyRef) { return this.files.shown(t, u, await this.s.page(t, await appStaff(this.f, t, u, 'daily.write'), q.classId, q.date)); }

  @Put('class')
  async put(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(DailyPut)) b: Parameters<DailyService['put']>[2]) { return this.files.shown(t, u, await this.s.put(t, await appStaff(this.f, t, u, 'daily.write'), b)); }

  @Post('class/send') @HttpCode(200)
  async send(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(DailyRef)) b: DailyRef) { return this.s.send(t, await appStaff(this.f, t, u, 'daily.write'), b); }

  @Get('student/:id')
  async child(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.files.shown(t, u, await this.s.forChild(t, (await this.f.who(t, u)).children, id)); }
}
