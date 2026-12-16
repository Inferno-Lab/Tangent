import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Put } from '@nestjs/common';
import { EventCertificatesInput, EventEntriesPut, tx, type EventEntryRow, type EventResults } from '@tangent/contracts';
import { newId } from '@tangent/db';
import { ApiError, ZodPipe, notFound } from '@tangent/nest-kit';
import { CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { CertificatesService } from './certificates.service.js';
import { AuditService, SettingsService } from './support.js';

type Raw = { id: string; student_id: string; name: string; class_name: string | null; house: string | null; item: string; place: number | null; certificate_id: string | null; state: string | null };

/**
 * Who took part in an event and who won (feature events.results, docs/module-plan.md §5.12): the children in each item, the
 * winners' places, each house's places, and certificates asked for them through the school's own certificate steps.
 */
@Injectable()
export class EventResultsService {
  constructor(private readonly settings: SettingsService, private readonly audit: AuditService, private readonly certificates: CertificatesService) {}

  private async event(t: TenantCtx, id: string): Promise<{ title: string }> {
    const e = (await t.pool.query<{ title: string }>("select title from events where id = $1 and kind not in ('routine','cover','holiday')", [id])).rows[0];
    if (!e) throw notFound(tx('That event'));
    return e;
  }

  async results(t: TenantCtx, id: string): Promise<EventResults> {
    await this.event(t, id);
    const rows = (await t.pool.query<Raw>(
      `select e.id, e.student_id, s.name, c.name class_name, s.house, e.item, e.place, e.certificate_id, x.state
       from event_entries e join students s on s.id = e.student_id left join classes c on c.id = s.class_id left join certificates x on x.id = e.certificate_id
       where e.event_id = $1 order by e.item, e.place nulls last, s.name`, [id])).rows;
    const entries: EventEntryRow[] = rows.map((r) => ({ id: r.id, studentId: r.student_id, name: r.name, className: r.class_name ?? '', house: r.house ?? '', item: r.item,
      place: r.place, certificateId: r.certificate_id, certificateState: r.state }));
    const tally = new Map<string, [number, number, number]>();
    for (const e of entries) {
      if (!e.house) continue;
      const p = tally.get(e.house) ?? [0, 0, 0];
      if (e.place) p[e.place - 1]! += 1;
      tally.set(e.house, p);
    }
    const houses = [...tally].map(([house, places]) => ({ house, places }))
      .sort((a, b) => b.places[0] - a.places[0] || b.places[1] - a.places[1] || b.places[2] - a.places[2] || a.house.localeCompare(b.house));
    return { entries, houses };
  }

  /** The whole list as it should be: new entries are added, changed places kept, and the ones left out removed (a certificate already asked for stays). */
  async put(t: TenantCtx, user: AuthedUser, id: string, b: EventEntriesPut): Promise<EventResults> {
    const e = await this.event(t, id);
    const ids = [...new Set(b.rows.map((r) => r.studentId))];
    const known = (await t.pool.query<{ id: string }>("select id from students where id = any($1) and status = 'active'", [ids])).rows.length;
    if (known !== ids.length) throw new ApiError('validation', tx('Choose children on the school’s roll.'));
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      const keep: string[] = [];
      for (const r of b.rows) {
        const row = await client.query<{ id: string }>(`insert into event_entries (id, event_id, student_id, item, place) values ($1, $2, $3, $4, $5)
          on conflict (event_id, student_id, item) do update set place = excluded.place returning id`, [newId('een'), id, r.studentId, r.item, r.place]);
        keep.push(row.rows[0]!.id);
      }
      await client.query('delete from event_entries where event_id = $1 and id <> all($2)', [id, keep]);
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'event.results', entity: 'event', entityId: id, detail: { title: e.title, entries: b.rows.length } });
    return this.results(t, id);
  }

  /** A certificate asked for each entry that has none yet, through the school's certificate steps; one that cannot be asked for says why. */
  async certify(t: TenantCtx, user: AuthedUser, id: string, b: EventCertificatesInput): Promise<{ asked: number; skipped: { name: string; why: string }[] }> {
    await this.event(t, id);
    if (!(await this.settings.effective(t)).modules.includes('certificates')) throw new ApiError('locked', tx('This feature is not part of your school’s plan.'));
    const rows = (await t.pool.query<{ id: string; student_id: string; name: string; certificate_id: string | null }>(
      'select e.id, e.student_id, s.name, e.certificate_id from event_entries e join students s on s.id = e.student_id where e.event_id = $1 and e.id = any($2)',
      [id, b.rows.map((r) => r.entryId)])).rows;
    if (rows.length !== b.rows.length) throw new ApiError('validation', tx('Choose entries of this event.'));
    if (!(await this.certificates.types(t)).some((x) => x.key === b.type && x.active !== false)) {
      throw new ApiError('validation', tx('Choose one of the certificates the school gives.'), { fields: { type: tx('Choose a certificate.') } });
    }
    let asked = 0;
    const skipped: { name: string; why: string }[] = [];
    for (const r of rows) {
      if (r.certificate_id) continue;
      try {
        const c = await this.certificates.request(t, user, { type: b.type, studentId: r.student_id, purpose: b.rows.find((x) => x.entryId === r.id)!.purpose, duplicate: false }, false);
        await t.pool.query('update event_entries set certificate_id = $2 where id = $1', [r.id, c.id]);
        asked += 1;
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        skipped.push({ name: r.name, why: e.message });
      }
    }
    return { asked, skipped };
  }
}

@Controller('v1/events')
@RequireModule('events.results')
export class EventResultsController {
  constructor(private readonly r: EventResultsService) {}

  @Get(':id/results') @Require('events.read')
  results(@Tenant() t: TenantCtx, @Param('id') id: string) { return this.r.results(t, id); }

  @Put(':id/results') @Require('events.write')
  put(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(EventEntriesPut)) b: EventEntriesPut) { return this.r.put(t, u, id, b); }

  /** Asked by whoever asks for certificates (the front desk, the head), not only by whoever keeps the results. */
  @Post(':id/certificates') @HttpCode(200) @Require('certificates.read')
  certify(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(EventCertificatesInput)) b: EventCertificatesInput) { return this.r.certify(t, u, id, b); }
}
