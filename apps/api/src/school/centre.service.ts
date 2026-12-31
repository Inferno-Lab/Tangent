import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Put, Query, Res, type OnModuleInit } from '@nestjs/common';
import { listLabel, CentrePaperPut, ConcernInput, ConcernNote, DEFAULT_CENTRE_PAPERS, DEFAULT_STAFF_MARKS, MenuPut, PRESENT_MARKS, StockGive, StockIn, StockItemPut, addDays, fmtDate, fmtNumber, itemName, papersHeld, presentSql, schoolToday, tx, type AttendanceMarkDef, type CentrePaper, type CentrePaperType,
  type ConcernFull, type ConcernRow, type InspectionPage, type ListItem, type MenuWeek, type StaffDocType, type StockItem, type StockMove, type StudentPaper } from '@tangent/contracts';
import { fileName, newId, xlsx, type Job, type XlsxSheet } from '@tangent/db';
import { ApiError, ZodPipe, asXlsx, forbidden, notFound } from '@tangent/nest-kit';
import type { FastifyReply } from 'fastify';
import type { z } from 'zod';
import { CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, TenantService, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { feeTitle } from './approval-text.js';
import { ownHead } from './billing.js';
import { filesOf, filesThere, healthAlerts, kidOf, type Actor } from './early-years.js';
import { HealthService } from './health.service.js';
import { HubService } from './hub.service.js';
import { AuditService, Messenger, SettingsService, classReach, daySql } from './support.js';

const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** The week's menu (preschool plan §7.1): what is served each day, meal by meal, and what families read of it. */
@Injectable()
export class MenuService {
  constructor(private readonly settings: SettingsService, private readonly audit: AuditService) {}

  /** The week the day falls in, from the day the school's week starts. */
  async week(t: TenantCtx, day: string, who?: { permissions: readonly string[] }): Promise<MenuWeek> {
    const starts = WEEK.indexOf(await this.settings.value<string>(t, 'calendar.weekStarts', 'mon'));
    const from = addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() - starts + 7) % 7)), dates = Array.from({ length: 7 }, (_, i) => addDays(from, i));
    const rows = (await t.pool.query<{ on_date: string; meal: string; text: string }>('select on_date::text, meal, text from menu_days where on_date = any($1::date[])', [dates])).rows;
    const open = new Set((await this.settings.openDays(t, 7, dates[6])).days);
    const avoid = new Map<string, number>();
    if (who) {
      const all = (await t.pool.query<{ id: string }>("select id from students where status = 'active'")).rows.map((r) => r.id);
      for (const l of (await healthAlerts(t, this.settings, who, all)).values()) for (const x of l) avoid.set(x, (avoid.get(x) ?? 0) + 1);
    }
    return { from, meals: (await this.settings.value<ListItem[]>(t, 'menu.meals', [])).filter((m) => m.active !== false).map((m) => ({ key: m.key, name: itemName(m) })),
      days: dates.map((date) => ({ date, open: open.has(date), meals: Object.fromEntries(rows.filter((r) => r.on_date === date).map((r) => [r.meal, r.text])) })), avoid: [...avoid].map(([text, children]) => ({ text, children })).sort((a, b) => b.children - a.children) };
  }

  async put(t: TenantCtx, who: Actor, b: MenuPut): Promise<MenuWeek> {
    const meals = await this.settings.value<ListItem[]>(t, 'menu.meals', []);
    const odd = b.days.flatMap((d) => Object.keys(d.meals)).find((m) => !meals.some((x) => x.key === m));
    if (odd) throw new ApiError('validation', tx('Choose one of the school’s meals.'));
    const rows = b.days.flatMap((d) => Object.entries(d.meals).map(([meal, text]) => ({ date: d.date, meal, text })));
    await t.pool.query('delete from menu_days m using jsonb_to_recordset($1::jsonb) as x(date date, meal text, text text) where m.on_date = x.date and m.meal = x.meal and x.text = \'\'', [JSON.stringify(rows)]);
    await t.pool.query("insert into menu_days (on_date, meal, text) select x.date, x.meal, x.text from jsonb_to_recordset($1::jsonb) as x(date date, meal text, text text) where x.text <> '' on conflict (on_date, meal) do update set text = excluded.text", [JSON.stringify(rows)]);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'menu.saved', entity: 'menu', entityId: b.days[0]!.date });
    return this.week(t, b.days[0]!.date, who);
  }

  async forFamilies(t: TenantCtx): Promise<MenuWeek> {
    if (!(await this.settings.value<boolean>(t, 'menu.families', true))) throw forbidden(tx('The school does not share this in the app.'));
    return this.week(t, schoolToday());
  }
}

@Controller('v1/menu')
@RequireModule('menu')
export class MenuController {
  constructor(private readonly s: MenuService) {}

  @Get() @Require('menu.write')
  week(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query('day') day?: string) { return this.s.week(t, /^\d{4}-\d{2}-\d{2}$/.test(day ?? '') ? day! : schoolToday(), u); }

  @Put() @Require('menu.write')
  put(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(MenuPut)) b: MenuPut) { return this.s.put(t, u, b); }
}

@Controller('v1/f/menu')
@RequireModule('menu')
export class FamilyMenuController {
  constructor(private readonly s: MenuService) {}

  @Get()
  week(@Tenant() t: TenantCtx) { return this.s.forFamilies(t); }
}

type ItemRaw = { id: string; name: string; kind: string; unit: string; price: string; low_at: number; active: boolean; left: string; given: string };
type MoveRaw = { id: string; item_id: string; item: string; qty: number; student: string | null; class_name: string | null; charged: string | null; paid: string | null; note: string; by_name: string; created_at: Date; back: boolean };

/** Stock, kits and uniforms (preschool plan §7.1): what is left is always the sum of what came in and what was given. */
@Injectable()
export class StockService {
  constructor(private readonly settings: SettingsService, private readonly audit: AuditService) {}

  async items(t: TenantCtx): Promise<StockItem[]> {
    const kinds = await this.settings.value<ListItem[]>(t, 'inventory.kinds', []);
    const { rows } = await t.pool.query<ItemRaw>(`select i.*, coalesce(sum(m.qty), 0) "left", coalesce(-sum(m.qty) filter (where m.student_id is not null or m.back_of is not null), 0) given from stock_items i left join stock_moves m on m.item_id = i.id group by i.id order by i.active desc, i.kind, i.name`);
    return rows.map((r) => { const k = kinds.find((x) => x.key === r.kind); return { id: r.id, name: r.name, kind: r.kind, kindName: k ? itemName(k) : r.kind, unit: r.unit, price: Number(r.price), lowAt: r.low_at, active: r.active, left: Number(r.left), given: Number(r.given), low: r.active && r.low_at > 0 && Number(r.left) <= r.low_at }; });
  }

  async save(t: TenantCtx, who: Actor, b: z.output<typeof StockItemPut>, id?: string): Promise<StockItem[]> {
    if (b.kind && !(await this.settings.value<ListItem[]>(t, 'inventory.kinds', [])).some((k) => k.key === b.kind)) throw new ApiError('validation', tx('Choose one of the school’s kinds.'), { fields: { kind: tx('Choose from the list.') } });
    if ((await t.pool.query('select 1 from stock_items where lower(name) = lower($1) and id <> $2', [b.name, id ?? ''])).rowCount) throw new ApiError('conflict', tx('There is already an item with this name.'), { fields: { name: tx('Already used.') } });
    const key = id ?? newId('stk');
    const r = id ? await t.pool.query('update stock_items set name = $2, kind = $3, unit = $4, price = $5, low_at = $6, active = $7 where id = $1', [id, b.name, b.kind, b.unit, b.price, b.lowAt, b.active])
      : await t.pool.query('insert into stock_items (id, name, kind, unit, price, low_at, active) values ($1,$2,$3,$4,$5,$6,$7)', [key, b.name, b.kind, b.unit, b.price, b.lowAt, b.active]);
    if (!r.rowCount) throw notFound(tx('That item'));
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'stock.item_saved', entity: 'stock', entityId: key, detail: { name: b.name } });
    return this.items(t);
  }

  /** One item's row locked, with what is left of it: two people giving out the last one never both succeed. */
  private async locked<T>(t: TenantCtx, itemId: string, run: (q: { query: TenantCtx['pool']['query'] }, item: { name: string; price: number; active: boolean; left: number }) => Promise<T>): Promise<T> {
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      const i = (await client.query<{ name: string; price: string; active: boolean }>('select name, price, active from stock_items where id = $1 for update', [itemId])).rows[0];
      if (!i) throw notFound(tx('That item'));
      const left = Number((await client.query<{ n: string }>('select coalesce(sum(qty), 0) n from stock_moves where item_id = $1', [itemId])).rows[0]!.n);
      const out = await run(client as never, { name: i.name, price: Number(i.price), active: i.active, left });
      await client.query('commit');
      return out;
    } catch (e) { await client.query('rollback'); throw e; } finally { client.release(); }
  }

  /** Stock that came in, or a correction down after counting. */
  async count(t: TenantCtx, who: Actor, b: z.output<typeof StockIn>): Promise<StockItem[]> {
    await this.locked(t, b.itemId, async (q, i) => {
      if (i.left + b.qty < 0) throw new ApiError('validation', tx('Only {n} are left.', { n: fmtNumber(i.left) }), { fields: { qty: tx('Only {n} are left.', { n: fmtNumber(i.left) }) } });
      await q.query('insert into stock_moves (id, item_id, qty, note, by_id, by_name) values ($1,$2,$3,$4,$5,$6)', [newId('stm'), b.itemId, b.qty, b.note, who.id, who.name]);
    });
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'stock.counted', entity: 'stock', entityId: b.itemId, detail: { qty: b.qty } });
    return this.items(t);
  }

  async give(t: TenantCtx, who: Actor, b: z.output<typeof StockGive>): Promise<{ given: number }> {
    const ids = [...new Set(b.studentIds)];
    for (const id of ids) await kidOf(t, who, id);
    if (b.charge && !(await this.settings.effective(t)).modules.includes('fees')) throw new ApiError('conflict', tx('Your school does not keep fees here, so there is nothing to bill.'));
    if (b.charge && !b.dueOn) throw new ApiError('validation', tx('Pick the day it is due.'), { fields: { dueOn: tx('Pick the day.') } });
    if (b.charge) await ownHead(t.pool, 'kit');
    await this.locked(t, b.itemId, async (q, i) => {
      if (!i.active) throw new ApiError('conflict', tx('This item is no longer given out.'));
      if (i.left < b.qty * ids.length) throw new ApiError('validation', tx('Only {n} are left.', { n: fmtNumber(i.left) }), { fields: { qty: tx('Only {n} are left.', { n: fmtNumber(i.left) }) } });
      if (b.charge && i.price <= 0) throw new ApiError('validation', tx('Give the item a price first.'), { fields: { charge: tx('Give the item a price first.') } });
      const amount = b.charge ? await this.settings.billed(t, 'kit', i.price * b.qty) : 0;
      for (const id of ids) {
        const inv = b.charge ? newId('inv') : null;
        if (inv) await q.query("insert into fee_invoices (id, student_id, head, title, amount, due_on) values ($1,$2,'kit',$3,$4,$5)", [inv, id, (b.qty > 1 ? `${i.name} × ${b.qty}` : i.name).slice(0, 80), amount, b.dueOn]);
        await q.query('insert into stock_moves (id, item_id, qty, student_id, invoice_id, note, by_id, by_name) values ($1,$2,$3,$4,$5,$6,$7,$8)', [newId('stm'), b.itemId, -b.qty, id, inv, b.note, who.id, who.name]);
      }
    });
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'stock.given', entity: 'stock', entityId: b.itemId, detail: { children: ids.length, qty: b.qty, charged: b.charge } });
    return { given: ids.length };
  }

  async moves(t: TenantCtx, q: { itemId?: string; studentId?: string }): Promise<StockMove[]> {
    const { rows } = await t.pool.query<MoveRaw>(`select m.id, m.item_id, i.name item, m.qty, s.name student, c.name class_name, f.amount - f.waived_amount charged, invoice_paid(f) paid, m.note, m.by_name, m.created_at, exists (select 1 from stock_moves b where b.back_of = m.id) back
      from stock_moves m join stock_items i on i.id = m.item_id left join students s on s.id = m.student_id left join classes c on c.id = s.class_id left join fee_invoices f on f.id = m.invoice_id
      where ($1::text is null or m.item_id = $1) and ($2::text is null or m.student_id = $2) order by m.created_at desc, m.id limit 500`, [q.itemId || null, q.studentId || null]);
    return rows.map((r) => ({ id: r.id, itemId: r.item_id, itemName: r.item, qty: r.qty, student: r.student ?? '', className: r.class_name ?? '', charged: Number(r.charged ?? 0), paid: Number(r.paid ?? 0) > 0, note: r.note, by: r.by_name, at: r.created_at.toISOString(), back: r.back }));
  }

  /** Given by mistake, or handed back: the stock goes up again and a charge nobody has paid comes off the fees. */
  async takeBack(t: TenantCtx, who: Actor, id: string): Promise<{ stillCharged: boolean }> {
    const m = (await t.pool.query<{ item_id: string; qty: number; student_id: string | null; invoice_id: string | null }>('select item_id, qty, student_id, invoice_id from stock_moves where id = $1', [id])).rows[0];
    if (!m || !m.student_id || m.qty >= 0) throw notFound(tx('That item'));
    const still = await this.locked(t, m.item_id, async (q) => {
      const put = await q.query('insert into stock_moves (id, item_id, qty, back_of, note, by_id, by_name) values ($1,$2,$3,$4,$5,$6,$7) on conflict (back_of) do nothing', [newId('stm'), m.item_id, -m.qty, id, '', who.id, who.name]);
      if (!put.rowCount) throw new ApiError('conflict', tx('This was already taken back.'));
      if (!m.invoice_id) return false;
      await q.query('update stock_moves set invoice_id = null where id = $1 and not exists (select 1 from payments p where p.invoice_id = $2)', [id, m.invoice_id]);
      return !(await q.query('delete from fee_invoices i where id = $1 and not exists (select 1 from payments p where p.invoice_id = i.id) returning id', [m.invoice_id])).rowCount;
    });
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'stock.taken_back', entity: 'stock', entityId: m.item_id });
    return { stillCharged: still };
  }
}

@Controller('v1/stock')
@RequireModule('inventory')
export class StockController {
  constructor(private readonly s: StockService) {}

  @Get('items') @Require('stock.read')
  items(@Tenant() t: TenantCtx) { return this.s.items(t); }

  @Post('items') @HttpCode(200) @Require('stock.manage')
  add(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(StockItemPut)) b: z.output<typeof StockItemPut>) { return this.s.save(t, u, b); }

  @Put('items/:id') @Require('stock.manage')
  save(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(StockItemPut)) b: z.output<typeof StockItemPut>) { return this.s.save(t, u, b, id); }

  @Post('count') @HttpCode(200) @Require('stock.manage')
  count(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(StockIn)) b: z.output<typeof StockIn>) { return this.s.count(t, u, b); }

  @Get('moves') @RequireModule('inventory.issue') @Require('stock.read')
  moves(@Tenant() t: TenantCtx, @Query() q: { itemId?: string; studentId?: string }) { return this.s.moves(t, q); }

  @Post('give') @RequireModule('inventory.issue') @HttpCode(200) @Require('stock.manage')
  give(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(StockGive)) b: z.output<typeof StockGive>) { return this.s.give(t, u, b); }

  @Post('moves/:id/back') @RequireModule('inventory.issue') @HttpCode(200) @Require('stock.manage')
  back(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.takeBack(t, u, id); }
}

type PaperRaw = { id: string; type: string; number: string; issued_on: string | null; expires_on: string | null; note: string; file_ids: string[] };
type ConcernRaw = { id: string; student: string | null; class_name: string | null; at: string; status: 'open' | 'closed'; by_name: string; created_at: Date; what: string; done: string };

/**
 * The inspection folder (preschool plan §7.1): the school's own papers and when each runs out, how many grown-ups a class has,
 * papers still missing, the registers an inspector reads in one file, and concerns about a child, seen by few and logged.
 */
@Injectable()
export class InspectionService implements OnModuleInit {
  constructor(private readonly settings: SettingsService, private readonly audit: AuditService, private readonly messenger: Messenger, private readonly hubs: HubService, private readonly tenants: TenantService, private readonly health: HealthService) {}

  onModuleInit(): void {
    this.hubs.handle('inspection.due', async (job: Job) => {
      const s = await this.hubs.schoolPool(job.schoolId ?? '');
      return s ? this.remind(await this.tenants.resolve(s.slug)) : 'School not found.';
    });
  }

  private types(t: TenantCtx): Promise<CentrePaperType[]> { return this.settings.value(t, 'inspection.papers', DEFAULT_CENTRE_PAPERS); }

  private async papers(t: TenantCtx): Promise<CentrePaper[]> {
    const types = await this.types(t), today = schoolToday();
    const { rows } = await t.pool.query<PaperRaw>('select id, type, number, issued_on::text, expires_on::text, note, file_ids from centre_papers order by expires_on nulls last, created_at');
    const files = await filesOf(t, rows.flatMap((r) => r.file_ids));
    return rows.map((r) => {
      const ty = types.find((x) => x.key === r.type);
      return { id: r.id, type: r.type, typeName: ty ? itemName(ty) : r.type, number: r.number, issuedOn: r.issued_on, expiresOn: r.expires_on, note: r.note, files: files(r.file_ids),
        state: !r.expires_on || r.expires_on > addDays(today, ty?.remindDays ?? 0) ? 'ok' : r.expires_on < today ? 'over' : 'soon' };
    });
  }

  async page(t: TenantCtx, who: Actor): Promise<InspectionPage> {
    const cfg = await this.settings.effective(t), today = schoolToday(), papers = await this.papers(t);
    const [perTeacher, perHelper, helpers] = [await this.settings.value<number>(t, 'inspection.childrenPerTeacher', 0), await this.settings.value<number>(t, 'inspection.childrenPerHelper', 0), await this.settings.value<string[]>(t, 'inspection.helpers', [])];
    const helping = Number((await t.pool.query<{ n: string }>("select count(*) n from staff f join users u on u.id = f.user_id where u.status = 'active' and lower(trim(f.designation)) = any($1)", [helpers.map((h) => h.toLowerCase())])).rows[0]!.n);
    const classes = (await t.pool.query<{ id: string; name: string; children: number; teachers: number }>(
      `select c.id, c.name, (select count(*) from students s where s.class_id = c.id and s.status = 'active')::int children, (select count(distinct r.user_id) from (${classReach('$1')}) r join users u on u.id = r.user_id and u.status = 'active' where r.class_id = c.id)::int teachers
       from classes c order by c.grade, c.section`, [today])).rows;
    const asks = (await this.settings.value<StudentPaper[]>(t, 'students.documents', [])).filter((d) => d.needed);
    const kids = asks.length ? (await t.pool.query<{ id: string; name: string; class_name: string; papers: Record<string, string>; docs: Record<string, string> }>(
      `select s.id, s.name, c.name class_name, s.papers, coalesce((select jsonb_object_agg(f.doc, ${daySql('f.created_at')}::text) from files f where f.kind = 'student_document' and f.owner_id = s.id and f.doc <> '' and f.deleted_at is null and f.status not in ('uploading','infected')), '{}') docs
       from students s join classes c on c.id = s.class_id where s.status = 'active' order by c.grade, c.section, s.name`)).rows : [];
    const staffAsks = cfg.features.includes('people.serviceBook') ? await this.settings.value<StaffDocType[]>(t, 'staff.documents', []) : [];
    const staff = staffAsks.length ? (await t.pool.query<{ id: string; name: string; has: string[] }>(`select u.id, u.name, coalesce(array(select d.type_key from staff_service d where d.user_id = u.id and d.kind = 'document' and (d.until is null or d.until >= $1::date)), '{}') has from users u join staff f on f.user_id = u.id where u.status = 'active' order by u.name`, [today])).rows : [];
    return {
      papers, missing: (await this.types(t)).filter((x) => x.needed && !papers.some((p) => p.type === x.key && p.state !== 'over')).map((x) => ({ key: x.key, name: itemName(x) })),
      ratio: classes.filter((c) => c.children > 0).map((c) => ({ classId: c.id, className: c.name, children: c.children, teachers: c.teachers, helpers: helping, needTeachers: perTeacher ? Math.ceil(c.children / perTeacher) : 0, needHelpers: perHelper ? Math.ceil(c.children / perHelper) : 0 })),
      children: kids.flatMap((k) => { const held = papersHeld(asks, k.papers ?? {}, k.docs), missing = asks.filter((d) => !held[d.key]).map((d) => itemName(d)); return missing.length ? [{ studentId: k.id, name: k.name, className: k.class_name, missing }] : []; }),
      staff: staff.flatMap((s) => { const missing = staffAsks.filter((d) => !s.has.includes(d.key)).map((d) => itemName(d)); return missing.length ? [{ id: s.id, name: s.name, missing }] : []; }),
      checkupsDue: cfg.features.includes('health.checkups') ? (await this.health.due(t, { ...who, permissions: ['classes.all'] })).filter((c) => c.due).length : null,
    };
  }

  async savePaper(t: TenantCtx, who: Actor, b: z.output<typeof CentrePaperPut>, id?: string): Promise<InspectionPage> {
    if (!(await this.types(t)).some((x) => x.key === b.type)) throw new ApiError('validation', tx('Choose one of the school’s kinds.'), { fields: { type: tx('Choose from the list.') } });
    const had = id ? (await t.pool.query<{ file_ids: string[] }>('select file_ids from centre_papers where id = $1', [id])).rows[0] : null;
    if (id && !had) throw notFound(tx('That paper'));
    await filesThere(t, who, 'centre_paper', b.fileIds, had?.file_ids ?? []);
    const key = id ?? newId('cpp'), args = [key, b.type, b.number, b.issuedOn, b.expiresOn, b.note, JSON.stringify(b.fileIds), who.id, who.name];
    await t.pool.query(id ? 'update centre_papers set type = $2, number = $3, issued_on = $4, expires_on = $5, note = $6, file_ids = $7, by_id = $8, by_name = $9 where id = $1'
      : 'insert into centre_papers (id, type, number, issued_on, expires_on, note, file_ids, by_id, by_name) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', args);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'inspection.paper_saved', entity: 'inspection', entityId: key, detail: { type: b.type } });
    return this.page(t, who);
  }

  async removePaper(t: TenantCtx, who: Actor, id: string): Promise<void> {
    const r = (await t.pool.query<{ type: string }>('delete from centre_papers where id = $1 returning type', [id])).rows[0];
    if (!r) throw notFound(tx('That paper'));
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'inspection.paper_removed', entity: 'inspection', entityId: id, detail: { type: r.type } });
  }

  /** Each morning: a paper that runs out is told to whoever keeps the folder, on its own reminder day, a week before and on the day. */
  async remind(t: TenantCtx): Promise<string> {
    if (!(await this.settings.effective(t)).modules.includes('inspection')) return 'off';
    const types = await this.types(t), today = schoolToday();
    // A paper renewed by a newer one of its kind is no longer chased.
    const due = (await this.papers(t)).filter((p, _, all) => p.expiresOn && !all.some((o) => o.type === p.type && o.id !== p.id && (!o.expiresOn || o.expiresOn > p.expiresOn!))).flatMap((p) => {
      const left = Math.round((Date.parse(p.expiresOn!) - Date.parse(today)) / 86_400_000), days = types.find((x) => x.key === p.type)?.remindDays ?? 0;
      return [...new Set([days, 7, 0])].filter((d) => d <= days).includes(left) ? [{ p, left }] : [];
    });
    if (!due.length) return 'Nothing runs out soon.';
    const office = (await t.pool.query<{ phone: string | null; email: string | null }>(`select u.phone, u.email from users u where u.kind = 'staff' and u.status = 'active' and (u.phone is not null or u.email is not null)
      and exists (select 1 from user_roles ur join roles ro on ro.id = ur.role_id where ur.user_id = u.id and ro.permissions ? 'inspection.manage')`)).rows;
    const sent = await this.messenger.notify(t, 'inspection.due', due.flatMap(({ p, left }) => office.map((o) => ({ to: o.phone ?? '', email: o.email,
      vars: { paper: () => listLabel(types, p.type), date: () => fmtDate(p.expiresOn!, 'dayYear'), days: () => (left === 0 ? tx('today') : tx('in {n, plural, one {# day} other {# days}}', { n: left })) } }))));
    return `${due.length} papers run out soon, ${sent} told`;
  }

  /**
   * The registers an inspector asks for, each a sheet of one file: enrolment, admission with both parents, children's and staff's
   * attendance, check-ups, stock and fees. A sheet is there only where the school keeps it and this person may read it.
   */
  async registers(t: TenantCtx, who: Actor): Promise<{ name: string; data: Buffer }> {
    const mods = (await this.settings.effective(t)).modules, feats = (await this.settings.effective(t)).features, may = (p: string) => who.permissions.includes(p);
    const y = (await t.pool.query<{ label: string; from: string; to: string }>('select label, starts_on::text "from", ends_on::text "to" from academic_years where current limit 1')).rows[0] ?? { label: '', from: '1970-01-01', to: schoolToday() };
    const sheets: XlsxSheet[] = [], span = [y.from, y.to];
    const add = (title: string, head: string[], rows: (string | number)[][], extra: Partial<XlsxSheet> = {}) => sheets.push({ name: title.slice(0, 31), title, notes: [y.label].filter(Boolean), rows: [head, ...rows], ...extra });
    const q = async <T extends object>(sql: string, args: unknown[] = []) => (await t.pool.query<T>(sql, args)).rows;
    if (may('students.read')) {
      const kids = await q<{ adm: string; name: string; cls: string; dob: string; gender: string; on: string; address: string; fam: { name: string; phone: string }[] }>(
        `select s.admission_no adm, s.name, c.name cls, coalesce(s.dob::text, '') dob, coalesce(s.gender, '') gender, coalesce(s.admitted_on::text, '') "on", coalesce(s.address, '') address,
           coalesce((select jsonb_agg(jsonb_build_object('name', g.name, 'phone', coalesce(g.phone, '')) order by sg.is_primary desc, g.name) from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = s.id), '[]') fam
         from students s join classes c on c.id = s.class_id where s.status = 'active' order by c.grade, c.section, s.name`);
      add(tx('Enrolment'), [tx('Admission number'), tx('Name'), tx('Class'), tx('Date of birth'), tx('Gender'), tx('Admitted on'), tx('Address')], kids.map((k) => [k.adm, k.name, k.cls, k.dob, k.gender, k.on, may('students.contacts') ? k.address : '']));
      if (may('students.contacts')) add(tx('Admission register'), [tx('Admission number'), tx('Name'), tx('Class'), tx('Parent'), tx('Phone'), tx('Other parent'), tx('Phone')], kids.map((k) => [k.adm, k.name, k.cls, k.fam[0]?.name ?? '', k.fam[0]?.phone ?? '', k.fam[1]?.name ?? '', k.fam[1]?.phone ?? '']));
    }
    if (mods.includes('attendance') && may('attendance.read')) add(tx('Children’s attendance'), [tx('Class'), tx('Name'), tx('Month'), tx('Days present'), tx('Days marked')],
      (await q<{ cls: string; name: string; m: string; p: number; n: number }>(`select c.name cls, s.name, to_char(a.date, 'YYYY-MM') m, (count(*) filter (where ${presentSql('a.status')}))::int p, count(*)::int n from attendance_days a join students s on s.id = a.student_id and s.status = 'active' join classes c on c.id = s.class_id
        where a.date between $1 and $2 group by c.id, s.id, m order by c.grade, c.section, s.name, m`, span)).map((r) => [r.cls, r.name, fmtDate(`${r.m}-01`, 'month'), r.p, r.n]));
    if (mods.includes('staffAttendance') && may('staff.read')) add(tx('Staff attendance'), [tx('Name'), tx('Month'), tx('Days present'), tx('Days marked')],
      (await q<{ name: string; m: string; p: number; n: number }>(`select u.name, to_char(a.date, 'YYYY-MM') m, (count(*) filter (where a.status = any($3)))::int p, count(*)::int n from staff_attendance a join users u on u.id = a.user_id where a.date between $1 and $2 group by u.id, m order by u.name, m`,
        [...span, (await this.settings.value<AttendanceMarkDef[]>(t, 'staffAttendance.marks', DEFAULT_STAFF_MARKS)).filter((m) => PRESENT_MARKS.includes(m.meaning)).map((m) => m.key)])).map((r) => [r.name, fmtDate(`${r.m}-01`, 'month'), r.p, r.n]));
    if (feats.includes('health.checkups') && may('health.read')) {
      const items = (await this.health.checkupItems(t)).map((i) => ({ key: i.key, name: [itemName(i), i.unit].filter(Boolean).join(' '), number: i.kind === 'number' }));
      add(tx('Check-ups'), [tx('Class'), tx('Name'), tx('Day'), ...items.map((i) => i.name), tx('Note')],
        (await q<{ cls: string; name: string; d: string; values: Record<string, string>; note: string }>('select c.name cls, s.name, x.on_date::text d, x.values, x.note from health_checkups x join students s on s.id = x.student_id join classes c on c.id = s.class_id where x.on_date between $1 and $2 order by c.grade, c.section, s.name, x.on_date', span))
          .map((r) => [r.cls, r.name, r.d, ...items.map((i) => { const v = r.values[i.key] ?? ''; return i.number && v ? Number(v) : tx(v); }), r.note]));
    }
    if (mods.includes('inventory') && may('stock.read')) add(tx('Stock'), [tx('Item'), tx('In stock'), tx('Given out'), tx('Price')],
      (await q<{ name: string; left: string; given: string; price: string }>("select i.name, coalesce(sum(m.qty), 0) \"left\", coalesce(-sum(m.qty) filter (where m.student_id is not null or m.back_of is not null), 0) given, i.price from stock_items i left join stock_moves m on m.item_id = i.id where i.active group by i.id order by i.name")).map((r) => [r.name, Number(r.left), Number(r.given), Number(r.price)]), { money: [3] });
    if (mods.includes('fees') && may('fees.read')) add(tx('Fees'), [tx('Class'), tx('Name'), tx('Fee'), tx('Due on'), tx('Amount'), tx('Paid'), tx('Left')],
      (await q<{ cls: string; name: string; title: string; due: string; amount: string; paid: string; owed: string }>(`select c.name cls, s.name, i.title, i.due_on::text due, i.amount - i.waived_amount amount, invoice_paid(i) paid, invoice_owed(i) owed from fee_invoices i join students s on s.id = i.student_id and s.status = 'active' join classes c on c.id = s.class_id
        where i.due_on between $1 and $2 order by c.grade, c.section, s.name, i.due_on`, span)).map((r) => [r.cls, r.name, feeTitle(r.title), r.due, Number(r.amount), Number(r.paid), Number(r.owed)]), { money: [4, 5, 6] });
    if (!sheets.length) throw forbidden(tx('You do not have access to this. Ask your principal to change your role.'));
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'inspection.registers', entity: 'inspection' });
    return { name: fileName(tx('Registers'), y.label, schoolToday()), data: xlsx(sheets, await this.settings.look(t)) };
  }

  // ── Concerns ────────────────────────────────────────────────────────────────

  private static readonly CONCERN = 'select x.id, s.name student, c.name class_name, x.at::text, x.status, x.by_name, x.created_at, x.what, x.done from concerns x left join students s on s.id = x.student_id left join classes c on c.id = s.class_id';
  private concernRow(r: ConcernRaw): ConcernRow { return { id: r.id, student: r.student ?? '', className: r.class_name ?? '', at: r.at, status: r.status, by: r.by_name, createdAt: r.created_at.toISOString() }; }

  /** The list says a concern exists and about whom; its words are read one at a time, and each reading is kept. */
  async concerns(t: TenantCtx): Promise<ConcernRow[]> { return (await t.pool.query<ConcernRaw>(`${InspectionService.CONCERN} order by (x.status = 'open') desc, x.at desc limit 500`)).rows.map((r) => this.concernRow(r)); }

  private async full(t: TenantCtx, id: string): Promise<ConcernFull> {
    const r = (await t.pool.query<ConcernRaw>(`${InspectionService.CONCERN} where x.id = $1`, [id])).rows[0];
    if (!r) throw notFound(tx('That record'));
    const notes = (await t.pool.query<{ created_at: Date; by_name: string; note: string }>('select created_at, by_name, note from concern_notes where concern_id = $1 order by created_at', [id])).rows;
    const seen = (await t.pool.query<{ at: Date; actor_name: string }>("select at, actor_name from audit_log where action = 'concern.read' and entity_id = $1 order by at desc limit 50", [id])).rows;
    return { ...this.concernRow(r), what: r.what, done: r.done, notes: notes.map((n) => ({ at: n.created_at.toISOString(), by: n.by_name, note: n.note })), seen: seen.map((s) => ({ at: s.at.toISOString(), by: s.actor_name })) };
  }

  async concern(t: TenantCtx, who: Actor, id: string): Promise<ConcernFull> {
    await this.full(t, id);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'concern.read', entity: 'concern', entityId: id });
    return this.full(t, id);
  }

  async addConcern(t: TenantCtx, who: Actor, b: z.output<typeof ConcernInput>): Promise<ConcernRow[]> {
    if (b.studentId && !(await t.pool.query('select 1 from students where id = $1', [b.studentId])).rowCount) throw notFound(tx('That student'));
    if (b.at > schoolToday()) throw new ApiError('validation', tx('This day has not come yet.'), { fields: { at: tx('Pick today or an earlier day.') } });
    const id = newId('con');
    await t.pool.query('insert into concerns (id, student_id, at, what, done, by_id, by_name) values ($1,$2,$3,$4,$5,$6,$7)', [id, b.studentId, b.at, b.what, b.done, who.id, who.name]);
    // The log says that one was written, never what it says or about whom.
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'concern.added', entity: 'concern', entityId: id });
    return this.concerns(t);
  }

  async noteConcern(t: TenantCtx, who: Actor, id: string, b: z.output<typeof ConcernNote>): Promise<ConcernFull> {
    await this.full(t, id);
    await t.pool.query('insert into concern_notes (id, concern_id, note, by_id, by_name) values ($1,$2,$3,$4,$5)', [newId('cnn'), id, b.note, who.id, who.name]);
    await t.pool.query('update concerns set status = $2 where id = $1', [id, b.close ? 'closed' : 'open']);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: b.close ? 'concern.closed' : 'concern.noted', entity: 'concern', entityId: id });
    return this.full(t, id);
  }
}

@Controller('v1/inspection')
@RequireModule('inspection')
export class InspectionController {
  constructor(private readonly s: InspectionService) {}

  @Get() @Require('inspection.read')
  page(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser) { return this.s.page(t, u); }

  @Post('papers') @HttpCode(200) @Require('inspection.manage')
  add(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(CentrePaperPut)) b: z.output<typeof CentrePaperPut>) { return this.s.savePaper(t, u, b); }

  @Put('papers/:id') @Require('inspection.manage')
  save(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(CentrePaperPut)) b: z.output<typeof CentrePaperPut>) { return this.s.savePaper(t, u, b, id); }

  @Delete('papers/:id') @HttpCode(204) @Require('inspection.manage')
  remove(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.removePaper(t, u, id); }

  @Get('registers.xlsx') @Require('inspection.manage')
  async registers(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Res({ passthrough: true }) reply: FastifyReply) { const r = await this.s.registers(t, u); asXlsx(reply, r.name); return r.data; }

  @Get('concerns') @RequireModule('inspection.concerns') @Require('concerns.manage')
  concerns(@Tenant() t: TenantCtx) { return this.s.concerns(t); }

  @Get('concerns/:id') @RequireModule('inspection.concerns') @Require('concerns.manage')
  concern(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.concern(t, u, id); }

  @Post('concerns') @HttpCode(200) @RequireModule('inspection.concerns') @Require('concerns.manage')
  addConcern(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ConcernInput)) b: z.output<typeof ConcernInput>) { return this.s.addConcern(t, u, b); }

  @Post('concerns/:id/notes') @HttpCode(200) @RequireModule('inspection.concerns') @Require('concerns.manage')
  note(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(ConcernNote)) b: z.output<typeof ConcernNote>) { return this.s.noteConcern(t, u, id, b); }
}
