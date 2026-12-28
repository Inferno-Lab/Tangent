import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Put, Query, type OnModuleInit } from '@nestjs/common';
import { DEFAULT_SYLLABUS_STATES, SyllabusAdd, SyllabusCopy, SyllabusEdit, SyllabusMark, SyllabusPlanRef, addDays, itemName, schoolToday, tx, type FamilyLearning, type LearningGoal, type SyllabusCoverage,
  type SyllabusPage, type SyllabusPlanState, type SyllabusState, type SyllabusTopicRow, type SyllabusWeek } from '@tangent/contracts';
import { newId } from '@tangent/db';
import { ApiError, ZodPipe, forbidden, notFound } from '@tangent/nest-kit';
import { CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { ApprovalsService } from './approvals.service.js';
import { keep } from './approval-text.js';
import { appStaff } from './early-years.js';
import { FamilyService } from './family.service.js';
import { FilesService } from './files.service.js';
import { AuditService, SettingsService, classScope, mayTeach, maySee, mustTake } from './support.js';

type Who = { id: string; name: string; permissions: readonly string[] };
type Raw = { id: string; class_id: string; class_name: string; subject_id: string; subject_name: string; unit: string; title: string; detail: string; goals: string[]; planned_from: string | null; planned_to: string | null;
  state: string | null; done_on: string | null; note: string; file_ids: string[]; marked_by_name: string };
const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const YEAR = '(select id from academic_years where current limit 1)';
const SELECT = `select x.id, x.class_id, c.name class_name, x.subject_id, s.name subject_name, x.unit, x.title, x.detail, x.goals, x.planned_from::text, x.planned_to::text, x.state, x.done_on::text, x.note, x.file_ids, x.marked_by_name
  from syllabus_topics x join classes c on c.id = x.class_id join subjects s on s.id = x.subject_id`;
// Within a subject: as planned, undated topics last, then in the order they were written.
const ORDER = 'c.grade, c.section, s.name, x.planned_from nulls last, x.position, x.id';

/**
 * The syllabus (preschool plan §4.3): topics per class and subject, planned by month or week and marked as they are taught. Who
 * plans and who marks are two permissions, each for the classes a person works with; a school may approve a plan before it is taught.
 */
@Injectable()
export class SyllabusService implements OnModuleInit {
  constructor(private readonly settings: SettingsService, private readonly audit: AuditService, private readonly approvals: ApprovalsService) {}

  onModuleInit(): void {
    this.approvals.effect('syllabus', {
      done: 'Syllabus plan reviewed',
      apply: async (client, r, decision) => {
        const p = r.payload as { classId: string; subjectId: string; yearId: string; note?: string };
        await client.query(`update syllabus_plans set state = $4, note = coalesce((select decision_note from approvals where id = $5), '') where year_id = $1 and class_id = $2 and subject_id = $3 and state = 'pending'`,
          [p.yearId, p.classId, p.subjectId, decision === 'approve' ? 'approved' : 'draft', r.id]);
      },
    });
  }

  private states(t: TenantCtx): Promise<SyllabusState[]> { return this.settings.value<SyllabusState[]>(t, 'syllabus.states', DEFAULT_SYLLABUS_STATES); }
  private approving(t: TenantCtx): Promise<boolean> { return this.settings.value<boolean>(t, 'syllabus.approval', false); }

  private async rows(t: TenantCtx, raw: Raw[]): Promise<SyllabusTopicRow[]> {
    const states = await this.states(t), none = states.find((s) => s.means === 'none')!, today = schoolToday();
    const files = new Map((await t.pool.query<{ id: string; name: string }>('select id, name from files where id = any($1) and deleted_at is null', [raw.flatMap((r) => r.file_ids)])).rows.map((f) => [f.id, f]));
    return raw.map((r) => {
      const s = states.find((x) => x.key === r.state) ?? none;
      return { id: r.id, classId: r.class_id, className: r.class_name, subjectId: r.subject_id, subjectName: r.subject_name, unit: r.unit, title: r.title, detail: r.detail, goals: r.goals, from: r.planned_from, to: r.planned_to,
        state: s.key, stateName: itemName(s), means: s.means, late: s.means !== 'done' && !!r.planned_to && r.planned_to < today, doneOn: r.done_on, note: r.note,
        files: r.file_ids.map((id) => files.get(id)).filter((f): f is { id: string; name: string } => !!f), markedBy: r.marked_by_name };
    });
  }

  /** One class's syllabus; the topics of a plan not approved yet are only for whoever plans it or oversees. */
  async page(t: TenantCtx, who: Who, classId: string): Promise<SyllabusPage> {
    await maySee(t, who, classId);
    const plans = (await t.pool.query<{ subjectId: string; state: SyllabusPlanState; note: string }>(
      `select subject_id "subjectId", state, note from syllabus_plans where class_id = $1 and year_id = ${YEAR}`, [classId])).rows;
    const raw = (await t.pool.query<Raw>(`${SELECT} where x.class_id = $1 and x.year_id = ${YEAR} order by ${ORDER}`, [classId])).rows;
    const all = who.permissions.includes('syllabus.write') || who.permissions.includes('classes.all') || !(await this.approving(t));
    return { topics: await this.rows(t, all ? raw : raw.filter((r) => plans.some((p) => p.subjectId === r.subject_id && p.state === 'approved'))), plans };
  }

  /** How far each class is in each subject, for the classes this person sees. */
  async coverage(t: TenantCtx, who: Who): Promise<SyllabusCoverage[]> {
    const scope = await classScope(t, who);
    const { rows } = await t.pool.query<SyllabusCoverage>(
      `select x.class_id "classId", c.name "className", c.grade, x.subject_id "subjectId", s.name "subjectName", count(*)::int topics,
         (count(*) filter (where syllabus_means(x.state) = 'done'))::int done, (count(*) filter (where syllabus_means(x.state) = 'started'))::int started,
         (count(*) filter (where x.planned_to <= $2))::int due, (count(*) filter (where x.planned_to < $2 and syllabus_means(x.state) <> 'done'))::int late,
         coalesce((select p.state from syllabus_plans p where p.year_id = x.year_id and p.class_id = x.class_id and p.subject_id = x.subject_id), 'draft') plan
       from syllabus_topics x join classes c on c.id = x.class_id join subjects s on s.id = x.subject_id
       where x.year_id = ${YEAR} and ($1::text[] is null or x.class_id = any($1)) group by x.year_id, x.class_id, c.name, c.grade, c.section, x.subject_id, s.name order by c.grade, c.section, s.name`, [scope, schoolToday()]);
    return rows;
  }

  private async one(t: TenantCtx, id: string): Promise<Raw> {
    const r = (await t.pool.query<Raw>(`${SELECT} where x.id = $1 and x.year_id = ${YEAR}`, [id])).rows[0];
    if (!r) throw notFound(tx('That topic'));
    return r;
  }

  private async goalsKnown(t: TenantCtx, goals: string[]): Promise<void> {
    const known = goals.length ? await this.settings.value<LearningGoal[]>(t, 'syllabus.goals', []) : [];
    if (goals.some((g) => !known.some((k) => k.key === g))) throw new ApiError('validation', tx('Choose one of the school’s learning goals.'), { fields: { goals: tx('Choose from the list.') } });
  }

  /** A plan being decided is left alone; an approved one that changes goes back to a draft, to be sent again. */
  private async open(t: TenantCtx, classId: string, subjectId: string): Promise<void> {
    if (!(await this.approving(t))) return;
    const p = (await t.pool.query<{ state: string }>(`select state from syllabus_plans where class_id = $1 and subject_id = $2 and year_id = ${YEAR}`, [classId, subjectId])).rows[0];
    if (p?.state === 'pending') throw new ApiError('conflict', tx('This plan is waiting to be approved. Change it once it is decided.'));
    if (p) await t.pool.query(`update syllabus_plans set state = 'draft', note = '' where class_id = $1 and subject_id = $2 and year_id = ${YEAR}`, [classId, subjectId]);
  }

  async add(t: TenantCtx, who: Who, b: SyllabusAdd): Promise<{ added: number }> {
    if (!(await t.pool.query('select 1 from academic_years where current')).rowCount) throw new ApiError('conflict', tx('Add the school year first, in Academic year.'));
    await this.goalsKnown(t, b.goals);
    for (const c of b.classIds) { await mayTeach(t, who, c); await mustTake(t, c, b.subjectId); await this.open(t, c, b.subjectId); }
    // A topic already in the class's syllabus stays as it is.
    const r = await t.pool.query(
      `insert into syllabus_topics (id, year_id, class_id, subject_id, unit, title, detail, goals, planned_from, planned_to, position)
       select 'syl_' || substr(md5(random()::text || c || n), 1, 12), ${YEAR}, c, $2, $3, ttl, $5, $6, $7, $8,
         coalesce((select max(position) from syllabus_topics where class_id = c and subject_id = $2 and year_id = ${YEAR}), 0) + n
       from unnest($1::text[]) c cross join unnest($4::text[]) with ordinality u(ttl, n) on conflict do nothing`,
      [b.classIds, b.subjectId, b.unit, b.titles, b.detail, JSON.stringify(b.goals), b.from, b.to]);
    if (!r.rowCount) throw new ApiError('conflict', tx('These topics are already in the syllabus.'), { fields: { titles: tx('Already there.') } });
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'syllabus.added', entity: 'syllabus', entityId: b.classIds[0]!, detail: { topics: r.rowCount, subjectId: b.subjectId } });
    return { added: r.rowCount };
  }

  async save(t: TenantCtx, who: Who, id: string, b: SyllabusEdit): Promise<SyllabusTopicRow> {
    const was = await this.one(t, id);
    await mayTeach(t, who, was.class_id);
    await this.goalsKnown(t, b.goals.filter((g) => !was.goals.includes(g)));
    await this.open(t, was.class_id, was.subject_id);
    const clash = await t.pool.query(`select 1 from syllabus_topics where year_id = ${YEAR} and class_id = $1 and subject_id = $2 and lower(unit) = lower($3) and lower(title) = lower($4) and id <> $5`, [was.class_id, was.subject_id, b.unit, b.title, id]);
    if (clash.rowCount) throw new ApiError('conflict', tx('These topics are already in the syllabus.'), { fields: { title: tx('Already there.') } });
    await t.pool.query('update syllabus_topics set unit = $2, title = $3, detail = $4, goals = $5, planned_from = $6, planned_to = $7, updated_at = now() where id = $1', [id, b.unit, b.title, b.detail, JSON.stringify(b.goals), b.from, b.to]);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'syllabus.changed', entity: 'syllabus', entityId: id });
    return (await this.rows(t, [await this.one(t, id)]))[0]!;
  }

  async remove(t: TenantCtx, who: Who, id: string): Promise<void> {
    const was = await this.one(t, id);
    await mayTeach(t, who, was.class_id);
    await this.open(t, was.class_id, was.subject_id);
    await t.pool.query('delete from syllabus_topics where id = $1', [id]);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'syllabus.removed', entity: 'syllabus', entityId: id, detail: { title: was.title } });
  }

  /** Copies another class's topics as a fresh plan: nothing is marked. (Starting a year copies the last one's: YearService.) */
  async copy(t: TenantCtx, who: Who, b: SyllabusCopy): Promise<{ added: number }> {
    await maySee(t, who, b.fromClassId);
    await mayTeach(t, who, b.toClassId);
    const subjects = (await t.pool.query<{ id: string }>(`select distinct x.subject_id id from syllabus_topics x join class_takes k on k.class_id = $2 and k.subject_id = x.subject_id
      where x.class_id = $1 and x.year_id = ${YEAR} and ($3::text is null or x.subject_id = $3)`, [b.fromClassId, b.toClassId, b.subjectId])).rows.map((r) => r.id);
    if (!subjects.length) throw new ApiError('validation', tx('There is nothing to copy: that class has no topics in a subject this class takes.'), { fields: { fromClassId: tx('Choose another class.') } });
    for (const s of subjects) await this.open(t, b.toClassId, s);
    const added = await copyTopics(t.pool, { from: null, classId: b.fromClassId, toClassId: b.toClassId, subjects });
    if (!added) throw new ApiError('conflict', tx('These topics are already in the syllabus.'));
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'syllabus.copied', entity: 'syllabus', entityId: b.toClassId, detail: { from: b.fromClassId, topics: added } });
    return { added };
  }

  async send(t: TenantCtx, who: Who, b: SyllabusPlanRef): Promise<{ ok: true }> {
    if (!(await this.approving(t))) throw new ApiError('conflict', tx('This school does not approve plans first.'));
    await mayTeach(t, who, b.classId);
    const x = (await t.pool.query<{ year: string; class: string; subject: string; n: number }>(
      `select y.id "year", c.name "class", s.name subject, (select count(*) from syllabus_topics x where x.class_id = c.id and x.subject_id = s.id and x.year_id = y.id)::int n
       from classes c, subjects s, academic_years y where c.id = $1 and s.id = $2 and y.current`, [b.classId, b.subjectId])).rows[0];
    if (!x?.n) throw new ApiError('validation', tx('Write at least one topic before sending the plan.'));
    const put = await t.pool.query(`insert into syllabus_plans (year_id, class_id, subject_id, state) values ($1,$2,$3,'pending') on conflict (year_id, class_id, subject_id) do update set state = 'pending', note = '' where syllabus_plans.state = 'draft'`, [x.year, b.classId, b.subjectId]);
    if (!put.rowCount) throw new ApiError('conflict', tx('This plan was already sent.'));
    await t.pool.query("insert into approvals (id, kind, status, title, subtitle, requested_by, requester_name, subject_ref, payload) values ($1,'syllabus','pending',$2,$3,$4,$5,$6,$7)",
      [newId('apr'), keep('syllabus', { class: x.class, subject: x.subject }), keep('syllabusWho', { n: String(x.n), name: who.name }), who.id, who.name, b.classId, JSON.stringify({ classId: b.classId, subjectId: b.subjectId, yearId: x.year })]);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'syllabus.sent', entity: 'syllabus', entityId: b.classId, detail: { subjectId: b.subjectId } });
    return { ok: true };
  }

  async mark(t: TenantCtx, who: Who, id: string, b: SyllabusMark): Promise<SyllabusTopicRow> {
    const was = await this.one(t, id);
    await mayTeach(t, who, was.class_id);
    const s = (await this.states(t)).find((x) => x.key === b.state && x.active !== false);
    if (!s) throw new ApiError('validation', tx('Choose one of the school’s states.'), { fields: { state: tx('Choose from the list.') } });
    if (await this.approving(t)) {
      const ok = await t.pool.query(`select 1 from syllabus_plans where class_id = $1 and subject_id = $2 and year_id = ${YEAR} and state = 'approved'`, [was.class_id, was.subject_id]);
      if (!ok.rowCount) throw new ApiError('conflict', tx('This plan is not approved yet, so nothing in it can be marked.'));
    }
    if (b.fileIds.length) {
      const n = Number((await t.pool.query<{ n: string }>("select count(*) n from files where id = any($1) and kind = 'syllabus_attachment' and deleted_at is null", [b.fileIds])).rows[0]!.n);
      if (n !== new Set(b.fileIds).size) throw new ApiError('validation', tx('An attached file is missing. Attach it again.'));
    }
    await t.pool.query(`update syllabus_topics set state = $2, note = $3, file_ids = $4, done_on = case when $5 then coalesce(done_on, $6::date) end, marked_by = $7, marked_by_name = $8, marked_at = now() where id = $1`,
      [id, s.means === 'none' ? null : s.key, b.note, JSON.stringify(b.fileIds), s.means === 'done', schoolToday(), who.id, who.name]);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'syllabus.marked', entity: 'syllabus', entityId: id, detail: { state: s.key } });
    return (await this.rows(t, [await this.one(t, id)]))[0]!;
  }

  /** The school's week that today falls in, first day to last. */
  private async week(t: TenantCtx): Promise<[string, string]> {
    const today = schoolToday(), starts = WEEK.indexOf(await this.settings.value<string>(t, 'calendar.weekStarts', 'mon'));
    const from = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() - starts + 7) % 7));
    return [from, addDays(from, 6)];
  }

  /** The app's week for a teacher: what is planned now, what is late, what is started and what was done this week, in their classes. */
  async weekFor(t: TenantCtx, who: Who, classId?: string): Promise<SyllabusWeek> {
    const scope = await classScope(t, who), [from, to] = await this.week(t);
    const raw = (await t.pool.query<Raw>(`${SELECT} where x.year_id = ${YEAR} and ($1::text[] is null or x.class_id = any($1)) and ($2::text is null or x.class_id = $2)
      and ((x.planned_from <= $4 and coalesce(x.planned_to, x.planned_from) >= $3) or (x.planned_to < $3 and syllabus_means(x.state) <> 'done') or syllabus_means(x.state) = 'started' or x.done_on between $3 and $4)
      and ($5 = false or exists (select 1 from syllabus_plans p where p.year_id = x.year_id and p.class_id = x.class_id and p.subject_id = x.subject_id and p.state = 'approved'))
      order by ${ORDER} limit 400`, [scope, classId ?? null, from, to, await this.approving(t)])).rows;
    return { from, to, states: (await this.states(t)).filter((s) => s.active !== false).map((s) => ({ key: s.key, name: itemName(s), means: s.means })), topics: await this.rows(t, raw) };
  }

  /** What a child is learning: planned this week or started, and what was finished in the last seven days. Only where the school shows it. */
  async forChild(t: TenantCtx, children: string[], studentId: string): Promise<FamilyLearning> {
    if (!children.includes(studentId)) throw notFound(tx('That student'));
    const [from, to] = await this.week(t);
    if (!(await this.settings.value<boolean>(t, 'syllabus.families', false))) throw forbidden(tx('The school does not share this in the app.'));
    const raw = (await t.pool.query<Raw>(`${SELECT} join students st on st.class_id = x.class_id where st.id = $1 and x.year_id = ${YEAR}
      and ((x.planned_from <= $3 and coalesce(x.planned_to, x.planned_from) >= $2) or syllabus_means(x.state) = 'started' or x.done_on >= $4)
      and ($5 = false or exists (select 1 from syllabus_plans p where p.year_id = x.year_id and p.class_id = x.class_id and p.subject_id = x.subject_id and p.state = 'approved'))
      order by ${ORDER} limit 100`, [studentId, from, to, addDays(schoolToday(), -7), await this.approving(t)])).rows;
    return { from, to, topics: (await this.rows(t, raw)).map((r) => ({ id: r.id, subject: r.subjectName, unit: r.unit, title: r.title, detail: r.detail, note: r.note, done: r.means === 'done', files: r.files })) };
  }
}

type Db = { query: (sql: string, values?: unknown[]) => Promise<{ rowCount: number | null }> };
/**
 * Topics copied as a fresh plan into the current year (or `into`): a day of a month moves whole years; a school that plans by
 * the week moves 52 weeks a year, so a Monday stays a Monday.
 */
export async function copyTopics(db: Db, b: { from: string | null; into?: string; classId?: string; toClassId?: string; subjects?: string[] }): Promise<number> {
  const day = (col: string) => `case when by_week.v then (x.${col} + 364 * gap.y) else (x.${col} + make_interval(years => gap.y))::date end`;
  const r = await db.query(`insert into syllabus_topics (id, year_id, class_id, subject_id, unit, title, detail, goals, planned_from, planned_to, position)
    select 'syl_' || substr(md5(random()::text || x.id), 1, 12), y2.id, coalesce($4, x.class_id), x.subject_id, x.unit, x.title, x.detail, x.goals, ${day('planned_from')}, ${day('planned_to')}, x.position
    from syllabus_topics x join academic_years y1 on y1.id = x.year_id join academic_years y2 on y2.id = coalesce($2, ${YEAR})
      cross join lateral (select round((y2.starts_on - y1.starts_on) / 365.25)::int y) gap
      cross join (select coalesce((select value #>> '{}' = 'week' from settings where key = 'syllabus.by'), false) v) by_week
    where x.year_id = coalesce($1, ${YEAR}) and ($3::text is null or x.class_id = $3) and ($5::text[] is null or x.subject_id = any($5)) on conflict do nothing`,
  [b.from, b.into ?? null, b.classId ?? null, b.toClassId ?? null, b.subjects ?? null]);
  return r.rowCount ?? 0;
}

@Controller('v1/syllabus')
@RequireModule('syllabus')
export class SyllabusController {
  constructor(private readonly s: SyllabusService) {}

  @Get() @Require('syllabus.read')
  page(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query('classId') classId: string) { return this.s.page(t, u, classId); }

  @Get('coverage') @Require('syllabus.read')
  coverage(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser) { return this.s.coverage(t, u); }

  @Post() @HttpCode(200) @Require('syllabus.write')
  add(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(SyllabusAdd)) b: SyllabusAdd) { return this.s.add(t, u, b); }

  @Post('copy') @HttpCode(200) @Require('syllabus.write')
  copy(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(SyllabusCopy)) b: SyllabusCopy) { return this.s.copy(t, u, b); }

  @Post('send') @HttpCode(200) @Require('syllabus.write')
  send(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(SyllabusPlanRef)) b: SyllabusPlanRef) { return this.s.send(t, u, b); }

  @Put(':id') @Require('syllabus.write')
  save(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(SyllabusEdit)) b: SyllabusEdit) { return this.s.save(t, u, id, b); }

  @Delete(':id') @HttpCode(204) @Require('syllabus.write')
  remove(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.remove(t, u, id); }

  @Post(':id/mark') @HttpCode(200) @Require('syllabus.mark')
  mark(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(SyllabusMark)) b: SyllabusMark) { return this.s.mark(t, u, id, b); }
}

/** The app: a teacher's week, marked in a tap, and what a family's child is learning. */
@Controller('v1/f/syllabus')
@RequireModule('syllabus')
export class FamilySyllabusController {
  constructor(private readonly s: SyllabusService, private readonly f: FamilyService, private readonly files: FilesService) {}

  @Get('week')
  async week(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query('classId') classId?: string) { return this.files.shown(t, u, await this.s.weekFor(t, await appStaff(this.f, t, u, 'syllabus.mark'), classId || undefined)); }

  @Post(':id/mark') @HttpCode(200)
  async mark(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(SyllabusMark)) b: SyllabusMark) { return this.files.shown(t, u, await this.s.mark(t, await appStaff(this.f, t, u, 'syllabus.mark'), id, b)); }

  @Get('student/:id')
  async child(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.files.shown(t, u, await this.s.forChild(t, (await this.f.who(t, u)).children, id)); }
}
