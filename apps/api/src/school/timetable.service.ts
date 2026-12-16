import { Injectable } from '@nestjs/common';
import { slotDays, tx, type TimetableGenerate, type TimetableGenerated, type Clash, type CoverRequest, type CoverRow, type LessonOn, type PeriodDef, type PeriodTimesPut, type PeriodTimesRow, type RoomBookingCreate, type RoomDay, type RoomRow, type RoomSave, type SlotCreate, type SlotPatch, type SlotRow, type TeacherLoad, type TeacherOption, type TimetableDay, type TimetableView, type WeekOf , type ClassInfo } from '@tangent/contracts';
import { newId } from '@tangent/db';
import { fmtDate, schoolToday } from '@tangent/contracts';
import { ApiError, forbidden, notFound } from '@tangent/nest-kit';
import type { TenantCtx } from '../tenancy/tenant.js';
import { AuditService, Messenger, SettingsService, mustTake } from './support.js';
import { generateTimetable, type GenBusy, type GenLesson } from './timetable-generate.js';

interface PeriodRow { idx: number; label: string; starts_at: string; ends_at: string; kind: PeriodDef['kind'] }
interface SlotQ {
  id: string; class_id: string; day: number; period: number; subject_id: string; subject_name: string; subject_color: string;
  teacher_id: string; teacher_name: string; room: string | null; cover_id: string | null; cover_name: string | null; choice_id: string | null; choice_name: string | null; together: string | null;
}

/** Someone who teaches, whatever their title: a subject of theirs, a lesson in the timetable or a class of their own. */
const TEACHES = `(exists (select 1 from staff_subjects ss where ss.user_id = u.id) or exists (select 1 from draft_slots x where u.id in (x.teacher_id, x.cover_teacher_id))
  or exists (select 1 from classes c where c.class_teacher_id = u.id))`;
type Editor = { id: string; name: string; permissions: readonly string[] };

/** Teachers needing to be in two rooms in the same period (classes taught together are one room). Cover (when set) replaces the class's own teacher. */
const CLASH_SQL = `
  select eff.teacher_id, u.name teacher_name, eff.day, eff.period, array_agg(eff.id order by c.grade, c.section) slot_ids, array_agg(c.name order by c.grade, c.section) class_names
  from (select id, class_id, day, period, together, coalesce(cover_teacher_id, teacher_id) teacher_id from draft_slots) eff
  join classes c on c.id = eff.class_id join users u on u.id = eff.teacher_id
  group by eff.teacher_id, u.name, eff.day, eff.period having count(distinct coalesce(eff.together, eff.id)) > 1 order by eff.day, eff.period`;

/** Two classes timetabled in one room in the same period (once the school keeps a rooms list: before, a room is only words). */
const ROOM_CLASH_SQL = `
  select lower(ts.room) room_key, min(ts.room) room, ts.day, ts.period, array_agg(ts.id order by c.grade, c.section) slot_ids, array_agg(c.name order by c.grade, c.section) class_names
  from draft_slots ts join classes c on c.id = ts.class_id where coalesce(ts.room, '') <> '' and exists (select 1 from rooms r where lower(r.name) = lower(ts.room))
  group by lower(ts.room), ts.day, ts.period having count(distinct coalesce(ts.together, ts.id)) > 1 order by ts.day, ts.period`;

@Injectable()
export class TimetableService {
  constructor(
    private readonly audit: AuditService,
    private readonly messenger: Messenger,
    private readonly settings: SettingsService,
  ) {}

  /** Lessons in order: periods, with the break and lunch slotted where they fall in the day. */
  async periods(t: TenantCtx): Promise<PeriodDef[]> {
    const { rows } = await t.pool.query<PeriodRow>('select idx, label, starts_at, ends_at, kind from periods order by starts_at');
    return rows.map((r) => ({ idx: r.idx, label: r.label, starts: r.starts_at, ends: r.ends_at, kind: r.kind }));
  }

  private async clashes(t: TenantCtx, classId?: string): Promise<Clash[]> {
    const [teachers, rooms, mine] = await Promise.all([
      t.pool.query<{ teacher_id: string; teacher_name: string; day: number; period: number; slot_ids: string[]; class_names: string[] }>(CLASH_SQL),
      t.pool.query<{ room_key: string; room: string; day: number; period: number; slot_ids: string[]; class_names: string[] }>(ROOM_CLASH_SQL),
      classId ? t.pool.query<{ id: string }>('select id from draft_slots where class_id = $1', [classId]) : null,
    ]);
    // Only the clashes this class is part of, when a class is asked for.
    const own = mine ? new Set(mine.rows.map((r) => r.id)) : null;
    const out: Clash[] = [];
    for (const r of teachers.rows) {
      if (own && !r.slot_ids.some((s) => own.has(s))) continue;
      out.push({ id: `${r.teacher_id}|${r.day}|${r.period}`, kind: 'teacher', teacherId: r.teacher_id, teacherName: r.teacher_name, day: r.day, period: r.period, slotIds: r.slot_ids, classNames: r.class_names, suggestion: await this.suggest(t, r.slot_ids, r.day, r.period) });
    }
    for (const r of rooms.rows) {
      if (own && !r.slot_ids.some((s) => own.has(s))) continue;
      out.push({ id: `room|${r.room_key}|${r.day}|${r.period}`, kind: 'room', teacherId: r.room_key, teacherName: r.room, day: r.day, period: r.period, slotIds: r.slot_ids, classNames: r.class_names, suggestion: null });
    }
    return out;
  }

  /** The days of the school's cycle the grids show, in order. */
  async days(t: TenantCtx): Promise<TimetableDay[]> {
    const off = (await this.settings.offDays(t)).map((d) => d || 7);
    return slotDays(await this.settings.cycle(t), off);
  }

  /** A room from the school's list when it keeps one (else any name), not taken by another class in that period. */
  private async checkRoom(t: TenantCtx, room: string | null | undefined, day: number, period: number, slotId: string | null): Promise<string | null> {
    const name = room?.trim() || null;
    if (!name) return null;
    const listed = (await t.pool.query<{ name: string }>('select name from rooms')).rows;
    const found = listed.find((r) => r.name.toLowerCase() === name.toLowerCase());
    if (listed.length && !found) throw new ApiError('validation', tx('Choose one of the school’s rooms.'), { fields: { room: tx('Not one of the rooms.') } });
    // Without a rooms list a room is only a name ("Lab" may be three rooms), so only a listed room is kept to one class at a time.
    if (found && (await t.pool.query('select 1 from draft_slots where lower(room) = lower($1) and day = $2 and period = $3 and id is distinct from $4 and (together is null or together is distinct from (select together from timetable_slots where id = $4))', [name, day, period, slotId])).rowCount) {
      throw new ApiError('conflict', tx('Another class is in {room} then.', { room: name }), { fields: { room: tx('Taken then.') } });
    }
    return found?.name ?? name;
  }

  /** Someone who already teaches one of the classes and is free then: whoever teaches that subject first, then someone under their weekly limit, then the lightest week. */
  private async suggest(t: TenantCtx, slotIds: string[], day: number, period: number): Promise<Clash['suggestion']> {
    const subject = await t.pool.query<{ subject_id: string }>('select subject_id from draft_slots where id = $1', [slotIds[0]]);
    const { rows } = await t.pool.query<{ id: string; name: string; load: string; subject: string }>(
      `with cls as (select distinct class_id from draft_slots where id = any($1)),
       busy as (select coalesce(cover_teacher_id, teacher_id) tid from draft_slots where day = $2 and period = $3)
       select u.id, u.name, s.name subject, (select count(distinct coalesce(x.together, x.id)) from draft_slots x where coalesce(x.cover_teacher_id, x.teacher_id) = u.id) load
       from draft_slots ts join cls on cls.class_id = ts.class_id join users u on u.id = ts.teacher_id join subjects s on s.id = ts.subject_id join staff st on st.user_id = u.id
       where u.id not in (select tid from busy) group by u.id, u.name, s.name, s.id, st.max_periods_per_week
       order by exists (select 1 from staff_subjects ss where ss.user_id = u.id and ss.subject_id = $4) desc,
         (select count(distinct coalesce(x.together, x.id)) from draft_slots x where coalesce(x.cover_teacher_id, x.teacher_id) = u.id) >= st.max_periods_per_week, load, u.name limit 1`, [slotIds, day, period, subject.rows[0]?.subject_id ?? null]);
    const r = rows[0];
    return r ? { teacherId: r.id, teacherName: r.name, reason: tx('{name} teaches {subject} to this class and is free then.', { name: r.name.split(' ')[0]!, subject: r.subject }) } : null;
  }

  async view(t: TenantCtx, classId: string): Promise<TimetableView> {
    const cls = await t.pool.query<{ name: string }>('select name from classes where id = $1', [classId]);
    if (!cls.rows[0]) throw notFound('That class');
    const [periods, slots, clashes, meta, unplaced, draft, days, times] = await Promise.all([
      this.periods(t),
      t.pool.query<SlotQ>(
        `select ts.id, ts.class_id, ts.day, ts.period, ts.subject_id, s.name subject_name, s.color subject_color, ts.teacher_id, u.name teacher_name, ts.room,
           ts.cover_teacher_id cover_id, cu.name cover_name, ts.choice_id, oc.name choice_name, ts.together
         from draft_slots ts join subjects s on s.id = ts.subject_id join users u on u.id = ts.teacher_id left join users cu on cu.id = ts.cover_teacher_id left join option_choices oc on oc.id = ts.choice_id
         where ts.class_id = $1 order by ts.day, ts.period`, [classId]),
      this.clashes(t, classId),
      t.pool.query<{ key: string; value: unknown }>("select key, value from meta where key in ('timetable.version','timetable.publishedAt')"),
      t.pool.query<{ id: string; name: string; color: string; missing: number }>(
        // Lessons in two halves of a split class at one time are one of the subject's lessons that week.
        `select s.id, s.name, s.color, ct.per_week - count(distinct (ts.day, ts.period))::int missing from class_takes ct join subjects s on s.id = ct.subject_id left join draft_slots ts on ts.subject_id = s.id and ts.class_id = ct.class_id
         where ct.class_id = $1 group by s.id, s.name, s.color, ct.per_week having ct.per_week - count(distinct (ts.day, ts.period)) > 0 order by s.name`, [classId]),
      t.pool.query<{ n: string }>(
        `select count(*) n from timetable_slots where removed or teacher_id is distinct from published_teacher_id or subject_id is distinct from published_subject_id or cover_teacher_id is distinct from published_cover_id or room is distinct from published_room`),
      this.days(t),
      // The class's own times win over the school's for that day.
      t.pool.query<{ day: number; period: number; starts_at: string; ends_at: string }>(
        'select day, period, starts_at, ends_at from period_times where class_id is null or class_id = $1 order by class_id nulls first', [classId]),
    ]);
    const m = new Map(meta.rows.map((r) => [r.key, r.value]));
    return {
      classId, className: cls.rows[0].name, periods, days, today: await this.settings.slotDay(t, schoolToday()),
      times: Object.fromEntries(times.rows.map((r) => [`${r.day}|${r.period}`, { starts: r.starts_at, ends: r.ends_at }])),
      slots: slots.rows.map<SlotRow>((r) => ({
        id: r.id, classId: r.class_id, day: r.day, period: r.period, subjectId: r.subject_id, subjectName: r.subject_name, subjectColor: r.subject_color,
        teacherId: r.teacher_id, teacherName: r.teacher_name, room: r.room, substituteId: r.cover_id, substituteName: r.cover_name, choiceId: r.choice_id, choiceName: r.choice_name, together: r.together,
      })),
      clashes, unplaced: unplaced.rows.map((u) => ({ subjectId: u.id, name: u.name, color: u.color, missing: u.missing })),
      publishedAt: (m.get('timetable.publishedAt') as string | undefined) ?? null, draftChanges: Number(draft.rows[0]!.n), version: Number(m.get('timetable.version') ?? 1),
    };
  }

  /**
   * One more lesson a week for a teacher already at their limit, as the school decides (timetable.overLimit): given, given once
   * confirmed, only by someone who may publish the timetable, or not at all. `slotId` is the lesson being changed.
   */
  private async withinLimit(t: TenantCtx, user: Editor, teacherId: string, slotId: string | null, over: boolean | undefined): Promise<void> {
    const rule = await this.settings.value<string>(t, 'timetable.overLimit', 'confirm');
    if (rule === 'allow') return;
    const r = (await t.pool.query<{ name: string; max: number; load: number; has: boolean }>(
      `select u.name, st.max_periods_per_week max, count(distinct coalesce(x.together, x.id)) filter (where x.id is distinct from $2)::int load, coalesce(bool_or(x.id = $2), false) has
       from staff st join users u on u.id = st.user_id left join draft_slots x on coalesce(x.cover_teacher_id, x.teacher_id) = u.id where u.id = $1 group by u.id, st.user_id`, [teacherId, slotId])).rows[0];
    if (!r || r.has || r.load < r.max) return;
    const says = tx('{name} already teaches {load} periods a week, and their limit is {max}.', { name: r.name, load: r.load, max: r.max });
    if (rule === 'refuse') throw new ApiError('conflict', says, { fields: { teacherId: says } });
    if (rule === 'publisher' && !user.permissions.includes('timetable.publish')) {
      throw new ApiError('conflict', `${says} ${tx('Someone who may publish the timetable can still place it.')}`, { fields: { teacherId: says } });
    }
    if (!over) throw new ApiError('conflict', says, { fields: { over: says } });
  }

  async patchSlot(t: TenantCtx, user: Editor, id: string, patch: SlotPatch): Promise<void> {
    await this.editable(t);
    if (patch.teacherId) await this.withinLimit(t, user, patch.teacherId, id, patch.over);
    const sets: string[] = [];
    const params: unknown[] = [id];
    const add = (col: string, v: unknown) => { params.push(v); sets.push(`${col} = $${params.length}`); };
    if (patch.subjectId) {
      const at = (await t.pool.query<{ class_id: string; subject_id: string; choice: string[] | null }>('select x.class_id, x.subject_id, o.subject_ids choice from draft_slots x left join option_choices o on o.id = x.choice_id where x.id = $1', [id])).rows[0];
      if (!at) throw notFound('That period');
      await mustTake(t, at.class_id, patch.subjectId, at.subject_id);
      if (at.choice?.length && !at.choice.includes(patch.subjectId)) throw new ApiError('validation', tx('Those students do not take this subject.'), { fields: { subjectId: tx('Choose another subject.') } });
      add('subject_id', patch.subjectId);
    }
    if (patch.teacherId) { add('teacher_id', patch.teacherId); sets.push('cover_teacher_id = null'); }
    if (patch.room !== undefined) {
      const at = (await t.pool.query<{ day: number; period: number }>('select day, period from draft_slots where id = $1', [id])).rows[0];
      if (!at) throw notFound('That period');
      add('room', await this.checkRoom(t, patch.room, at.day, at.period, id));
    }
    if (!sets.length && patch.together === undefined) throw new ApiError('validation', 'Nothing to change.');
    // A lesson given to another teacher, or of another subject, is no longer taught with the other class.
    if (patch.together === false || ((patch.teacherId || patch.subjectId) && !patch.together)) sets.push('together = null');
    if (!sets.length) sets.push('together = together');
    const res = await t.pool.query(`update timetable_slots set ${sets.join(', ')} where id = $1 and not removed`, params);
    if (!res.rowCount) throw notFound('That period');
    if (patch.together) await this.join(t, id);
    // Classes taught together are in one room: moving one moves them all.
    if (patch.room !== undefined) await t.pool.query('update timetable_slots x set room = me.room from timetable_slots me where me.id = $1 and x.together = me.together and x.id <> me.id and not x.removed', [id]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'timetable.slot_changed', entity: 'slot', entityId: id, detail: patch as Record<string, unknown> });
  }

  /** Marks a lesson and the same teacher's others of its subject in that period as taught together (two sections in one room). */
  private async join(t: TenantCtx, slotId: string): Promise<void> {
    const r = await t.pool.query(`update timetable_slots x set together = $1 from draft_slots me where me.id = $1 and x.day = me.day and x.period = me.period and x.subject_id = me.subject_id and not x.removed
      and coalesce(x.cover_teacher_id, x.teacher_id) = coalesce(me.cover_teacher_id, me.teacher_id)`, [slotId]);
    if ((r.rowCount ?? 0) < 2) throw new ApiError('validation', tx('This teacher has no other class of this subject then.'));
  }

  private async editable(t: TenantCtx): Promise<void> {
    if ((await this.settings.value<boolean>(t, 'timetable.schoolEdits', true)) === false) throw forbidden('Tangent keeps your timetable. Ask Tangent to change it.');
  }

  /** Places a lesson in a free period. A teacher already teaching then is refused, so no clash is made here. */
  async createSlot(t: TenantCtx, user: Editor, b: SlotCreate): Promise<{ id: string }> {
    await this.editable(t);
    if (!(await this.days(t)).some((d) => d.day === b.day)) throw new ApiError('validation', tx('That day is not one of your timetable’s days.'));
    const there = (await t.pool.query<{ choice_id: string | null; group_id: string | null }>('select x.choice_id, o.group_id from draft_slots x left join option_choices o on o.id = x.choice_id where x.class_id = $1 and x.day = $2 and x.period = $3', [b.classId, b.day, b.period])).rows;
    const choice = b.choiceId ? (await t.pool.query<{ group_id: string; subject_ids: string[] }>(
      'select o.group_id, o.subject_ids from option_choices o join option_groups g on g.id = o.group_id join classes c on c.grade = any(g.grades) where o.id = $1 and c.id = $2', [b.choiceId, b.classId])).rows[0] : null;
    if (b.choiceId && !choice) throw new ApiError('validation', tx('That choice is not for this class.'), { fields: { choiceId: tx('Choose from the list.') } });
    if (choice?.subject_ids.length && !choice.subject_ids.includes(b.subjectId)) throw new ApiError('validation', tx('Those students do not take this subject.'), { fields: { subjectId: tx('Choose another subject.') } });
    await mustTake(t, b.classId, b.subjectId);
    // A split class has a lesson for each choice of one option in the period; anything else fills it.
    if (there.length && (!choice || there.some((x) => x.choice_id === b.choiceId || x.group_id !== choice.group_id))) throw new ApiError('conflict', 'That period already has a lesson. Change it instead.');
    if (!(await t.pool.query("select 1 from periods where idx = $1 and kind = 'period'", [b.period])).rowCount) throw new ApiError('validation', 'That is not a teaching period.');
    const busy = (await t.pool.query<{ class_id: string; class_name: string; subject_id: string; room: string | null; who: string }>(`select x.class_id, c.name class_name, x.subject_id, x.room, u.name who from draft_slots x join classes c on c.id = x.class_id join users u on u.id = $3
      where x.day = $1 and x.period = $2 and coalesce(x.cover_teacher_id, x.teacher_id) = $3`, [b.day, b.period, b.teacherId])).rows;
    if (busy.some((x) => x.subject_id !== b.subjectId || x.class_id === b.classId)) throw new ApiError('conflict', 'That teacher already has a class in this period.', { fields: { teacherId: 'Busy then.' } });
    if (busy.length && !b.together) {
      const m = tx('{name} teaches this subject to {classes} then. Are the classes taught together?', { name: busy[0]!.who, classes: busy.map((x) => x.class_name).join(', ') });
      throw new ApiError('conflict', m, { fields: { together: m } });
    }
    // Taught together, it is the lesson the teacher already has, in the room they already have.
    if (!busy.length) await this.withinLimit(t, user, b.teacherId, null, b.over);
    const room = busy.length ? busy[0]!.room : await this.checkRoom(t, b.room, b.day, b.period, null);
    // A lesson taken out but not yet published holds the period: placing one there again takes its place in the draft.
    const back = (await t.pool.query<{ id: string }>('update timetable_slots set subject_id = $4, teacher_id = $5, room = $6, cover_teacher_id = null, together = null, removed = false where class_id = $1 and day = $2 and period = $3 and removed and choice_id is not distinct from $7 returning id',
      [b.classId, b.day, b.period, b.subjectId, b.teacherId, room, b.choiceId ?? null])).rows[0];
    const id = back?.id ?? newId('slt');
    if (!back) await t.pool.query('insert into timetable_slots (id, class_id, day, period, subject_id, teacher_id, room, choice_id) values ($1,$2,$3,$4,$5,$6,$7,$8)', [id, b.classId, b.day, b.period, b.subjectId, b.teacherId, room, b.choiceId ?? null]);
    if (busy.length) await this.join(t, id);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'timetable.slot_placed', entity: 'slot', entityId: id, detail: { class: b.classId, day: b.day, period: b.period } });
    return { id };
  }

  /**
   * Makes the draft timetable of some classes (Timetable → Make the timetable): each subject a class is taught gets its lessons a
   * week in free periods, by the teacher who already takes it there (else the least busy who teaches the subject), round every
   * other class's lessons. Split lessons (students' choices) and classes taught together stay as they are, and are placed by
   * hand. Nothing reaches families or teachers until the timetable is published.
   */
  async generate(t: TenantCtx, user: Editor, b: TimetableGenerate): Promise<TimetableGenerated> {
    await this.editable(t);
    const classes = (await t.pool.query<{ id: string; name: string; grade: number }>('select id, name, grade from classes where id = any($1)', [b.classIds])).rows;
    if (classes.length !== new Set(b.classIds).size) throw notFound('That class');
    const ids = new Set(classes.map((c) => c.id));
    const teach = (await this.periods(t)).filter((p) => p.kind === 'period').map((p) => p.idx);
    const short = await this.settings.value<{ day: string; lessons: number }[]>(t, 'timetable.shortDays', []);
    // A short day teaches its first lessons only (a half Saturday), in every week of the cycle that day falls in.
    const days = (await this.days(t)).map((d) => { const s = short.find((x) => d.key === x.day || d.key.startsWith(`${x.day}-`)); return { day: d.day, periods: s ? teach.slice(0, s.lessons) : teach }; });
    const draft = (await t.pool.query<{ id: string; class_id: string; subject_id: string; teacher_id: string; cover_teacher_id: string | null; room: string | null; day: number; period: number; choice_id: string | null; together: string | null; published: boolean }>(
      'select id, class_id, subject_id, teacher_id, cover_teacher_id, room, day, period, choice_id, together, published_subject_id is not null published from draft_slots')).rows;
    const listed = new Set((await t.pool.query<{ n: string }>('select lower(name) n from rooms')).rows.map((r) => r.n));
    const clash = (room: string | null) => (room && listed.has(room.toLowerCase()) ? room : null);
    const redo = (s: (typeof draft)[number]) => b.fresh && ids.has(s.class_id) && !s.choice_id && !s.together;
    const busy: GenBusy[] = draft.filter((s) => !redo(s)).map((s) => ({ classId: s.class_id, subjectId: s.subject_id, teacherId: s.cover_teacher_id ?? s.teacher_id, room: clash(s.room), day: s.day, period: s.period }));

    // Who takes a subject in a class, and where: whoever does now (most of its lessons), else the least busy who teaches it.
    const most = <T>(xs: T[]): T | undefined => { const n = new Map<T, number>(); for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1); return [...n].sort((a, z) => z[1] - a[1])[0]?.[0]; };
    const takes = (await t.pool.query<{ class_id: string; subject_id: string; per_week: number; name: string }>(
      'select ct.class_id, ct.subject_id, ct.per_week, s.name from class_takes ct join subjects s on s.id = ct.subject_id where ct.class_id = any($1) and ct.per_week > 0 order by ct.class_id, s.name', [[...ids]])).rows;
    const options = (await t.pool.query<{ grade: number; subject_id: string }>('select distinct gr grade, sj subject_id from option_groups g join option_choices o on o.group_id = g.id, unnest(g.grades) gr, unnest(o.subject_ids) sj')).rows;
    const staff = (await t.pool.query<{ id: string; name: string; max: number; subjects: string[] }>(
      `select u.id, u.name, st.max_periods_per_week max, array(select ss.subject_id from staff_subjects ss where ss.user_id = u.id) subjects
       from users u join staff st on st.user_id = u.id where u.kind = 'staff' and u.status = 'active'`)).rows;
    const load = new Map<string, number>();
    for (const x of busy) if (x.teacherId) load.set(x.teacherId, (load.get(x.teacherId) ?? 0) + 1);
    const lessons: GenLesson[] = [];
    const rooms = new Map<string, string | null>();
    const left: TimetableGenerated['left'] = [];
    const className = (id: string) => classes.find((c) => c.id === id)!.name;
    for (const k of takes) {
      const grade = classes.find((c) => c.id === k.class_id)!.grade;
      const had = draft.filter((s) => s.class_id === k.class_id && s.subject_id === k.subject_id && !s.choice_id);
      const placed = new Set(busy.filter((x) => x.classId === k.class_id && x.subjectId === k.subject_id).map((x) => `${x.day}|${x.period}`)).size;
      const count = k.per_week - placed;
      if (count <= 0) continue;
      if (options.some((o) => o.grade === grade && o.subject_id === k.subject_id)) { left.push({ className: className(k.class_id), subjectName: k.name, teacherName: null, n: count, why: 'option' }); continue; }
      const now = most(had.map((s) => s.teacher_id).filter((id) => staff.some((u) => u.id === id)));
      const free = (u: (typeof staff)[number]) => (load.get(u.id) ?? 0) + count <= u.max;
      const can = staff.filter((u) => u.subjects.includes(k.subject_id)).sort((a, z) => Number(free(z)) - Number(free(a)) || (load.get(a.id) ?? 0) - (load.get(z.id) ?? 0) || a.name.localeCompare(z.name));
      const teacher = now ?? can[0]?.id;
      if (!teacher) { left.push({ className: className(k.class_id), subjectName: k.name, teacherName: null, n: count, why: 'teacher' }); continue; }
      load.set(teacher, (load.get(teacher) ?? 0) + count);
      const room = most(had.map((s) => s.room)) ?? null;
      rooms.set(`${k.class_id}|${k.subject_id}`, room);
      lessons.push({ classId: k.class_id, subjectId: k.subject_id, teacherId: teacher, room: clash(room), count });
    }
    const made = generateTimetable({ days, busy, lessons, maxInARow: await this.settings.value<number>(t, 'timetable.maxInARow', 4), maxADay: await this.settings.value<number>(t, 'timetable.maxADay', 1) });
    const subjectName = new Map(takes.map((k) => [k.subject_id, k.name]));
    const who = new Map(staff.map((u) => [u.id, u.name]));
    for (const l of made.left) left.push({ className: className(l.classId), subjectName: subjectName.get(l.subjectId) ?? '', teacherName: who.get(l.teacherId) ?? null, n: l.n, why: 'room' });

    const client = await t.pool.connect();
    try {
      await client.query('begin');
      // A period that had a lesson takes the new one in its own row; the rest are freed as removeSlot frees them.
      const old = new Map(draft.filter(redo).map((s) => [`${s.class_id}|${s.day}|${s.period}`, s]));
      for (const p of made.placed) {
        const room = rooms.get(`${p.classId}|${p.subjectId}`) ?? null;
        const o = old.get(`${p.classId}|${p.day}|${p.period}`);
        old.delete(`${p.classId}|${p.day}|${p.period}`);
        const back = o ? o.id : (await client.query<{ id: string }>('select id from timetable_slots where class_id = $1 and day = $2 and period = $3 and removed and choice_id is null', [p.classId, p.day, p.period])).rows[0]?.id;
        if (back) await client.query('update timetable_slots set subject_id = $2, teacher_id = $3, room = $4, cover_teacher_id = null, together = null, removed = false where id = $1', [back, p.subjectId, p.teacherId, room]);
        else await client.query('insert into timetable_slots (id, class_id, day, period, subject_id, teacher_id, room) values ($1,$2,$3,$4,$5,$6,$7)', [newId('slt'), p.classId, p.day, p.period, p.subjectId, p.teacherId, room]);
      }
      for (const o of old.values()) {
        if (o.published) await client.query('update timetable_slots set removed = true where id = $1', [o.id]);
        else await client.query('delete from timetable_slots where id = $1', [o.id]);
      }
      await client.query('commit');
    } catch (e) { await client.query('rollback').catch(() => undefined); throw e; } finally { client.release(); }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'timetable.generated', entity: 'timetable', detail: { classes: ids.size, placed: made.placed.length, fresh: b.fresh } });
    return { placed: made.placed.length, left };
  }

  /** Frees a period: the class has no lesson then. A lesson families already see stays theirs until the timetable is published. */
  async removeSlot(t: TenantCtx, user: { id: string; name: string }, id: string): Promise<void> {
    await this.editable(t);
    const marked = await t.pool.query('update timetable_slots set removed = true where id = $1 and not removed and published_subject_id is not null', [id]);
    const r = marked.rowCount ? marked : await t.pool.query('delete from timetable_slots where id = $1 and not removed', [id]);
    if (!r.rowCount) throw notFound('That period');
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'timetable.slot_freed', entity: 'slot', entityId: id });
  }

  /** A teacher's week (their own lessons and the ones they cover) or a room's, across every class. */
  async weekOf(t: TenantCtx, by: { teacherId?: string; room?: string }): Promise<WeekOf> {
    const where = by.teacherId ? 'coalesce(ts.cover_teacher_id, ts.teacher_id) = $1' : 'lower(ts.room) = lower($1)';
    const [periods, rows, who, days] = await Promise.all([
      this.periods(t),
      t.pool.query<SlotQ & { class_name: string }>(
        `select ts.id, ts.class_id, c.name class_name, ts.day, ts.period, ts.subject_id, s.name subject_name, s.color subject_color, ts.teacher_id, u.name teacher_name, ts.room,
           ts.cover_teacher_id cover_id, cu.name cover_name, ts.choice_id, oc.name choice_name, ts.together
         from draft_slots ts join classes c on c.id = ts.class_id join subjects s on s.id = ts.subject_id join users u on u.id = ts.teacher_id left join users cu on cu.id = ts.cover_teacher_id left join option_choices oc on oc.id = ts.choice_id
         where ${where} order by ts.day, ts.period`, [by.teacherId ?? by.room]),
      by.teacherId ? t.pool.query<{ name: string }>('select name from users where id = $1', [by.teacherId]) : null,
      this.days(t),
    ]);
    if (by.teacherId && !who?.rows[0]) throw notFound('That teacher');
    return {
      // A room as the school wrote it ("Room 8A", "Playground"); a bare number gets the word (the app's roomLabel).
      title: by.teacherId ? who!.rows[0]!.name : (/^\p{L}/u.test(by.room ?? '') ? by.room! : tx('Room {room}', { room: by.room ?? '' })), periods, days,
      slots: rows.rows.map((r) => ({
        id: r.id, classId: r.class_id, className: r.class_name, day: r.day, period: r.period, subjectId: r.subject_id, subjectName: r.subject_name, subjectColor: r.subject_color,
        teacherId: r.teacher_id, teacherName: r.teacher_name, room: r.room, substituteId: r.cover_id, substituteName: r.cover_name, choiceId: r.choice_id, choiceName: r.choice_name, together: r.together,
      })),
    };
  }

  /** The rooms the timetable uses, for the room view: the school's list, and any room a lesson names that is not on it. */
  async rooms(t: TenantCtx): Promise<string[]> {
    return (await t.pool.query<{ room: string }>("select name room from rooms union select distinct room from draft_slots where coalesce(room, '') <> '' order by 1")).rows.map((r) => r.room);
  }

  // Rooms and their bookings

  async roomList(t: TenantCtx): Promise<RoomRow[]> {
    const { rows } = await t.pool.query<{ id: string; name: string; capacity: number | null; note: string; bookable: boolean; lessons: string }>(
      'select r.*, (select count(*) from draft_slots ts where lower(ts.room) = lower(r.name)) lessons from rooms r order by lower(r.name)');
    return rows.map((r) => ({ id: r.id, name: r.name, capacity: r.capacity, note: r.note, bookable: r.bookable, lessons: Number(r.lessons) }));
  }

  /** Adds or renames a room; a rename follows into every lesson that used the old name. */
  async saveRoom(t: TenantCtx, user: { id: string; name: string }, id: string | null, b: RoomSave): Promise<RoomRow[]> {
    await this.editable(t);
    if ((await t.pool.query('select 1 from rooms where lower(name) = lower($1) and id is distinct from $2', [b.name, id])).rowCount) {
      throw new ApiError('validation', tx('There is already a room with that name.'), { fields: { name: tx('Already used.') } });
    }
    if (id) {
      const was = (await t.pool.query<{ name: string }>('select name from rooms where id = $1', [id])).rows[0];
      if (!was) throw notFound('That room');
      await t.pool.query('update rooms set name = $2, capacity = $3, note = $4, bookable = $5 where id = $1', [id, b.name, b.capacity ?? null, b.note, b.bookable]);
      if (was.name !== b.name) await t.pool.query('update timetable_slots set room = case when lower(room) = lower($1) then $2 else room end, published_room = case when lower(published_room) = lower($1) then $2 else published_room end where lower(room) = lower($1) or lower(published_room) = lower($1)', [was.name, b.name]);
    } else {
      await t.pool.query('insert into rooms (id, name, capacity, note, bookable) values ($1,$2,$3,$4,$5)', [newId('rm'), b.name, b.capacity ?? null, b.note, b.bookable]);
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'room.saved', entity: 'room', entityId: id ?? b.name, detail: { name: b.name } });
    return this.roomList(t);
  }

  /** Removes a room no lesson uses (its bookings go with it). */
  async deleteRoom(t: TenantCtx, user: { id: string; name: string }, id: string): Promise<RoomRow[]> {
    await this.editable(t);
    const r = (await this.roomList(t)).find((x) => x.id === id);
    if (!r) throw notFound('That room');
    if (r.lessons) throw new ApiError('conflict', tx('{n, plural, one {# lesson uses} other {# lessons use}} this room. Move them to another room first.', { n: r.lessons }));
    await t.pool.query('delete from rooms where id = $1', [id]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'room.removed', entity: 'room', entityId: id, detail: { name: r.name } });
    return this.roomList(t);
  }

  /** A room's day: the lessons the timetable puts in it that day and the bookings made for it. */
  async roomDay(t: TenantCtx, user: { id: string }, roomId: string, date: string): Promise<RoomDay> {
    const room = (await this.roomList(t)).find((x) => x.id === roomId);
    if (!room) throw notFound('That room');
    const day = await this.settings.slotDay(t, date);
    const [lessons, bookings] = await Promise.all([
      day === null ? { rows: [] } : t.pool.query<{ start: string; end: string; label: string }>(
        `select st.starts_at start, st.ends_at "end", c.name || ' · ' || s.name label from live_slots ts join slot_times st on st.slot_id = ts.id
         join classes c on c.id = ts.class_id join subjects s on s.id = ts.subject_id where lower(ts.room) = lower($1) and ts.day = $2 order by st.starts_at`, [room.name, day]),
      t.pool.query<{ id: string; starts_at: string; ends_at: string; purpose: string; booked_by: string | null; who: string | null }>(
        'select b.id, b.starts_at, b.ends_at, b.purpose, b.booked_by, u.name who from room_bookings b left join users u on u.id = b.booked_by where b.room_id = $1 and b.date = $2 order by b.starts_at', [roomId, date]),
    ]);
    return {
      room, date, lessons: lessons.rows,
      bookings: bookings.rows.map((b) => ({ id: b.id, roomId, date, start: b.starts_at, end: b.ends_at, purpose: b.purpose, bookedBy: b.who ?? '', mine: b.booked_by === user.id })),
    };
  }

  /** Books a room for a time on a day the school is open, when no lesson or other booking has it then. */
  async book(t: TenantCtx, user: { id: string; name: string }, b: RoomBookingCreate): Promise<RoomDay> {
    const day = await this.roomDay(t, user, b.roomId, b.date);
    if (!day.room.bookable) throw new ApiError('validation', tx('This room is not for booking.'));
    if (b.date < schoolToday()) throw new ApiError('validation', tx('Choose today or a later day.'), { fields: { date: tx('In the past.') } });
    if ((await this.settings.slotDay(t, b.date)) === null) throw new ApiError('validation', tx('The school is closed that day.'), { fields: { date: tx('Closed.') } });
    const over = (s: string, e: string) => s < b.end && e > b.start;
    const lesson = day.lessons.find((l) => over(l.start, l.end));
    if (lesson) throw new ApiError('conflict', tx('{room} has a lesson then ({lesson}, {start}–{end}).', { room: day.room.name, lesson: lesson.label, start: lesson.start, end: lesson.end }));
    const taken = day.bookings.find((x) => over(x.start, x.end));
    if (taken) throw new ApiError('conflict', tx('{room} is booked then ({purpose}, {start}–{end}).', { room: day.room.name, purpose: taken.purpose, start: taken.start, end: taken.end }));
    await t.pool.query('insert into room_bookings (id, room_id, date, starts_at, ends_at, purpose, booked_by) values ($1,$2,$3,$4,$5,$6,$7)', [newId('bk'), b.roomId, b.date, b.start, b.end, b.purpose, user.id]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'room.booked', entity: 'room', entityId: b.roomId, detail: { date: b.date, start: b.start, end: b.end } });
    return this.roomDay(t, user, b.roomId, b.date);
  }

  /** Cancels a booking: one's own, or anyone's for someone who may edit the timetable. */
  async cancelBooking(t: TenantCtx, user: { id: string; name: string; permissions: readonly string[] }, id: string): Promise<void> {
    const b = (await t.pool.query<{ booked_by: string | null }>('select booked_by from room_bookings where id = $1', [id])).rows[0];
    if (!b) throw notFound('That booking');
    if (b.booked_by !== user.id && !user.permissions.includes('timetable.edit')) throw forbidden(tx('Only the person who booked it, or someone who edits the timetable, can cancel it.'));
    await t.pool.query('delete from room_bookings where id = $1', [id]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'room.unbooked', entity: 'booking', entityId: id });
  }

  // Bell times by day (and by class)

  async periodTimes(t: TenantCtx): Promise<PeriodTimesRow[]> {
    const { rows } = await t.pool.query<{ day: number; class_id: string | null; period: number; starts_at: string; ends_at: string }>('select * from period_times order by day, class_id nulls first, period');
    return rows.map((r) => ({ day: r.day, classId: r.class_id, period: r.period, starts: r.starts_at, ends: r.ends_at }));
  }

  /** Sets one day's own times (for every class, or one), replacing that day's; an empty list puts the usual times back. */
  async putPeriodTimes(t: TenantCtx, user: { id: string; name: string }, b: PeriodTimesPut): Promise<PeriodTimesRow[]> {
    await this.editable(t);
    if (!(await this.days(t)).some((d) => d.day === b.day)) throw new ApiError('validation', tx('That day is not one of your timetable’s days.'));
    if (b.classId && !(await t.pool.query('select 1 from classes where id = $1', [b.classId])).rowCount) throw notFound('That class');
    const known = new Set((await this.periods(t)).map((p) => p.idx));
    const bad = b.times.find((x) => !known.has(x.period));
    if (bad) throw new ApiError('validation', tx('There is no period {p}.', { p: bad.period }));
    // The day's periods must not overlap once the new times are in.
    const sorted = [...b.times].sort((x, y) => x.starts.localeCompare(y.starts));
    for (let i = 1; i < sorted.length; i++) if (sorted[i]!.starts < sorted[i - 1]!.ends) throw new ApiError('validation', tx('Two periods overlap at {time}.', { time: sorted[i]!.starts }));
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      await client.query('delete from period_times where day = $1 and class_id is not distinct from $2', [b.day, b.classId]);
      for (const x of b.times) await client.query('insert into period_times (day, class_id, period, starts_at, ends_at) values ($1,$2,$3,$4,$5)', [b.day, b.classId, x.period, x.starts, x.ends]);
      await client.query('commit');
    } catch (e) { await client.query('rollback').catch(() => undefined); throw e; } finally { client.release(); }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'timetable.times', entity: 'timetable', detail: { day: b.day, classId: b.classId, periods: b.times.length } });
    return this.periodTimes(t);
  }

  /**
   * Someone else takes a lesson. With a date, for that day only (a teacher away): the published lesson keeps its own teacher
   * every other week. Without one, from now on in the draft timetable (a clash fixed), until it is changed again.
   */
  async cover(t: TenantCtx, user: Editor, body: CoverRequest): Promise<void> {
    await this.editable(t);
    if (!(await t.pool.query("select 1 from users where id = $1 and kind = 'staff' and status = 'active'", [body.teacherId])).rowCount) {
      throw new ApiError('validation', tx('Choose someone from the staff list.'), { fields: { teacherId: tx('Choose from the list.') } });
    }
    if (body.date) return this.coverDay(t, user, body.slotId, body.teacherId, body.date);
    const busy = await t.pool.query<{ n: string }>(
      `select count(*) n from draft_slots x join draft_slots me on me.id = $1 where x.day = me.day and x.period = me.period and x.id <> me.id and coalesce(x.cover_teacher_id, x.teacher_id) = $2`, [body.slotId, body.teacherId]);
    if (Number(busy.rows[0]!.n) > 0) throw new ApiError('conflict', 'That teacher already has a class in this period.');
    await this.withinLimit(t, user, body.teacherId, body.slotId, body.over);
    const res = await t.pool.query('update timetable_slots set cover_teacher_id = $2 where id = $1', [body.slotId, body.teacherId]);
    if (!res.rowCount) throw notFound('That period');
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'timetable.cover_set', entity: 'slot', entityId: body.slotId, detail: { teacher: body.teacherId } });
  }

  private async coverDay(t: TenantCtx, user: { id: string; name: string }, slotId: string, teacherId: string, date: string): Promise<void> {
    const slot = (await t.pool.query<{ day: number; period: number; teacher_id: string }>('select day, period, coalesce(cover_teacher_id, teacher_id) teacher_id from live_slots where id = $1', [slotId])).rows[0];
    if (!slot) throw new ApiError('conflict', tx('This lesson is not in the published timetable yet. Publish it first.'));
    if (date < schoolToday()) throw new ApiError('validation', tx('Pick today or a later day.'), { fields: { date: tx('That day has passed.') } });
    if ((await this.settings.slotDay(t, date)) !== slot.day) throw new ApiError('validation', tx('This lesson is not on that day.'), { fields: { date: tx('No such lesson that day.') } });
    // Back to its own teacher: the day's cover is taken away.
    if (teacherId === slot.teacher_id) { await this.uncover(t, user, slotId, date); return; }
    // Free then: no lesson of their own that day and period (unless someone covers it), and no other cover then.
    const busy = await t.pool.query(
      `select 1 from live_slots x where x.day = $1 and x.period = $2 and x.id <> $3 and coalesce(x.cover_teacher_id, x.teacher_id) = $4
         and not exists (select 1 from substitutions s where s.slot_id = x.id and s.date = $5)
       union all select 1 from substitutions s join live_slots x on x.id = s.slot_id where s.date = $5 and x.period = $2 and s.slot_id <> $3 and s.teacher_id = $4 limit 1`,
      [slot.day, slot.period, slotId, teacherId, date]);
    if (busy.rowCount) throw new ApiError('conflict', 'That teacher already has a class in this period.');
    await t.pool.query(`insert into substitutions (id, slot_id, date, teacher_id, created_by) values ($1,$2,$3,$4,$5)
      on conflict (slot_id, date) do update set teacher_id = excluded.teacher_id, created_by = excluded.created_by, created_at = now()`, [newId('sub'), slotId, date, teacherId, user.id]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'timetable.cover_day', entity: 'slot', entityId: slotId, detail: { teacher: teacherId, date } });
    // The colleague covering hears which lesson is theirs that day (they found out only by opening the timetable).
    const c = (await t.pool.query<{ name: string; phone: string | null; email: string | null; class_name: string; subject: string; label: string }>(
      `select u.name, u.phone, u.email, cl.name class_name, sb.name subject, p.label from live_slots x join users u on u.id = $2 join classes cl on cl.id = x.class_id
       join subjects sb on sb.id = x.subject_id join periods p on p.idx = x.period where x.id = $1`, [slotId, teacherId])).rows[0];
    if (c && (c.phone || c.email)) {
      await this.messenger.notify(t, 'timetable.cover', [{ to: c.phone ?? '', email: c.email, vars: { name: c.name.split(' ')[0]!, class: c.class_name, subject: c.subject, date: () => fmtDate(date, 'weekday'), period: c.label } }]);
    }
  }

  /** Takes a day's cover away: the lesson's own teacher takes it that day. */
  async uncover(t: TenantCtx, user: { id: string; name: string }, slotId: string, date: string): Promise<void> {
    await this.editable(t);
    const r = await t.pool.query('delete from substitutions where slot_id = $1 and date = $2', [slotId, date]);
    if (!r.rowCount) throw notFound(tx('That cover'));
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'timetable.cover_removed', entity: 'slot', entityId: slotId, detail: { date } });
  }

  /** Covers arranged from today on, for the timetable page's list (and a teacher's lessons on a day, from Staff attendance). */
  async covers(t: TenantCtx, q: { teacherId?: string; date?: string } = {}): Promise<CoverRow[]> {
    const { rows } = await t.pool.query<{ slot_id: string; date: string; class_name: string; subject: string; period: number; label: string; teacher_id: string; teacher: string; own_id: string; own: string }>(
      `select s.slot_id, s.date::text date, c.name class_name, sb.name subject, x.period, p.label, s.teacher_id, u.name teacher, coalesce(x.cover_teacher_id, x.teacher_id) own_id, ou.name own
       from substitutions s join live_slots x on x.id = s.slot_id join classes c on c.id = x.class_id join subjects sb on sb.id = x.subject_id join periods p on p.idx = x.period
         join users u on u.id = s.teacher_id join users ou on ou.id = coalesce(x.cover_teacher_id, x.teacher_id)
       where s.date >= $1 and ($2::date is null or s.date = $2) and ($3::text is null or coalesce(x.cover_teacher_id, x.teacher_id) = $3)
       order by s.date, x.period, c.grade, c.section limit 300`, [schoolToday(), q.date ?? null, q.teacherId ?? null]);
    return rows.map((r) => ({ slotId: r.slot_id, date: r.date, className: r.class_name, subject: r.subject, period: r.period, periodLabel: r.label, teacherId: r.teacher_id, teacherName: r.teacher, ownTeacherId: r.own_id, ownTeacherName: r.own }));
  }

  /** A teacher's published lessons on one date, with any cover already arranged, so cover can be arranged for each. */
  async lessonsOn(t: TenantCtx, teacherId: string, date: string): Promise<LessonOn[]> {
    const day = await this.settings.slotDay(t, date);
    if (day === null) return [];
    const { rows } = await t.pool.query<{ id: string; class_name: string; subject: string; period: number; label: string; starts_at: string; ends_at: string; cover_id: string | null; cover: string | null }>(
      `select x.id, c.name class_name, sb.name subject, x.period, p.label, st.starts_at, st.ends_at, s.teacher_id cover_id, u.name cover
       from live_slots x join classes c on c.id = x.class_id join subjects sb on sb.id = x.subject_id join periods p on p.idx = x.period join slot_times st on st.slot_id = x.id
         left join substitutions s on s.slot_id = x.id and s.date = $3 left join users u on u.id = s.teacher_id
       where x.day = $2 and coalesce(x.cover_teacher_id, x.teacher_id) = $1 order by st.starts_at`, [teacherId, day, date]);
    return rows.map((r) => ({ slotId: r.id, className: r.class_name, subject: r.subject, period: r.period, periodLabel: r.label, starts: r.starts_at, ends: r.ends_at, coverId: r.cover_id, coverName: r.cover }));
  }

  /** Who is free to cover one lesson on a date: staff with no lesson then and no other cover then, the lightest week first. */
  async freeOn(t: TenantCtx, slotId: string, date: string): Promise<TeacherOption[]> {
    const slot = (await t.pool.query<{ day: number; period: number }>('select day, period from live_slots where id = $1', [slotId])).rows[0];
    if (!slot) throw notFound('That period');
    const { rows } = await t.pool.query<{ id: string; name: string; subjects: string[]; load: string; max: number; free: boolean }>(
      `select u.id, u.name, array(select s.name from staff_subjects ss join subjects s on s.id = ss.subject_id where ss.user_id = u.id order by s.name) subjects,
         (select count(distinct coalesce(x.together, x.id)) from live_slots x where coalesce(x.cover_teacher_id, x.teacher_id) = u.id) load, st.max_periods_per_week max,
         not exists (select 1 from live_slots x where x.day = $1 and x.period = $2 and coalesce(x.cover_teacher_id, x.teacher_id) = u.id
             and not exists (select 1 from substitutions s where s.slot_id = x.id and s.date = $3))
           and not exists (select 1 from substitutions s join live_slots x on x.id = s.slot_id where s.date = $3 and x.period = $2 and s.teacher_id = u.id and s.slot_id <> $4) free
       from users u join staff st on st.user_id = u.id where u.kind = 'staff' and u.status = 'active' order by free desc, load, u.name`, [slot.day, slot.period, date, slotId]);
    return rows.map((r) => ({ id: r.id, name: r.name, subjects: r.subjects, load: Number(r.load), max: r.max, free: r.free }));
  }

  /** Makes the draft the live timetable and tells the people it changes for. Refuses while any clash is open. */
  async publish(t: TenantCtx, user: { id: string; name: string }): Promise<{ families: number; teachers: number; version: number }> {
    if ((await this.clashes(t)).length) throw new ApiError('conflict', 'Fix the clash before publishing.');
    const changed = await t.pool.query<{ class_id: string; teacher_id: string }>(
      `select class_id, coalesce(cover_teacher_id, teacher_id) teacher_id from timetable_slots where removed or teacher_id is distinct from published_teacher_id or subject_id is distinct from published_subject_id or cover_teacher_id is distinct from published_cover_id or room is distinct from published_room
       union select class_id, coalesce(published_cover_id, published_teacher_id) from timetable_slots where (removed or teacher_id is distinct from published_teacher_id or subject_id is distinct from published_subject_id or cover_teacher_id is distinct from published_cover_id or room is distinct from published_room) and published_teacher_id is not null`);
    const classes = [...new Set(changed.rows.map((r) => r.class_id))];
    const teachers = [...new Set(changed.rows.map((r) => r.teacher_id))];
    const fam = classes.length ? await t.pool.query<{ n: string }>('select count(distinct sg.guardian_id) n from students s join student_guardians sg on sg.student_id = s.id where s.class_id = any($1)', [classes]) : null;
    // Lessons taken out leave now; every other lesson's draft becomes what families, teachers and the bus read.
    await t.pool.query('delete from timetable_slots where removed');
    await t.pool.query('update timetable_slots set published_teacher_id = teacher_id, published_subject_id = subject_id, published_cover_id = cover_teacher_id, published_room = room');
    await t.pool.query("update meta set value = to_jsonb((value)::int + 1) where key = 'timetable.version'");
    await t.pool.query("update meta set value = to_jsonb($1::text) where key = 'timetable.publishedAt'", [new Date().toISOString()]);
    const v = await t.pool.query<{ value: number }>("select value from meta where key = 'timetable.version'");
    if (teachers.length) {
      const phones = await t.pool.query<{ phone: string | null; email: string | null }>("select phone, email from users where id = any($1) and status = 'active'", [teachers]);
      await this.messenger.notify(t, 'timetable.published', phones.rows.filter((p) => p.phone || p.email).map((p) => ({ to: p.phone ?? '', email: p.email, vars: {} })));
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'timetable.published', entity: 'timetable', detail: { classes: classes.length, teachers: teachers.length } });
    return { families: Number(fam?.rows[0]?.n ?? 0), teachers: teachers.length, version: Number(v.rows[0]!.value) };
  }

  /** Everyone who could take a period, the free ones first. */
  async teachers(t: TenantCtx, slotId: string): Promise<TeacherOption[]> {
    const { rows } = await t.pool.query<{ id: string; name: string; subjects: string[]; load: string; max: number; free: boolean }>(
      `select u.id, u.name, array(select s.name from staff_subjects ss join subjects s on s.id = ss.subject_id where ss.user_id = u.id order by s.name) subjects,
         (select count(distinct coalesce(x.together, x.id)) from draft_slots x where coalesce(x.cover_teacher_id, x.teacher_id) = u.id) load, st.max_periods_per_week max,
         not exists (select 1 from draft_slots x join draft_slots me on me.id = $1 where x.day = me.day and x.period = me.period and x.id <> me.id and coalesce(x.cover_teacher_id, x.teacher_id) = u.id) free
       from users u join staff st on st.user_id = u.id where u.kind = 'staff' and u.status = 'active' and ${TEACHES}
       order by free desc, exists (select 1 from staff_subjects ss join draft_slots me on me.id = $1 and me.subject_id = ss.subject_id where ss.user_id = u.id) desc, load, u.name`, [slotId]);
    return rows.map((r) => ({ id: r.id, name: r.name, subjects: r.subjects, load: Number(r.load), max: r.max, free: r.free }));
  }

  async loads(t: TenantCtx, classId: string): Promise<TeacherLoad[]> {
    const { rows } = await t.pool.query<{ id: string; name: string; load: string; max: number; subjects: string[] }>(
      `select u.id, u.name, (select count(distinct coalesce(x.together, x.id)) from draft_slots x where coalesce(x.cover_teacher_id, x.teacher_id) = u.id) load, st.max_periods_per_week max,
         array(select s.name from staff_subjects ss join subjects s on s.id = ss.subject_id where ss.user_id = u.id) subjects
       from users u join staff st on st.user_id = u.id
       where u.id in (select teacher_id from draft_slots where class_id = $1 union select cover_teacher_id from draft_slots where class_id = $1 and cover_teacher_id is not null)
       order by 3 desc, u.name`, [classId]);
    return rows.map((r) => ({ teacherId: r.id, name: r.name, periodsPerWeek: Number(r.load), max: r.max, subjects: r.subjects }));
  }

  async classes(t: TenantCtx): Promise<ClassInfo[]> {
    const { rows } = await t.pool.query<{ id: string; name: string; grade: number; section: string; n: string; tid: string | null; tname: string | null; medium: string | null }>(
      `select c.id, c.name, c.grade, c.section, (select count(*) from students s where s.class_id = c.id and s.status = 'active') n, c.class_teacher_id tid, u.name tname, c.medium
       from classes c left join users u on u.id = c.class_teacher_id order by c.grade, c.section`);
    return rows.map((r) => ({ id: r.id, name: r.name, grade: r.grade, section: r.section, studentCount: Number(r.n), classTeacherId: r.tid, classTeacherName: r.tname, medium: r.medium }));
  }
}
