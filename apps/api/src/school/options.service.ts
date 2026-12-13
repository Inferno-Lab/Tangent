import { Body, Controller, Get, Injectable, Param, Put, Query } from '@nestjs/common';
import { OptionsPut, schoolToday, tx, type OptionGroup, type OptionStudent, type TaughtRow } from '@tangent/contracts';
import { ApiError, ZodPipe, forbidden, notFound } from '@tangent/nest-kit';
import { Core, CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { FamilyService } from './family.service.js';
import { billChoices } from './billing.js';
import { AuditService, SettingsService, classScope } from './support.js';

type User = { id: string; name: string };

/** What classes are taught and what students choose between. Both rules live in the views class_takes and student_takes. */
@Injectable()
export class OptionsService {
  constructor(private readonly audit: AuditService, private readonly settings: SettingsService) {}

  async taught(t: TenantCtx): Promise<TaughtRow[]> {
    return (await t.pool.query<TaughtRow>(`select ct.class_id "classId", ct.subject_id "subjectId", ct.per_week "perWeek", ct.code, ct.kind, ct.credits::float, ct.examined, ct.set,
        exists (select 1 from option_choices o join option_groups g on g.id = o.group_id where ct.subject_id = any(o.subject_ids) and c.grade = any(g.grades)) optional
      from class_takes ct join classes c on c.id = ct.class_id`)).rows;
  }

  async list(t: TenantCtx): Promise<OptionGroup[]> {
    return (await t.pool.query<OptionGroup>(`select g.id, g.name, g.grades, g.choose, g.chosen_by "chosenBy", g.opens_on::text "opensOn", g.closes_on::text "closesOn",
        (select json_agg(json_build_object('id', o.id, 'name', o.name, 'places', o.places,
           'subjects', (select coalesce(json_agg(s.name order by s.name), '[]') from subjects s where s.id = any(o.subject_ids)),
           'taken', (select count(*) from student_options so join students st on st.id = so.student_id and st.status = 'active' join classes c on c.id = st.class_id where so.choice_id = o.id and c.grade = any(g.grades))) order by o.name)
         from option_choices o where o.group_id = g.id) choices,
        (select count(*) from students st join classes c on c.id = st.class_id where st.status = 'active' and c.grade = any(g.grades))::int students,
        (select count(*) from students st join classes c on c.id = st.class_id where st.status = 'active' and c.grade = any(g.grades)
           and not exists (select 1 from student_options so join option_choices o on o.id = so.choice_id where so.student_id = st.id and o.group_id = g.id))::int waiting
      from option_groups g where exists (select 1 from option_choices o where o.group_id = g.id) order by g.grades, g.name`)).rows;
  }

  /** The students a group is for, with what each chose; `scope` limits them to the classes the person sees. */
  async students(t: TenantCtx, groupId: string, scope: string[] | null): Promise<OptionStudent[]> {
    return (await t.pool.query<OptionStudent>(`select st.id "studentId", st.name, st.roll_no "rollNo", c.id "classId", c.name "className",
        coalesce((select array_agg(o.id order by o.name) from student_options so join option_choices o on o.id = so.choice_id where so.student_id = st.id and o.group_id = g.id), '{}') "choiceIds"
      from option_groups g join classes c on c.grade = any(g.grades) join students st on st.class_id = c.id and st.status = 'active'
      where g.id = $1 and ($2::text[] is null or c.id = any($2)) order by c.grade, c.section, st.roll_no, st.name`, [groupId, scope])).rows;
  }

  /** Saves choices: a family makes its own while choosing is open, the office any time. The group is locked so the last place is given once. */
  async choose(t: TenantCtx, who: User, groupId: string, body: OptionsPut, family: boolean): Promise<void> {
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      const g = (await client.query<{ name: string; grades: number[]; choose: number; chosen_by: string; opens_on: string | null; closes_on: string | null }>(
        'select name, grades, choose, chosen_by, opens_on::text, closes_on::text from option_groups where id = $1 for update', [groupId])).rows[0];
      if (!g) throw notFound(tx('That option'));
      const today = schoolToday();
      if (family && (g.chosen_by !== 'families' || (g.opens_on && today < g.opens_on) || (g.closes_on && today > g.closes_on))) throw new ApiError('conflict', tx('Choosing is not open now. Ask the school office.'));
      const choices = new Map((await client.query<{ id: string; name: string; subject_ids: string[]; places: number | null }>('select id, name, subject_ids, places from option_choices where group_id = $1', [groupId])).rows.map((c) => [c.id, c]));
      const ids = body.students.map((s) => s.studentId);
      const found = (await client.query<{ id: string }>("select s.id from students s join classes c on c.id = s.class_id where s.id = any($1) and s.status = 'active' and c.grade = any($2)", [ids, g.grades])).rows;
      if (found.length !== new Set(ids).size || ids.length !== found.length) throw new ApiError('validation', tx('That option is not for this student’s grade.'));
      for (const s of body.students) {
        const picked = s.choiceIds.map((id) => choices.get(id));
        if (picked.some((c) => !c) || new Set(s.choiceIds).size !== s.choiceIds.length) throw new ApiError('validation', tx('Choose from the option’s own choices.'), { fields: { choiceIds: tx('Choose from the list.') } });
        if (s.choiceIds.length > g.choose || (family && s.choiceIds.length !== g.choose)) {
          const m = tx('Choose {n}.', { n: g.choose });
          throw new ApiError('validation', m, { fields: { choiceIds: m } });
        }
        const subjects = picked.flatMap((c) => c!.subject_ids);
        if (new Set(subjects).size !== subjects.length) throw new ApiError('validation', tx('Two of those choices have the same subject.'), { fields: { choiceIds: tx('Choose different subjects.') } });
      }
      await client.query('delete from student_options where student_id = any($1) and choice_id = any($2)', [ids, [...choices.keys()]]);
      const rows = body.students.flatMap((s) => s.choiceIds.map((c) => [s.studentId, c] as const));
      if (rows.length) await client.query('insert into student_options (student_id, choice_id, by_name) select x.s, x.c, $3 from unnest($1::text[], $2::text[]) x(s, c)', [rows.map((r) => r[0]), rows.map((r) => r[1]), who.name]);
      const used = [...new Set(rows.map((r) => r[1]))];
      const full = (await client.query<{ name: string; places: number }>(`select o.name, o.places from option_choices o where o.id = any($1) and o.places is not null
        and (select count(*) from student_options so join students s on s.id = so.student_id and s.status = 'active' join classes c on c.id = s.class_id where so.choice_id = o.id and c.grade = any($2)) > o.places`, [used, g.grades])).rows[0];
      if (full) throw new ApiError('conflict', tx('{name} is full: it has {n, plural, one {# place} other {# places}}.', { name: full.name, n: full.places }), { fields: { choiceIds: tx('Choose another one.') } });
      await client.query('commit');
      // A choice the school charges for is billed, and one given up drops its fee still to come.
      await billChoices(t, this.settings, ids);
      await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'option.chosen', entity: 'option', entityId: groupId, detail: { name: g.name, students: ids.length } });
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }
}

@Controller('v1')
export class OptionsController {
  constructor(private readonly options: OptionsService) {}

  @Get('subjects/taught') @Core() @Require('students.read')
  taught(@Tenant() t: TenantCtx): Promise<TaughtRow[]> {
    return this.options.taught(t);
  }

  @Get('options') @RequireModule('school.options') @Require('students.read')
  list(@Tenant() t: TenantCtx): Promise<OptionGroup[]> {
    return this.options.list(t);
  }

  @Get('options/:id/students') @RequireModule('school.options') @Require('students.read')
  async students(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<OptionStudent[]> {
    return this.options.students(t, id, await classScope(t, u));
  }

  @Put('options/:id/students') @RequireModule('school.options') @Require('students.write')
  async choose(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(OptionsPut)) b: OptionsPut): Promise<OptionStudent[]> {
    await this.options.choose(t, u, id, b, false);
    return this.options.students(t, id, await classScope(t, u));
  }
}

@Controller('v1/f/options')
@RequireModule('school.options')
export class FamilyOptionsController {
  constructor(private readonly options: OptionsService, private readonly family: FamilyService) {}

  private async child(t: TenantCtx, u: AuthedUser, studentId: string) {
    const w = await this.family.who(t, u);
    if (w.kind !== 'guardian') throw forbidden(tx('A parent chooses subjects from their own account.'));
    if (!w.children.includes(studentId)) throw notFound(tx('That student'));
    return w;
  }

  /** The options of a child's grade that families choose, with what is chosen and whether choosing is open. */
  @Get()
  async mine(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query('studentId') studentId: string) {
    await this.child(t, u, studentId);
    const grade = (await t.pool.query<{ grade: number }>('select c.grade from students s join classes c on c.id = s.class_id where s.id = $1', [studentId])).rows[0]?.grade;
    const chosen = new Set((await t.pool.query<{ choice_id: string }>('select choice_id from student_options where student_id = $1', [studentId])).rows.map((r) => r.choice_id));
    const today = schoolToday();
    return (await this.options.list(t)).filter((g) => grade !== undefined && g.grades.includes(grade)).map((g) => ({
      id: g.id, name: g.name, choose: g.choose, closesOn: g.closesOn,
      open: g.chosenBy === 'families' && (!g.opensOn || today >= g.opensOn) && (!g.closesOn || today <= g.closesOn),
      choices: g.choices.map((c) => ({ id: c.id, name: c.name, subjects: c.subjects, left: c.places === null ? null : Math.max(0, c.places - c.taken), chosen: chosen.has(c.id) })),
    }));
  }

  @Put(':id')
  async choose(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(OptionsPut)) b: OptionsPut) {
    if (b.students.length !== 1) throw new ApiError('validation', tx('Choose for one child at a time.'));
    const w = await this.child(t, u, b.students[0]!.studentId);
    await this.options.choose(t, w, id, b, true);
    return this.mine(t, u, b.students[0]!.studentId);
  }
}
