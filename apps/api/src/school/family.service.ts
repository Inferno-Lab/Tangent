import { Inject, Injectable } from '@nestjs/common';
import { newId } from '@tangent/db';
import { itemName, tx, textLang, schoolZone, roundMoney, schoolNow, slotDayOf, slotKey, hasReachedAge, customText, listKey, listLabel, listOptions, SchoolSettingsSchema, DEFAULT_LEAVE_REASONS, type ListItem, type CustomFieldsSetting, type CustomValues, type FieldDef, type AttendanceMarkDef, MESSAGE_EVENTS, addDays, schoolToday, type AttendanceStatus, type NoticeCreate, type PeriodMarksPut, shownFields, presentSql, attendancePct } from '@tangent/contracts';
import { ApiError, forbidden, notFound } from '@tangent/nest-kit';
import { schoolContext, type Registry } from '@tangent/tenancy';
import { feeTitle, keep, leaveWhen, said } from './approval-text.js';
import { REGISTRY, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { AttendanceService } from './attendance.service.js';
import { ApprovalsService } from './approvals.service.js';
import { FilesService } from './files.service.js';
import { GalleryService } from './gallery.service.js';
import { LearningService } from './learning.service.js';
import { LibraryService } from './library.service.js';
import { ChatService, type ChatSender } from './chat.service.js';
import { NoticesService } from './notices.service.js';
import { BirthdaysService } from './birthdays.service.js';
import { AuditService, SECRET_MESSAGE, SettingsService, announceApproval, checkLeaveClash, classReach, classScope, classStaff, classesOf, mayTeach } from './support.js';
import { BUS_CREW_SQL, TransportService } from './transport.service.js';

const key = (subjectId: string) => subjectId.replace(/^sub_/, '');

/** What a teacher sends to set or change homework from the app. */
export interface HomeworkInput { classId: string; subject?: string; title: string; description?: string; dueOn: string; maxMarks?: number; graded?: boolean; draft?: boolean; fileIds?: string[] }

/** What a parent sends to ask for leave. */
export interface LeaveInput { studentId: string; from: string; to: string; reason: string; halfDay?: 'am' | 'pm' | null; note?: string; fileIds?: string[] }

interface Who {
  id: string;
  name: string;
  kind: 'staff' | 'guardian' | 'student';
  /** The app role: guardians are parents, students students, staff who drive a route drivers, other staff teachers. */
  role: 'parent' | 'student' | 'teacher' | 'driver';
  phone: string | null;
  email: string | null;
  /** The students this person looks after. */
  children: string[];
  guardianIds: string[];
  perms: string[];
}

/** The family API: what the mobile app reads and writes, in the shapes the app already parses. Scoped by who is signed in. */
@Injectable()
export class FamilyService {
  constructor(
    @Inject(REGISTRY) private readonly registry: Registry,
    private readonly attendance: AttendanceService,
    private readonly approvals: ApprovalsService,
    private readonly learning: LearningService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly library: LibraryService,
    private readonly transportService: TransportService,
    private readonly gallerySvc: GalleryService,
    private readonly files: FilesService,
    private readonly chat: ChatService,
    private readonly noticesSvc: NoticesService,
    private readonly bdays: BirthdaysService,
  ) {}

  async who(t: TenantCtx, user: AuthedUser): Promise<Who> {
    const u = (await t.pool.query<{ id: string; kind: Who['kind']; name: string; phone: string | null; email: string | null }>('select id, kind, name, phone, email from users where id = $1', [user.id])).rows[0];
    if (!u) throw new ApiError('unauthenticated', 'Your session has ended. Sign in again.');
    // A student looks after only themselves.
    if (u.kind === 'student') {
      const own = (await t.pool.query<{ id: string }>("select id from students where user_id = $1 and status = 'active'", [u.id])).rows.map((r) => r.id);
      return { id: u.id, kind: 'student', role: 'student', name: u.name, phone: u.phone, email: u.email, children: own, guardianIds: [], perms: user.permissions };
    }
    let children: string[] = [];
    let guardianIds: string[] = [];
    // A teacher can be a parent at the same school: their children come with their account either way.
    guardianIds = (await t.pool.query<{ id: string }>('select id from guardians where user_id = $1', [u.id])).rows.map((g) => g.id);
    if (guardianIds.length) {
      // The eldest first, then by name: the app opens on the first child, so the order may not be the database's own.
      children = (await t.pool.query<{ id: string }>('select s.id from students s left join classes c on c.id = s.class_id where s.id in (select student_id from student_guardians where guardian_id = any($1)) order by c.grade desc nulls last, s.name, s.id', [guardianIds])).rows.map((r) => r.id);
    }
    const drives = u.kind === 'staff' && !!(await t.pool.query(BUS_CREW_SQL, [u.id])).rowCount;
    return { id: u.id, kind: u.kind, role: u.kind === 'guardian' ? 'parent' : drives ? 'driver' : 'teacher', name: u.name, phone: u.phone, email: u.email, children, guardianIds, perms: user.permissions };
  }

  /** Things only a parent does for a child: pay, ask for leave, consent for them. */
  private parentOnly(w: Who): void {
    if (w.kind !== 'guardian') throw forbidden('A parent does this from their own account.');
  }

  /** Staff see a student when their role reads students, or when they teach the student's class or drive their bus. */
  async mayStudent(w: Who, studentId: string, t: TenantCtx): Promise<void> {
    if (w.children.includes(studentId)) return;
    if (w.kind === 'staff' && (await t.pool.query(
      `select 1 from students s where s.id = $1 and (s.class_id = any($3)
         or s.id in (select a.student_id from transport_assignments a join transport_routes r on r.id = a.route_id where r.driver_user_id = $2 or r.attendant_user_id = $2))`, [studentId, w.id, await this.taught(t, w)])).rowCount) return;
    throw forbidden('That student is not yours to look at.');
  }

  /** The classes a member of staff works with (support.ts `classScope`, the one rule for it). */
  private taught(t: TenantCtx, w: Who): Promise<string[]> {
    return classesOf(t, { id: w.id, permissions: w.perms });
  }

  private async mayClass(t: TenantCtx, w: Who, classId: string): Promise<void> {
    // Staff see the classes they teach (or every class with classes.all), never another teacher's.
    if (w.kind === 'staff') {
      if ((await this.taught(t, w)).includes(classId)) return;
      throw forbidden('That class is not yours to look at.');
    }
    const r = await t.pool.query('select 1 from students where class_id = $1 and id = any($2) limit 1', [classId, w.children]);
    if (!r.rowCount) throw forbidden('That class is not yours to look at.');
  }

  // Identity and directory

  async me(t: TenantCtx, user: AuthedUser): Promise<Record<string, unknown>> {
    const w = await this.who(t, user);
    const face = (await this.files.faces(t, [w.id])).get(w.id) ?? '';
    const c = (await t.pool.query<{ consented_at: Date | null; photo_consent: boolean | null; has_pin: boolean }>('select consented_at, photo_consent, pin_hash is not null and pin_failed < 10 has_pin from users where id = $1', [user.id])).rows[0];
    // A student agrees for themself from the country's age of consent; a younger one is covered by their family (§3.7).
    const consentFor = w.kind === 'student' ? ((await this.ofConsentAge(t, w.children[0])) ? 'self' : 'guardian') : 'self';
    return {
      consentFor,
      id: w.id, role: w.role, name: w.name, email: w.email ?? '', phone: w.phone ?? '', avatarUrl: face, password: '',
      childIds: w.kind === 'guardian' ? w.children : [], ...(w.kind === 'student' ? { studentId: w.children[0] ?? null } : {}), ...(w.kind === 'staff' ? { teacherId: w.id } : {}),
      consentedAt: c?.consented_at?.toISOString() ?? null, photoConsent: c?.photo_consent ?? null,
      // What this person's role lets them do, so the app offers only that (a teacher who cannot pin sees no Pin).
      permissions: user.permissions,
      // Where the school's app signs in with PINs, one who has none is asked to set it before Home.
      hasPin: c?.has_pin ?? false,
    };
  }

  /** A family agrees to the school's privacy notice (once), and says whether the school may share photos of the child. */
  /** Whether a student is old enough to agree to the privacy notice for themself (privacy.consentAge, from their birth date). */
  private async ofConsentAge(t: TenantCtx, studentId: string | undefined): Promise<boolean> {
    if (!studentId) return false;
    const age = await this.settings.value<number>(t, 'privacy.consentAge', 16);
    const dob = (await t.pool.query<{ dob: string | null }>('select dob::text from students where id = $1', [studentId])).rows[0]?.dob;
    return !!dob && hasReachedAge(dob, schoolToday(), age);
  }

  /** A student below the age of consent does not agree, withdraw or ask about their data: their family does, from its account. */
  private async decidesOwnData(t: TenantCtx, w: Who): Promise<void> {
    if (w.kind === 'student' && !(await this.ofConsentAge(t, w.children[0]))) throw forbidden('Your parent or guardian agrees to this for you.');
  }

  async consent(t: TenantCtx, user: AuthedUser, photos: boolean | undefined): Promise<{ consentedAt: string; photoConsent: boolean | null }> {
    await this.decidesOwnData(t, await this.who(t, user));
    // The photo answer can be changed at any time (Settings → Privacy); the consent itself is given once.
    const { rows } = await t.pool.query<{ consented_at: Date; photo_consent: boolean | null }>(
      'update users set consented_at = coalesce(consented_at, now()), photo_consent = case when $2::boolean is null then photo_consent else $2 end where id = $1 returning consented_at, photo_consent', [user.id, photos ?? null]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'privacy.consented', entity: 'user', entityId: user.id, detail: { photos: photos ?? null } });
    return { consentedAt: rows[0]!.consented_at.toISOString(), photoConsent: rows[0]!.photo_consent };
  }

  /**
   * Withdraws consent: the person's photos are no longer shared, the school is told through a data request it must act on, and
   * the app asks for consent again before it can be used.
   */
  async withdrawConsent(t: TenantCtx, user: AuthedUser) {
    await this.decidesOwnData(t, await this.who(t, user));
    await t.pool.query('update users set consented_at = null, photo_consent = false where id = $1', [user.id]);
    await this.dataRequest(t, user, 'erasure', 'Withdrew consent in the app. Stop processing what is not required by law, and say what is kept.');
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'privacy.consent.withdrawn', entity: 'user', entityId: user.id });
    return { ok: true };
  }

  /** Asks the school for a copy of the family's data, a correction, or its deletion; the office answers in Privacy requests. */
  async dataRequest(t: TenantCtx, user: AuthedUser, kind: 'access' | 'correction' | 'erasure', note: string) {
    const w = await this.who(t, user);
    await this.decidesOwnData(t, w);
    const names = w.children.length ? (await t.pool.query<{ name: string }>('select name from students where id = any($1)', [w.children])).rows.map((r) => r.name) : [];
    const id = newId('dr');
    await t.pool.query('insert into data_requests (id, kind, subject_name, requested_by, note, user_id) values ($1,$2,$3,$4,$5,$6)',
      [id, kind, [w.name, ...names].join(', ').slice(0, 80), w.name, note, w.id]);
    return { id };
  }

  async dataRequests(t: TenantCtx, user: AuthedUser) {
    const { rows } = await t.pool.query<{ id: string; kind: string; status: string; note: string; answer: string; created_at: Date; resolved_at: Date | null }>(
      'select id, kind, status, note, answer, created_at, resolved_at from data_requests where user_id = $1 order by created_at desc', [user.id]);
    return rows.map((r) => ({ id: r.id, kind: r.kind, status: r.status, note: r.note, answer: r.answer, createdAt: r.created_at.toISOString(), answeredAt: r.resolved_at?.toISOString() ?? null }));
  }

  /** A new photo of a child, from a parent or the student (already uploaded as "pending:<student>"); the office approves it first. */
  async proposePhoto(t: TenantCtx, user: AuthedUser, studentId: string, fileId: string) {
    const w = await this.who(t, user);
    if (!w.children.includes(studentId)) throw forbidden(tx('You can send a photo only of your own child.'));
    await this.files.done(t, user.id, fileId);
    if (!(await t.pool.query("select 1 from files where id = $1 and kind = 'student_photo' and owner_id = $2 and deleted_at is null", [fileId, `pending:${studentId}`])).rowCount) throw notFound('That file');
    const s = (await t.pool.query<{ name: string }>('select name from students where id = $1', [studentId])).rows[0];
    if (!s) throw notFound('That student');
    await t.pool.query("update approvals set status = 'withdrawn', decided_at = now() where kind = 'photo' and subject_ref = $1 and status = 'pending'", [studentId]);
    const aid = newId('apr');
    await t.pool.query("insert into approvals (id, kind, title, subtitle, requester_name, requested_by, subject_ref, payload) values ($1,'photo',$2,$3,$4,$5,$6,$7)",
      [aid, keep('photo', { name: s.name }), keep('sentBy', { name: w.name }), w.name, w.id, studentId, JSON.stringify({ fileId, studentId })]);
    await announceApproval(t, aid);
    return { ok: true, status: 'pending' };
  }

  async school(t: TenantCtx): Promise<Record<string, unknown>> {
    const v = (await this.settings.doc(t)).values;
    const s = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : '');
    const principal = (await t.pool.query<{ name: string }>(`select u.name from staff st join users u on u.id = st.user_id where u.status = 'active'
       and (st.designation = 'Principal' or exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id and r.key = 'principal'))
       order by exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id and r.key = 'principal') desc, u.name limit 1`)).rows[0]?.name ?? '';
    // The term the school is in, as its calendar says (terms start any month; none: empty).
    const term = (await t.pool.query<{ s: string }>('select starts_on::text s from terms where starts_on <= $1 and ends_on >= $1 order by starts_on desc limit 1', [schoolToday()])).rows[0]?.s ?? '';
    return {
      termStart: term,
      // The school's own facts only: the year it was founded and its office hours are not recorded, so they are left empty.
      name: s('school.name') || t.info.name, tagline: s('school.tagline'), address: s('school.address'), phone: s('school.phone'), email: s('school.email'), website: '', principal, founded: 0,
      officeHours: '', about: s('school.tagline'),
    };
  }

  /**
   * Whose week of lessons a calendar link gives (§5.1.2): a class this person may see (a family's child's, a teacher's), or the
   * teacher's own when no class is named. The lessons repeat weekly until the term (else the year) ends.
   */
  async lessonsOf(t: TenantCtx, user: AuthedUser, classId?: string): Promise<{ classId?: string; teacherId?: string; kids?: string[] }> {
    const w = await this.who(t, user);
    if (classId) { await this.mayClass(t, w, classId); return { classId, ...(w.kind === 'staff' ? {} : { kids: w.children }) }; }
    if (w.kind !== 'staff') throw new ApiError('validation', 'Say which class.');
    return { teacherId: w.id };
  }

  /** The lessons of `lessonsOf`, built when the calendar link is opened. */
  async lessonEvents(t: TenantCtx, by: { classId?: string; teacherId?: string; kids?: string[] }): Promise<{ title: string; start: string; end: string; place?: string; weeklyUntil?: string }[]> {
    const classId = by.classId;
    const today = schoolToday();
    const until = (await t.pool.query<{ e: string }>(
      "select ends_on::text e from terms where starts_on <= $1 and ends_on >= $1 union all select ends_on::text from academic_years where current limit 1", [today])).rows[0]?.e ?? addDays(today, 120);
    const { rows } = await t.pool.query<{ day: number; subject: string; room: string | null; starts_at: string; ends_at: string; class_name: string }>(
      `select ts.day, coalesce(sub.name, ts.subject_id) subject, ts.room, st.starts_at, st.ends_at, c.name class_name from live_slots ts join slot_times st on st.slot_id = ts.id
         join classes c on c.id = ts.class_id left join subjects sub on sub.id = ts.subject_id
       where ${classId ? 'ts.class_id = $1' : 'coalesce(ts.cover_teacher_id, ts.teacher_id) = $1'}
         and ($2::text[] is null or exists (select 1 from slot_students ss where ss.slot_id = ts.id and ss.student_id = any($2))) order by ts.day, st.starts_at`, [classId ?? by.teacherId, by.kids ?? null]);
    const title = (r: (typeof rows)[number]) => (classId ? r.subject : `${r.subject} · ${r.class_name}`);
    const cycle = await this.settings.cycle(t);
    if (cycle.kind === 'week') {
      // Each lesson starts on its weekday's next date from today (ISO weekday 1 is Monday, as live_slots counts) and repeats weekly.
      const iso = (d: string) => { const n = new Date(`${d}T00:00:00Z`).getUTCDay(); return n === 0 ? 7 : n; };
      const first = (dayNo: number) => addDays(today, (dayNo - iso(today) + 7) % 7);
      return rows.map((r) => ({ title: title(r), start: `${first(r.day)}T${r.starts_at}`, end: `${first(r.day)}T${r.ends_at}`, ...(r.room ? { place: r.room } : {}), weeklyUntil: until }));
    }
    // A/B weeks and cycles of days do not repeat weekly: every lesson on every school day until the term ends.
    // ponytail: dated events up to the term's end (a few thousand at most), a cycle-aware recurrence if calendars ever need less.
    const closed = await this.settings.closed(t);
    const out: { title: string; start: string; end: string; place?: string }[] = [];
    for (let d = today; d <= until && out.length < 5000; d = addDays(d, 1)) {
      const day = slotDayOf(cycle, d, closed);
      if (day === null) continue;
      for (const r of rows.filter((x) => x.day === day)) out.push({ title: title(r), start: `${d}T${r.starts_at}`, end: `${d}T${r.ends_at}`, ...(r.room ? { place: r.room } : {}) });
    }
    return out;
  }

  async userName(t: TenantCtx, id: string): Promise<{ id: string; name: string }> {
    const r = (await t.pool.query<{ id: string; name: string }>('select id, name from users where id = $1', [id])).rows[0];
    if (!r) throw notFound('That person');
    return r;
  }

  /** Guardian contact, birth date and address go to the family and to staff whose role reads students; never to the rest. */
  private studentJson(w: Who, r: { id: string; user_id: string | null; name: string; name_local?: string | null; class_id: string; roll_no: string; admission_no: string | null; dob: string; blood_group: string | null; house: string | null; address: string | null; g_name: string | null; g_phone: string | null; photo: string | null; custom: CustomValues | null }, own: FieldDef[], faces: Map<string, string>) {
    const full = w.children.includes(r.id) || (w.kind === 'staff' && w.perms.includes('students.read'));
    // The school's own fields it shows in the app (§3.6.3), named and written in the reader's language; only to those who see the full record.
    const lang = schoolContext.getStore()?.lang ?? 'en';
    const fields = full ? Object.fromEntries(own.map((f) => [f.names?.[lang] || tx(f.label), customText(f, r.custom?.[f.key], lang)]).filter(([, v]) => v)) : {};
    return {
      fields, admissionNo: r.admission_no ?? '', nameLocal: r.name_local ?? '',
      id: r.id, userId: r.user_id, name: r.name, classId: r.class_id, rollNo: r.roll_no, dob: full ? r.dob : '', bloodGroup: r.blood_group ?? '', house: r.house ?? '', avatarUrl: faces.get(r.id) ?? '',
      photoFileId: r.photo, guardianName: full ? r.g_name ?? '' : '', guardianPhone: full ? r.g_phone ?? '' : '', address: full ? r.address ?? '' : '',
    };
  }

  private async appFields(t: TenantCtx): Promise<FieldDef[]> {
    return shownFields((await this.settings.value<CustomFieldsSetting>(t, 'fields.custom', {})).student).filter((f) => f.app);
  }

  private readonly studentSql = `select s.id, s.user_id, s.name, s.name_local, s.class_id, s.roll_no, s.admission_no, s.dob::text, s.blood_group, s.house, s.address, s.custom, g.name g_name, g.phone g_phone,
      (select f.id from files f where f.kind = 'student_photo' and f.owner_id = s.id and f.status = 'clean' and f.deleted_at is null order by f.created_at desc limit 1) photo
    from students s left join student_guardians sg on sg.student_id = s.id and sg.is_primary left join guardians g on g.id = sg.guardian_id`;

  async student(t: TenantCtx, user: AuthedUser, id: string) {
    const w = await this.who(t, user);
    await this.mayStudent(w, id, t);
    const r = (await t.pool.query(`${this.studentSql} where s.id = $1`, [id])).rows[0];
    if (!r) throw notFound('That student');
    return this.studentJson(w, r, await this.appFields(t), await this.files.faces(t, [id]));
  }

  /**
   * A class list. For staff it is the roster: each student with this term's attendance (share of marked days present) and the
   * average of their published results, so a teacher sees who needs a word without opening every record.
   */
  async studentsIn(t: TenantCtx, user: AuthedUser, classId: string) {
    const w = await this.who(t, user);
    await this.mayClass(t, w, classId);
    const { rows } = await t.pool.query(`${this.studentSql} where s.class_id = $1 and s.status = 'active' order by s.roll_no, s.name`, [classId]);
    const own = await this.appFields(t);
    const faces = await this.files.faces(t, rows.map((r) => r.id));
    const list = rows.map((r) => this.studentJson(w, r, own, faces));
    if (w.kind !== 'staff') return list;
    const today = schoolToday();
    const from = (await t.pool.query<{ d: string }>('select starts_on::text d from terms where starts_on <= $1 order by starts_on desc limit 1', [today])).rows[0]?.d ?? addDays(today, -120);
    const [att, res] = await Promise.all([
      t.pool.query<{ student_id: string; days: string; present: string; absent_today: boolean }>(
        `select m.student_id, count(*) days, count(*) filter (where ${presentSql('m.status')}) present, coalesce(bool_or(x.date = $3 and m.status in ('absent','leave')), false) absent_today
         from attendance_marks m join attendance_sessions x on x.id = m.session_id where x.class_id = $1 and x.date >= $2 group by m.student_id`, [classId, from, today]),
      t.pool.query<{ student_id: string; pct: string | null }>(
        `select m.student_id, avg(m.score * 100.0 / nullif(x.max_marks, 0)) pct from exam_marks m join exams e on e.id = m.exam_id
           join exam_subjects x on x.exam_id = m.exam_id and x.subject_id = m.subject_id
         where e.class_id = $1 and e.status = 'published' and m.score is not null group by m.student_id`, [classId]),
    ]);
    return list.map((s) => {
      const a = att.rows.find((x) => x.student_id === s.id);
      const p = res.rows.find((x) => x.student_id === s.id)?.pct;
      return { ...s, attendancePct: a ? attendancePct(Number(a.present), Number(a.days)) : null, absentToday: a?.absent_today ?? false, resultsPct: p == null ? null : Math.round(Number(p)) };
    });
  }

  private async classJson(t: TenantCtx, id: string) {
    const c = (await t.pool.query<{ id: string; name: string; grade: number; section: string; class_teacher_id: string | null; room: string | null; medium: string | null }>(
      `select c.id, c.name, c.grade, c.section, c.class_teacher_id, c.medium, (select room from live_slots ts where ts.class_id = c.id and room is not null limit 1) room from classes c where c.id = $1`, [id])).rows[0];
    if (!c) throw notFound('That class');
    const ids = (await t.pool.query<{ id: string }>("select id from students where class_id = $1 and status = 'active' order by roll_no", [id])).rows.map((r) => r.id);
    // The school's own name for the class ("8 A", "Year 7 Blue"); the app adds the section only when the name lacks it.
    // A medium shows only where the school lists more than none (classes.mediums), in the reader's language.
    const mediums = (await this.settings.value<ListItem[]>(t, 'classes.mediums', [])).filter((m) => m.active !== false);
    const medium = c.medium && mediums.some((m) => m.key === c.medium) ? listLabel(mediums, c.medium, schoolContext.getStore()?.lang ?? 'en') : '';
    return { id: c.id, name: c.name, section: c.section, classTeacherId: c.class_teacher_id ?? '', room: c.room ?? '', medium, studentIds: ids };
  }

  async schoolClass(t: TenantCtx, user: AuthedUser, id: string) {
    await this.mayClass(t, await this.who(t, user), id);
    return this.classJson(t, id);
  }

  /** Staff contact details reach other staff only: families and students reach the school through the office and chat. */
  private async teacherJson(t: TenantCtx, rows: { id: string; name: string; email: string | null; phone: string | null; subject: string | null }[], contact: boolean) {
    const ids = rows.map((r) => r.id);
    // What they teach or look after, not everything a role with every class opens to them.
    const faces = await this.files.faces(t, ids);
    const cls = await t.pool.query<{ t: string; c: string }>(`select user_id t, class_id c from (${classReach('$2')}) r where user_id = any($1)`, [ids, schoolToday()]);
    return rows.map((r) => ({ id: r.id, userId: r.id, name: r.name, subject: r.subject ?? '', email: contact ? r.email ?? '' : '', phone: contact ? r.phone ?? '' : '', avatarUrl: faces.get(r.id) ?? '', classIds: cls.rows.filter((c) => c.t === r.id).map((c) => c.c) }));
  }

  private readonly teacherSql = `select u.id, u.name, u.email, u.phone, (select min(ss.subject_id) from staff_subjects ss where ss.user_id = u.id) subject from users u join staff s on s.user_id = u.id where u.status = 'active'`;

  private async readsStaffContacts(t: TenantCtx, user: AuthedUser): Promise<boolean> {
    return (await t.pool.query("select 1 from users where id = $1 and kind = 'staff'", [user.id])).rowCount === 1;
  }

  async teachers(t: TenantCtx, user: AuthedUser) {
    const { rows } = await t.pool.query<{ id: string; name: string; email: string | null; phone: string | null; subject: string | null }>(`${this.teacherSql} order by u.name limit 300`);
    return this.teacherJson(t, rows.map((r) => ({ ...r, subject: r.subject ? key(r.subject) : null })), await this.readsStaffContacts(t, user));
  }

  async teacher(t: TenantCtx, user: AuthedUser, id: string) {
    const { rows } = await t.pool.query<{ id: string; name: string; email: string | null; phone: string | null; subject: string | null }>(`${this.teacherSql} and u.id = $1`, [id]);
    if (!rows[0]) throw notFound('That teacher');
    const out = (await this.teacherJson(t, rows.map((r) => ({ ...r, subject: r.subject ? key(r.subject) : null })), user.id === id || (await this.readsStaffContacts(t, user))))[0]!;
    if (user.id !== id) return out;
    // Their own card also says their job, since when, and the bus they drive or ride along on.
    const own = (await t.pool.query<{ designation: string; joined: string | null; route: string | null; vehicle: string | null }>(
      `select st.designation, st.joined_on::text joined, r.name route, r.vehicle from staff st
         left join lateral (select name, vehicle from transport_routes where st.user_id in (driver_user_id, attendant_user_id) order by name limit 1) r on true where st.user_id = $1`, [id])).rows[0];
    return { ...out, designation: tx(own?.designation ?? ''), joinedOn: own?.joined ?? null, route: own?.route ?? '', vehicle: own?.vehicle ?? '' };
  }

  /** The signed-in teacher's own classes (support.ts `classScope`): nobody asks for someone else's. */
  async classesForTeacher(t: TenantCtx, user: AuthedUser, id: string) {
    const w = await this.who(t, user);
    if (w.kind !== 'staff' || w.id !== id) throw forbidden('Those classes are not yours to look at.');
    return Promise.all((await this.taught(t, w)).map((c) => this.classJson(t, c)));
  }

  /**
   * A teacher's Home in one answer: each class they work with, its children, today's register, its lessons, the homework they set
   * there and how many marks are in for their subject. A module the school lacks, or a part their role may not read, is empty.
   */
  async teachDay(t: TenantCtx, user: AuthedUser) {
    const classes = await this.classesForTeacher(t, user, user.id);
    const { modules, features } = await this.settings.effective(t);
    const { subject } = await this.teacher(t, user, user.id);
    const rolls = features.includes('attendance.teacherApp') && user.permissions.includes('attendance.mark') ? await this.attendance.rollsOf(t, user, classes.map((c) => c.id)) : [];
    const out = [];
    for (const c of classes) {
      const students = await this.studentsIn(t, user, c.id);
      const [timetable, attendance, homework, marks] = await Promise.all([
        modules.includes('timetable') ? this.timetable(t, user, c.id) : [],
        modules.includes('attendance') ? this.today(t, user, students.map((s) => s.id)) : {},
        modules.includes('homework') ? this.homework(t, user, c.id).then((all) => all.filter((h) => h.teacherId === user.id)) : [],
        modules.includes('exams') && user.permissions.includes('exams.read') ? this.marksDraft(t, user, c.id, subject).then((m) => Object.keys(m.marks).length) : 0,
      ]);
      out.push({ class: c, students, timetable, attendance, homework, marks, rolls: rolls.includes(c.id) });
    }
    return out;
  }

  // Attendance

  async attendanceOf(t: TenantCtx, user: AuthedUser, studentId: string) {
    await this.mayStudent(await this.who(t, user), studentId, t);
    const { rows } = await t.pool.query<{ date: string; status: AttendanceStatus; code: string | null; on_leave: boolean }>(
      `select d.date::text date, d.status, d.code, exists (select 1 from approvals a where a.kind = 'leave' and a.status = 'approved' and a.payload->>'studentId' = $1
         and d.date between (a.payload->>'from')::date and (a.payload->>'to')::date) on_leave from attendance_days d where d.student_id = $1 and d.date >= $2 order by d.date`, [studentId, await this.settings.attendanceFrom(t)]);
    // The app draws each day by what the mark means and names it the school's way.
    const used = await this.settings.value<AttendanceMarkDef[]>(t, 'attendance.statuses', []);
    const name = (r: { status: string; code: string | null }) => { const m = used.find((x) => x.key === (r.code ?? r.status)) ?? used.find((x) => x.meaning === r.status); return m ? itemName(m) : ''; };
    return rows.map((r) => ({ studentId, date: r.date, status: r.status, 
      // A school with no leave mark writes approved leave as absent: the family reads that the leave was approved.
      label: r.status === 'absent' && r.on_leave ? tx('Leave approved') : name(r) }));
  }

  async today(t: TenantCtx, user: AuthedUser, students: string[]) {
    const w = await this.who(t, user);
    if (w.kind !== 'staff') students = students.filter((s) => w.children.includes(s));
    else {
      // Staff read only the children of the classes they work with.
      const taught = await this.taught(t, w);
      students = (await t.pool.query<{ id: string }>('select id from students where id = any($1) and class_id = any($2)', [students, taught])).rows.map((r) => r.id);
    }
    const { rows } = await t.pool.query<{ student_id: string; status: string }>(
      `select d.student_id, d.status from attendance_days d where d.date = $1 and d.student_id = any($2)`, [schoolToday(), students]);
    return Object.fromEntries(rows.map((r) => [r.student_id, r.status === 'leave' ? 'absent' : r.status]));
  }

  /** A class's roll call for one day, as the teacher marks it in the app (approved leave already filled in). */
  async rollCall(t: TenantCtx, user: AuthedUser, classId: string, date: string) {
    if (!user.permissions.includes('attendance.mark')) throw forbidden('You are not allowed to mark attendance.');
    await mayTeach(t, user, classId);
    return this.attendance.day(t, classId, date, undefined, user);
  }

  /** A class's periods on a day, for the teacher marking the one they teach. */
  async periods(t: TenantCtx, user: AuthedUser, classId: string, date: string) {
    if (!user.permissions.includes('attendance.mark')) throw forbidden('You are not allowed to mark attendance.');
    await this.mayClass(t, await this.who(t, user), classId);
    return this.attendance.periods(t, user, classId, date);
  }

  async putPeriod(t: TenantCtx, user: AuthedUser, b: PeriodMarksPut) {
    if (!user.permissions.includes('attendance.mark')) throw forbidden('You are not allowed to mark attendance.');
    return this.attendance.putPeriod(t, user, b);
  }

  /** Marks a day (today unless said): any mark the school uses; a day past the correction window is refused by AttendanceService. */
  async markToday(t: TenantCtx, user: AuthedUser, byStudent: Record<string, string>, date = schoolToday()) {
    if (!user.permissions.includes('attendance.mark')) throw forbidden('You are not allowed to mark attendance.');
    const ids = Object.keys(byStudent);
    const { rows } = await t.pool.query<{ id: string; class_id: string }>('select id, class_id from students where id = any($1)', [ids]);
    const { part } = await this.attendance.partOf(t, undefined, date);
    for (const cls of new Set(rows.map((r) => r.class_id))) {
      const existing = await t.pool.query<{ student_id: string; status: string }>(
        'select m.student_id, coalesce(m.code, m.status) status from attendance_marks m join attendance_sessions x on x.id = m.session_id where x.class_id = $1 and x.date = $2 and x.part = $3', [cls, date, part]);
      const merged = new Map(existing.rows.map((e) => [e.student_id, e.status]));
      for (const r of rows.filter((x) => x.class_id === cls)) {
        // Any mark the school uses, by its key or by its meaning (the app sends present, late or absent).
        if (byStudent[r.id]) merged.set(r.id, byStudent[r.id]!);
      }
      await this.attendance.put(t, user, { classId: cls, date, part, marks: [...merged].map(([studentId, status]) => ({ studentId, status })) });
    }
    return { ok: true };
  }

  // Timetable

  async timetable(t: TenantCtx, user: AuthedUser, classId: string) {
    const w = await this.who(t, user);
    await this.mayClass(t, w, classId);
    // A family sees the lessons its own child is in: not the other half of a split class.
    const kids = w.kind === 'staff' ? null : w.children;
    // Today's lessons name who takes them today: a colleague covering for an absent teacher, on that day only.
    const today = schoolToday();
    const todaySlot = (await this.settings.slotDay(t, today)) ?? -1;
    const [slots, periods, own] = await Promise.all([
      t.pool.query<{ day: number; period: number; subject_id: string; teacher_id: string; room: string | null; starts_at: string; ends_at: string; choice_id: string | null; covering: boolean }>(
        `select ts.day, ts.period, ts.subject_id, ts.choice_id, case when ts.day = $3 then coalesce(sub.teacher_id, ts.cover_teacher_id, ts.teacher_id) else coalesce(ts.cover_teacher_id, ts.teacher_id) end teacher_id,
           ts.room, st.starts_at, st.ends_at, ts.day = $3 and sub.teacher_id is not null covering from live_slots ts join slot_times st on st.slot_id = ts.id left join substitutions sub on sub.slot_id = ts.id and sub.date = $2
         where ts.class_id = $1 and ($4::text[] is null or exists (select 1 from slot_students ss where ss.slot_id = ts.id and ss.student_id = any($4)))`, [classId, today, todaySlot, kids]),
      t.pool.query<{ idx: number; kind: string; starts_at: string; ends_at: string }>("select idx, kind, starts_at, ends_at from periods where kind <> 'period'"),
      // A break's own times on a day (the class's first, then the school's).
      t.pool.query<{ day: number; period: number; starts_at: string; ends_at: string }>('select day, period, starts_at, ends_at from period_times where class_id is null or class_id = $1 order by class_id nulls first', [classId]),
    ]);
    // Keyed by the school's cycle: mon…sun for a week, mon-a…sun-b for A/B weeks, d1…dN for a cycle of days.
    const cycle = await this.settings.cycle(t);
    const times = new Map(own.rows.map((r) => [`${r.day}|${r.period}`, r]));
    const days = [...new Set(slots.rows.map((s) => s.day))].sort((a, b) => a - b);
    return days.map((d) => {
      const k = slotKey(cycle, d);
      // A half day (a short Saturday) ends with its last lesson: a break or lunch after it is not held.
      const lastEnd = slots.rows.filter((s) => s.day === d).map((s) => s.ends_at).sort().pop()!;
      return {
        classId, day: k,
        periods: [
          ...slots.rows.filter((s) => s.day === d).map((s) => ({ id: `${classId}-${k}-${s.period}${s.choice_id ? `-${s.choice_id}` : ''}`, subject: key(s.subject_id), teacherId: s.teacher_id, start: s.starts_at, end: s.ends_at, room: s.room ?? '', kind: 'class', ...(s.covering ? { covering: true } : {}) })),
          ...periods.rows.map((p) => { const o = times.get(`${d}|${p.idx}`); return { id: `${classId}-${k}-b${p.idx}`, subject: p.kind, start: o?.starts_at ?? p.starts_at, end: o?.ends_at ?? p.ends_at, room: '', kind: p.kind === 'lunch' || p.kind === 'recess' ? 'recess' : 'break' }; })
            .filter((b) => b.start < lastEnd),
        ].sort((a, b) => a.start.localeCompare(b.start)),
      };
    });
  }

  // Homework

  /**
   * Homework as the app shows it. A family sees only its own children's hand-ins (never a classmate's marks or feedback), and how
   * many in the class have handed in only when the school allows it; staff see every student's; drafts only their author.
   */
  private async homeworkRows(t: TenantCtx, w: Who, where: string, params: unknown[]) {
    const hw = await t.pool.query<{ id: string; class_id: string; subject_id: string; title: string; description: string; assigned_on: string; due_on: string; max_marks: number; graded: boolean; status: string; created_by: string | null; break_name: string | null }>(
      `select id, class_id, subject_id, title, description, assigned_on::text, due_on::text, max_marks, graded, status, created_by,
         (select b.title from events b where b.id = homework.break_id) break_name from homework ${where}
       and (status = 'set' or created_by = $${params.length + 1})
       and ($${params.length + 2}::text[] is null or exists (select 1 from homework_submissions x where x.homework_id = homework.id and x.student_id = any($${params.length + 2}))
         or exists (select 1 from students s where s.id = any($${params.length + 2}) and s.class_id = homework.class_id and not exists (select 1 from student_skips k where k.student_id = s.id and k.subject_id = homework.subject_id)))
       order by assigned_on desc, id limit 80`, [...params, w.id, w.kind === 'staff' ? null : w.children]);
    if (!hw.rowCount) return [];
    const ids = hw.rows.map((h) => h.id);
    const subs = await t.pool.query<{ homework_id: string; student_id: string; handed_at: Date | null; score: number | null; feedback: string; returned_at: Date | null; return_note: string; answer: string; graded_at: Date | null }>(
      'select homework_id, student_id, handed_at, score, feedback, returned_at, return_note, answer, graded_at from homework_submissions where homework_id = any($1)', [ids]);
    const mine = (studentId: string) => w.kind === 'staff' || w.children.includes(studentId);
    const visible = subs.rows.filter((x) => mine(x.student_id));
    const attached = await this.files.list(t, 'homework_attachment', ids);
    const handed = await this.files.list(t, 'homework_submission', visible.map((x) => `${x.homework_id}:${x.student_id}`));
    const files = (list: typeof attached, owner: string) => list.filter((f) => f.ownerId === owner && f.status === 'clean').map((f) => ({ id: f.id, name: f.name, mime: f.mime }));
    const grading = await this.settings.grading(t);
    const progress = w.kind === 'staff' || (await this.settings.value<boolean>(t, 'homework.showClassProgress', false));
    return hw.rows.map((h) => {
      const all = subs.rows.filter((x) => x.homework_id === h.id);
      return {
        id: h.id, classId: h.class_id, subject: key(h.subject_id), title: h.title, description: h.description, assignedOn: h.assigned_on, dueOn: h.due_on, teacherId: h.created_by ?? '',
        maxMarks: h.max_marks, graded: h.graded, draft: h.status === 'draft', breakName: h.break_name,
        attachments: files(attached, h.id).map((f) => f.name), files: files(attached, h.id),
        classProgress: progress ? { handedIn: all.filter((x) => x.handed_at).length, total: all.length } : null,
        submissions: visible.filter((x) => x.homework_id === h.id).map((x) => ({
          // Unmarked homework is "graded" once checked: the app shows it as checked, with any feedback and no marks.
          studentId: x.student_id, status: x.score != null || (!h.graded && x.graded_at && x.handed_at) ? 'graded' : x.returned_at && (!x.handed_at || x.handed_at <= x.returned_at) ? 'returned' : x.handed_at ? 'submitted' : 'pending',
          ...(x.handed_at ? { submittedAt: x.handed_at.toISOString() } : {}), ...(x.returned_at ? { returnedAt: x.returned_at.toISOString(), returnNote: x.return_note } : {}),
          files: files(handed, `${h.id}:${x.student_id}`), ...(x.answer ? { answer: x.answer } : {}),
          ...(x.score != null && h.graded ? { marks: x.score, grade: grading.grade(Math.round((x.score / h.max_marks) * 100)), feedback: x.feedback } : !h.graded && x.feedback ? { feedback: x.feedback } : {}),
        })),
      };
    });
  }

  async homework(t: TenantCtx, user: AuthedUser, classId: string) {
    const w = await this.who(t, user);
    await this.mayClass(t, w, classId);
    return this.homeworkRows(t, w, 'where class_id = $1', [classId]);
  }

  async homeworkOne(t: TenantCtx, user: AuthedUser, id: string) {
    const w = await this.who(t, user);
    const [h] = await this.homeworkRows(t, w, 'where id = $1', [id]);
    if (!h) throw notFound('That homework');
    await this.mayClass(t, w, h.classId);
    return h;
  }

  /** Who hands in from the app: the school chooses the student, a parent, or either (homework.handedInBy). */
  private async mayHandIn(t: TenantCtx, w: Who): Promise<void> {
    const by = await this.settings.value<string>(t, 'homework.handedInBy', 'either');
    if (by === 'student' && w.kind === 'guardian') throw forbidden('At your school students hand in homework themselves.');
    if (by === 'parent' && w.kind === 'student') throw forbidden('At your school a parent hands in homework.');
  }

  /** Hands in work (or hands it in again after a redo, or before it is graded). */
  async submitHomework(t: TenantCtx, user: AuthedUser, id: string, studentId: string, fileIds: string[] = [], answer = '') {
    const w = await this.who(t, user);
    await this.mayStudent(w, studentId, t);
    await this.mayHandIn(t, w);
    // Only homework set for the child's own class.
    const h = (await t.pool.query<{ due_on: string; status: string }>("select h.due_on::text, h.status from homework h join students s on s.class_id = h.class_id and s.id = $2 where h.id = $1", [id, studentId])).rows[0];
    if (!h || h.status !== 'set') throw notFound('That homework');
    const sub = (await t.pool.query<{ score: number | null }>('select score from homework_submissions where homework_id = $1 and student_id = $2', [id, studentId])).rows[0];
    if (sub?.score != null) throw new ApiError('conflict', 'This homework has been graded, so it cannot be handed in again.');
    // The ways the school takes work (homework.handInWith), and something to hand in.
    const ways = await this.settings.value<string[]>(t, 'homework.handInWith', ['photo', 'text']);
    if (fileIds.length && !ways.includes('photo')) throw new ApiError('validation', tx('Your school takes homework as a written answer, not photos.'), { fields: { fileIds: tx('Write the answer instead.') } });
    if (answer && !ways.includes('text')) throw new ApiError('validation', tx('Your school takes homework as photos of the work, not a written answer.'), { fields: { answer: tx('Add a photo instead.') } });
    if (!fileIds.length && !answer) throw new ApiError('validation', ways.includes('text') && ways.includes('photo') ? tx('Add a photo of the work or write the answer.') : ways.includes('text') ? tx('Write the answer.') : tx('Add a photo of the work.'), { fields: { answer: tx('Nothing to hand in yet.') } });
    // The handed-in work, uploaded first through /v1/files (kind homework_submission, owner "<homework>:<student>").
    for (const f of fileIds) await this.files.done(t, user.id, f);
    await t.pool.query(
      `insert into homework_submissions (homework_id, student_id, handed_at, on_time, answer) values ($1,$2,now(),$3,$4)
       on conflict (homework_id, student_id) do update set handed_at = now(), on_time = homework_submissions.on_time or excluded.on_time, answer = excluded.answer`, [id, studentId, schoolToday() <= h.due_on, answer]);
    return { ok: true };
  }

  /** Takes back work handed in by mistake, before it is graded: its files go with it. */
  async withdrawHomework(t: TenantCtx, user: AuthedUser, id: string, studentId: string) {
    const w = await this.who(t, user);
    await this.mayStudent(w, studentId, t);
    const r = await t.pool.query("update homework_submissions set handed_at = null, on_time = false, answer = '' where homework_id = $1 and student_id = $2 and score is null and handed_at is not null", [id, studentId]);
    if (!r.rowCount) throw new ApiError('conflict', 'Only work handed in and not yet graded can be taken back.');
    await t.pool.query("update files set deleted_at = now() where kind = 'homework_submission' and owner_id = $1 and deleted_at is null", [`${id}:${studentId}`]);
    return { ok: true };
  }

  /** A grade (or a new one: a grade can be changed). The family is told. */
  async gradeHomework(t: TenantCtx, user: AuthedUser, id: string, b: { studentId: string; marks: number | null; feedback?: string }) {
    if (!user.permissions.includes('homework.write')) throw forbidden('You are not allowed to grade homework.');
    // The family is told by the grading itself, whether it happens here or in the admin.
    await this.learning.markHomework(t, user, id, { marks: [{ studentId: b.studentId, handed: true, score: b.marks, feedback: b.feedback ?? '' }] });
    return { ok: true };
  }

  async returnHomework(t: TenantCtx, user: AuthedUser, id: string, studentId: string, note: string) {
    if (!user.permissions.includes('homework.write')) throw forbidden('You are not allowed to grade homework.');
    await this.learning.returnHomework(t, user, id, studentId, note);
    return { ok: true };
  }

  /** What a class has on a day, for a teacher setting homework due then (subjects by their key, as the app names them). */
  async homeworkDay(t: TenantCtx, user: AuthedUser, classId: string, day: string) {
    if (!user.permissions.includes('homework.write')) throw forbidden('You are not allowed to set homework.');
    await mayTeach(t, user, classId);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? '')) throw new ApiError('validation', 'Choose a day.', { fields: { day: 'Choose a day.' } });
    const l = await this.learning.dayLoad(t, classId, day);
    return { busy: l.busy, homework: l.homework.map((h) => ({ subject: key(h.subjectId), title: h.title })), papers: l.papers.map((p) => ({ subject: key(p.subjectId), exam: p.examName })) };
  }

  /** The subjects this person may set homework for in a class (null: any the class takes), as the school's homework.setBy says. */
  async homeworkSubjects(t: TenantCtx, user: AuthedUser, classId: string) {
    await this.mayClass(t, await this.who(t, user), classId);
    const takes = (await t.pool.query<{ id: string }>('select ct.subject_id id from class_takes ct join subjects s on s.id = ct.subject_id where ct.class_id = $1 order by s.name', [classId])).rows;
    return { subjects: (await this.learning.homeworkSubjects(t, user, classId))?.map((s) => s.replace(/^sub_/, '')) ?? null, takes: takes.map((s) => key(s.id)) };
  }

  /** The subject homework is for: the one named (learning checks it is one this person may set), else their one subject in the class. */
  private async subjectFor(t: TenantCtx, user: AuthedUser, classId: string, wanted?: string): Promise<string> {
    if (wanted) return wanted;
    const { rows } = await t.pool.query<{ subject_id: string }>('select distinct subject_id from live_slots where class_id = $1 and teacher_id = $2', [classId, user.id]);
    if (rows.length === 1) return rows[0]!.subject_id;
    throw new ApiError('validation', 'Choose the subject.', { fields: { subject: 'Choose the subject.' } });
  }

  async assignHomework(t: TenantCtx, user: AuthedUser, b: HomeworkInput) {
    if (!user.permissions.includes('homework.write')) throw forbidden('You are not allowed to set homework.');
    const subjectId = await this.subjectFor(t, user, b.classId, b.subject ? (b.subject.startsWith('sub_') ? b.subject : `sub_${b.subject}`) : undefined);
    const d = await this.learning.createHomework(t, user, { classId: b.classId, subjectId, title: b.title, description: b.description ?? '', dueOn: b.dueOn.slice(0, 10), maxMarks: b.maxMarks ?? 20, graded: b.graded ?? true, draft: b.draft ?? false, fileIds: b.fileIds ?? [] });
    return { id: d.id };
  }

  async editHomework(t: TenantCtx, user: AuthedUser, id: string, b: HomeworkInput) {
    if (!user.permissions.includes('homework.write')) throw forbidden('You are not allowed to set homework.');
    const own = (await t.pool.query<{ created_by: string | null }>('select created_by from homework where id = $1', [id])).rows[0];
    if (!own) throw notFound('That homework');
    if (own.created_by !== user.id && !user.permissions.includes('homework.read')) throw forbidden('You can change only the homework you set.');
    const subjectId = await this.subjectFor(t, user, b.classId, b.subject ? (b.subject.startsWith('sub_') ? b.subject : `sub_${b.subject}`) : undefined);
    await this.learning.updateHomework(t, user, id, { classId: b.classId, subjectId, title: b.title, description: b.description ?? '', dueOn: b.dueOn.slice(0, 10), maxMarks: b.maxMarks ?? 20, graded: b.graded ?? true, draft: b.draft ?? false, fileIds: b.fileIds ?? [] });
    return { id };
  }

  async deleteHomework(t: TenantCtx, user: AuthedUser, id: string) {
    const own = (await t.pool.query<{ created_by: string | null }>('select created_by from homework where id = $1', [id])).rows[0];
    if (!own) throw notFound('That homework');
    if (own.created_by !== user.id) throw forbidden('You can delete only the homework you set.');
    await this.learning.deleteHomework(t, user, id);
    return { ok: true };
  }

  // Exams and results

  async exams(t: TenantCtx, user: AuthedUser, classId: string) {
    await this.mayClass(t, await this.who(t, user), classId);
    const list = (await this.learning.exams(t, classId)).filter((e) => e.status !== 'marking' || user.permissions.includes('exams.write'));
    // Each paper's day, time and room make the exam timetable families see.
    return list.map((e) => ({
      id: e.id, name: e.name, classId: e.classId, startDate: e.startsOn, endDate: e.endsOn, status: e.status === 'published' ? 'completed' : 'upcoming', subjects: e.subjects.map((s) => key(s.subjectId)),
      papers: e.subjects.map((s) => ({ subject: key(s.subjectId), subjectName: s.name, date: s.onDate, startsAt: s.startsAt, endsAt: s.endsAt, room: s.room, maxMarks: s.maxMarks })),
    }));
  }

  private async resultOf(t: TenantCtx, examId: string, studentId: string) {
    const res = await this.learning.results(t, examId);
    if (res.exam.status !== 'published') throw notFound('That result');
    const row = res.rows.find((r) => r.studentId === studentId);
    if (!row) throw notFound('That result');
    const marks = await t.pool.query<{ subject_id: string; score: string | null; absent: boolean; grade: string | null; max_marks: number }>(
      'select m.subject_id, m.score, m.absent, m.grade, x.max_marks from exam_marks m join exam_subjects x on x.exam_id = m.exam_id and x.subject_id = m.subject_id where m.exam_id = $1 and m.student_id = $2', [examId, studentId]);
    await this.learning.keepMissing(t);
    // The last six results in the order they were sat.
    const trend = await t.pool.query<{ exam: string; pct: number }>(
      'select * from (select coalesce(exam_name, exam) exam, pct, taken_on from exam_results where student_id = $1 order by taken_on desc nulls last limit 6) x order by taken_on nulls first', [studentId]);
    const year = (await t.pool.query<{ grade: number }>('select c.grade from students s join classes c on c.id = s.class_id where s.id = $1', [studentId])).rows[0]?.grade ?? null;
    const grading = await this.settings.grading(t, { grade: year });
    // The class rank reaches families only when the console says so (results.showRank).
    const rank = (await this.settings.value<boolean>(t, 'results.showRank', false)) ? { rank: row.rank, totalStudents: res.rows.length } : { rank: 0, totalStudents: 0 };
    // Until when a family may ask for a recheck (exams.recheckDays; null: not offered or closed), its fee, and where each subject's stands.
    const days = await this.settings.value<number>(t, 'exams.recheckDays', 0);
    const until = days ? (await t.pool.query<{ d: string | null }>("select case when published_at > now() - make_interval(days => $2) then ((published_at + make_interval(days => $2)) at time zone $3)::date::text end d from exams where id = $1", [examId, days, schoolZone()])).rows[0]?.d ?? null : null;
    const billed = !!until && (await this.settings.effective(t)).modules.includes('fees');
    const fee = billed ? await this.settings.value<number>(t, 'exams.recheckFee', 0) : 0;
    // A re-evaluation (the paper marked again) where the school offers one too, in the same days (exams.reevaluation).
    const reevaluation = !!until && (await this.settings.value<boolean>(t, 'exams.reevaluation', false));
    const reevaluationFee = reevaluation && billed ? await this.settings.value<number>(t, 'exams.reevaluationFee', 0) : 0;
    const states = (await t.pool.query<{ subject_id: string; kind: string; state: string }>(
      `select payload->>'subjectId' subject_id, coalesce(payload->>'kind', 'verify') kind, case when status = 'approved' and coalesce((payload->>'done')::boolean, false) then 'done' else status end state
       from approvals where kind = 'recheck' and subject_ref = $1 and payload->>'studentId' = $2 and status in ('pending','approved','rejected') order by created_at`, [examId, studentId])).rows;
    const asked = new Map(states.filter((r) => r.kind === 'verify').map((r) => [r.subject_id, r.state]));
    const remarked = new Map(states.filter((r) => r.kind === 'reevaluate').map((r) => [r.subject_id, r.state]));
    return {
      id: `res_${studentId}_${examId}`, examId, studentId, overallPercent: row.pct, grade: row.grade, gpa: row.gpa, ...rank, recheckUntil: until, recheckFee: fee, reevaluation, reevaluationFee,
      // As the school marked it: a half mark stays a half, an absence is said, and a subject graded without marks has its grade alone.
      subjects: marks.rows.map((m) => ({ subject: key(m.subject_id), marks: m.score === null ? null : Number(m.score), absent: m.absent, maxMarks: m.max_marks, recheck: asked.get(m.subject_id) ?? '', reevaluation: remarked.get(m.subject_id) ?? '',
        grade: m.absent ? '' : m.grade ?? (m.score === null ? '' : grading.of(Math.round((Number(m.score) / m.max_marks) * 100), m.subject_id).grade) })),
      trend: trend.rows.map((x) => ({ label: x.exam, percent: x.pct })),
    };
  }

  /** A parent asks for one subject's marks to be checked again (the school's own days and fee, exams.recheck*). */
  async askRecheck(t: TenantCtx, user: AuthedUser, examId: string, studentId: string, subject: string, reason: string, kind: 'verify' | 'reevaluate' = 'verify') {
    const w = await this.who(t, user);
    this.parentOnly(w);
    await this.mayStudent(w, studentId, t);
    return this.learning.askRecheck(t, { id: w.id, name: w.name }, examId, studentId, `sub_${subject}`, reason, kind);
  }

  async result(t: TenantCtx, user: AuthedUser, examId: string, studentId: string) {
    await this.mayStudent(await this.who(t, user), studentId, t);
    return this.resultOf(t, examId, studentId);
  }

  async resultsOf(t: TenantCtx, user: AuthedUser, studentId: string) {
    await this.mayStudent(await this.who(t, user), studentId, t);
    const ex = await t.pool.query<{ id: string }>("select e.id from exams e join students s on s.class_id = e.class_id where s.id = $1 and e.status = 'published' order by e.starts_on desc", [studentId]);
    const out = [];
    for (const e of ex.rows) { try { out.push(await this.resultOf(t, e.id, studentId)); } catch { /* the student has no marks in this exam */ } }
    return out;
  }

  /** The exams of a class still taking marks in a subject, soonest first: a subject marked in parts (theory, practical) has one for each. */
  private async openExams(t: TenantCtx, classId: string, subject: string) {
    return (await t.pool.query<{ id: string; name: string; max_marks: number }>(
      `select e.id, e.name, x.max_marks from exams e join exam_subjects x on x.exam_id = e.id where e.class_id = $1 and x.subject_id = $2 and e.status in ('upcoming','marking') order by e.starts_on, e.name`, [classId, `sub_${subject}`])).rows;
  }

  /** The exam marks go to: the one asked for when it is open in the subject, else the soonest. */
  private async openExam(t: TenantCtx, classId: string, subject: string, examId?: string) {
    const open = await this.openExams(t, classId, subject);
    if (examId && !open.some((e) => e.id === examId)) throw new ApiError('conflict', 'That exam is no longer taking marks in this subject.');
    return open.find((e) => e.id === examId) ?? open[0];
  }

  async marksDraft(t: TenantCtx, user: AuthedUser, classId: string, subject: string, examId?: string) {
    if (!user.permissions.includes('exams.read')) throw forbidden('You are not allowed to see marks.');
    await this.mayClass(t, await this.who(t, user), classId);
    // The subjects this person may mark here (null: all of them), and the exams open in this one to choose between.
    const markable = (await this.learning.markable(t, user, classId))?.map((s) => s.replace(/^sub_/, '')) ?? null;
    const exams = (await this.openExams(t, classId, subject)).map((x) => ({ id: x.id, name: x.name }));
    // The marks so far, and what the open exam marks this subject out of (the school's default before there is one).
    const e = await this.openExam(t, classId, subject, examId);
    if (!e) return { marks: {}, skips: [], maxMarks: await this.settings.value<number>(t, 'exams.defaultMaxMarks', 100), grades: [], gradeMarks: {}, exams, examId: null, markable };
    const { rows } = await t.pool.query<{ student_id: string; score: string | null; absent: boolean; grade: string | null }>(
      'select student_id, score, absent, grade from exam_marks where exam_id = $1 and subject_id = $2', [e.id, `sub_${subject}`]);
    // A subject the school grades without marks sends its grades to pick from; an absent student is -1, as the app keeps it.
    const grades = (await this.learning.examSubjects(t, e.id)).find((s) => s.subjectId === `sub_${subject}`)?.grades ?? [];
    return {
      marks: Object.fromEntries(rows.filter((r) => r.absent || r.score !== null).map((r) => [r.student_id, r.absent ? -1 : Number(r.score)])),
      // Who does not take this subject (an option they did not choose), so nobody waits for their marks.
      skips: (await t.pool.query<{ id: string }>('select k.student_id id from student_skips k join students s on s.id = k.student_id where s.class_id = $1 and k.subject_id = $2', [classId, `sub_${subject}`])).rows.map((r) => r.id),
      maxMarks: e.max_marks, grades,
      gradeMarks: Object.fromEntries(rows.filter((r) => r.grade).map((r) => [r.student_id, r.grade!])),
      exams, examId: e.id, markable,
    };
  }

  async saveMarks(t: TenantCtx, user: AuthedUser, classId: string, b: { subject: string; examId?: string; values: Record<string, number>; grades?: Record<string, string> }) {
    if (!user.permissions.includes('exams.write')) throw forbidden('You are not allowed to enter marks.');
    await mayTeach(t, user, classId);
    const e = await this.openExam(t, classId, b.subject, b.examId);
    if (!e) throw new ApiError('conflict', 'No exam is open for marks in this subject. Add one under Exams in the admin.');
    const subjectId = `sub_${b.subject}`;
    const marks = Object.entries(b.values)
      .map(([studentId, score]) => (score < 0 ? { studentId, subjectId, score: null, absent: true } : { studentId, subjectId, score, absent: false }));
    for (const [studentId, grade] of Object.entries(b.grades ?? {})) marks.push({ studentId, subjectId, score: null, absent: false, grade } as (typeof marks)[number]);
    if (marks.length) await this.learning.putMarks(t, user, e.id, { marks });
    return { ok: true };
  }

  // Fees

  async feesOf(t: TenantCtx, user: AuthedUser, studentId: string) {
    const w = await this.who(t, user);
    if (w.kind === 'student') throw forbidden('Fees are for parents to see.');
    await this.mayStudent(w, studentId, t);
    const inv = await t.pool.query<{ id: string; title: string; amount: number; waived_amount: number; full_amount: number | null; concession: string; due_on: string; paid: string; owed: string; last: string | null; method: string | null; reference: string | null }>(
      `select i.id, i.title, i.amount, i.waived_amount, i.full_amount, i.concession, i.due_on::text, invoice_paid(i) paid, invoice_owed(i) owed,
         (select paid_on::text from payments p where p.invoice_id = i.id order by paid_on desc limit 1) last, (select method from payments p where p.invoice_id = i.id order by paid_on desc limit 1) method,
         (select coalesce(reference, receipt_no) from payments p where p.invoice_id = i.id order by paid_on desc limit 1) reference
       from fee_invoices i where i.student_id = $1 order by i.due_on, i.id`, [studentId]);
    const pay = await t.pool.query<{ id: string; invoice_id: string; title: string; amount: number; paid_on: string; method: string; reference: string; receipt_no: string }>(
      `select p.id, p.invoice_id, i.title, p.amount, p.paid_on::text, p.method, coalesce(p.reference, p.receipt_no) reference, p.receipt_no from payments p join fee_invoices i on i.id = p.invoice_id where i.student_id = $1 order by p.paid_on desc, p.id`, [studentId]);
    // A fee paid straight to the school's UPI ID: the office is still looking for the money, or did not find it (and why).
    const checks = new Map((await t.pool.query<{ invoice_id: string; status: string; utr: string; decline_note: string }>(
      `select distinct on (l->>'invoiceId') l->>'invoiceId' invoice_id, o.status, o.utr, o.decline_note from payment_orders o cross join lateral jsonb_array_elements(o.lines) l
       where o.claimed_at is not null and l->>'invoiceId' = any($1) order by l->>'invoiceId', o.claimed_at desc`, [inv.rows.map((i) => i.id)])).rows
      .filter((c) => c.status === 'checking' || (c.status === 'failed' && c.decline_note)).map((c) => [c.invoice_id, { status: c.status === 'checking' ? 'checking' : 'not_received', utr: c.utr, note: c.decline_note }]));
    const year = (await t.pool.query<{ label: string }>('select label from academic_years where current limit 1')).rows[0]?.label ?? '';
    const lines = new Map<string, { title: string; student: string; amount: number }[]>();
    for (const l of (await t.pool.query<{ receipt_no: string; title: string; student: string; amount: number }>(
      `select p.receipt_no, i.title, s.name student, p.amount::float8 amount from payments p join fee_invoices i on i.id = p.invoice_id join students s on s.id = i.student_id
       where p.receipt_no = any($1) and (s.id = $2 or s.id = any($3)) order by p.receipt_no, i.due_on, p.id`, [[...new Set(pay.rows.map((p) => p.receipt_no))], studentId, w.children])).rows) {
      lines.set(l.receipt_no, [...(lines.get(l.receipt_no) ?? []), { title: feeTitle(l.title), student: l.student, amount: l.amount }]);
    }
    return {
      studentId, academicYear: year,
      // What is left after part payments, so the app shows (and Pay charges) the same amount the checkout will.
      installments: inv.rows.map((i) => { const due = i.amount - i.waived_amount; const paid = Number(i.owed) === 0; return { id: i.id, title: feeTitle(i.title), amount: due, balance: roundMoney(Number(i.owed)), dueDate: i.due_on, paid, ...(!paid && checks.has(i.id) ? { check: checks.get(i.id) } : {}), ...(i.full_amount === null ? {} : { full: i.full_amount, concession: i.concession }), ...(paid && i.last ? { paidOn: i.last, method: i.method, reference: i.reference } : {}) }; }),
      // A receipt that paid several bills (brothers' and sisters' too) lists them all, so the family sees what one payment covered.
      receipts: pay.rows.map((p) => ({ id: p.id, number: p.receipt_no, installmentId: p.invoice_id, title: feeTitle(p.title), amount: p.amount, paidOn: p.paid_on, method: p.method, reference: p.reference,
        lines: (lines.get(p.receipt_no) ?? []).length > 1 ? lines.get(p.receipt_no)! : [] })),
    };
  }

  /** Older app builds paid here directly; payments now go through the provider's checkout (POST fees/:id/order). */
  async pay(t: TenantCtx, user: AuthedUser, _invoiceId: string, b: { studentId: string; method: string }): Promise<never> {
    await this.mayStudent(await this.who(t, user), b.studentId, t);
    throw new ApiError('conflict', tx('Update the app to pay fees online.'));
  }

  /** Birthdays a person may see: a teacher's classes today and this week; a family's own children, nobody else's. */
  async birthdays(t: TenantCtx, user: AuthedUser) {
    const w = await this.who(t, user);
    return w.kind === 'staff' ? this.bdays.upcoming(t, user, 7) : this.bdays.upcoming(t, user, 7, undefined, w.children);
  }

  // Notices and events

  /** The notices this person reads: their own audience and their children's classes; pinned first; read and acknowledged marked. */
  async notices(t: TenantCtx, user: AuthedUser) {
    const w = await this.who(t, user);
    const list = await this.noticesSvc.forReader(t, w.id, w.children, w.kind);
    // A photo comes with its address (a few minutes long, like the gallery's), so the app shows it in the notice.
    const shown = async (f: { id: string; name: string; mime: string; bytes: number }) =>
      f.mime.startsWith('image/') ? { ...f, url: await this.files.url(t, user, f.id).catch(() => '') } : f;
    for (const n of list) n.files = await Promise.all(n.files.map(shown));
    return list.map((n) => ({
      id: n.id, title: n.title, body: n.body, category: n.category, audience: n.audience === 'staff' ? 'teachers' : n.audience, pinned: n.pinned, number: n.number,
      date: (n.publishedAt ?? n.createdAt).slice(0, 10), publishedAt: n.publishedAt, editedAt: n.editedAt, author: n.author,
      attachments: n.files.map((f) => f.name), files: n.files, needsAck: n.needsAck, read: n.read, acked: n.acked,
    }));
  }

  async readNotice(t: TenantCtx, user: AuthedUser, id: string, ack: boolean) {
    await this.noticesSvc.markRead(t, user.id, id, ack);
    return { ok: true };
  }

  /** A teacher's own notices (drafts, waiting for approval, scheduled, published), to edit or take down. */
  async myNotices(t: TenantCtx, user: AuthedUser) {
    if (!user.permissions.includes('notices.write')) throw forbidden('You are not allowed to post notices.');
    return this.noticesSvc.list(t, user);
  }

  /** The school's notice categories this person may post in (Notices → Settings keeps some to roles), in its own words. */
  async noticeCategories(t: TenantCtx, user: AuthedUser): Promise<{ key: string; name: string; tone: string }[]> {
    const cats = await this.settings.value<{ key: string; name: string; tone: string; roles?: string[] }[]>(t, 'notices.categories', []);
    const mine = (await t.pool.query<{ key: string }>('select r.key from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = $1', [user.id])).rows.map((r) => r.key);
    return cats.filter((c) => !c.roles?.length || c.roles.some((r) => mine.includes(r))).map((c) => ({ key: c.key, name: itemName(c), tone: c.tone }));
  }

  async postNotice(t: TenantCtx, user: AuthedUser, b: NoticeCreate) {
    if (!user.permissions.includes('notices.write')) throw forbidden('You are not allowed to post notices.');
    const n = await this.noticesSvc.create(t, user, b);
    return { id: n.id, status: n.status };
  }

  async editNotice(t: TenantCtx, user: AuthedUser, id: string, b: NoticeCreate & { tellAgain?: boolean }) {
    const n = await this.noticesSvc.update(t, user, id, b);
    return { id: n.id, status: n.status };
  }

  async deleteNotice(t: TenantCtx, user: AuthedUser, id: string) {
    await this.noticesSvc.remove(t, user, id);
    return { ok: true };
  }

  /**
   * The school's calendar as the app shows it: times from start to end, the category, the place (with a map position when set),
   * and a reply asked only for events that ask for one. How many are going shows only when the school allows it.
   */
  async events(t: TenantCtx, user: AuthedUser) {
    const w = await this.who(t, user);
    const showGoing = await this.settings.value<boolean>(t, 'events.showGoing', false);
    const { rows } = await t.pool.query<{ id: string; title: string; starts_at: Date; ends_at: Date | null; kind: string; venue: string; note: string; audience: string; category: string; needs_rsvp: boolean; lat: number | null; lng: number | null; going: string; class_id: string | null; rsvp_by: string | null }>(
      `select e.id, e.title, e.starts_at, e.ends_at, e.kind, e.venue, e.note, e.audience, e.category, e.needs_rsvp, e.lat, e.lng, e.class_id, e.rsvp_by::text,
         (select count(*) from event_rsvps r where r.event_id = e.id and r.status = 'going') going
       from events e where e.kind not in ('routine','cover') and coalesce(e.ends_at, e.starts_at) >= now() - interval '120 days'
       order by e.starts_at limit 400`);
    // A class's own event reaches only the families (and students) of that class.
    const classes = w.children.length ? (await t.pool.query<{ class_id: string }>('select distinct class_id from students where id = any($1)', [w.children])).rows.map((r) => r.class_id) : [];
    const mine = w.children.length ? await t.pool.query<{ event_id: string; student_id: string; status: string; adults: number }>('select event_id, student_id, status, adults from event_rsvps where student_id = any($1)', [w.children]) : { rows: [] as { event_id: string; student_id: string; status: string; adults: number }[] };
    // The event's day and time on the school's clock.
    const ist = (d: Date) => schoolNow(d).toISOString();
    return rows.filter((e) => w.kind === 'staff' || (e.audience !== 'staff' && (e.audience !== 'class' || classes.includes(e.class_id ?? '')))).map((e) => {
      const replies = mine.rows.filter((m) => m.event_id === e.id).sort((x, y) => w.children.indexOf(x.student_id) - w.children.indexOf(y.student_id));
      return {
        id: e.id, title: e.title, description: e.note, date: ist(e.starts_at).slice(0, 10), time: ist(e.starts_at).slice(11, 16), endTime: e.ends_at ? ist(e.ends_at).slice(11, 16) : null,
        endDate: e.ends_at ? ist(e.ends_at).slice(0, 10) : null, venue: e.venue, lat: e.lat, lng: e.lng, kind: e.kind, category: e.category || e.kind, imageUrl: '',
        needsRsvp: e.needs_rsvp && w.kind !== 'staff', rsvpBy: e.rsvp_by, going: showGoing ? Number(e.going) : null,
        rsvps: replies.map((r) => ({ userId: w.id, studentId: r.student_id, status: r.status, adults: r.adults })),
      };
    });
  }

  /** A family's reply for the children it says (all of them unless named), and how many grown-ups come along. */
  async rsvp(t: TenantCtx, user: AuthedUser, eventId: string, status: string, studentIds?: string[], adults = 0) {
    const w = await this.who(t, user);
    if (!['going', 'maybe', 'cant'].includes(status)) throw new ApiError('validation', 'Choose going, maybe or cannot come.');
    if (!Number.isInteger(adults) || adults < 0) throw new ApiError('validation', tx('Say how many grown-ups are coming.'));
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      // Locked, so two families taking the last places cannot both get in.
      const e = (await client.query<{ needs_rsvp: boolean; starts_at: Date; audience: string; class_id: string | null; rsvp_by: string | null; max_adults: number | null; capacity: number | null }>(
        "select needs_rsvp, starts_at, audience, class_id, rsvp_by::text, max_adults, capacity from events where id = $1 and kind not in ('routine','cover') for update", [eventId])).rows[0];
      if (!e) throw notFound('That event');
      if (!e.needs_rsvp || e.audience === 'staff') throw new ApiError('conflict', tx('This event does not ask for a reply.'));
      // Only the family's own children, and for a class's event only those in that class.
      const mine = studentIds?.length ? studentIds.filter((s) => w.children.includes(s)) : w.children;
      const who = e.class_id ? (await client.query<{ id: string }>('select id from students where id = any($1) and class_id = $2', [mine, e.class_id])).rows.map((r) => r.id) : mine;
      if (!who.length) throw new ApiError('forbidden', tx('This event is not for your children.'));
      const today = schoolToday();
      if (schoolToday(e.starts_at) < today || (e.rsvp_by && e.rsvp_by < today)) throw new ApiError('conflict', tx('Replies for this event have closed.'));
      if (status === 'going' && e.max_adults !== null && adults > e.max_adults) {
        throw new ApiError('validation', tx('Up to {n} grown-ups can come with each family.', { n: e.max_adults }), { fields: { adults: tx('Up to {n}.', { n: e.max_adults }) } });
      }
      if (status === 'going' && e.capacity !== null) {
        // The places others hold; this family's own replies are being replaced.
        const others = Number((await client.query<{ n: string }>("select count(*) n from event_rsvps where event_id = $1 and status = 'going' and not (student_id = any($2))", [eventId, who])).rows[0]!.n);
        if (others + who.length > e.capacity) {
          const left = Math.max(0, e.capacity - others);
          throw new ApiError('conflict', left ? tx('{n, plural, one {Only # place is left.} other {Only # places are left.}}', { n: left }) : tx('This event is full.'));
        }
      }
      for (const s of who) {
        await client.query('insert into event_rsvps (event_id, student_id, status, adults) values ($1,$2,$3,0) on conflict (event_id, student_id) do update set status = excluded.status, adults = 0', [eventId, s, status]);
      }
      // Grown-ups are per family, not per child: kept on one going child so the event's total counts them once.
      if (status === 'going') {
        await client.query('update event_rsvps set adults = 0 where event_id = $1 and student_id = any($2)', [eventId, w.children]);
        await client.query('update event_rsvps set adults = $3 where event_id = $1 and student_id = $2', [eventId, who[0], adults]);
      }
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    return { ok: true };
  }

  // Chat

  private async threadScope(w: Who): Promise<{ where: string; params: unknown[] }> {
    if (w.kind === 'staff') return { where: '(th.assigned_to = $1 or ($2 and th.assigned_to is null))', params: [w.id, w.perms.includes('messages.read')] };
    if (w.kind === 'student') return { where: 'th.student_user_id = $1 and $2::boolean', params: [w.id, true] };
    return { where: 'th.guardian_id = any($1) and th.student_user_id is null and $2::boolean', params: [w.guardianIds.length ? w.guardianIds : ['none'], true] };
  }

  private sender(w: Who): ChatSender {
    return { id: w.id, name: w.name, kind: w.kind };
  }

  async threads(t: TenantCtx, user: AuthedUser) {
    const w = await this.who(t, user);
    const sc = await this.threadScope(w);
    const { rows } = await t.pool.query<{ id: string; subject: string; assigned_to: string | null; staff: string | null; g_user: string | null; guardian: string | null; student_user_id: string | null; student: string | null; role: string | null }>(
      `select th.id, th.subject, th.assigned_to, u.name staff, g.user_id g_user, g.name guardian, th.student_user_id, su.name student,
         (select r.name from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = th.assigned_to limit 1) role
       from threads th left join users u on u.id = th.assigned_to left join guardians g on g.id = th.guardian_id left join users su on su.id = th.student_user_id
       where ${sc.where} order by th.last_at desc limit 100`, sc.params);
    const other = (r: (typeof rows)[number]) => (w.kind === 'staff' ? r.student_user_id ?? r.g_user : r.assigned_to) ?? '';
    const faces = await this.files.faces(t, rows.map(other).filter(Boolean));
    return rows.map((r) => ({
      id: r.id, title: w.kind === 'staff' ? r.student ?? r.guardian ?? tx('A family') : r.staff ?? tx('School office'), subtitle: said(r.subject),
      // What the other side is, so the app colours them by role rather than guessing from the subject.
      role: w.kind === 'staff' ? (r.student_user_id ? 'student' : 'parent') : r.assigned_to ? (r.role ?? 'Teacher') : 'office',
      participantIds: [w.id, ...(w.kind === 'staff' ? [r.student_user_id ?? r.g_user ?? `guardian_${r.id}`] : [r.assigned_to ?? 'school_office'])], avatarUrl: faces.get(other(r)) ?? '', online: false,
    }));
  }

  private msgJson(m: { id: string; thread_id: string; from_kind: string; sender_name: string; sender_id: string | null; body: string; file_ids: string[]; created_at: Date; read_at: Date | null; deleted_at: Date | null; g_user: string | null; staff_id: string | null }) {
    const senderId = m.sender_id ?? (m.from_kind === 'guardian' ? m.g_user ?? `guardian_${m.thread_id}` : m.staff_id ?? 'school_office');
    return { id: m.id, threadId: m.thread_id, senderId, senderName: m.sender_name, text: m.deleted_at ? '' : m.body, files: m.deleted_at ? [] : m.file_ids, deleted: !!m.deleted_at, sentAt: m.created_at.toISOString(), read: m.read_at != null };
  }

  private readonly msgSql = `select m.id, m.thread_id, m.from_kind, m.sender_name, m.sender_id, m.body, m.file_ids, m.created_at, m.read_at, m.deleted_at, g.user_id g_user,
      (select id from users where name = m.sender_name and kind = 'staff' limit 1) staff_id
    from thread_messages m join threads th on th.id = m.thread_id left join guardians g on g.id = th.guardian_id`;

  async messages(t: TenantCtx, user: AuthedUser, threadId: string) {
    const w = await this.who(t, user);
    const sc = await this.threadScope(w);
    const ok = await t.pool.query(`select 1 from threads th where th.id = $${sc.params.length + 1} and ${sc.where}`, [...sc.params, threadId]);
    if (!ok.rowCount) throw notFound('That conversation');
    const { rows } = await t.pool.query(`${this.msgSql} where m.thread_id = $1 order by m.created_at, m.id`, [threadId]);
    return rows.map((m) => this.msgJson(m));
  }

  async inbox(t: TenantCtx, user: AuthedUser) {
    const w = await this.who(t, user);
    const sc = await this.threadScope(w);
    // A long inbox keeps the last message of every conversation, then the newest of the rest.
    const { rows } = await t.pool.query(`select * from (${this.msgSql} where ${sc.where}
      order by row_number() over (partition by m.thread_id order by m.created_at desc, m.id desc) > 1, m.created_at desc, m.id desc limit 1000) m order by m.created_at, m.id`, sc.params);
    return rows.map((m) => this.msgJson(m));
  }

  async send(t: TenantCtx, user: AuthedUser, threadId: string, text: string, fileIds: string[] = []) {
    const w = await this.who(t, user);
    await this.messages(t, user, threadId);
    if (w.kind === 'staff' && !user.permissions.includes('messages.write')) throw forbidden('You are not allowed to write to families.');
    const id = await this.chat.post(t, this.sender(w), threadId, text, fileIds);
    return { ok: true, id };
  }

  async typing(t: TenantCtx, user: AuthedUser, threadId: string) {
    const w = await this.who(t, user);
    await this.messages(t, user, threadId);
    await this.chat.typing(t, this.sender(w), threadId);
    return { ok: true };
  }

  async markRead(t: TenantCtx, user: AuthedUser, threadId: string) {
    const w = await this.who(t, user);
    await this.messages(t, user, threadId);
    await this.chat.read(t, this.sender(w), threadId);
    return { ok: true };
  }

  async deleteMessage(t: TenantCtx, user: AuthedUser, messageId: string) {
    await this.chat.remove(t, this.sender(await this.who(t, user)), messageId);
    return { ok: true };
  }

  async reportMessage(t: TenantCtx, user: AuthedUser, messageId: string, reason: string) {
    const w = await this.who(t, user);
    const m = (await t.pool.query<{ thread_id: string }>('select thread_id from thread_messages where id = $1', [messageId])).rows[0];
    if (!m) throw notFound('That message');
    await this.messages(t, user, m.thread_id);
    await this.chat.report(t, this.sender(w), messageId, reason);
    return { ok: true };
  }

  /**
   * Who a family (or a student) may write to: the teachers who teach their children (class teacher or a subject in the
   * timetable), and the office. Anyone else is refused, so families cannot message every member of staff.
   */
  async contacts(t: TenantCtx, user: AuthedUser) {
    const w = await this.who(t, user);
    if (w.kind === 'staff') return [];
    const { rows } = await t.pool.query<{ id: string; name: string; subject: string | null; subject_id: string | null; class_teacher: boolean }>(
      // The lessons the child is in (not the other half of a split class), by whoever takes them now: a long cover stands in for the teacher.
      `with mine as (select distinct ss.student_id, ls.subject_id, coalesce(ls.cover_teacher_id, ls.teacher_id) teacher_id from slot_students ss join live_slots ls on ls.id = ss.slot_id where ss.student_id = any($1))
       select u.id, u.name, max(sub.name) subject, (array_agg(sub.id order by sub.name desc nulls last))[1] subject_id, bool_or(c.class_teacher_id = u.id) class_teacher from students s join classes c on c.id = s.class_id
       join users u on u.kind = 'staff' and u.status = 'active' and (u.id = c.class_teacher_id or u.id in (select m.teacher_id from mine m where m.student_id = s.id))
       left join mine m on m.student_id = s.id and m.teacher_id = u.id left join subjects sub on sub.id = m.subject_id
       where s.id = any($1) group by u.id, u.name order by bool_or(c.class_teacher_id = u.id) desc, u.name`, [w.children.length ? w.children : ['none']]);
    // The school's rule for who families (or students) may write to: class teachers, subject teachers, or both.
    const may = await this.settings.value<string[]>(t, w.kind === 'student' ? 'chat.studentsWriteTo' : 'chat.familiesWriteTo', ['classTeacher', 'subjectTeachers']);
    const theirs = rows.filter((r) => (r.class_teacher && may.includes('classTeacher')) || (!!r.subject && may.includes('subjectTeachers')))
      .map((r) => ({ id: r.id, name: r.name, subject: r.subject ?? '', subjectId: r.subject_id ? key(r.subject_id) : '', classTeacher: r.class_teacher }));
    if (!may.includes('anyTeacher') || !w.children.length) return theirs;
    // Everyone who takes the child's class, however the school shares its classes: a preschool's teachers have no timetable to be found in.
    const classes = (await t.pool.query<{ id: string }>('select distinct class_id id from students where id = any($1)', [w.children])).rows.map((r) => r.id);
    const more = new Map((await classStaff(t, classes, 'attendance.mark')).filter((s) => !theirs.some((x) => x.id === s.id)).map((s) => [s.id, { id: s.id, name: s.name, subject: '', subjectId: '', classTeacher: false }]));
    return [...theirs, ...more.values()];
  }

  async startThread(t: TenantCtx, user: AuthedUser, teacherId: string) {
    const w = await this.who(t, user);
    if (w.kind === 'staff') throw forbidden('Staff start conversations from the admin.');
    const cfg = await this.settings.effective(t);
    if (w.kind === 'guardian' && !cfg.features.includes('chat.familyChat')) throw forbidden('Your school starts conversations itself. Reply to one when it does.');
    if (w.kind === 'student' && !cfg.features.includes('chat.studentChat')) throw forbidden('Your school does not let students message teachers from the app.');
    const teacher = (await this.contacts(t, user)).find((c) => c.id === teacherId);
    if (!teacher) throw forbidden('You can write to the teachers who teach your child, and to the office.');
    const found = w.kind === 'student'
      ? (await t.pool.query<{ id: string }>('select id from threads where student_user_id = $1 and assigned_to = $2 limit 1', [w.id, teacherId])).rows[0]
      : (await t.pool.query<{ id: string }>('select id from threads where guardian_id = any($1) and student_user_id is null and assigned_to = $2 limit 1', [w.guardianIds, teacherId])).rows[0];
    if (found) return { id: found.id };
    const id = newId('thr');
    await t.pool.query('insert into threads (id, guardian_id, student_id, subject, assigned_to, student_user_id) values ($1,$2,$3,$4,$5,$6)',
      [id, w.kind === 'guardian' ? w.guardianIds[0] : null, w.children[0] ?? null, keep('messageFor', { name: teacher.name }), teacherId, w.kind === 'student' ? w.id : null]);
    return { id };
  }

  // Library, transport, leave, gallery

  /** The catalogue as the app lists it, with the books a family's children have out (and loans brought in before the catalogue). */
  /**
   * The catalogue as the app lists it, with what this family's children (or this teacher) have out: due dates, renewals left, fines,
   * the history of past loans, reservations, and how many books one may have out.
   */
  async books(t: TenantCtx, user: AuthedUser) {
    const w = await this.who(t, user);
    const loans = w.kind === 'staff' ? await this.library.loans(t, undefined, w.id) : w.children.length ? await this.library.loans(t, w.children) : [];
    const open = loans.filter((l) => !l.returnedOn);
    const rules = await this.library.rules(t);
    const reservations = w.children.length ? await this.library.reservations(t, w.children) : [];
    // The catalogue's first titles, and always the ones this family has out or reserved, however far down the shelf they are.
    const listed = await this.library.books(t);
    const own = [...new Set([...open.map((l) => l.bookId), ...reservations.map((r) => r.bookId)].filter((x): x is string => !!x && !listed.some((b) => b.id === x)))];
    const catalogue = [...listed, ...(own.length ? await this.library.books(t, '', own) : [])].map((b) => {
      const mine = open.find((l) => l.bookId === b.id);
      return {
        id: b.id, title: b.title, author: b.author, category: b.category, isbn: b.isbn, available: b.copies - b.out > 0, waiting: b.waiting, coverUrl: '',
        ...(mine ? { borrowedBy: mine.studentId ?? w.id, dueDate: mine.dueOn, loanId: mine.id, fine: mine.fine, overdueDays: mine.overdueDays, renewalsLeft: Math.max(0, mine.maxRenewals - mine.renewals) } : {}),
      };
    });
    const legacy = open.filter((l) => !l.bookId).map((l) => ({ id: l.id, title: l.title, author: '', category: tx('Library'), isbn: '', available: false, waiting: 0, coverUrl: '', borrowedBy: l.studentId ?? w.id, dueDate: l.dueOn, loanId: l.id, fine: l.fine, overdueDays: l.overdueDays, renewalsLeft: Math.max(0, l.maxRenewals - l.renewals) }));
    return {
      books: [...legacy, ...catalogue],
      history: loans.filter((l) => l.returnedOn).map((l) => ({ id: l.id, title: l.title, borrowedBy: l.studentId ?? w.id, issuedOn: l.issuedOn, returnedOn: l.returnedOn, fine: l.fine })),
      reservations: reservations.map((r) => ({ id: r.id, bookId: r.bookId, title: r.title, studentId: r.studentId, status: r.status })),
      rules: { maxLoans: w.kind === 'staff' ? rules.staffMaxLoans : rules.maxLoans, loanDays: rules.loanDays, finePerDay: rules.finePerDay, maxRenewals: rules.maxRenewals },
    };
  }

  /** Renews a loan of this book (or the loan itself, for loans brought in before the catalogue): a child's, or the teacher's own. */
  async renew(t: TenantCtx, user: AuthedUser, id: string) {
    const w = await this.who(t, user);
    const loan = (await t.pool.query<{ id: string }>('select id from library_loans where (book_id = $1 or id = $1) and (student_id = any($2) or staff_user_id = $3) and returned_on is null order by due_on limit 1', [id, w.children, w.id])).rows[0];
    if (!loan) throw notFound('That book');
    await this.library.renew(t, loan.id, w.children, w.kind === 'staff' ? w.id : undefined);
    return { ok: true };
  }

  async transport(t: TenantCtx, user: AuthedUser, studentId: string) {
    await this.mayStudent(await this.who(t, user), studentId, t);
    const r = await this.transportService.forStudent(t, studentId);
    if (!r) return null;
    const at = Math.round(r.progress * Math.max(0, r.stops.length - 1));
    return { ...r, stops: r.stops.map((s, i) => ({ name: s.name, time: s.time, reached: r.live && i < at, isMine: s.isMine })) };
  }

  /** Shared albums the family may see, with photo links valid for a few minutes and consent respected. */
  async gallery(t: TenantCtx, user: AuthedUser) {
    const w = await this.who(t, user);
    // Whoever adds to the gallery also sees the albums not shared yet: their classes', or every one for someone who shares them.
    const shares = w.kind === 'staff' && user.permissions.includes('gallery.publish');
    const adds = shares || (w.kind === 'staff' && user.permissions.includes('gallery.write'));
    // Everyone else on the staff: what is shared with their classes and with the whole school, as families see it.
    const reads = adds || user.permissions.includes('gallery.read');
    const scope = w.kind === 'staff' ? (shares || (reads && !adds) ? null : await classScope(t, user)) : (await t.pool.query<{ class_id: string }>('select distinct class_id from students where id = any($1)', [w.children])).rows.map((r) => r.class_id);
    const albums = (await this.gallerySvc.albums(t, scope, adds)).filter((a) => a.published || adds);
    const cfg = await this.settings.effective(t);
    // Each album under the school's own academic year (they start in any month).
    const years = (await t.pool.query<{ label: string; s: string; e: string }>('select label, starts_on::text s, ends_on::text e from academic_years')).rows;
    const out = [];
    for (const a of albums) {
      const photos = await this.gallerySvc.photos(t, a.id, w.kind !== 'staff' || !reads);
      const shown = [];
      for (const p of photos) shown.push({ id: p.id, url: await this.files.url(t, user, p.id).catch(() => ''), thumbUrl: await this.files.thumbUrl(t, user, p).catch(() => ''), caption: p.name.replace(/\.[^.]+$/, ''), video: p.mime.startsWith('video/'), tagged: p.students.map((s) => s.id) });
      const day = a.createdAt.slice(0, 10);
      out.push({ id: a.id, title: a.title, date: a.createdAt, blurb: a.className ?? tx('Whole school'), photos: shown.filter((p) => p.url), downloads: cfg.features.includes('gallery.downloads'),
        shared: a.published, classId: a.classId, mayAdd: shares || (adds && !a.published), mayShare: shares,
        yearLabel: years.find((y) => y.s <= day && day <= y.e)?.label ?? '' });
    }
    return out.filter((a) => a.photos.length || a.mayAdd);
  }

  private async leaveReasons(t: TenantCtx): Promise<ListItem[]> {
    const read = SchoolSettingsSchema.shape['leave.reasons'].safeParse(await this.settings.value<unknown>(t, 'leave.reasons', undefined));
    return read.success ? read.data : DEFAULT_LEAVE_REASONS;
  }

  private leaveJson(r: { id: string; status: string; payload: Record<string, unknown>; created_at: Date; subject_ref: string | null; decision_note?: string | null; decided_by_name?: string | null }, reasons: ListItem[] = [], names = new Map<string, string>()) {
    const p = r.payload;
    const files = ((p.fileIds as string[] | undefined) ?? []).filter((id) => names.has(id)).map((id) => ({ id, name: names.get(id)! }));
    return { id: r.id, note: String(p.note ?? ''), files, studentId: String(p.studentId ?? r.subject_ref ?? ''), from: String(p.from ?? ''), to: String(p.to ?? ''), reason: listLabel(reasons, String(p.reason ?? ''), schoolContext.getStore()?.lang ?? 'en'), status: r.status, appliedOn: r.created_at.toISOString().slice(0, 10), ...(p.reviewer || r.decided_by_name ? { reviewedBy: String(p.reviewer || r.decided_by_name) } : {}), ...(p.reviewNote || r.decision_note ? { reviewNote: said(String(p.reviewNote || r.decision_note)) } : {}) };
  }

  async leave(t: TenantCtx, user: AuthedUser, studentId: string) {
    await this.mayStudent(await this.who(t, user), studentId, t);
    // Who answered and why, whether a teacher in the app or the office in the admin.
    const { rows } = await t.pool.query(
      `select a.id, a.status, a.payload, a.created_at, a.subject_ref, a.decision_note, u.name decided_by_name from approvals a left join users u on u.id = a.decided_by
       where a.kind = 'leave' and a.payload->>'studentLeave' = 'true' and a.payload->>'studentId' = $1 order by a.created_at desc`, [studentId]);
    return this.leaveRows(t, rows);
  }

  /** The requests waiting in one class (a class teacher's Home), in one call rather than one a child. */
  async classLeave(t: TenantCtx, user: AuthedUser, classId: string) {
    const w = await this.who(t, user);
    // Another family's request (and its note) is never a family's to read: staff who see the class only.
    if (w.kind !== 'staff') throw forbidden('Only the class’s teachers see its leave requests.');
    await this.mayClass(t, w, classId);
    const { rows } = await t.pool.query(
      `select a.id, a.status, a.payload, a.created_at, a.subject_ref from approvals a join students s on s.id = a.payload->>'studentId'
       where a.kind = 'leave' and a.payload->>'studentLeave' = 'true' and a.status = 'pending' and s.class_id = $1 and s.status = 'active' order by (a.payload->>'from')`, [classId]);
    return this.leaveRows(t, rows);
  }

  private async leaveRows(t: TenantCtx, rows: { id: string; status: string; payload: Record<string, unknown>; created_at: Date; subject_ref: string | null; decision_note?: string | null; decided_by_name?: string | null }[]) {
    const reasons = await this.leaveReasons(t);
    const ids = rows.flatMap((r) => (r.payload.fileIds as string[] | undefined) ?? []);
    const names = new Map(ids.length ? (await t.pool.query<{ id: string; name: string }>("select id, name from files where id = any($1) and deleted_at is null", [ids])).rows.map((f) => [f.id, f.name]) : []);
    return rows.map((r) => this.leaveJson(r, reasons, names));
  }

  /** The files a family attached to a child's leave: their own uploads for that child, nothing else. */
  private async leaveFiles(t: TenantCtx, user: AuthedUser, studentId: string, ids: string[] = []): Promise<string[]> {
    if (!ids.length) return [];
    const ok = await t.pool.query("select 1 from files where id = any($1) and kind = 'leave_attachment' and owner_id = $2 and created_by = $3 and deleted_at is null", [ids, `leave:${studentId}`, user.id]);
    if (ok.rowCount !== new Set(ids).size) throw new ApiError('validation', tx('Attach the note again: one of the files was not found.'), { fields: { fileIds: tx('Attach it again.') } });
    return [...new Set(ids)];
  }

  /** A parent asks for leave for one child: whole days, or half of one day. It goes to the class teacher and the approvals queue. */
  async applyLeave(t: TenantCtx, user: AuthedUser, b: LeaveInput) {
    const w = await this.who(t, user);
    this.parentOnly(w);
    await this.mayStudent(w, b.studentId, t);
    const s = (await t.pool.query<{ name: string }>('select name from students where id = $1', [b.studentId])).rows[0];
    if (!s) throw notFound('That student');
    const leave = await this.checkLeave(t, b);
    await checkLeaveClash(t.pool, b.studentId, leave.from, leave.to, b.halfDay);
    const id = newId('apr');
    await t.pool.query("insert into approvals (id, kind, title, subtitle, requester_name, requested_by, subject_ref, payload) values ($1,'leave',$2,$3,$4,$5,$6,$7)",
      [id, keep('leave', { name: s.name }), leave.subtitle, user.name, user.id, b.studentId, JSON.stringify({ studentLeave: true, studentId: b.studentId, from: leave.from, to: leave.to, halfDay: b.halfDay ?? null, reason: b.reason, note: b.note ?? '', fileIds: await this.leaveFiles(t, user, b.studentId, b.fileIds) })]);
    await announceApproval(t, id);
    return { id };
  }

  /** The dates make sense, and the reason is one the school offers (console: Attendance → reasons). */
  private async checkLeave(t: TenantCtx, b: LeaveInput): Promise<{ from: string; to: string; subtitle: string }> {
    const from = b.from.slice(0, 10);
    const to = b.halfDay ? from : b.to.slice(0, 10);
    if (to < from) throw new ApiError('validation', 'The last day cannot be before the first day.');
    // A reason is one of the school's, by its key or its name in any language; it is kept by its key.
    const reasons = await this.leaveReasons(t);
    const key = listKey(listOptions(reasons), b.reason);
    if (reasons.length && !key) throw new ApiError('validation', tx('Choose one of the school’s reasons.'), { fields: { reason: tx('Choose one of the reasons.') } });
    if (key) b.reason = key;
    return { from, to, subtitle: `${leaveWhen(from, to, b.halfDay)} · ${((key && reasons.find((x) => x.key === key)?.name) || b.reason).slice(0, 60)}` };
  }

  /** A request still waiting can be corrected or withdrawn by the parent who sent it; once answered it is the school's record. */
  private async ownPending(t: TenantCtx, user: AuthedUser, id: string): Promise<{ subject_ref: string }> {
    const row = (await t.pool.query<{ subject_ref: string; status: string; requested_by: string | null }>("select subject_ref, status, requested_by from approvals where id = $1 and kind = 'leave'", [id])).rows[0];
    if (!row || row.requested_by !== user.id) throw notFound('That leave request');
    if (row.status !== 'pending') throw new ApiError('conflict', 'The school has already answered this request.');
    return row;
  }

  async editLeave(t: TenantCtx, user: AuthedUser, id: string, b: LeaveInput) {
    const row = await this.ownPending(t, user, id);
    if (row.subject_ref !== b.studentId) throw new ApiError('validation', 'A request stays with the child it was made for.');
    const leave = await this.checkLeave(t, b);
    // A corrected request still may not overlap other leave for the child (its own old dates aside).
    await checkLeaveClash(t.pool, b.studentId, leave.from, leave.to, b.halfDay, id);
    await t.pool.query("update approvals set subtitle = $2, payload = payload || $3 where id = $1",
      [id, leave.subtitle, JSON.stringify({ from: leave.from, to: leave.to, halfDay: b.halfDay ?? null, reason: b.reason, note: b.note ?? '', fileIds: await this.leaveFiles(t, user, b.studentId, b.fileIds) })]);
    return { id };
  }

  async withdrawLeave(t: TenantCtx, user: AuthedUser, id: string) {
    await this.ownPending(t, user, id);
    await t.pool.query("update approvals set status = 'withdrawn', decided_at = now(), decided_by = $2 where id = $1", [id, user.id]);
    return { id, status: 'withdrawn' };
  }

  /**
   * What waits for this member of staff to decide, of every kind the school's steps send them (a child's leave or early pick-up
   * as class teacher, a colleague's leave as line manager, whatever a step names them or their role for): the same list as the
   * admin's "Waiting for me". Empty where the school has staff answer requests in the admin only (approvals.inApp).
   */
  async requests(t: TenantCtx, user: AuthedUser) {
    const w = await this.who(t, user);
    if (w.kind !== 'staff' || !(await this.settings.value<boolean>(t, 'approvals.inApp', true))) return [];
    // One's own request, decided alone, takes the password: that is done in the admin.
    const rows = (await this.approvals.list(t, { id: user.id, name: user.name, permissions: user.permissions }, 'waiting')).filter((r) => !r.alone);
    return rows.map((r) => ({ ...r, files: r.files ?? [] }));
  }

  /** A member of staff answers one of their requests from the app; a decline says why (the family or colleague is told). */
  async decideRequest(t: TenantCtx, user: AuthedUser, id: string, b: { decision: 'approve' | 'reject'; note?: string; step?: number }) {
    if (!(await this.settings.value<boolean>(t, 'approvals.inApp', true))) throw forbidden(tx('Your school answers requests in the admin.'));
    if (b.decision === 'reject' && !b.note?.trim()) throw new ApiError('validation', tx('Say why, so they know.'), { fields: { note: tx('Say why.') } });
    return this.approvals.decide(t, { id: user.id, name: user.name, permissions: user.permissions }, id, { decision: b.decision, note: b.note, step: b.step });
  }

  async reviewLeave(t: TenantCtx, user: AuthedUser, id: string, b: { status: string; note?: string }) {
    const row = (await t.pool.query<{ payload: Record<string, unknown>; subject_ref: string | null; status: string }>("select payload, subject_ref, status from approvals where id = $1 and kind = 'leave' and payload->>'studentLeave' = 'true'", [id])).rows[0];
    if (!row) throw notFound('That request');
    if (b.status !== 'approved' && b.status !== 'rejected') throw new ApiError('validation', 'Choose approved or rejected.');
    // The school's steps decide who takes it (ApprovalsService.takes: the class teacher may decide a child's leave by default).
    const r = await this.approvals.decide(t, user, id, { decision: b.status === 'approved' ? 'approve' : 'reject', note: b.note });
    if (r.status !== 'pending') await t.pool.query('update approvals set payload = payload || $2 where id = $1', [id, JSON.stringify({ reviewer: user.name, reviewNote: b.note ?? '' })]);
    return { ok: true };
  }

  // Notifications: the messages the school sent to this person's phone, as the app lists them.

  /**
   * The app's notification list: what was sent to this person, each with the screen it opens (from the message it was), and
   * nothing from a module the school no longer has. Read and dismissed are kept on the server, so they follow the person.
   */
  async notifications(t: TenantCtx, user: AuthedUser) {
    const w = await this.who(t, user);
    if (!w.phone && !w.email) return [];
    // The newest 80 messages to this person's phone or email, one each however many channels carried it (push first).
    const { rows } = await this.registry.pool.query<{ id: string; body: string; created_at: Date; channel: string; message_key: string | null; vars: Record<string, string> | null }>(
      `select * from (select distinct on (body, date_trunc('minute', created_at)) id, body, created_at, channel, message_key, vars from message_log
         where school_slug = $1 and ((to_addr = $2 and channel in ('push','sms')) or (lower(to_addr) = lower($3) and channel = 'email'))
           and status in ('sent','delivered','read','queued','held') order by body, date_trunc('minute', created_at), (channel = 'push') desc, (channel = 'sms') desc) m
       order by created_at desc limit 80`, [t.info.slug, w.phone ?? '', w.email ?? '']);
    const state = await t.pool.query<{ message_id: string; state: string }>('select message_id, state from notification_state where user_id = $1', [w.id]);
    const by = new Map(state.rows.map((s) => [s.message_id, s.state]));
    const cfg = await this.settings.effective(t);
    const has = (k: string) => cfg.modules.includes(k) || cfg.features.includes(k);
    const lang = textLang();
    const said = (r: { body: string; vars: Record<string, string> | null }): string => (JSON.parse(r.vars?.__said ?? '{}') as Record<string, string>)[lang] ?? r.body;
    return rows.filter((r) => by.get(r.id) !== 'dismissed' && !SECRET_MESSAGE.test(r.message_key ?? '')).map((r) => ({ r, ev: MESSAGE_EVENTS.find((e) => e.key === r.message_key) }))
      .filter(({ ev }) => !ev || has(ev.needs))
      .sort((a, b) => b.r.created_at.getTime() - a.r.created_at.getTime()).map(({ r, ev }) => ({
        id: r.id, userId: w.id, title: ev?.title ?? ev?.label ?? r.body.split(/[.:]/)[0]!.slice(0, 60), body: said(r), type: r.message_key ?? 'general', module: ev?.needs ?? null,
        date: r.created_at.toISOString(), read: by.get(r.id) === 'read', route: (r.vars?.route as string | undefined) ?? ev?.opens ?? '/notifications',
      }));
  }

  /** Brings back a notification dismissed by mistake (the app's "Undo"). */
  async restoreNotification(t: TenantCtx, user: AuthedUser, id: string) {
    await t.pool.query("update notification_state set state = 'read', at = now() where user_id = $1 and message_id = $2", [user.id, id]);
    return { ok: true };
  }

  async notificationState(t: TenantCtx, user: AuthedUser, ids: string[], state: 'read' | 'dismissed') {
    for (const id of ids) await t.pool.query('insert into notification_state (user_id, message_id, state) values ($1,$2,$3) on conflict (user_id, message_id) do update set state = excluded.state, at = now()', [user.id, id, state]);
    return { ok: true };
  }

  async readAll(t: TenantCtx, user: AuthedUser) {
    const list = await this.notifications(t, user);
    return this.notificationState(t, user, list.filter((n) => !n.read).map((n) => n.id), 'read');
  }
}
