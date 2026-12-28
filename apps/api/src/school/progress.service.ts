import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import { DEFAULT_CHECKUP_ITEMS, DEFAULT_CHILD_ASKS, DEFAULT_PARENT_ASKS, DEFAULT_PROGRESS_LEVELS, DEFAULT_PROGRESS_SKILLS, ObservationInput, PROGRESS_PARTS, ParentView, ProgressPut, ProgressSend, fmtDate, fmtNumber, itemName, presentSql,
  schoolToday, skillsFor, tx, type CheckupItem, type ObservationRow, type ProgressAsk, type ProgressCard, type ProgressLevel, type ProgressPage, type ProgressSkill } from '@tangent/contracts';
import { fileName, newId } from '@tangent/db';
import { signLink } from '@tangent/integrations';
import { ApiError, ZodPipe, forbidden, notFound } from '@tangent/nest-kit';
import { requestLanguage } from '@tangent/tenancy';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { ENV, type Env } from '../env.js';
import { Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { DocumentsService } from './documents.service.js';
import { allInClass, appParent, appStaff, classNamed, familiesOf, filesOf, filesThere, kidOf, notFuture, type Actor } from './early-years.js';
import { FamilyService } from './family.service.js';
import { FilesService } from './files.service.js';
import type { DocLink } from './hooks.controller.js';
import { sendPdf, type PdfLine } from './pdf.js';
import { AuditService, Messenger, SettingsService, classScope, mayTeach, maySee } from './support.js';

type Term = { id: string; name: string; from: string; to: string };
type Raw = { student_id: string; ratings: Record<string, string>; remark: string; child: Record<string, string>; parent: Record<string, string>; card: ProgressCard | null; sent_at: Date | null };
type Note = { id: string; student_id: string; student: string; class_name: string; class_id: string; on_date: string; skill: string; text: string; file_ids: string[]; on_card: boolean; by_id: string | null; by_name: string };
const NOTES = `select n.id, n.student_id, s.name student, c.name class_name, s.class_id, n.on_date::text, n.skill, n.text, n.file_ids, n.on_card, n.by_id, n.by_name
  from progress_notes n join students s on s.id = n.student_id join classes c on c.id = s.class_id`;
const TakeBack = ProgressSend.extend({ studentId: z.string().max(60).optional() });
type TakeBack = z.output<typeof TakeBack>;

/**
 * Progress cards (preschool plan §7.2): skills at the school's own levels, teachers' notes through the term, the child's own page
 * and the parents' answers. A card is written by whoever teaches the class and leaves only through `progress.send`; what was sent
 * is kept as it was, so a later change of the school's skills never rewrites it.
 */
@Injectable()
export class ProgressService {
  constructor(private readonly settings: SettingsService, private readonly audit: AuditService, private readonly messenger: Messenger, private readonly documents: DocumentsService) {}

  private skills(t: TenantCtx): Promise<ProgressSkill[]> { return this.settings.value(t, 'progress.skills', DEFAULT_PROGRESS_SKILLS); }
  private levels(t: TenantCtx): Promise<ProgressLevel[]> { return this.settings.value(t, 'progress.levels', DEFAULT_PROGRESS_LEVELS); }
  private feature(t: TenantCtx, key: string): Promise<boolean> { return this.settings.effective(t).then((e) => e.features.includes(key)); }

  /** This year and its terms; a school without terms keeps one card for the year (''). */
  private async year(t: TenantCtx): Promise<{ id: string; label: string; from: string; to: string; terms: Term[] }> {
    const y = (await t.pool.query<{ id: string; label: string; from: string; to: string }>('select id, label, starts_on::text "from", ends_on::text "to" from academic_years where current limit 1')).rows[0];
    if (!y) throw new ApiError('conflict', tx('Add the school year first, in Academic year.'));
    return { ...y, terms: (await t.pool.query<Term>('select id, name, starts_on::text "from", ends_on::text "to" from terms where year_id = $1 order by starts_on', [y.id])).rows };
  }

  /** The term asked for, else the one today falls in (the last one before it, between terms). */
  private termOf(y: { terms: Term[] }, asked: string | undefined): string {
    if (asked && !y.terms.some((x) => x.id === asked)) throw notFound(tx('That term'));
    const today = schoolToday();
    return asked || (y.terms.filter((x) => x.from <= today).at(-1) ?? y.terms[0])?.id || '';
  }

  private levelRows(levels: ProgressLevel[]): ProgressPage['levels'] { return levels.map((l) => ({ key: l.key, name: itemName(l), picture: l.picture })); }

  async page(t: TenantCtx, who: Actor, classId: string, asked?: string): Promise<ProgressPage> {
    await maySee(t, who, classId);
    const c = await classNamed(t, classId), y = await this.year(t), termId = this.termOf(y, asked);
    const { rows } = await t.pool.query<Raw & { id: string; name: string; roll_no: string; notes: number }>(
      `select s.id, s.name, coalesce(s.roll_no, '') roll_no, coalesce(p.ratings, '{}') ratings, coalesce(p.remark, '') remark, coalesce(p.child, '{}') child, p.sent_at,
         (select count(*) from progress_notes n where n.student_id = s.id and n.year_id = $2)::int notes
       from students s left join progress_cards p on p.student_id = s.id and p.year_id = $2 and p.term_id = $3 where s.class_id = $1 and s.status = 'active'
       order by nullif(regexp_replace(coalesce(s.roll_no, ''), '\\D', '', 'g'), '')::numeric nulls last, s.name`, [classId, y.id, termId]);
    return {
      classId, className: c.name, terms: y.terms.map(({ id, name }) => ({ id, name })), termId, levels: this.levelRows(await this.levels(t)),
      skills: skillsFor(await this.skills(t), c.grade).map((s) => ({ key: s.key, name: itemName(s), group: tx(s.group) })),
      childAsks: (await this.parts(t)).has('child') ? (await this.settings.value<ProgressAsk[]>(t, 'progress.childAsks', DEFAULT_CHILD_ASKS)).map((a) => ({ key: a.key, name: itemName(a) })) : [],
      students: rows.map((r) => ({ studentId: r.id, name: r.name, rollNo: r.roll_no, ratings: r.ratings, remark: r.remark, child: r.child, observations: r.notes, sentAt: r.sent_at?.toISOString() ?? null })),
    };
  }

  private async parts(t: TenantCtx): Promise<Set<string>> { return new Set(await this.settings.value<string[]>(t, 'progress.card', [...PROGRESS_PARTS])); }

  async put(t: TenantCtx, who: Actor, b: z.output<typeof ProgressPut>): Promise<ProgressPage> {
    await mayTeach(t, who, b.classId);
    const ids = b.rows.map((r) => r.studentId);
    await allInClass(t, b.classId, ids);
    const c = await classNamed(t, b.classId), y = await this.year(t), termId = this.termOf(y, b.termId);
    const skills = skillsFor(await this.skills(t), c.grade), levels = await this.levels(t);
    const asks = await this.settings.value<ProgressAsk[]>(t, 'progress.childAsks', DEFAULT_CHILD_ASKS);
    for (const r of b.rows) {
      for (const [k, v] of Object.entries(r.ratings)) {
        if (!skills.some((s) => s.key === k) || (v && !levels.some((l) => l.key === v))) throw new ApiError('validation', tx('Choose one of the school’s skills and levels.'), { fields: { ratings: tx('Choose from the list.') } });
      }
      if (r.child) r.child = Object.fromEntries(Object.entries(r.child).filter(([k]) => asks.some((a) => a.key === k)));
    }
    if ((await t.pool.query('select 1 from progress_cards where year_id = $1 and term_id = $2 and student_id = any($3) and sent_at is not null', [y.id, termId, ids])).rowCount) {
      throw new ApiError('conflict', tx('This card was already sent to the family. Take it back to change it.'));
    }
    await t.pool.query(
      `insert into progress_cards (id, student_id, year_id, term_id, ratings, remark, child, by_id, by_name)
       select x.id, x.student, $2, $3, (select coalesce(jsonb_object_agg(key, value), '{}') from jsonb_each_text(x.ratings) where value <> ''), coalesce(x.remark, ''), coalesce(x.child, '{}'), $4, $5
       from jsonb_to_recordset($1::jsonb) as x(id text, student text, ratings jsonb, remark text, child jsonb)
       on conflict (student_id, year_id, term_id) do update set by_id = excluded.by_id, by_name = excluded.by_name, updated_at = now(),
         ratings = (select coalesce(jsonb_object_agg(m.key, m.value), '{}') from jsonb_each_text(progress_cards.ratings || (select y.ratings from jsonb_to_recordset($1::jsonb) as y(student text, ratings jsonb) where y.student = excluded.student_id limit 1)) m where m.value <> ''),
         remark = coalesce((select y.remark from jsonb_to_recordset($1::jsonb) as y(student text, remark text) where y.student = excluded.student_id limit 1), progress_cards.remark),
         child = coalesce((select y.child from jsonb_to_recordset($1::jsonb) as y(student text, child jsonb) where y.student = excluded.student_id limit 1), progress_cards.child)`,
      [JSON.stringify(b.rows.map((r) => ({ id: newId('prg'), student: r.studentId, ratings: r.ratings, remark: r.remark ?? null, child: r.child ?? null }))), y.id, termId, who.id, who.name]);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'progress.rated', entity: 'class', entityId: b.classId, detail: { children: ids.length } });
    return this.page(t, who, b.classId, termId);
  }

  /** The card as it would be sent now. */
  private async build(t: TenantCtx, studentId: string, y: Awaited<ReturnType<ProgressService['year']>>, termId: string): Promise<ProgressCard> {
    const s = (await t.pool.query<{ name: string; class_name: string; grade: number }>('select s.name, c.name class_name, c.grade from students s join classes c on c.id = s.class_id where s.id = $1', [studentId])).rows[0]!;
    const r = (await t.pool.query<Raw>('select * from progress_cards where student_id = $1 and year_id = $2 and term_id = $3', [studentId, y.id, termId])).rows[0];
    const [skills, levels, parts, term] = [skillsFor(await this.skills(t), s.grade), await this.levels(t), await this.parts(t), y.terms.find((x) => x.id === termId)];
    const span = term ?? y, groups: ProgressCard['groups'] = [];
    for (const k of skills) {
      const l = levels.find((x) => x.key === r?.ratings[k.key]);
      if (!l) continue;
      const name = tx(k.group), g = groups.find((x) => x.name === name) ?? groups[groups.push({ name, skills: [] }) - 1]!;
      g.skills.push({ name: itemName(k), level: itemName(l), picture: l.picture });
    }
    const notes = parts.has('observations') && (await this.settings.value<string>(t, 'progress.notes', 'card')) !== 'never' && (await this.feature(t, 'progress.observations'))
      ? (await t.pool.query<Note>(`${NOTES} where n.student_id = $1 and n.on_card and n.on_date between $2 and $3 order by n.on_date`, [studentId, span.from, span.to])).rows : [];
    const files = await filesOf(t, notes.flatMap((n) => n.file_ids)), named = await this.skills(t);
    const att = parts.has('attendance') && (await this.settings.effective(t)).modules.includes('attendance')
      ? (await t.pool.query<{ present: number; days: number }>(`select (count(*) filter (where ${presentSql('status')}))::int present, count(*)::int days from attendance_days where student_id = $1 and date between $2 and $3`, [studentId, span.from, span.to])).rows[0]! : null;
    const check = parts.has('measures') && (await this.feature(t, 'health.checkups'))
      ? (await t.pool.query<{ values: Record<string, string> }>('select values from health_checkups where student_id = $1 and on_date between $2 and $3 order by on_date desc limit 1', [studentId, span.from, span.to])).rows[0]?.values : undefined;
    const childAsks = parts.has('child') ? await this.settings.value<ProgressAsk[]>(t, 'progress.childAsks', DEFAULT_CHILD_ASKS) : [];
    return {
      studentId, name: s.name, className: s.class_name, year: y.label, term: term?.name ?? y.label, termId, sentAt: r?.sent_at?.toISOString() ?? null, levels: this.levelRows(levels), groups,
      remark: parts.has('remark') ? r?.remark ?? '' : '', child: childAsks.filter((a) => r?.child[a.key]).map((a) => ({ ask: itemName(a), answer: r!.child[a.key]! })), parent: await this.parentPart(t, parts, r?.parent ?? {}),
      observations: notes.map((n) => ({ on: n.on_date, skill: itemName(named.find((k) => k.key === n.skill) ?? { name: '' }), text: n.text, files: files(n.file_ids) })),
      attendance: att?.days ? att : null,
      measures: check ? (await this.settings.value<CheckupItem[]>(t, 'health.checkupItems', DEFAULT_CHECKUP_ITEMS)).filter((i) => i.kind === 'number' && check[i.key]).map((i) => ({ name: itemName(i), value: [check[i.key], i.unit].filter(Boolean).join(' ') })) : [],
    };
  }

  private async parentPart(t: TenantCtx, parts: Set<string>, answers: Record<string, string>): Promise<ProgressCard['parent']> {
    if (!parts.has('parent') || !(await this.feature(t, 'progress.parentView'))) return [];
    return (await this.settings.value<ProgressAsk[]>(t, 'progress.parentAsks', DEFAULT_PARENT_ASKS)).map((a) => ({ key: a.key, ask: itemName(a), answer: answers[a.key] ?? '' }));
  }

  /** A sent card reads as it went out, with what the parents answered since. */
  private async cardOf(t: TenantCtx, studentId: string, y: Awaited<ReturnType<ProgressService['year']>>, termId: string): Promise<ProgressCard> {
    const r = (await t.pool.query<Raw>('select * from progress_cards where student_id = $1 and year_id = $2 and term_id = $3', [studentId, y.id, termId])).rows[0];
    return r?.sent_at && r.card ? { ...r.card, sentAt: r.sent_at.toISOString(), parent: r.card.parent.map((p) => ({ ...p, answer: r.parent[p.key] ?? '' })) } : this.build(t, studentId, y, termId);
  }

  async card(t: TenantCtx, who: Actor, studentId: string, asked?: string): Promise<ProgressCard> {
    await kidOf(t, who, studentId);
    const y = await this.year(t);
    return this.cardOf(t, studentId, y, this.termOf(y, asked));
  }

  /** Every filled card of the class that has not gone yet. */
  async send(t: TenantCtx, who: Actor, b: z.output<typeof ProgressSend>): Promise<{ sent: number; empty: number }> {
    await mayTeach(t, who, b.classId);
    const y = await this.year(t), termId = this.termOf(y, b.termId);
    const kids = (await t.pool.query<{ id: string; filled: boolean; sent: boolean }>(
      `select s.id, coalesce(p.ratings, '{}') <> '{}' filled, p.sent_at is not null sent from students s left join progress_cards p on p.student_id = s.id and p.year_id = $2 and p.term_id = $3
       where s.class_id = $1 and s.status = 'active'`, [b.classId, y.id, termId])).rows;
    const due = kids.filter((k) => k.filled && !k.sent), empty = kids.filter((k) => !k.filled && !k.sent).length;
    if (!due.length) throw new ApiError('conflict', kids.some((k) => k.sent) ? tx('Every filled card was already sent.') : tx('No card is filled yet for this class.'));
    for (const k of due) await t.pool.query('update progress_cards set card = $4, sent_at = now() where student_id = $1 and year_id = $2 and term_id = $3 and sent_at is null', [k.id, y.id, termId, JSON.stringify(await this.build(t, k.id, y, termId))]);
    const term = y.terms.find((x) => x.id === termId)?.name ?? y.label;
    await this.messenger.notify(t, 'progress.sent', (await familiesOf(t, due.map((k) => k.id))).map((f) => ({ to: f.to, email: f.email, vars: { student: f.student, term } })));
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'progress.sent', entity: 'class', entityId: b.classId, detail: { children: due.length, term } });
    return { sent: due.length, empty };
  }

  /** Families stop seeing the card (one child's, or the class's) until it is sent again; their answers are kept. */
  async takeBack(t: TenantCtx, who: Actor, b: TakeBack): Promise<{ back: number }> {
    await mayTeach(t, who, b.classId);
    const y = await this.year(t), termId = this.termOf(y, b.termId);
    const r = await t.pool.query(`update progress_cards p set sent_at = null, card = null from students s where s.id = p.student_id and s.class_id = $1 and p.year_id = $2 and p.term_id = $3 and p.sent_at is not null and ($4::text is null or p.student_id = $4)`,
      [b.classId, y.id, termId, b.studentId ?? null]);
    if (!r.rowCount) throw new ApiError('conflict', tx('No card was sent yet.'));
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'progress.taken_back', entity: 'class', entityId: b.classId, detail: { children: r.rowCount } });
    return { back: r.rowCount };
  }

  private lines(c: ProgressCard): PdfLine[] {
    const out: PdfLine[] = [{ as: 'title', text: tx('Progress card') }, { as: 'fact', text: tx('Name'), right: c.name }, { as: 'fact', text: tx('Class'), right: c.className }, { as: 'fact', text: tx('For'), right: c.term === c.year ? c.year : `${c.term} · ${c.year}` }];
    if (c.attendance) out.push({ as: 'fact', text: tx('Attendance'), right: tx('{present} of {days} days', { present: fmtNumber(c.attendance.present), days: fmtNumber(c.attendance.days) }) });
    for (const m of c.measures) out.push({ as: 'fact', text: m.name, right: m.value });
    for (const g of c.groups) out.push({ as: 'th', text: g.name || tx('Skills'), right: tx('Level'), gap: 10 }, ...g.skills.map((s): PdfLine => ({ as: 'row', text: s.name, right: s.level })));
    const part = (title: string, rows: string[]) => { if (rows.length) out.push({ text: title, bold: true, gap: 12 }, ...rows.map((text): PdfLine => ({ text, gap: 3 }))); };
    part(tx('The teacher’s notes'), c.observations.map((o) => `${fmtDate(o.on, 'day')}: ${o.text}`));
    part(tx('About me'), c.child.map((a) => `${a.ask}: ${a.answer}`));
    part(tx('From the parents'), c.parent.filter((a) => a.answer).map((a) => `${a.ask} ${a.answer}`));
    part(tx('The teacher’s remark'), c.remark ? [c.remark] : []);
    out.push({ as: 'sign', text: tx('Class teacher'), right: tx('Parent'), gap: 30 });
    return out;
  }

  /** One child's card, or every filled one of the class, each on its own page. */
  async pdf(t: TenantCtx, who: Actor, q: { studentId?: string; classId?: string; termId?: string }): Promise<{ name: string; data: Buffer }> {
    const y = await this.year(t), termId = this.termOf(y, q.termId);
    let ids: string[], name: string;
    if (q.studentId) { const k = await kidOf(t, who, q.studentId); ids = [k.id]; name = k.name; }
    else {
      await maySee(t, who, q.classId);
      name = (await classNamed(t, q.classId ?? '')).name;
      ids = (await t.pool.query<{ id: string }>(`select s.id from students s join progress_cards p on p.student_id = s.id and p.year_id = $2 and p.term_id = $3 and p.ratings <> '{}' where s.class_id = $1 and s.status = 'active' order by s.name`, [q.classId, y.id, termId])).rows.map((r) => r.id);
      if (!ids.length) throw new ApiError('conflict', tx('No card is filled yet for this class.'));
    }
    return this.print(t, name, await Promise.all(ids.map((id) => this.cardOf(t, id, y, termId))));
  }

  private async print(t: TenantCtx, name: string, cards: ProgressCard[]): Promise<{ name: string; data: Buffer }> {
    return this.documents.print(t, fileName(tx('Progress card'), name), (header) => cards.flatMap((c, i) => [...header.map((l, j) => (i && !j ? { ...l, page: true } : l)), ...this.lines(c)]));
  }

  // ── Teachers' notes ─────────────────────────────────────────────────────────

  private async noteRows(t: TenantCtx, raw: Note[]): Promise<ObservationRow[]> {
    const files = await filesOf(t, raw.flatMap((r) => r.file_ids)), skills = await this.skills(t);
    return raw.map((r) => ({ id: r.id, studentId: r.student_id, studentName: r.student, className: r.class_name, on: r.on_date, skill: r.skill, skillName: itemName(skills.find((s) => s.key === r.skill) ?? { name: '' }), text: r.text, files: files(r.file_ids), onCard: r.on_card, by: r.by_name }));
  }

  async notes(t: TenantCtx, who: Actor, q: { classId?: string; studentId?: string }): Promise<ObservationRow[]> {
    return this.noteRows(t, (await t.pool.query<Note>(`${NOTES} join academic_years y on y.id = n.year_id and y.current where s.status = 'active' and ($1::text[] is null or s.class_id = any($1)) and ($2::text is null or s.class_id = $2) and ($3::text is null or n.student_id = $3)
      order by n.on_date desc, n.created_at desc limit 300`, [await classScope(t, who), q.classId || null, q.studentId || null])).rows);
  }

  async note(t: TenantCtx, who: Actor, b: z.output<typeof ObservationInput>): Promise<ObservationRow> {
    const k = await kidOf(t, who, b.studentId), y = await this.year(t);
    notFuture(b.on, schoolToday(), 'on');
    if (b.skill && !(await this.skills(t)).some((s) => s.key === b.skill)) throw new ApiError('validation', tx('Choose one of the school’s skills and levels.'), { fields: { skill: tx('Choose from the list.') } });
    await filesThere(t, who, 'observation_photo', b.fileIds);
    const id = newId('obs');
    await t.pool.query('insert into progress_notes (id, student_id, year_id, on_date, skill, text, file_ids, on_card, by_id, by_name) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [id, k.id, y.id, b.on, b.skill, b.text, JSON.stringify(b.fileIds), b.onCard, who.id, who.name]);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'progress.noted', entity: 'student', entityId: k.id, detail: { name: k.name } });
    return (await this.noteRows(t, (await t.pool.query<Note>(`${NOTES} where n.id = $1`, [id])).rows))[0]!;
  }

  /** Whoever wrote a note takes it off, or someone who sends the cards. */
  async removeNote(t: TenantCtx, who: Actor, id: string): Promise<void> {
    const n = (await t.pool.query<Note>(`${NOTES} where n.id = $1`, [id])).rows[0];
    if (!n) throw notFound(tx('That note'));
    await mayTeach(t, who, n.class_id);
    if (n.by_id !== who.id && !who.permissions.includes('progress.send')) throw forbidden(tx('Only {name} or someone who sends the cards can remove this note.', { name: n.by_name }));
    await t.pool.query('delete from progress_notes where id = $1', [id]);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'progress.note_removed', entity: 'student', entityId: n.student_id, detail: { name: n.student } });
  }

  // ── The family ──────────────────────────────────────────────────────────────

  /** The child's cards that were sent, newest first, and the teacher's notes where the school shows them as they are written. */
  async forChild(t: TenantCtx, children: string[], studentId: string): Promise<{ cards: ProgressCard[]; notes: ObservationRow[]; canAnswer: boolean }> {
    if (!children.includes(studentId)) throw notFound(tx('That student'));
    const { rows } = await t.pool.query<Raw>('select p.* from progress_cards p where p.student_id = $1 and p.sent_at is not null and p.card is not null order by p.sent_at desc limit 20', [studentId]);
    const now = (await this.settings.value<string>(t, 'progress.notes', 'card')) === 'now' && (await this.feature(t, 'progress.observations'));
    return { cards: rows.map((r) => ({ ...r.card!, sentAt: r.sent_at!.toISOString(), parent: r.card!.parent.map((p) => ({ ...p, answer: r.parent[p.key] ?? '' })) })), canAnswer: await this.feature(t, 'progress.parentView'),
      notes: now ? await this.noteRows(t, (await t.pool.query<Note>(`${NOTES} where n.student_id = $1 order by n.on_date desc limit 100`, [studentId])).rows) : [] };
  }

  async answer(t: TenantCtx, by: { id: string; name: string }, studentId: string, b: z.output<typeof ParentView>): Promise<{ ok: true }> {
    if (!(await this.feature(t, 'progress.parentView'))) throw forbidden(tx('The school does not ask this in the app.'));
    const y = await this.year(t);
    const r = (await t.pool.query<Raw>('select * from progress_cards where student_id = $1 and year_id = $2 and term_id = $3 and sent_at is not null', [studentId, y.id, b.termId])).rows[0];
    if (!r?.card) throw notFound(tx('That card'));
    const kept = Object.fromEntries(Object.entries(b.answers).filter(([k]) => r.card!.parent.some((p) => p.key === k)));
    await t.pool.query('update progress_cards set parent = parent || $4::jsonb where student_id = $1 and year_id = $2 and term_id = $3', [studentId, y.id, b.termId, JSON.stringify(kept)]);
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'progress.answered', entity: 'student', entityId: studentId });
    return { ok: true };
  }

  async familyPdf(t: TenantCtx, children: string[], studentId: string, termId: string): Promise<{ name: string; data: Buffer }> {
    const c = (await this.forChild(t, children, studentId)).cards.find((x) => x.termId === termId);
    if (!c) throw notFound(tx('That card'));
    return this.print(t, c.name, [c]);
  }
}

@Controller('v1/progress')
@RequireModule('progress')
export class ProgressController {
  constructor(private readonly s: ProgressService) {}

  @Get() @Require('progress.read')
  page(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query('classId') classId: string, @Query('termId') termId?: string) { return this.s.page(t, u, classId, termId); }

  @Put() @Require('progress.write')
  put(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ProgressPut)) b: z.output<typeof ProgressPut>) { return this.s.put(t, u, b); }

  @Post('send') @HttpCode(200) @Require('progress.send')
  send(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ProgressSend)) b: z.output<typeof ProgressSend>) { return this.s.send(t, u, b); }

  @Post('take-back') @HttpCode(200) @Require('progress.send')
  back(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(TakeBack)) b: TakeBack) { return this.s.takeBack(t, u, b); }

  @Get('cards.pdf') @Require('progress.read')
  async pdf(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query() q: { studentId?: string; classId?: string; termId?: string }, @Res() reply: FastifyReply) { sendPdf(reply, await this.s.pdf(t, u, q)); }

  @Get('card/:id') @Require('progress.read')
  card(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Query('termId') termId?: string) { return this.s.card(t, u, id, termId); }
}

@Controller('v1/progress/notes')
@RequireModule('progress.observations')
export class ProgressNotesController {
  constructor(private readonly s: ProgressService) {}

  @Get() @Require('progress.read')
  list(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query() q: { classId?: string; studentId?: string }) { return this.s.notes(t, u, q); }

  @Post() @HttpCode(200) @Require('progress.write')
  add(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ObservationInput)) b: z.output<typeof ObservationInput>) { return this.s.note(t, u, b); }

  @Delete(':id') @HttpCode(204) @Require('progress.write')
  remove(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.removeNote(t, u, id); }
}

/** The app: a teacher fills their class's cards and notes, a parent reads the card and answers. */
@Controller('v1/f/progress')
@RequireModule('progress')
export class FamilyProgressController {
  constructor(private readonly s: ProgressService, private readonly f: FamilyService, private readonly files: FilesService, @Inject(ENV) private readonly env: Env) {}

  @Get('class')
  async page(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query('classId') classId: string, @Query('termId') termId?: string) { return this.s.page(t, await appStaff(this.f, t, u, 'progress.write'), classId, termId); }

  @Put('class')
  async put(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ProgressPut)) b: z.output<typeof ProgressPut>) { return this.s.put(t, await appStaff(this.f, t, u, 'progress.write'), b); }

  @Get('notes') @RequireModule('progress.observations')
  async notes(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query() q: { classId?: string; studentId?: string }) { return this.files.shown(t, u, await this.s.notes(t, await appStaff(this.f, t, u, 'progress.write'), q)); }

  @Post('notes') @HttpCode(200) @RequireModule('progress.observations')
  async note(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ObservationInput)) b: z.output<typeof ObservationInput>) { return this.files.shown(t, u, await this.s.note(t, await appStaff(this.f, t, u, 'progress.write'), b)); }

  @Get('student/:id')
  async child(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.files.shown(t, u, await this.s.forChild(t, (await this.f.who(t, u)).children, id)); }

  @Post('student/:id/answers') @HttpCode(200)
  async answer(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(ParentView)) b: z.output<typeof ParentView>) { return this.s.answer(t, await appParent(this.f, t, u, id), id, b); }

  /** A ten-minute link the phone opens outside the app (as certificates are), checked now for this family's children. */
  @Post('student/:id/link') @HttpCode(200)
  async link(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Req() req: { headers: Record<string, string | string[] | undefined> }, @Query('termId') termId = ''): Promise<{ url: string }> {
    const kids = (await this.f.who(t, u)).children;
    await this.s.familyPdf(t, kids, id, termId);
    const token = signLink(this.env.SECRETS_KEY, { p: 'doc', slug: t.info.slug, kind: 'progressCard', id, exam: termId, kids, lang: requestLanguage(req.headers['accept-language']) } satisfies DocLink, 600);
    return { url: `${this.env.API_BASE_URL.replace(/\/$/, '')}/hooks/doc/${token}` };
  }
}
