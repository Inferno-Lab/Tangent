import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Put, Query } from '@nestjs/common';
import { AccidentInput, CheckupPut, DEFAULT_CHECKUP_ITEMS, DEFAULT_HEALTH_KINDS, HEALTH_PARTS, HealthNoteInput, MedicineAnswer, MedicineGive, MedicineInput, addDays, fmtDate, itemName, schoolToday, tx,
  type AccidentRow, type CheckupDue, type CheckupItem, type CheckupPage, type FamilyHealth, type HealthKind, type HealthNoteRow, type MedicineRow } from '@tangent/contracts';
import { newId } from '@tangent/db';
import { ApiError, ZodPipe, forbidden, notFound } from '@tangent/nest-kit';
import type { z } from 'zod';
import { CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { allInClass, appParent, appStaff, classNamed, familiesOf, filesOf, filesThere, kidOf, notFuture, type Actor } from './early-years.js';
import { FamilyService } from './family.service.js';
import { FilesService } from './files.service.js';
import { AuditService, Messenger, SettingsService, classScope, mayTeach, maySee } from './support.js';

type Kid = { student_id: string; student: string; class_name: string; class_id: string };
type NoteRaw = Kid & { id: string; kind: string; text: string; action: string; by_name: string; created_at: Date };
type MedRaw = Kid & { id: string; name: string; dose: string; times: string[]; from_date: string; to_date: string; reason: string; status: MedicineRow['status']; note: string; by_name: string };
type AccRaw = Kid & { id: string; at: Date; place: string; what: string; done: string; file_ids: string[]; read_at: Date | null; by_name: string };
const KID = 's.id student_id, s.name student, c.name class_name, s.class_id';
const JOIN = 'join students s on s.id = x.student_id join classes c on c.id = s.class_id';
const kid = (r: Kid) => ({ studentId: r.student_id, studentName: r.student, className: r.class_name });
type Q = { classId?: string; studentId?: string };

/**
 * Health and safety (preschool plan §7.1): what every adult with a child must know, medicine given only with the family's
 * consent (where the school asks for it), accidents told at once, and the check-ups of the year.
 */
@Injectable()
export class HealthService {
  constructor(private readonly settings: SettingsService, private readonly audit: AuditService, private readonly messenger: Messenger) {}

  private kinds(t: TenantCtx): Promise<HealthKind[]> { return this.settings.value(t, 'health.kinds', DEFAULT_HEALTH_KINDS); }
  checkupItems(t: TenantCtx): Promise<CheckupItem[]> { return this.settings.value(t, 'health.checkupItems', DEFAULT_CHECKUP_ITEMS); }

  // ── Allergies and conditions ────────────────────────────────────────────────

  private async noteRows(t: TenantCtx, where: string, args: unknown[]): Promise<HealthNoteRow[]> {
    const kinds = await this.kinds(t);
    const { rows } = await t.pool.query<NoteRaw>(`select x.id, x.kind, x.text, x.action, x.by_name, x.created_at, ${KID} from health_notes x ${JOIN} where s.status = 'active' and ${where} order by c.grade, c.section, s.name, x.created_at limit 2000`, args);
    return rows.map((r) => { const k = kinds.find((i) => i.key === r.kind); return { ...kid(r), id: r.id, kind: r.kind, kindName: k ? itemName(k) : r.kind, alert: k?.alert ?? true, text: r.text, action: r.action, by: r.by_name, at: r.created_at.toISOString() }; });
  }

  async notes(t: TenantCtx, who: Actor, q: Q): Promise<HealthNoteRow[]> {
    return this.noteRows(t, '($1::text[] is null or s.class_id = any($1)) and ($2::text is null or s.class_id = $2) and ($3::text is null or s.id = $3)', [await classScope(t, who), q.classId || null, q.studentId || null]);
  }

  private async saveNote(t: TenantCtx, by: { id: string; name: string }, name: string, b: z.output<typeof HealthNoteInput>, id?: string): Promise<HealthNoteRow> {
    if (!(await this.kinds(t)).some((k) => k.key === b.kind)) throw new ApiError('validation', tx('Choose one of the school’s kinds.'), { fields: { kind: tx('Choose from the list.') } });
    const key = id ?? newId('hln');
    if (id) await t.pool.query('update health_notes set kind = $2, text = $3, action = $4, by_id = $5, by_name = $6 where id = $1', [id, b.kind, b.text, b.action, by.id, by.name]);
    else await t.pool.query('insert into health_notes (id, student_id, kind, text, action, by_id, by_name) values ($1,$2,$3,$4,$5,$6,$7)', [key, b.studentId, b.kind, b.text, b.action, by.id, by.name]);
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'health.noted', entity: 'student', entityId: b.studentId, detail: { name } });
    return (await this.noteRows(t, 'x.id = $1', [key]))[0]!;
  }

  async addNote(t: TenantCtx, who: Actor, b: z.output<typeof HealthNoteInput>): Promise<HealthNoteRow> { return this.saveNote(t, who, (await kidOf(t, who, b.studentId)).name, b); }

  private async noteOf(t: TenantCtx, who: Actor, id: string): Promise<{ student_id: string; name: string }> {
    const n = (await t.pool.query<{ student_id: string }>('select student_id from health_notes where id = $1', [id])).rows[0];
    if (!n) throw notFound(tx('That note'));
    return { student_id: n.student_id, name: (await kidOf(t, who, n.student_id)).name };
  }

  async putNote(t: TenantCtx, who: Actor, id: string, b: z.output<typeof HealthNoteInput>): Promise<HealthNoteRow> {
    const n = await this.noteOf(t, who, id);
    return this.saveNote(t, who, n.name, { ...b, studentId: n.student_id }, id);
  }

  async removeNote(t: TenantCtx, who: Actor, id: string): Promise<void> {
    const n = await this.noteOf(t, who, id);
    await t.pool.query('delete from health_notes where id = $1', [id]);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'health.note_removed', entity: 'student', entityId: n.student_id, detail: { name: n.name } });
  }

  // ── Medicine ────────────────────────────────────────────────────────────────

  private async medRows(t: TenantCtx, where: string, args: unknown[]): Promise<MedicineRow[]> {
    const today = schoolToday();
    const { rows } = await t.pool.query<MedRaw>(`select x.id, x.name, x.dose, x.times, x.from_date::text, x.to_date::text, x.reason, x.status, x.note, x.by_name, ${KID} from health_medicines x ${JOIN}
      where s.status = 'active' and ${where} order by x.to_date desc, s.name, x.created_at desc limit 500`, args);
    const given = (await t.pool.query<{ medicine_id: string; on_date: string; time: string; given_at: Date; note: string; by_name: string }>('select medicine_id, on_date::text, time, given_at, note, by_name from health_given where medicine_id = any($1) order by given_at desc', [rows.map((r) => r.id)])).rows;
    return rows.map((r) => {
      const own = given.filter((g) => g.medicine_id === r.id), now = own.filter((g) => g.on_date === today);
      return { ...kid(r), id: r.id, name: r.name, dose: r.dose, times: r.times, from: r.from_date, to: r.to_date, reason: r.reason, status: r.status, note: r.note, askedBy: r.by_name,
        today: r.status === 'agreed' && r.from_date <= today && r.to_date >= today ? r.times.map((time) => { const g = now.find((x) => x.time === time); return { time, givenAt: g?.given_at.toISOString() ?? null, by: g?.by_name ?? '' }; }) : [],
        given: own.slice(0, 30).map((g) => ({ at: g.given_at.toISOString(), time: g.time, by: g.by_name, note: g.note })) };
    });
  }

  /** Running, waiting or lately ended: `today` leaves out what is not given today. */
  async medicines(t: TenantCtx, who: Actor, q: Q & { today?: boolean }): Promise<MedicineRow[]> {
    const day = schoolToday();
    return this.medRows(t, `($1::text[] is null or s.class_id = any($1)) and ($2::text is null or s.class_id = $2) and ($3::text is null or s.id = $3) and x.to_date >= $4 and ($5 = false or (x.status = 'agreed' and x.from_date <= $6 and x.to_date >= $6))`,
      [await classScope(t, who), q.classId || null, q.studentId || null, q.today ? day : addDays(day, -60), !!q.today, day]);
  }

  private async insertMed(t: TenantCtx, by: { id: string; name: string }, b: z.output<typeof MedicineInput>, status: MedicineRow['status'], consent: string): Promise<string> {
    if (b.to < schoolToday()) throw new ApiError('validation', tx('This has already ended.'), { fields: { to: tx('Pick today or a later day.') } });
    const id = newId('med');
    await t.pool.query(`insert into health_medicines (id, student_id, name, dose, times, from_date, to_date, reason, status, consent, consent_at, by_id, by_name) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, case when $10 <> '' then now() end, $11,$12)`,
      [id, b.studentId, b.name, b.dose, JSON.stringify([...new Set(b.times)].sort()), b.from, b.to, b.reason, status, consent, by.id, by.name]);
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'health.medicine_added', entity: 'student', entityId: b.studentId, detail: { medicine: b.name } });
    return id;
  }

  /** The office writes one down: it waits for the family, unless they signed on paper or the school does not ask. */
  async addMedicine(t: TenantCtx, who: Actor, b: z.output<typeof MedicineInput>): Promise<MedicineRow> {
    await kidOf(t, who, b.studentId);
    const wait = !b.consent && (await this.settings.value<boolean>(t, 'health.medicineConsent', true));
    const id = await this.insertMed(t, who, b, wait ? 'waiting' : 'agreed', b.consent ? 'paper' : '');
    if (wait) await this.tell(t, 'health.medicineConsent', b.studentId, { medicine: b.name });
    return (await this.medRows(t, 'x.id = $1', [id]))[0]!;
  }

  private async tell(t: TenantCtx, key: string, studentId: string, vars: Record<string, string | (() => string)>): Promise<void> {
    await this.messenger.notify(t, key, (await familiesOf(t, [studentId])).map((f) => ({ to: f.to, email: f.email, vars: { student: f.student, ...vars } })));
  }

  private async medOf(t: TenantCtx, id: string): Promise<MedicineRow> {
    const m = (await this.medRows(t, 'x.id = $1', [id]))[0];
    if (!m) throw notFound(tx('That medicine'));
    return m;
  }

  private async setMed(t: TenantCtx, by: { id: string; name: string }, m: MedicineRow, from: MedicineRow['status'][], to: MedicineRow['status'], o: { note?: string; consent?: string; action: string }): Promise<MedicineRow> {
    const r = await t.pool.query(`update health_medicines set status = $2, note = coalesce($3, note), consent = case when $4 <> '' then $4 else consent end, consent_at = case when $4 <> '' then now() else consent_at end where id = $1 and status = any($5)`, [m.id, to, o.note ?? null, o.consent ?? '', from]);
    if (!r.rowCount) throw new ApiError('conflict', tx('This was already answered.'));
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: o.action, entity: 'student', entityId: m.studentId, detail: { medicine: m.name, status: to } });
    return this.medOf(t, m.id);
  }

  /** The school answers what a family asked: asking was their consent. */
  async answerMedicine(t: TenantCtx, who: Actor, id: string, b: z.output<typeof MedicineAnswer>): Promise<MedicineRow> {
    const m = await this.medOf(t, id);
    await kidOf(t, who, m.studentId);
    const done = await this.setMed(t, who, m, ['asked'], b.yes ? 'agreed' : 'declined', { note: b.note, action: 'health.medicine_answered' });
    await this.tell(t, 'health.medicineAnswered', m.studentId, { medicine: m.name, answer: () => (b.yes ? tx('the school will give it') : tx('the school cannot give it. {why}', { why: b.note })) });
    return done;
  }

  async stopMedicine(t: TenantCtx, who: Actor, id: string): Promise<MedicineRow> {
    const m = await this.medOf(t, id);
    await kidOf(t, who, m.studentId);
    return this.setMed(t, who, m, ['asked', 'waiting', 'agreed'], 'stopped', { action: 'health.medicine_stopped' });
  }

  async give(t: TenantCtx, who: Actor, id: string, b: z.output<typeof MedicineGive>): Promise<MedicineRow> {
    const m = await this.medOf(t, id), today = schoolToday();
    await kidOf(t, who, m.studentId);
    if (m.status !== 'agreed') throw new ApiError('conflict', m.status === 'waiting' ? tx('The family has not agreed to this medicine yet.') : tx('This medicine is not to be given.'));
    if (today < m.from || today > m.to) throw new ApiError('conflict', tx('This medicine is not given today.'));
    const time = b.time ?? m.today.find((x) => !x.givenAt)?.time;
    if (!time || !m.times.includes(time)) throw new ApiError('conflict', tx('Every dose of today was already given.'));
    const put = await t.pool.query('insert into health_given (id, medicine_id, on_date, time, note, by_id, by_name) values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing', [newId('mgv'), id, today, time, b.note, who.id, who.name]);
    if (!put.rowCount) throw new ApiError('conflict', tx('This dose was already given.'));
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'health.medicine_given', entity: 'student', entityId: m.studentId, detail: { medicine: m.name, time } });
    await this.tell(t, 'health.medicineGiven', m.studentId, { medicine: m.name, time: () => fmtDate(new Date(), 'time') });
    return this.medOf(t, id);
  }

  // ── Accidents ───────────────────────────────────────────────────────────────

  private async accRows(t: TenantCtx, where: string, args: unknown[]): Promise<AccidentRow[]> {
    const { rows } = await t.pool.query<AccRaw>(`select x.id, x.at, x.place, x.what, x.done, x.file_ids, x.read_at, x.by_name, ${KID} from health_accidents x ${JOIN} where ${where} order by x.at desc limit 300`, args);
    const files = await filesOf(t, rows.flatMap((r) => r.file_ids));
    return rows.map((r) => ({ ...kid(r), id: r.id, at: r.at.toISOString(), place: r.place, what: r.what, done: r.done, by: r.by_name, files: files(r.file_ids), readAt: r.read_at?.toISOString() ?? null }));
  }

  async accidents(t: TenantCtx, who: Actor, q: Q): Promise<AccidentRow[]> {
    return this.accRows(t, '($1::text[] is null or s.class_id = any($1)) and ($2::text is null or s.class_id = $2) and ($3::text is null or s.id = $3)', [await classScope(t, who), q.classId || null, q.studentId || null]);
  }

  /** Kept as written: an accident record is never changed or removed. */
  async accident(t: TenantCtx, who: Actor, b: z.output<typeof AccidentInput>): Promise<AccidentRow> {
    const k = await kidOf(t, who, b.studentId), at = new Date(b.at);
    if (at.getTime() > Date.now() + 5 * 60_000) throw new ApiError('validation', tx('Pick a time that has passed.'), { fields: { at: tx('Pick a time that has passed.') } });
    await filesThere(t, who, 'health_photo', b.fileIds);
    const id = newId('acc');
    await t.pool.query('insert into health_accidents (id, student_id, at, place, what, done, file_ids, by_id, by_name) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [id, k.id, at, b.place, b.what, b.done, JSON.stringify(b.fileIds), who.id, who.name]);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'health.accident', entity: 'student', entityId: k.id, detail: { name: k.name } });
    const end = (s: string) => (/[.!?।]$/.test(s) ? s : `${s}.`);
    await this.tell(t, 'health.accident', k.id, { time: () => fmtDate(at, 'time'), what: end(b.what), done: end(b.done) });
    return (await this.accRows(t, 'x.id = $1', [id]))[0]!;
  }

  // ── Check-ups ───────────────────────────────────────────────────────────────

  async checkups(t: TenantCtx, who: Actor, classId: string, on: string): Promise<CheckupPage> {
    await maySee(t, who, classId);
    const c = await classNamed(t, classId), items = await this.checkupItems(t);
    const kids = (await t.pool.query<{ id: string; name: string; roll_no: string }>(`select id, name, coalesce(roll_no, '') roll_no from students where class_id = $1 and status = 'active' order by nullif(regexp_replace(coalesce(roll_no, ''), '\\D', '', 'g'), '')::numeric nulls last, name`, [classId])).rows;
    const all = (await t.pool.query<{ student_id: string; on_date: string; values: Record<string, string>; note: string }>('select student_id, on_date::text, values, note from health_checkups where student_id = any($1) and on_date <= $2 order by on_date desc', [kids.map((k) => k.id), on])).rows;
    return { classId, className: c.name, on, items: items.map((i) => ({ key: i.key, name: itemName(i), kind: i.kind, unit: i.unit, choices: i.choices.map((v) => ({ value: v, label: tx(v) })) })),
      days: (await t.pool.query<{ d: string }>('select distinct x.on_date::text d from health_checkups x join students s on s.id = x.student_id where s.class_id = $1 order by d desc limit 12', [classId])).rows.map((r) => r.d),
      students: kids.map((k) => { const own = all.filter((r) => r.student_id === k.id), now = own.find((r) => r.on_date === on), before = own.find((r) => r.on_date < on); return { studentId: k.id, name: k.name, rollNo: k.roll_no, values: now?.values ?? {}, note: now?.note ?? '', before: before?.values ?? {}, beforeOn: before?.on_date ?? null }; }) };
  }

  async putCheckups(t: TenantCtx, who: Actor, b: z.output<typeof CheckupPut>): Promise<CheckupPage> {
    await mayTeach(t, who, b.classId);
    notFuture(b.on, schoolToday(), 'on');
    await allInClass(t, b.classId, b.rows.map((r) => r.studentId));
    const items = await this.checkupItems(t);
    const rows = b.rows.map((r) => ({ id: newId('chk'), student: r.studentId, note: r.note, values: Object.fromEntries(Object.entries(r.values).filter(([, v]) => v !== '').map(([k, v]) => {
      const i = items.find((x) => x.key === k);
      if (!i || (i.kind === 'choice' && !i.choices.includes(v)) || (i.kind === 'number' && !/^\d{1,4}(\.\d{1,2})?$/.test(v))) throw new ApiError('validation', tx('“{value}” does not fit {item}.', { value: v, item: i ? itemName(i) : k }), { fields: { [`${r.studentId}.${k}`]: i?.kind === 'number' ? tx('A number, like 98.5.') : tx('Choose again.') } });
      return [k, v];
    })) }));
    // A child left empty was not checked that day.
    await t.pool.query('delete from health_checkups where on_date = $1 and student_id = any($2)', [b.on, rows.filter((r) => !Object.keys(r.values).length && !r.note).map((r) => r.student)]);
    await t.pool.query(`insert into health_checkups (id, student_id, on_date, values, note, by_id, by_name) select x.id, x.student, $2, x.values, x.note, $3, $4 from jsonb_to_recordset($1::jsonb) as x(id text, student text, values jsonb, note text)
      on conflict (student_id, on_date) do update set values = excluded.values, note = excluded.note, by_id = excluded.by_id, by_name = excluded.by_name`, [JSON.stringify(rows.filter((r) => Object.keys(r.values).length || r.note)), b.on, who.id, who.name]);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'health.checked', entity: 'class', entityId: b.classId, detail: { date: b.on, children: rows.length } });
    return this.checkups(t, who, b.classId, b.on);
  }

  /** When each class was last checked and when it is due, by the school's own gap (0: no gap, nothing is ever due). */
  async due(t: TenantCtx, who: Actor): Promise<CheckupDue[]> {
    const months = await this.settings.value<number>(t, 'health.checkupMonths', 3), today = schoolToday();
    const { rows } = await t.pool.query<{ id: string; name: string; last: string | null; next: string | null }>(
      `select c.id, c.name, max(x.on_date)::text last, case when $2 > 0 then (max(x.on_date) + make_interval(months => $2))::date::text end next
       from classes c join students s on s.class_id = c.id and s.status = 'active' left join health_checkups x on x.student_id = s.id where ($1::text[] is null or c.id = any($1)) group by c.id order by c.grade, c.section`, [await classScope(t, who), months]);
    return rows.map((r) => ({ classId: r.id, className: r.name, lastOn: r.last, dueOn: r.next, due: months > 0 && (!r.last || r.next! <= today) }));
  }

  // ── The family ──────────────────────────────────────────────────────────────

  private async shown(t: TenantCtx): Promise<Set<string>> {
    const on = new Set((await this.settings.effective(t)).features);
    return new Set((await this.settings.value<string[]>(t, 'health.families', [...HEALTH_PARTS])).filter((p) => p === 'notes' || on.has(`health.${p}`)));
  }

  async forChild(t: TenantCtx, children: string[], studentId: string): Promise<FamilyHealth> {
    if (!children.includes(studentId)) throw notFound(tx('That student'));
    const parts = await this.shown(t), items = await this.checkupItems(t);
    const checks = parts.has('checkups') ? (await t.pool.query<{ on_date: string; values: Record<string, string>; note: string }>('select on_date::text, values, note from health_checkups where student_id = $1 order by on_date desc limit 24', [studentId])).rows : [];
    return {
      parts: HEALTH_PARTS.filter((p) => parts.has(p)), canAsk: await this.settings.value<boolean>(t, 'health.familiesAsk', true), kinds: (await this.kinds(t)).map((k) => ({ key: k.key, name: itemName(k) })),
      notes: parts.has('notes') ? await this.noteRows(t, 's.id = $1', [studentId]) : [], medicine: parts.has('medicine') ? await this.medRows(t, 's.id = $1', [studentId]) : [], accidents: parts.has('accidents') ? await this.accRows(t, 's.id = $1', [studentId]) : [],
      checkups: checks.map((c) => ({ on: c.on_date, note: c.note, items: items.filter((i) => c.values[i.key]).map((i) => ({ name: itemName(i), value: i.kind === 'choice' ? tx(c.values[i.key]!) : [c.values[i.key], i.unit].filter(Boolean).join(' ') })) })),
    };
  }

  private async mayAsk(t: TenantCtx, part: string): Promise<void> {
    if (!(await this.settings.value<boolean>(t, 'health.familiesAsk', true)) || !(await this.shown(t)).has(part)) throw forbidden(tx('Your school takes this at the office.'));
  }

  async familyNote(t: TenantCtx, by: { id: string; name: string }, b: z.output<typeof HealthNoteInput>): Promise<HealthNoteRow> { await this.mayAsk(t, 'notes'); return this.saveNote(t, by, by.name, b); }

  async familyMedicine(t: TenantCtx, by: { id: string; name: string }, b: z.output<typeof MedicineInput>): Promise<MedicineRow> {
    await this.mayAsk(t, 'medicine');
    return this.medOf(t, await this.insertMed(t, by, b, 'asked', by.name));
  }

  /** The family answers what the school asked, or stops a medicine they agreed to. */
  async familyAnswer(t: TenantCtx, by: { id: string; name: string }, id: string, b: z.output<typeof MedicineAnswer>): Promise<MedicineRow> {
    const m = await this.medOf(t, id);
    return m.status === 'waiting' ? this.setMed(t, by, m, ['waiting'], b.yes ? 'agreed' : 'declined', { note: b.note, consent: b.yes ? by.name : '', action: 'health.medicine_consent' })
      : this.setMed(t, by, m, b.yes ? [] : ['asked', 'agreed'], 'stopped', { note: b.note, action: 'health.medicine_stopped' });
  }

  async read(t: TenantCtx, children: string[], id: string): Promise<{ ok: true }> {
    const r = await t.pool.query('update health_accidents set read_at = coalesce(read_at, now()) where id = $1 and student_id = any($2)', [id, children]);
    if (!r.rowCount) throw notFound(tx('That record'));
    return { ok: true };
  }

  async childOf(t: TenantCtx, medicineId: string): Promise<string> { return (await this.medOf(t, medicineId)).studentId; }
}

@Controller('v1/health')
@RequireModule('health')
export class HealthController {
  constructor(private readonly s: HealthService) {}

  @Get('notes') @Require('health.read')
  notes(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query() q: Q) { return this.s.notes(t, u, q); }

  @Post('notes') @HttpCode(200) @Require('health.write')
  add(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(HealthNoteInput)) b: z.output<typeof HealthNoteInput>) { return this.s.addNote(t, u, b); }

  @Put('notes/:id') @Require('health.write')
  put(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(HealthNoteInput)) b: z.output<typeof HealthNoteInput>) { return this.s.putNote(t, u, id, b); }

  @Delete('notes/:id') @HttpCode(204) @Require('health.write')
  remove(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.removeNote(t, u, id); }

  @Get('medicine') @RequireModule('health.medicine') @Require('health.read')
  medicines(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query() q: Q) { return this.s.medicines(t, u, { classId: q.classId, studentId: q.studentId }); }

  @Post('medicine') @HttpCode(200) @RequireModule('health.medicine') @Require('health.write')
  medicine(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(MedicineInput)) b: z.output<typeof MedicineInput>) { return this.s.addMedicine(t, u, b); }

  @Post('medicine/:id/answer') @HttpCode(200) @RequireModule('health.medicine') @Require('health.write')
  answer(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(MedicineAnswer)) b: z.output<typeof MedicineAnswer>) { return this.s.answerMedicine(t, u, id, b); }

  @Post('medicine/:id/stop') @HttpCode(200) @RequireModule('health.medicine') @Require('health.write')
  stop(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.stopMedicine(t, u, id); }

  @Post('medicine/:id/give') @HttpCode(200) @RequireModule('health.medicine') @Require('health.write')
  give(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(MedicineGive)) b: z.output<typeof MedicineGive>) { return this.s.give(t, u, id, b); }

  @Get('accidents') @RequireModule('health.accidents') @Require('health.read')
  accidents(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query() q: Q) { return this.s.accidents(t, u, q); }

  @Post('accidents') @HttpCode(200) @RequireModule('health.accidents') @Require('health.write')
  accident(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(AccidentInput)) b: z.output<typeof AccidentInput>) { return this.s.accident(t, u, b); }

  @Get('checkups/due') @RequireModule('health.checkups') @Require('health.read')
  due(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser) { return this.s.due(t, u); }

  @Get('checkups') @RequireModule('health.checkups') @Require('health.read')
  checkups(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query('classId') classId: string, @Query('on') on?: string) { return this.s.checkups(t, u, classId, /^\d{4}-\d{2}-\d{2}$/.test(on ?? '') ? on! : schoolToday()); }

  @Put('checkups') @RequireModule('health.checkups') @Require('health.write')
  putCheckups(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(CheckupPut)) b: z.output<typeof CheckupPut>) { return this.s.putCheckups(t, u, b); }
}

/** The app: a teacher sees what to know and give today; a parent reads their child's, asks, agrees and answers. */
@Controller('v1/f/health')
@RequireModule('health')
export class FamilyHealthController {
  constructor(private readonly s: HealthService, private readonly f: FamilyService, private readonly files: FilesService) {}

  @Get('class')
  async class(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query('classId') classId?: string) {
    const w = await appStaff(this.f, t, u, 'health.read');
    return this.files.shown(t, u, { canWrite: w.permissions.includes('health.write'), notes: await this.s.notes(t, w, { classId }), medicine: await this.s.medicines(t, w, { classId, today: true }), accidents: await this.s.accidents(t, w, { classId }) });
  }

  @Post('medicine/:id/give') @HttpCode(200) @RequireModule('health.medicine')
  async give(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(MedicineGive)) b: z.output<typeof MedicineGive>) { return this.s.give(t, await appStaff(this.f, t, u, 'health.write'), id, b); }

  @Post('accidents') @HttpCode(200) @RequireModule('health.accidents')
  async accident(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(AccidentInput)) b: z.output<typeof AccidentInput>) { return this.s.accident(t, await appStaff(this.f, t, u, 'health.write'), b); }

  @Get('student/:id')
  async child(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.files.shown(t, u, await this.s.forChild(t, (await this.f.who(t, u)).children, id)); }

  @Post('notes') @HttpCode(200)
  async note(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(HealthNoteInput)) b: z.output<typeof HealthNoteInput>) { return this.s.familyNote(t, await appParent(this.f, t, u, b.studentId), b); }

  @Post('medicine') @HttpCode(200) @RequireModule('health.medicine')
  async medicine(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(MedicineInput)) b: z.output<typeof MedicineInput>) { return this.s.familyMedicine(t, await appParent(this.f, t, u, b.studentId), b); }

  @Post('medicine/:id/answer') @HttpCode(200) @RequireModule('health.medicine')
  async answer(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(MedicineAnswer)) b: z.output<typeof MedicineAnswer>) { return this.s.familyAnswer(t, await appParent(this.f, t, u, await this.s.childOf(t, id)), id, b); }

  @Post('accidents/:id/read') @HttpCode(200) @RequireModule('health.accidents')
  async read(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.read(t, (await this.f.who(t, u)).children, id); }
}
