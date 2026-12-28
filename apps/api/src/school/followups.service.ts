import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, type OnModuleInit } from '@nestjs/common';
import { FollowupDone, FollowupPut, itemName, schoolToday, tx, type FollowupRow, type FollowupsPage, type ListItem } from '@tangent/contracts';
import { newId, type Job } from '@tangent/db';
import { ApiError, ZodPipe, notFound } from '@tangent/nest-kit';
import type { z } from 'zod';
import { CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, TenantService, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { HubService } from './hub.service.js';
import { AuditService, Messenger, SettingsService } from './support.js';

type Raw = { id: string; enquiry_id: string; child: string; guardian: string; phone: string; grade: number; stage: string; kind: string; on_date: string; at: string | null; note: string; assigned_to: string | null; assigned: string | null; done_at: Date | null; outcome: string };
const SELECT = `select f.id, f.enquiry_id, e.child_name child, e.guardian_name guardian, e.phone, e.grade_sought grade, e.stage, f.kind, f.on_date::text, f.at, f.note, f.assigned_to, u.name assigned, f.done_at, f.outcome
  from enquiry_followups f join enquiries e on e.id = f.enquiry_id left join users u on u.id = f.assigned_to`;
const OPEN = "e.stage not in ('enrolled', 'declined')";

/** Following up enquiries (preschool plan §7.1): what comes next with each family, who does it, and why some said no. */
@Injectable()
export class FollowupsService implements OnModuleInit {
  constructor(private readonly settings: SettingsService, private readonly audit: AuditService, private readonly messenger: Messenger, private readonly hubs: HubService, private readonly tenants: TenantService) {}

  onModuleInit(): void {
    this.hubs.handle('admissions.followups', async (job: Job) => {
      const s = await this.hubs.schoolPool(job.schoolId ?? '');
      return s ? this.remind(await this.tenants.resolve(s.slug)) : 'School not found.';
    });
  }

  private kinds(t: TenantCtx): Promise<ListItem[]> { return this.settings.value(t, 'admissions.followupKinds', []); }

  async page(t: TenantCtx): Promise<FollowupsPage> {
    const kinds = await this.kinds(t), today = schoolToday();
    const row = (r: Raw): FollowupRow => { const k = kinds.find((x) => x.key === r.kind); return { id: r.id, enquiryId: r.enquiry_id, child: r.child, guardian: r.guardian, phone: r.phone, grade: r.grade, stage: r.stage, kind: r.kind, kindName: k ? itemName(k) : r.kind, on: r.on_date, at: r.at, note: r.note, assignedTo: r.assigned_to, assignedName: r.assigned ?? '', doneAt: r.done_at?.toISOString() ?? null, outcome: r.outcome, late: !r.done_at && r.on_date < today }; };
    return {
      open: (await t.pool.query<Raw>(`${SELECT} where f.done_at is null and ${OPEN} order by f.on_date, f.at nulls last limit 500`)).rows.map(row),
      done: (await t.pool.query<Raw>(`${SELECT} where f.done_at is not null order by f.done_at desc limit 200`)).rows.map(row),
      waiting: (await t.pool.query<FollowupsPage['waiting'][number]>(`select e.id "enquiryId", e.child_name child, e.guardian_name guardian, e.grade_sought grade, to_char(e.created_at, 'YYYY-MM-DD') since from enquiries e
        where ${OPEN} and not exists (select 1 from enquiry_followups f where f.enquiry_id = e.id and f.done_at is null) order by e.created_at limit 300`)).rows,
      reasons: (await t.pool.query<{ name: string; n: number }>("select decline_reason name, count(*)::int n from enquiries where stage = 'declined' and decline_reason <> '' group by 1 order by 2 desc, 1")).rows.map((r) => ({ name: tx(r.name), n: r.n })),
    };
  }

  async plan(t: TenantCtx, who: AuthedUser, b: z.output<typeof FollowupPut>): Promise<FollowupsPage> {
    if (!(await this.kinds(t)).some((k) => k.key === b.kind && k.active !== false)) throw new ApiError('validation', tx('Choose one of the school’s kinds.'), { fields: { kind: tx('Choose from the list.') } });
    if (b.on < schoolToday()) throw new ApiError('validation', tx('Pick today or a later day.'), { fields: { on: tx('Pick today or a later day.') } });
    if (!(await t.pool.query(`select 1 from enquiries e where e.id = $1 and ${OPEN}`, [b.enquiryId])).rowCount) throw notFound(tx('That application'));
    if (b.assignedTo && !(await t.pool.query("select 1 from users where id = $1 and kind = 'staff' and status = 'active'", [b.assignedTo])).rowCount) throw new ApiError('validation', tx('Choose from the list.'), { fields: { assignedTo: tx('Choose from the list.') } });
    await t.pool.query('insert into enquiry_followups (id, enquiry_id, kind, on_date, at, note, assigned_to, by_id, by_name) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [newId('fup'), b.enquiryId, b.kind, b.on, b.at, b.note, b.assignedTo, who.id, who.name]);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'followup.planned', entity: 'enquiry', entityId: b.enquiryId, detail: { on: b.on } });
    return this.page(t);
  }

  async done(t: TenantCtx, who: AuthedUser, id: string, outcome: string): Promise<FollowupsPage> {
    const r = (await t.pool.query<{ enquiry_id: string }>('update enquiry_followups set done_at = now(), outcome = $2 where id = $1 and done_at is null returning enquiry_id', [id, outcome])).rows[0];
    if (!r) throw notFound(tx('That follow-up'));
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'followup.done', entity: 'enquiry', entityId: r.enquiry_id, detail: { outcome } });
    return this.page(t);
  }

  async remove(t: TenantCtx, who: AuthedUser, id: string): Promise<void> {
    const r = (await t.pool.query<{ enquiry_id: string }>('delete from enquiry_followups where id = $1 and done_at is null returning enquiry_id', [id])).rows[0];
    if (!r) throw notFound(tx('That follow-up'));
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'followup.removed', entity: 'enquiry', entityId: r.enquiry_id });
  }

  /** Each morning: whoever a follow-up is for hears what is due today or late; one for nobody goes to the admissions office. */
  async remind(t: TenantCtx): Promise<string> {
    if (!(await this.settings.effective(t)).features.includes('people.followups')) return 'off';
    const { rows } = await t.pool.query<{ name: string; phone: string | null; email: string | null; n: number; child: string }>(
      `select u.name, u.phone, u.email, count(*)::int n, (array_agg(e.child_name order by f.on_date, f.at nulls last))[1] child from enquiry_followups f join enquiries e on e.id = f.enquiry_id
         join users u on u.status = 'active' and u.kind = 'staff' and (u.id = f.assigned_to or (f.assigned_to is null and exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id and r.permissions ? 'admissions.write')))
       where f.done_at is null and f.on_date <= $1 and ${OPEN} group by u.id`, [schoolToday()]);
    const sent = await this.messenger.notify(t, 'admissions.followup', rows.filter((r) => r.phone || r.email).map((r) => ({ to: r.phone ?? '', email: r.email, vars: { name: r.name, n: r.n, child: r.child } })));
    return `${sent} told`;
  }
}

@Controller('v1/followups')
@RequireModule('people.followups')
export class FollowupsController {
  constructor(private readonly s: FollowupsService) {}

  @Get() @Require('admissions.read')
  page(@Tenant() t: TenantCtx) { return this.s.page(t); }

  @Post() @HttpCode(200) @Require('admissions.write')
  plan(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(FollowupPut)) b: z.output<typeof FollowupPut>) { return this.s.plan(t, u, b); }

  @Post(':id/done') @HttpCode(200) @Require('admissions.write')
  done(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(FollowupDone)) b: z.output<typeof FollowupDone>) { return this.s.done(t, u, id, b.outcome); }

  @Delete(':id') @HttpCode(204) @Require('admissions.write')
  remove(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.remove(t, u, id); }
}
