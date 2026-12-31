import { Body, Controller, Get, HttpCode, Injectable, Post, Req, type OnModuleInit } from '@nestjs/common';
import { CardBatchStart, schoolToday, tx, type CardBatchRow } from '@tangent/contracts';
import { enqueue, newId, type Job } from '@tangent/db';
import { ApiError, ZodPipe } from '@tangent/nest-kit';
import { requestLanguage, schoolContext } from '@tangent/tenancy';
import { CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, TenantService, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { keep, said } from './approval-text.js';
import { HubService } from './hub.service.js';
import { AuditService } from './support.js';
import { YearResultsService } from './year-results.service.js';

/**
 * The year's report cards of many classes at once (a whole school takes minutes): made in the background, a class at a time,
 * into one PDF the office downloads, in the language of whoever asked.
 */
@Injectable()
export class CardBatches implements OnModuleInit {
  constructor(private readonly hubs: HubService, private readonly tenants: TenantService, private readonly results: YearResultsService, private readonly audit: AuditService) {}

  onModuleInit(): void {
    this.hubs.handle('exams.yearCards', (job) => this.run(job));
  }

  async list(t: TenantCtx): Promise<CardBatchRow[]> {
    const { rows } = await t.pool.query('select * from card_batches order by created_at desc limit 10');
    const names = new Map((await t.pool.query<{ id: string; name: string }>('select id, name from classes')).rows.map((c) => [c.id, c.name]));
    return rows.map((r) => ({ id: r.id, status: r.status, total: r.class_count, done: r.done, classNames: (r.class_ids as string[]).map((c) => names.get(c) ?? '?'), fileId: r.file_id, error: r.error && said(r.error),
      by: r.by_name, createdAt: r.created_at.toISOString(), doneAt: r.done_at?.toISOString() ?? null }));
  }

  async start(t: TenantCtx, user: AuthedUser, b: CardBatchStart, lang: string): Promise<CardBatchRow[]> {
    const known = new Set((await t.pool.query<{ id: string }>('select id from classes where id = any($1)', [b.classIds])).rows.map((c) => c.id));
    if (b.classIds.some((c) => !known.has(c))) throw new ApiError('validation', tx('One of those classes is not in the school.'), { fields: { classIds: tx('Pick the classes again.') } });
    if ((await t.pool.query("select 1 from card_batches where status in ('waiting', 'running')")).rowCount) throw new ApiError('conflict', tx('Report cards are being made already. Wait for them to finish.'));
    const id = newId('crb');
    await t.pool.query('insert into card_batches (id, class_ids, lang, class_count, by_id, by_name) values ($1,$2,$3,$4,$5,$6)', [id, [...known], lang, known.size, user.id, user.name]);
    await enqueue(this.hubs.hub.o.pool as never, 'exams.yearCards', t.info.id, { batchId: id });
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'result.cardsMade', entity: 'class', detail: { classes: known.size } });
    return this.list(t);
  }

  private async run(job: Job): Promise<string> {
    const s = await this.hubs.schoolPool(job.schoolId ?? '');
    if (!s) return 'School not found.';
    const b = (await s.pool.query<{ id: string; class_ids: string[]; lang: string }>("select id, class_ids, lang from card_batches where id = $1 and status = 'waiting'", [String(job.payload.batchId)])).rows[0];
    if (!b) return 'Nothing to do.';
    await s.pool.query("update card_batches set status = 'running' where id = $1", [b.id]);
    const t = await this.tenants.resolve(s.slug);
    try {
      const file = await schoolContext.run({ ...schoolContext.getStore(), lang: b.lang }, async () => {
        const { PDFDocument } = await import('pdf-lib');
        const out = await PDFDocument.create();
        // Classes in the school's order; one with nobody to print a card for is passed over.
        const order = (await s.pool.query<{ id: string }>('select id from classes where id = any($1) order by grade, name', [b.class_ids])).rows.map((c) => c.id);
        let done = 0;
        for (const c of order) {
          const one = await this.results.cards(t, c).catch(() => null);
          if (one) { const doc = await PDFDocument.load(one.data); for (const page of await out.copyPages(doc, doc.getPageIndices())) out.addPage(page); }
          await s.pool.query('update card_batches set done = $2 where id = $1', [b.id, ++done]);
        }
        if (!out.getPageCount()) return null;
        return { name: `${tx('Report cards')} ${schoolToday()}.pdf`, data: Buffer.from(await out.save()) };
      });
      if (!file) {
        await s.pool.query("update card_batches set status = 'failed', error = $2, done_at = now() where id = $1", [b.id, keep('noCards')]);
        return 'No cards.';
      }
      const r = await this.hubs.hub.resolve('storage', s.id, s.slug);
      const fileId = newId('fil');
      const key = `schools/${s.slug}/report_card/${fileId}/report-cards.pdf`;
      await r.adapter.storage!.put(r.ctx, key, file.data, 'application/pdf');
      await s.pool.query("insert into files (id, kind, owner_id, name, mime, bytes, storage_key, status) values ($1,'report_card',$2,$3,'application/pdf',$4,$5,'clean')", [fileId, `batch:${b.id}`, file.name, file.data.length, key]);
      await s.pool.query("update card_batches set status = 'done', file_id = $2, done_at = now() where id = $1", [b.id, fileId]);
      return `${b.class_ids.length} classes.`;
    } catch (e) {
      await s.pool.query("update card_batches set status = 'failed', error = $2, done_at = now() where id = $1", [b.id, keep('cardsStopped')]);
      throw e;
    }
  }
}

@Controller('v1/results/year/batches')
@RequireModule('exams.reportCards')
export class CardBatchesController {
  constructor(private readonly batches: CardBatches) {}

  @Get() @Require('exams.publish')
  list(@Tenant() t: TenantCtx): Promise<CardBatchRow[]> { return this.batches.list(t); }

  @Post() @HttpCode(200) @Require('exams.publish')
  start(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(CardBatchStart)) b: CardBatchStart, @Req() req: { headers: Record<string, string | string[] | undefined> }): Promise<CardBatchRow[]> {
    return this.batches.start(t, u, b, requestLanguage(req.headers['accept-language']));
  }
}
