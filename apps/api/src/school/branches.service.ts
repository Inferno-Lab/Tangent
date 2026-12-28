import { Controller, Get, Injectable, Logger } from '@nestjs/common';
import { presentSql, schoolToday, type BranchRow, type BranchesPage } from '@tangent/contracts';
import { Require, RequireModule } from '../auth/guards.js';
import { Tenant, type TenantCtx } from '../tenancy/tenant.js';
import { HubService } from './hub.service.js';
import { SettingsService } from './support.js';

/**
 * Branches (preschool plan §7.1): the schools Tangent put in one group, side by side. Only totals cross from one school to another, only
 * from a school that has the module on, and only what that school says it shares.
 */
@Injectable()
export class BranchesService {
  private readonly log = new Logger('Branches');
  constructor(private readonly hubs: HubService, private readonly settings: SettingsService) {}

  async page(t: TenantCtx): Promise<BranchesPage> {
    const { rows } = await this.hubs.groupOf(t.info.id);
    const out: BranchRow[] = [];
    for (const s of rows) out.push(await this.row(t, s.slug, s.name).catch((e: Error) => {
      // Another school's database that does not answer shows as not reachable; the others still show.
      this.log.warn(`branch ${s.slug}: ${e.message}`);
      if (s.slug === t.info.slug) throw e;
      return { ...EMPTY, slug: s.slug, name: s.name, here: false };
    }));
    return { group: rows[0]?.group ?? '', rows: out };
  }

  private async row(t: TenantCtx, slug: string, name: string): Promise<BranchRow> {
    const here = slug === t.info.slug, b = here ? t : await this.hubs.branch(slug), empty = { ...EMPTY, slug, name, here };
    if (!b) return empty;
    const cfg = await this.settings.effective(b), on = (m: string) => cfg.modules.includes(m as never);
    if (!on('campuses')) return empty;
    const share = here ? ['students', 'attendance', 'fees', 'admissions', 'staff'] : await this.settings.value<string[]>(b, 'campuses.share', []), today = schoolToday(new Date(), b.info.timezone);
    const one = async (part: string, sql: string, args: unknown[] = []): Promise<Record<string, unknown>> => (share.includes(part) ? (await b.pool.query<Record<string, unknown>>(sql, args)).rows[0] ?? {} : {});
    const st = await one('students', "select count(*) n from students where status = 'active'");
    const at = on('attendance') ? await one('attendance', `select count(*) filter (where ${presentSql('status')}) present, count(*) marked from attendance_days where date = $1`, [today]) : {};
    const fee = on('fees') ? await one('fees', `select coalesce(sum(invoice_owed(i)), 0) due, coalesce(sum(invoice_owed(i)) filter (where i.due_on < $1::date), 0) overdue,
      (select coalesce(sum(amount - refunded), 0) from payments where cancelled_at is null and to_char(paid_on, 'YYYY-MM') = to_char($1::date, 'YYYY-MM')) collected from fee_invoices i join students s on s.id = i.student_id and s.status = 'active'`, [today]) : {};
    const enq = await one('admissions', "select count(*) n from enquiries where stage not in ('enrolled', 'declined')");
    const sf = await one('staff', "select count(*) n from users where kind = 'staff' and status = 'active'");
    const n = (v: unknown) => Number(v ?? 0);
    return { ...empty, reachable: true, shares: share, students: n(st.n), marked: n(at.marked), present: n(at.marked) ? n(at.present) : null, due: n(fee.due), overdue: n(fee.overdue), collected: n(fee.collected), enquiries: n(enq.n), staff: n(sf.n), currency: b.info.currency ?? '' };
  }
}
const EMPTY = { reachable: false, shares: [] as string[], students: 0, present: null, marked: 0, due: 0, overdue: 0, collected: 0, enquiries: 0, staff: 0, currency: '' };

@Controller('v1/branches')
@RequireModule('campuses')
export class BranchesController {
  constructor(private readonly s: BranchesService) {}

  @Get() @Require('campuses.read')
  page(@Tenant() t: TenantCtx) { return this.s.page(t); }
}
