import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Put, type OnModuleInit } from '@nestjs/common';
import { ServiceEntryPut, fmtDate, itemName, schoolToday, tx, type ListItem, type ServiceEntry, type StaffDocType } from '@tangent/contracts';
import { newId, type Job } from '@tangent/db';
import { ApiError, ZodPipe, forbidden, notFound } from '@tangent/nest-kit';
import { CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, TenantService, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { FamilyService } from './family.service.js';
import { HubService } from './hub.service.js';
import { AuditService, Messenger, SettingsService } from './support.js';

type Row = { id: string; kind: ServiceEntry['kind']; type_key: string; on_date: string | null; until: string | null; title: string; detail: string; amount: string | null; by_name: string };
const COLS = 'id, kind, type_key, on_date::text, until::text, title, detail, amount, by_name';
const entry = (r: Row, names: Map<string, string>): ServiceEntry => ({ id: r.id, kind: r.kind, type: r.type_key, typeName: r.type_key ? names.get(`${r.kind}:${r.type_key}`) ?? r.type_key : '', on: r.on_date, until: r.until, title: r.title, detail: r.detail, amount: r.amount === null ? null : Number(r.amount), byName: r.by_name });

/**
 * A member of staff's service book (docs/module-plan.md §5.10): dated lines the office keeps, read by the person themself in the
 * app. A qualification or document names its type from the school's lists, so a type the school removed still reads by its key.
 */
@Injectable()
export class ServiceBookService implements OnModuleInit {
  constructor(
    private readonly audit: AuditService,
    private readonly messenger: Messenger,
    private readonly settings: SettingsService,
    private readonly hubs: HubService,
    private readonly tenants: TenantService,
  ) {}

  onModuleInit(): void {
    this.hubs.handle('staff.documents', async (job: Job) => {
      const s = await this.hubs.schoolPool(job.schoolId ?? '');
      return s ? this.remind(await this.tenants.resolve(s.slug)) : 'School not found.';
    });
  }

  async list(t: TenantCtx, userId: string): Promise<ServiceEntry[]> {
    await this.person(t, userId);
    const { rows } = await t.pool.query<Row>(`select ${COLS} from staff_service where user_id = $1 order by on_date desc nulls last, created_at desc`, [userId]);
    const names = await this.typeNames(t);
    return rows.map((r) => entry(r, names));
  }

  async put(t: TenantCtx, by: AuthedUser, userId: string, b: ServiceEntryPut, id?: string): Promise<ServiceEntry> {
    const who = await this.person(t, userId);
    await this.check(t, b);
    const row = id
      ? (await t.pool.query<Row>(`update staff_service set kind = $3, type_key = $4, on_date = $5, until = $6, title = $7, detail = $8, amount = $9, by_name = $10, updated_at = now()
          where id = $1 and user_id = $2 returning ${COLS}`, [id, userId, b.kind, b.type, b.on, b.until, b.title, b.detail, b.amount, by.name])).rows[0]
      : (await t.pool.query<Row>(`insert into staff_service (id, user_id, kind, type_key, on_date, until, title, detail, amount, by_name) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning ${COLS}`,
          [newId('svc'), userId, b.kind, b.type, b.on, b.until, b.title, b.detail, b.amount, by.name])).rows[0];
    if (!row) throw notFound('That line');
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: id ? 'staff.service_changed' : 'staff.service_added', entity: 'staff', entityId: userId, detail: { name: who, kind: b.kind } });
    return entry(row, await this.typeNames(t));
  }

  async remove(t: TenantCtx, by: AuthedUser, userId: string, id: string): Promise<void> {
    const who = await this.person(t, userId);
    const gone = (await t.pool.query<{ kind: string }>('delete from staff_service where id = $1 and user_id = $2 returning kind', [id, userId])).rows[0];
    if (!gone) throw notFound('That line');
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'staff.service_removed', entity: 'staff', entityId: userId, detail: { name: who, kind: gone.kind } });
  }

  /**
   * Each morning: a staff document that runs out within its kind's days is told to whoever keeps service books and to the person,
   * on the first day it is within them, a week before, and on the day.
   */
  async remind(t: TenantCtx): Promise<string> {
    if (!(await this.settings.effective(t)).features.includes('people.serviceBook')) return 'The service book is off.';
    const types = await this.settings.value<StaffDocType[]>(t, 'staff.documents', []);
    if (!types.length) return 'No documents kept.';
    const rows = (await t.pool.query<{ type_key: string; until: string; name: string; phone: string | null; email: string | null; left: number }>(
      `select d.type_key, d.until::text, u.name, u.phone, u.email, (d.until - $1::date) "left" from staff_service d join users u on u.id = d.user_id
        where d.kind = 'document' and d.until is not null and u.status = 'active'`, [schoolToday()])).rows;
    const due = rows.flatMap((r) => {
      const ty = types.find((x) => x.key === r.type_key);
      return ty && r.left >= 0 && r.left <= ty.remindDays && [ty.remindDays, 7, 0].includes(r.left) ? [{ ...r, ty }] : [];
    });
    if (!due.length) return 'Nothing runs out soon.';
    const office = (await t.pool.query<{ phone: string | null; email: string | null }>(`select u.phone, u.email from users u where u.kind = 'staff' and u.status = 'active'
      and exists (select 1 from user_roles ur join roles ro on ro.id = ur.role_id where ur.user_id = u.id and ro.permissions ? 'staff.write')`)).rows;
    const sent = await this.messenger.notify(t, 'staff.documentDue', due.flatMap((d) => {
      const to = [...office, { phone: d.phone, email: d.email }]
        .filter((p, i, all) => (p.phone || p.email) && all.findIndex((q) => (q.phone ?? q.email) === (p.phone ?? p.email)) === i);
      const vars = { name: d.name, document: () => itemName(d.ty), date: () => fmtDate(d.until, 'dayYear'),
        days: () => (d.left === 0 ? tx('today') : tx('in {n, plural, one {# day} other {# days}}', { n: d.left })) };
      return to.map((p) => ({ to: p.phone ?? '', email: p.email, vars }));
    }));
    return `${due.length} staff documents run out soon, ${sent} told`;
  }

  /** Each qualification and document type's name in the reader's language, by `kind:key`. */
  private async typeNames(t: TenantCtx): Promise<Map<string, string>> {
    const quals = await this.settings.value<ListItem[]>(t, 'staff.qualifications', []);
    const docs = await this.settings.value<StaffDocType[]>(t, 'staff.documents', []);
    return new Map([...quals.map((q) => [`qualification:${q.key}`, itemName(q)] as const), ...docs.map((d) => [`document:${d.key}`, itemName(d)] as const)]);
  }

  /** The person's name, if they are on the staff. */
  private async person(t: TenantCtx, userId: string): Promise<string> {
    const r = (await t.pool.query<{ name: string }>("select u.name from users u join staff s on s.user_id = u.id where u.id = $1 and u.kind = 'staff'", [userId])).rows[0];
    if (!r) throw notFound('That member of staff');
    return r.name;
  }

  /** A qualification or document names one of the school's types; a document's end comes after its start. */
  private async check(t: TenantCtx, b: ServiceEntryPut): Promise<void> {
    if (b.kind === 'qualification' || b.kind === 'document') {
      const list = b.kind === 'qualification'
        ? await this.settings.value<ListItem[]>(t, 'staff.qualifications', [])
        : await this.settings.value<StaffDocType[]>(t, 'staff.documents', []);
      if (!list.some((x) => x.key === b.type)) throw new ApiError('validation', tx('Choose one of the school’s types.'), { fields: { type: tx('Choose one of the school’s types.') } });
    } else if (b.type) throw new ApiError('validation', tx('Only a qualification or a document has a type.'), { fields: { type: tx('Only a qualification or a document has a type.') } });
    if (b.until && b.kind !== 'document') throw new ApiError('validation', tx('Only a document runs out.'), { fields: { until: tx('Only a document runs out.') } });
    if (b.until && b.on && b.until < b.on) throw new ApiError('validation', tx('It cannot run out before it starts.'), { fields: { until: tx('It cannot run out before it starts.') } });
    if (b.amount !== null && b.kind !== 'increment' && b.kind !== 'promotion') throw new ApiError('validation', tx('Only an increment or a promotion brings pay.'), { fields: { amount: tx('Only an increment or a promotion brings pay.') } });
  }
}

@Controller('v1/staff')
@RequireModule('people.serviceBook')
export class ServiceBookController {
  constructor(private readonly s: ServiceBookService) {}

  @Get(':id/service') @Require('staff.write')
  list(@Tenant() t: TenantCtx, @Param('id') id: string): Promise<ServiceEntry[]> { return this.s.list(t, id); }

  @Post(':id/service') @Require('staff.write')
  add(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(ServiceEntryPut)) b: ServiceEntryPut) { return this.s.put(t, u, id, b); }

  @Put(':id/service/:entry') @Require('staff.write')
  change(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Param('entry') entry: string, @Body(new ZodPipe(ServiceEntryPut)) b: ServiceEntryPut) { return this.s.put(t, u, id, b, entry); }

  @Delete(':id/service/:entry') @HttpCode(204) @Require('staff.write')
  remove(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Param('entry') entry: string): Promise<void> { return this.s.remove(t, u, id, entry); }
}

/** The app: a member of staff reads their own service book. */
@Controller('v1/f/staff')
@RequireModule('people.serviceBook')
export class FamilyServiceBookController {
  constructor(private readonly s: ServiceBookService, private readonly f: FamilyService) {}

  @Get('service')
  async mine(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<ServiceEntry[]> {
    const w = await this.f.who(t, u);
    if (w.kind !== 'staff') throw forbidden(tx('This is for members of staff.'));
    return this.s.list(t, w.id);
  }
}
