import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { schoolInstant, schoolToday } from '@tangent/contracts';
import { enqueue, scheduleJob, work, type Job } from '@tangent/db';
import { Hub } from '@tangent/integrations';
import { withSchool, type PoolManager, type Registry } from '@tangent/tenancy';
import type { Pool } from 'pg';
import { ENV, type Env } from '../env.js';
import { POOLS, REGISTRY } from '../tenancy/tenant.js';
import type { TenantCtx } from '../tenancy/tenant.js';

/** The Integrations Hub for the school API: messages, files, payments and maps all go through it. */
@Injectable()
export class HubService implements OnModuleInit, OnApplicationShutdown {
  readonly hub: Hub;
  private readonly log = new Logger('Worker');
  private timer?: NodeJS.Timeout;
  private busy = false;
  /** Job handlers by kind, registered by the services that own them (fees, files, payments, year-end). */
  private readonly handlers = new Map<string, (job: Job) => Promise<string | void>>();

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(REGISTRY) private readonly registry: Registry,
    @Inject(POOLS) private readonly pools: PoolManager,
  ) {
    this.hub = new Hub({
      pool: registry.pool, secretsKey: env.SECRETS_KEY, baseUrl: env.API_BASE_URL.replace(/\/$/, ''),
      pushTokens: (slug, to) => this.tokens(slug, to),
      forgetTokens: (slug, tokens) => this.forget(slug, tokens),
    });
  }

  /** The server's public address (https://tangent.uno). */
  get baseUrl(): string { return this.env.API_BASE_URL.replace(/\/$/, ''); }

  handle(kind: string, fn: (job: Job) => Promise<string | void>): void {
    this.handlers.set(kind, fn);
  }

  onModuleInit(): void {
    if (this.env.NODE_ENV === 'test') return;
    // Every 20 seconds: due messages, then due jobs. Both claim with SKIP LOCKED, so any number of servers can run this.
    this.timer = setInterval(() => void this.tick(), 20_000);
    this.timer.unref();
    // Once an hour (on one server): today's per-school jobs, queued once per school and day however often this runs.
    scheduleJob(this.registry.pool as never, 'school-daily-jobs', 60 * 60_000, () => this.queueDaily(), () => undefined);
  }

  /** Reminders, late fines and reconciliation for every live school, each from 09:00 on its own clock and its own "today". */
  async queueDaily(now = new Date()): Promise<number> {
    let n = 0;
    const { rows } = await this.registry.pool.query<{ id: string; timezone: string }>("select id, timezone from schools where deleted_at is null and status = 'live'");
    for (const s of rows) {
      const today = schoolToday(now, s.timezone);
      const runAt = new Date(Math.max(now.getTime(), schoolInstant(today, '09:00', s.timezone).getTime()));
      for (const kind of ['fees.reminders', 'fees.lateFines', 'payments.reconcile', 'approvals.timeLimits', 'reports.scheduled', 'meetings.remind', 'library.overdue', 'attendance.remind', 'students.birthdays', 'transport.documents', 'staff.documents', 'daily.send', 'inspection.due', 'admissions.followups'] as const) {
        if (await enqueue(this.registry.pool as never, kind, s.id, { day: today }, runAt)) n++;
      }
    }
    return n;
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.hub.dispatch();
      await work(this.registry.pool as never, (job) => this.run(job));
    } catch (e) {
      this.log.error(`worker: ${(e as Error).message}`);
    } finally {
      this.busy = false;
    }
  }

  private async run(job: Job): Promise<string | void> {
    const fn = this.handlers.get(job.kind);
    if (!fn) throw new Error(`Nothing handles ${job.kind} jobs.`);
    // A school's job runs on its own clock and in its own currency (its "today", its money).
    const slug = job.schoolId ? (await this.registry.pool.query<{ slug: string }>('select slug from schools where id = $1 or slug = $1', [job.schoolId])).rows[0]?.slug : null;
    const info = slug ? await this.registry.school(slug) : null;
    return withSchool(info, () => fn(job));
  }

  /** A school's database, for work that runs outside a request. */
  async schoolPool(slugOrId: string): Promise<{ pool: Pool; slug: string; id: string } | null> {
    const { rows } = await this.registry.pool.query<{ slug: string; id: string }>('select slug, id from schools where (id = $1 or slug = $1) and deleted_at is null', [slugOrId]);
    if (!rows[0]) return null;
    const info = await this.registry.school(rows[0].slug);
    return info ? { pool: this.pools.get(info.slug, info.dbUrl), slug: info.slug, id: info.id } : null;
  }

  /** Another live school as a tenant, without making it the one this request is for (its clock and words stay this school's). */
  async branch(slug: string): Promise<TenantCtx | null> {
    const info = await this.registry.school(slug);
    return info?.status === 'live' ? { info, pool: this.pools.get(info.slug, info.dbUrl) } : null;
  }

  /** The live schools of this one's group, itself first; none when Tangent put it in no group. */
  groupOf(schoolId: string) {
    return this.registry.pool.query<{ slug: string; name: string; group: string }>(`select s.slug, s.name, g.name "group" from schools me join school_groups g on g.id = me.group_id
      join schools s on s.group_id = g.id and s.deleted_at is null and s.status = 'live' where me.id = $1 order by (s.id = me.id) desc, s.name`, [schoolId]);
  }

  async liveSchools(): Promise<string[]> {
    const { rows } = await this.registry.pool.query<{ id: string }>("select id from schools where deleted_at is null and status = 'live'");
    return rows.map((r) => r.id);
  }

  private async tokens(slug: string, to: string): Promise<string[]> {
    const s = await this.schoolPool(slug);
    if (!s) return [];
    const { rows } = await s.pool.query<{ token: string }>(
      "select d.token from devices d join users u on u.id = d.user_id where u.phone = $1 or lower(u.email) = lower($1)",
      [to]);
    return rows.map((r) => r.token);
  }

  private async forget(slug: string, tokens: string[]): Promise<void> {
    const s = await this.schoolPool(slug);
    await s?.pool.query('delete from devices where token = any($1)', [tokens]);
  }
}
