import { ROLE_TEMPLATES, addDays, schoolToday, taxYearOf, taxYearSpan, tx } from '@tangent/contracts';
import { schoolContext } from '@tangent/tenancy';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HubService } from '../src/school/hub.service.js';
import { PaymentsService } from '../src/school/payments.service.js';
import { startHarness, type Harness } from './harness.js';

let h: Harness;
let parent: string;
let teacher: string;
let admin: string;
/** The parent with two children in 8 A (the class teacher's class), a classmate from another family, and the class teacher's subject. */
let aarav: string;
let ananya: string;
let diya: string;
let cls: string;
let sci: { id: string; key: string; name: string };
let mid: string;

const f = (token: string, url: string) => h.call('GET', `/v1/f${url}`, { token });
const post = (token: string, url: string, body?: unknown) => h.call('POST', `/v1/f${url}`, { token, body: body ?? {} });

beforeAll(async () => {
  h = await startHarness();
  // These tests follow families who sign in to the app with a code (app.signIn: a code instead of the password).
  await h.setSettings({ 'app.signIn': { parent: { codeInstead: true }, student: { codeInstead: true } } });
  parent = await h.login(h.people.parentOfTwo.phone);
  teacher = await h.login(h.people.classTeacher.email);
  admin = await h.login();
  const [a, b] = h.people.parentOfTwo.children!;
  const idOf = async (adm: string) => (await h.schoolSql('select id from students where admission_no = $1', [adm]))[0].id as string;
  aarav = await idOf(a!.admissionNo);
  ananya = await idOf(b!.admissionNo);
  cls = await h.classId('8 A');
  diya = (await h.schoolSql("select id from students where class_id = $1 and status = 'active' and id <> all($2) order by admission_no limit 1", [cls, [aarav, ananya]]))[0].id;
  const teacherId = await h.userId(h.people.classTeacher.email);
  const [subject] = await h.schoolSql('select s.id, s.name from timetable_slots t join subjects s on s.id = t.subject_id where t.class_id = $1 and t.teacher_id = $2 limit 1', [cls, teacherId]);
  sci = { id: subject.id, key: subject.id.replace(/^sub_/, ''), name: subject.name };
  // The term's next exam, still to be marked (the old system's exams are all published).
  const day = await h.openDay(10);
  mid = (await h.call('POST', '/v1/exams', { token: admin, body: { name: 'Mid-term exams', classId: cls, startsOn: day, endsOn: day, subjects: [{ subjectId: sci.id, maxMarks: 100 }] } })).json.id;
}, 240_000);
afterAll(async () => {
  await h?.close();
});

describe('who is signed in', () => {
  it('tells the app who the person is, in the app’s own shape', async () => {
    expect((await f(parent, '/me')).json).toMatchObject({ role: 'parent', name: h.people.parentOfTwo.name, childIds: expect.arrayContaining([aarav, ananya]) });
    // The eldest first, then by name: the app opens on the first child, so the order never depends on their ids.
    const byName = (await h.schoolSql('select id from students where id = any($1) order by name', [[aarav, ananya]])).map((r) => r.id as string);
    expect((await f(parent, '/me')).json.childIds).toEqual(byName);
    const older = await h.classId('9 A');
    await h.schoolSql('update students set class_id = $2 where id = $1', [byName[1], older]);
    expect((await f(parent, '/me')).json.childIds).toEqual([...byName].reverse());
    await h.schoolSql('update students set class_id = $2 where id = $1', [byName[1], cls]);
    expect((await f(teacher, '/me')).json).toMatchObject({ role: 'teacher', name: h.people.classTeacher.name });
    // A family has no password: whatever is typed is a wrong one (the app sends families to the code).
    const blocked = await h.call('POST', '/v1/auth/login', { body: { identifier: h.people.parentOfTwo.phone, password: 'anything' } });
    expect(blocked.status).toBe(401);
    expect(blocked.json?.step).toBeUndefined();
    expect((await h.call('GET', '/v1/f/me')).status).toBe(401);
  });
  it('keeps families out of the staff API', async () => {
    for (const url of ['/v1/dashboard', '/v1/search?q=a', '/v1/shell', '/v1/students', '/v1/reports']) expect((await h.call('GET', url, { token: parent })).status).toBe(403);
    expect((await h.call('GET', '/v1/me', { token: parent })).status).toBe(200);
    expect((await h.call('GET', '/v1/config', { token: parent })).status).toBe(200);
    expect((await h.call('GET', '/v1/dashboard', { token: admin })).status).toBe(200);
  });
  it('gives the app the school’s own year, whichever month it starts in', async () => {
    const [year] = await h.schoolSql('select label from academic_years where current');
    expect(year.label).toBeTruthy();
    expect((await h.call('GET', '/v1/config', { token: parent })).json.year).toBe(year.label);
  });
  it('names the school’s own fields in the reader’s language', async () => {
    const fields = (await h.call('GET', '/v1/settings', { token: admin })).json.values['fields.custom'];
    const shown = fields.student.map((x: { key: string }) => x.key === 'social_category' ? { ...x, app: true } : x);
    await h.setSettings({ 'fields.custom': { ...fields, student: shown } });
    await h.schoolSql(`update students set custom = coalesce(custom, '{}'::jsonb) || '{"social_category":"obc"}' where id = $1`, [aarav]);
    const hi = (await h.call('GET', `/v1/f/students/${aarav}`, { token: parent, headers: { 'accept-language': 'hi' } })).json.fields;
    expect(hi).toMatchObject({ 'सामाजिक वर्ग': 'ओबीसी' });
    await h.setSettings({ 'fields.custom': fields });
  });
  it('keeps each family to its own children', async () => {
    expect((await f(parent, `/students/${aarav}`)).status).toBe(200);
    expect((await f(parent, `/students/${diya}`)).status).toBe(403);
    expect((await f(parent, `/students/${diya}/fees`)).status).toBe(403);
    expect((await f(parent, `/classes/${await h.classId('9 A')}/timetable`)).status).toBe(403);
    expect((await f(teacher, `/students/${diya}`)).status).toBe(200);
  });
  it('lists the classes and teachers the way the app expects', async () => {
    const klass = (await f(parent, `/classes/${cls}`)).json;
    // The school's own name for the class, not one the app makes up.
    expect(klass).toMatchObject({ name: '8 A', section: 'A' });
    expect(klass.studentIds.length).toBeGreaterThan(30);
    const mine = (await f(teacher, '/teachers/' + (await f(teacher, '/me')).json.id + '/classes')).json;
    expect(mine.map((c: any) => c.id)).toContain(cls);
    expect((await f(parent, '/teachers')).json.some((t: any) => t.name === h.people.classTeacher.name && t.subject === sci.key)).toBe(true);
  });
  it('names the medium a class is taught in, only where the school lists mediums', async () => {
    const [before] = await h.schoolSql('select medium from classes where id = $1', [cls]);
    await h.schoolSql("update classes set medium = 'gu' where id = $1", [cls]);
    try {
      expect((await f(parent, `/classes/${cls}`)).json.medium).toBe('');
      await h.setSettings({ 'classes.mediums': [{ key: 'en', name: 'English' }, { key: 'gu', name: 'Gujarati' }] });
      expect((await f(parent, `/classes/${cls}`)).json.medium).toBe('Gujarati');
    } finally {
      await h.setSettings({ 'classes.mediums': [] });
      await h.schoolSql('update classes set medium = $2 where id = $1', [cls, before.medium]);
    }
  });
});

describe('learning', () => {
  it('serves the timetable with breaks, homework with submissions and published results', async () => {
    // aSc's week: Monday to Friday of eight lessons, and a half Saturday.
    const tt = (await f(parent, `/classes/${cls}/timetable`)).json;
    expect(tt.map((d: any) => d.day)).toEqual(['mon', 'tue', 'wed', 'thu', 'fri', 'sat']);
    expect(tt[0].periods.filter((p: any) => p.kind === 'class').length).toBe(8);
    expect(tt[5].periods.filter((p: any) => p.kind === 'class').length).toBe(4);
    // A half day ends with its last lesson: no lunch after the children have gone home.
    expect(tt[5].periods.at(-1).kind).toBe('class');
    expect(tt[0].periods.some((p: any) => p.kind === 'break')).toBe(true);
    // Each break names its own kind, so the app says Lunch or Assembly rather than calling every one a break.
    expect(tt[0].periods.filter((p: any) => p.kind !== 'class').map((p: any) => [p.subject, p.kind])).toEqual([['break', 'break'], ['lunch', 'recess']]);
    // A lesson covered today says so, on today's lessons only (and none on a day the school is shut).
    const { schoolToday } = await import('@tangent/contracts');
    const { SettingsService } = await import('../src/school/support.js');
    const tenant = await h.app.get((await import('../src/tenancy/tenant.js')).TenantService).resolve(h.slug);
    const todaySlot = await h.app.get(SettingsService).slotDay(tenant, schoolToday());
    const lessons = await h.schoolSql<{ id: string }>('select id from live_slots where class_id = $1', [cls]);
    const other = await h.userId(h.people.office.email);
    for (const l of lessons) await h.schoolSql("insert into substitutions (id, slot_id, date, teacher_id) values ($1, $2, $3, $4)", [`sub_t${l.id}`, l.id, schoolToday(), other]);
    try {
      const cov = ((await f(parent, `/classes/${cls}/timetable`)).json as any[]).flatMap((d) => d.periods.filter((p: any) => p.covering).map((p: any) => [d.day, p.teacherId]));
      const onToday = todaySlot === null ? 0 : (await h.schoolSql<{ n: string }>('select count(*) n from live_slots where class_id = $1 and day = $2', [cls, todaySlot]))[0]!.n;
      expect(cov.length).toBe(Number(onToday));
      expect(new Set(cov.map((c) => c[0])).size).toBeLessThanOrEqual(1);
      for (const c of cov) expect(c[1]).toBe(other);
    } finally {
      await h.schoolSql("delete from substitutions where id like 'sub_t%'");
    }
    const set = await post(teacher, '/homework', { classId: cls, subject: sci.key, title: 'Read chapter 5', dueOn: new Date(Date.now() + 2 * 86_400_000).toISOString() });
    expect(set.status).toBe(200);
    const hw = (await f(parent, `/classes/${cls}/homework`)).json;
    expect(hw.find((x: any) => x.id === set.json.id).submissions.find((s: any) => s.studentId === aarav)).toBeTruthy();
    // The old system's exams, published with their marks.
    const exams = (await f(parent, `/classes/${cls}/exams`)).json;
    const pt = exams.find((e: any) => e.name === 'Periodic Test 1');
    expect(pt).toMatchObject({ status: 'completed', subjects: expect.arrayContaining([sci.key]) });
    const res = (await f(parent, `/results/${pt.id}/${aarav}`)).json;
    expect(res).toMatchObject({ overallPercent: expect.any(Number), grade: expect.any(String), rank: expect.any(Number) });
    expect(res.subjects.length).toBe(pt.subjects.length);
    expect((await f(parent, `/students/${aarav}/results`)).json.length).toBeGreaterThan(0);
    expect((await f(parent, `/results/${mid}/${aarav}`)).status).toBe(404);
  });
  it('lets a parent hand homework in and a teacher grade it', async () => {
    const assigned = await post(teacher, '/homework', { classId: cls, subject: sci.key, title: 'From the app', dueOn: new Date(Date.now() + 3 * 86_400_000).toISOString() });
    expect(assigned.status).toBe(200);
    const hw = (await f(parent, `/classes/${cls}/homework`)).json.find((x: any) => x.id === assigned.json.id);
    expect(hw.submissions.find((s: any) => s.studentId === aarav).status).toBe('pending');
    // Nothing to hand in is refused: a photo of the work or a written answer.
    expect((await post(parent, `/homework/${hw.id}/submissions`, { studentId: aarav, fileName: 'work.pdf' })).status).toBe(400);
    expect((await post(parent, `/homework/${hw.id}/submissions`, { studentId: aarav, answer: 'Photosynthesis makes food from light.' })).status).toBe(200);
    expect((await f(parent, `/homework/${hw.id}`)).json.submissions.find((s: any) => s.studentId === aarav)).toMatchObject({ status: 'submitted', answer: 'Photosynthesis makes food from light.' });
    // The teacher reads the written answer in the admin too.
    expect((await h.call('GET', `/v1/homework/${hw.id}`, { token: teacher })).json.students.find((s: any) => s.studentId === aarav).answer).toBe('Photosynthesis makes food from light.');
    expect((await post(parent, `/homework/${hw.id}/grades`, { studentId: aarav, marks: 15 })).status).toBe(403);
    expect((await post(teacher, `/homework/${hw.id}/grades`, { studentId: aarav, marks: 15, feedback: 'Well done' })).status).toBe(200);
    expect((await f(parent, `/homework/${hw.id}`)).json.submissions.find((s: any) => s.studentId === aarav)).toMatchObject({ status: 'graded', marks: 15, feedback: 'Well done' });
    expect((await post(parent, '/homework', { classId: cls, subject: sci.key, title: 'Not a teacher', dueOn: '2099-01-01' })).status).toBe(403);
  });
  it('checks homework set without marks: no marks are kept, and the family sees it checked', async () => {
    const assigned = await post(teacher, '/homework', { classId: cls, subject: sci.key, title: 'Read and note', graded: false, dueOn: new Date(Date.now() + 3 * 86_400_000).toISOString() });
    expect(assigned.status).toBe(200);
    const hw = (await f(parent, `/homework/${assigned.json.id}`)).json;
    expect(hw.graded).toBe(false);
    expect((await post(parent, `/homework/${hw.id}/submissions`, { studentId: aarav, answer: 'My notes on the chapter.' })).status).toBe(200);
    expect((await f(parent, `/homework/${hw.id}`)).json.submissions.find((s: any) => s.studentId === aarav).status).toBe('submitted');
    // A score sent for unmarked work is dropped; the save is the check.
    expect((await post(teacher, `/homework/${hw.id}/grades`, { studentId: aarav, marks: 9, feedback: 'Good notes' })).status).toBe(200);
    const mine = (await f(parent, `/homework/${hw.id}`)).json.submissions.find((s: any) => s.studentId === aarav);
    expect(mine).toMatchObject({ status: 'graded', feedback: 'Good notes' });
    expect(mine.marks).toBeUndefined();
    // Checked with no words at all is still checked.
    expect((await post(parent, `/homework/${hw.id}/submissions`, { studentId: ananya, answer: 'Done.' })).status).toBe(200);
    expect((await post(teacher, `/homework/${hw.id}/grades`, { studentId: ananya, marks: null })).status).toBe(200);
    expect((await f(parent, `/homework/${hw.id}`)).json.submissions.find((s: any) => s.studentId === ananya).status).toBe('graded');
  });

  it('takes homework only the ways the school chose: photos, a written answer, or both', async () => {
    const assigned = await post(teacher, '/homework', { classId: cls, subject: sci.key, title: 'Ways to hand in', dueOn: new Date(Date.now() + 3 * 86_400_000).toISOString() });
    const id = assigned.json.id as string;
    try {
      await h.setSettings({ 'homework.handInWith': ['photo'] });
      const written = await post(parent, `/homework/${id}/submissions`, { studentId: ananya, answer: 'Typed' });
      expect(written.status).toBe(400);
      expect(written.json.fields.answer).toBeTruthy();
      await h.setSettings({ 'homework.handInWith': ['text'] });
      const photo = await post(parent, `/homework/${id}/submissions`, { studentId: ananya, fileIds: ['fil_not_needed'] });
      expect(photo.status).toBe(400);
      expect(photo.json.fields.fileIds).toBeTruthy();
      expect((await post(parent, `/homework/${id}/submissions`, { studentId: ananya, answer: 'Typed' })).status).toBe(200);
      // The school cannot switch it itself: Tangent sets it from the console.
      const v = (await h.call('GET', '/v1/settings/edit', { token: admin })).json;
      expect((await h.call('PATCH', '/v1/settings', { token: admin, body: { expectedVersion: v.version, changes: { 'homework.handInWith': ['photo'] } } })).status).toBe(400);
    } finally {
      await h.setSettings({ 'homework.handInWith': ['photo', 'text'] });
    }
  });
  it('gives a family the marks of the whole school year, and the app every day the school was closed in it', async () => {
    const [year] = await h.schoolSql<{ from: string }>('select starts_on::text "from" from academic_years where current');
    const from = addDays(schoolToday(), -200), long = addDays(from, 3), off = addDays(from, 5);
    await h.schoolSql('update academic_years set starts_on = $1 where current', [from]);
    const [cls] = await h.schoolSql<{ id: string }>('select class_id id from students where id = $1', [aarav]);
    await h.schoolSql("insert into attendance_sessions (id, class_id, date, part) values ('ses_yearstart1', $1, $2, 'day') on conflict do nothing", [cls!.id, long]);
    await h.schoolSql("insert into attendance_marks (session_id, student_id, status) select id, $1, 'present' from attendance_sessions where class_id = $2 and date = $3 on conflict do nothing", [aarav, cls!.id, long]);
    await h.schoolSql("insert into events (id, title, kind, audience, starts_at) values ('evt_yearstart1', 'Founders’ Day', 'holiday', 'everyone', $1::date)", [off]);
    expect((await f(parent, `/students/${aarav}/attendance`)).json.map((d: any) => d.date)).toContain(long);
    expect((await h.call('GET', '/v1/config', { token: parent })).json.closed).toContain(off);
    await h.schoolSql('update academic_years set starts_on = $1 where current', [year!.from]);
  });
  it('lets a teacher mark attendance, and the family sees it and is told', async () => {
    const marked = await post(teacher, '/attendance', { [aarav]: 'absent' });
    expect(marked.status, JSON.stringify(marked.json)).toBe(200);
    const today = (await f(teacher, `/attendance/today?students=${aarav},${diya}`)).json;
    expect(today[aarav]).toBe('absent');
    const days = (await f(parent, `/students/${aarav}/attendance`)).json;
    expect(days.at(-1)).toMatchObject({ studentId: aarav, status: 'absent' });
    expect((await post(parent, '/attendance', { [aarav]: 'present' })).status).toBe(403);
    const notes = (await f(parent, '/users/x/notifications')).json;
    expect(notes.some((x: any) => x.type.startsWith('auth.') || x.type === 'staff.invite')).toBe(false);
    expect(notes[0]).toMatchObject({ type: 'attendance.absent', module: 'attendance.parentAlerts', route: '/attendance', read: false });
    expect((await post(parent, `/notifications/${notes[0].id}/read`)).status).toBe(200);
    expect((await f(parent, '/users/x/notifications')).json.find((n: any) => n.id === notes[0].id).read).toBe(true);
    expect((await post(parent, `/notifications/${notes[0].id}/dismiss`)).status).toBe(200);
    expect((await f(parent, '/users/x/notifications')).json.find((n: any) => n.id === notes[0].id)).toBeUndefined();
  });
  it('heads a notification with the words for its reader, not what the school calls the message', async () => {
    // A student's list read "Invite a student to the app", the school's name for the message.
    const [u] = await h.schoolSql<{ phone: string }>("select phone from users where regexp_replace(phone, '\\D', '', 'g') = regexp_replace($1, '\\D', '', 'g')", [h.people.parentOfTwo.phone]);
    await h.registry.query(`insert into message_log (id, school_slug, channel, to_addr, message_key, body, status)
      values ('msg_title_test', $1, 'sms', $2, 'family.invite', 'Sunrise Valley has its own app now. Title test.', 'sent')`, [h.slug, u!.phone]);
    const note = (await f(parent, '/users/x/notifications')).json.find((n: any) => n.id === 'msg_title_test');
    expect(note?.title).toBe('The school’s app is ready for you');
  });
  it('lets a teacher enter marks for the open exam', async () => {
    expect((await f(teacher, `/classes/${cls}/exams`)).json.find((e: any) => e.id === mid)).toBeTruthy();
    expect((await post(teacher, `/classes/${cls}/marks`, { subject: sci.key, values: { [aarav]: 44, [diya]: 38 } })).status).toBe(200);
    const draft = (await f(teacher, `/classes/${cls}/marks?subject=${sci.key}`)).json;
    expect(draft).toEqual({ marks: { [aarav]: 44, [diya]: 38 }, skips: [], maxMarks: 100, grades: [], gradeMarks: {}, exams: [{ id: mid, name: expect.any(String) }], examId: mid, markable: null });
    // A subject the open exam does not have.
    const [other] = await h.schoolSql('select id from subjects where id <> $1 limit 1', [sci.id]);
    expect((await post(teacher, `/classes/${cls}/marks`, { subject: other.id.replace(/^sub_/, ''), values: { [aarav]: 10 } })).status).toBe(409);
    expect((await post(parent, `/classes/${cls}/marks`, { subject: sci.key, values: { [aarav]: 1 } })).status).toBe(403);
  });
});

describe('fee certificate for tax', () => {
  it('counts the year’s cleared payments on the pack’s heads less refunds, for staff and for a family’s own children only', async () => {
    await h.setSettings({ 'tax.yearStarts': '04-01', 'fees.taxStatementHeads': ['tuition'], 'fees.taxStatementTitle': 'Tuition fee certificate (section 80C)' });
    const { DocumentsService } = await import('../src/school/documents.service.js');
    const docs = h.app.get(DocumentsService);
    const render = docs.render.bind(docs);
    let seen: Record<string, string> = {};
    docs.render = async (t, kind, fill, ...rest) => { seen = fill; return render(t, kind, fill, ...rest); };
    try {
      const year = taxYearOf(schoolToday(), '04-01'), span = taxYearSpan(year, '04-01');
      const [want] = await h.schoolSql(`select coalesce(sum(p.amount - p.refunded), 0)::float8 n from payments p join fee_invoices i on i.id = p.invoice_id
        where i.student_id = $1 and i.head = 'tuition' and p.paid_on between $2 and $3 and p.cancelled_at is null and p.status = 'cleared'`, [aarav, span.from, span.to]);
      expect(want.n).toBeGreaterThan(0);
      const pdf = await h.call('GET', `/v1/fees/tax-statement.pdf?studentId=${aarav}&year=${year}`, { token: admin });
      expect(pdf.status, pdf.text).toBe(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect(Number(seen.amount!.replace(/[^\d.]/g, ''))).toBe(want.n);
      expect(seen.title).toBe('Tuition fee certificate (section 80C)');
      // With no heads named it counts every fee but fines and deposits (money the family gets back is no fee).
      await h.schoolSql("insert into fee_heads (key, name, refundable, sort) values ('test_deposit', 'Test deposit', true, 990) on conflict (key) do update set refundable = true");
      const [inv] = await h.schoolSql<{ id: string }>(`select i.id from fee_invoices i join payments p on p.invoice_id = i.id where i.student_id = $1 and i.head = 'tuition'
        and p.paid_on between $2 and $3 and p.cancelled_at is null and p.status = 'cleared' and p.amount > p.refunded limit 1`, [aarav, span.from, span.to]);
      await h.schoolSql("update fee_invoices set head = 'test_deposit' where id = $1", [inv!.id]);
      await h.setSettings({ 'fees.taxStatementHeads': [] });
      const [all] = await h.schoolSql(`select coalesce(sum(p.amount - p.refunded), 0)::float8 n from payments p join fee_invoices i on i.id = p.invoice_id
        where i.student_id = $1 and i.head not in ('fine', 'test_deposit') and p.paid_on between $2 and $3 and p.cancelled_at is null and p.status = 'cleared'`, [aarav, span.from, span.to]);
      expect((await h.call('GET', `/v1/fees/tax-statement.pdf?studentId=${aarav}&year=${year}`, { token: admin })).status).toBe(200);
      expect(Number(seen.amount!.replace(/[^\d.]/g, ''))).toBe(all.n);
      await h.schoolSql("update fee_invoices set head = 'tuition' where id = $1", [inv!.id]);
      // A family asks for a link for its own child, never another family's.
      expect((await post(parent, '/fees/tax-statement/link', { studentId: aarav, year })).json.url).toMatch(/\/hooks\/doc\//);
      expect((await post(parent, '/fees/tax-statement/link', { studentId: diya, year })).status).toBe(404);
      expect((await post(parent, '/fees/tax-statement/link', { studentId: aarav, year: 1990 })).status).toBe(400);
    } finally {
      docs.render = render;
      await h.setSettings({ 'tax.yearStarts': '01-01', 'fees.taxStatementHeads': [], 'fees.taxStatementTitle': 'Fees paid in the year' });
    }
  });
});

describe('money, notices, events', () => {
  it('pays two children’s bills in one checkout, on one receipt', async () => {
    for (const id of [aarav, ananya]) expect((await h.call('POST', '/v1/students/assign-fee', { token: admin, body: { ids: [id], head: 'lab', title: 'Trip for both', amount: 500, dueOn: '2099-02-01' } })).status).toBe(200);
    const bill = async (id: string) => (await f(parent, `/students/${id}/fees`)).json.installments.find((i: any) => i.title === 'Trip for both');
    const [a, b] = [await bill(aarav), await bill(ananya)];
    // Another family's bill cannot ride along.
    const [other] = await h.schoolSql("select i.id from fee_invoices i where i.student_id = $1 limit 1", [diya]);
    if (other) expect((await post(parent, '/fees/order', { studentId: aarav, invoiceIds: [a.id, other.id] })).status).toBe(404);
    const order = await post(parent, '/fees/order', { studentId: aarav, invoiceIds: [a.id, b.id] });
    expect(order.json).toMatchObject({ amount: 1000 });
    expect((await h.call('POST', new URL(order.json.url).pathname, { body: { outcome: 'paid' } })).status).toBe(303);
    const done = (await f(parent, `/orders/${order.json.orderId}`)).json;
    expect(done.status).toBe('paid');
    const lines = await h.schoolSql('select receipt_no, invoice_id from payments where receipt_no = $1 order by invoice_id', [done.receipt.number]);
    expect(lines.map((l: any) => l.invoice_id).sort()).toEqual([a.id, b.id].sort());
    expect((await bill(ananya)).paid).toBe(true);
    // The app's receipt is the whole receipt: both children's lines and the total.
    expect(done.receipt).toMatchObject({ amount: 1000, title: '2 fees' });
    expect(done.receipt.lines.map((l: any) => l.amount)).toEqual([500, 500]);
    const listed = (await f(parent, `/students/${ananya}/fees`)).json.receipts.find((r: any) => r.number === done.receipt.number);
    expect(listed.lines).toHaveLength(2);
    expect((await h.call('GET', `/v1/f/receipts/${done.receipt.id}/pdf`, { token: parent })).headers['content-type']).toContain('application/pdf');
  });

  it('holds a payment for a bill settled at the desk meanwhile, and lists it for the office to refund', async () => {
    expect((await h.call('POST', '/v1/students/assign-fee', { token: admin, body: { ids: [ananya], head: 'lab', title: 'Paid twice', amount: 300, dueOn: '2099-03-01' } })).status).toBe(200);
    const open = (await f(parent, `/students/${ananya}/fees`)).json.installments.find((i: any) => i.title === 'Paid twice');
    const order = await post(parent, `/fees/${open.id}/order`, { studentId: ananya });
    expect((await h.call('POST', '/v1/fees/payments', { token: admin, body: { studentId: ananya, invoiceId: open.id, amount: 300, method: 'cash' } })).status).toBe(200);
    expect((await h.call('POST', new URL(order.json.url).pathname, { body: { outcome: 'paid' } })).status).toBe(303);
    expect((await f(parent, `/orders/${order.json.orderId}`)).json).toMatchObject({ status: 'review', receipt: null });
    const [held] = await h.schoolSql<{ problem: string; provider_amount: number }>('select r.problem, r.provider_amount from reconciliation r join payment_orders o on o.provider_payment_id = r.provider_payment_id where o.id = $1', [order.json.orderId]);
    expect(Number(held!.provider_amount)).toBe(300);
    expect(held!.problem).toMatch(/not receipted/);
  });

  it('shows fees and takes a payment that the school sees', async () => {
    const assign = await h.call('POST', '/v1/students/assign-fee', { token: admin, body: { ids: [ananya], head: 'lab', title: 'Lab fee for the app', amount: 1200, dueOn: '2099-01-01' } });
    expect(assign.status).toBe(200);
    const acct = (await f(parent, `/students/${ananya}/fees`)).json;
    const open = acct.installments.find((i: any) => i.title === 'Lab fee for the app');
    expect(open).toMatchObject({ amount: 1200, paid: false });
    // Older app builds paid directly; now the family pays on the provider's checkout (the test track's sandbox here).
    expect((await post(parent, `/fees/${open.id}/pay`, { studentId: ananya, method: 'upi' })).status).toBe(409);
    const order = await post(parent, `/fees/${open.id}/order`, { studentId: ananya });
    expect(order.status).toBe(200);
    expect(order.json).toMatchObject({ amount: 1200 });
    const checkout = new URL(order.json.url).pathname;
    expect((await h.call('GET', checkout)).status).toBe(200);
    expect((await f(parent, `/orders/${order.json.orderId}`)).json).toMatchObject({ status: 'created', receipt: null });
    expect((await h.call('POST', checkout, { body: { outcome: 'paid' } })).status).toBe(303);
    // The provider repeats its confirmation: the receipt is written once.
    expect((await h.call('POST', checkout, { body: { outcome: 'paid' } })).status).toBe(303);
    const done = (await f(parent, `/orders/${order.json.orderId}`)).json;
    expect(done).toMatchObject({ status: 'paid', receipt: { installmentId: open.id, amount: 1200 } });
    const after = (await f(parent, `/students/${ananya}/fees`)).json;
    expect(after.installments.find((i: any) => i.id === open.id).paid).toBe(true);
    expect(after.receipts.filter((r: any) => r.installmentId === open.id)).toHaveLength(1);
    expect((await post(parent, `/fees/${open.id}/order`, { studentId: ananya })).status).toBe(409);
    expect((await post(parent, `/fees/${open.id}/order`, { studentId: diya })).status).toBe(403);
    expect((await h.call('GET', `/v1/f/receipts/${done.receipt.id}/pdf`, { token: parent })).headers['content-type']).toContain('application/pdf');
    // The office sees it among online payments, refunds part of it (under the second-person limit), and reconciliation answers.
    const online = (await h.call('GET', '/v1/fees/online', { token: admin })).json;
    expect(online.find((p: any) => p.id === done.receipt.id)).toMatchObject({ amount: 1200, refunded: 0 });
    const refund = await h.call('POST', '/v1/fees/refunds', { token: admin, body: { paymentId: done.receipt.id, amount: 200, reason: 'Charged for a lab day missed' } });
    expect(refund.json).toMatchObject({ status: 'sent', amount: 200 });
    expect((await h.call('POST', '/v1/fees/refunds', { token: admin, body: { paymentId: done.receipt.id, amount: 5000, reason: 'Too much' } })).status).toBe(400);
    expect((await h.call('GET', '/v1/fees/online', { token: admin })).json.find((p: any) => p.id === done.receipt.id).refunded).toBe(200);
    expect((await h.call('GET', '/v1/fees/reconciliation', { token: admin })).status).toBe(200);
    // Two refunds asked for at once cannot take the same money, and two approvals at once send a refund once.
    await h.setSettings({ 'fees.refundApprovalAbove': 0 });
    const both = await Promise.all([600, 600].map((amount) => h.call('POST', '/v1/fees/refunds', { token: admin, body: { paymentId: done.receipt.id, amount, reason: 'Asked twice at once' } })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
    const waiting = both.find((r) => r.status === 200)!.json;
    expect(waiting.status).toBe('requested');
    const accountant = await h.login(h.people.accountant.email);
    const decided = await Promise.all([1, 2].map(() => h.call('POST', `/v1/fees/refunds/${waiting.id}/decide`, { token: accountant, body: { approve: true, note: '' } })));
    expect(decided.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await h.call('GET', '/v1/fees/online', { token: admin })).json.find((p: any) => p.id === done.receipt.id).refunded).toBe(800);
    await h.setSettings({ 'fees.refundApprovalAbove': 5000 });
    expect((await f(parent, `/students/${aarav}/fees`)).json.installments.length).toBeGreaterThan(0);
  });
  it('takes the amount a family types: part of a fee, or on to the next ones, never more than it owes', async () => {
    for (const [title, dueOn] of [['Any one', '2098-01-01'], ['Any two', '2098-02-01']]) expect((await h.call('POST', '/v1/students/assign-fee', { token: admin, body: { ids: [aarav], head: 'lab', title, amount: 900, dueOn } })).status).toBe(200);
    const bills = async () => (await f(parent, `/students/${aarav}/fees`)).json.installments;
    const bill = async (title: string) => (await bills()).find((i: any) => i.title === title);
    const [one, two] = [await bill('Any one'), await bill('Any two')];
    const order = (id: string, amount?: number) => post(parent, `/fees/${id}/order`, { studentId: aarav, ...(amount === undefined ? {} : { amount }) });
    const pay = async (id: string, amount: number) => {
      const o = await order(id, amount);
      expect(o.json).toMatchObject({ amount });
      await h.app.get(PaymentsService).apply({ kind: 'paid', reference: `${h.slug}:${o.json.orderId}`, providerPaymentId: `pay_any_${o.json.orderId}`, amountMinor: Math.round(amount * 100), method: 'card' } as never);
      return (await f(parent, `/orders/${o.json.orderId}`)).json;
    };
    // Part of a fee: a receipt for what came, and the rest still owed.
    expect(await pay(one.id, 250.5)).toMatchObject({ status: 'paid', receipt: { amount: 250.5, title: 'Any one' } });
    expect(await bill('Any one')).toMatchObject({ paid: false, balance: 649.5 });
    // More than the fee it opened: that fee first, then the child's other bills by due date.
    const others = (await bills()).filter((i: any) => !i.paid && i.id !== two.id);
    const more = await pay(two.id, 900 + others[0].balance);
    expect(more.receipt.lines.map((l: any) => l.amount).sort()).toEqual([900, others[0].balance].sort());
    expect(await bill('Any two')).toMatchObject({ paid: true });
    expect((await bills()).find((i: any) => i.id === others[0].id).paid).toBe(true);
    const open = (await bills()).filter((i: any) => !i.paid);
    const all = open.reduce((a: number, i: any) => a + i.balance, 0);
    expect((await order(open[0].id, all + 1)).json.fields.amount).toMatch(/At most/);
    for (const bad of [0, -5, 'ten']) expect((await order(open[0].id, bad as number)).status).toBe(400);
    // A school that takes each fee whole: another amount is refused, the whole fee is not.
    await h.setSettings({ 'fees.anyAmount': false });
    try {
      expect((await order(open[0].id, 1)).json.fields.amount).toMatch(/whole/);
      expect((await order(open[0].id, open[0].balance)).status).toBe(200);
      expect((await order(open[0].id)).json.amount).toBe(open[0].balance);
    } finally {
      await h.setSettings({ 'fees.anyAmount': true });
    }
  });
  it('takes a fee straight to the school’s UPI ID, and pays it only once the office found the money', async () => {
    const school = (await h.registry.query('select id from schools where slug = $1', [h.slug])).rows[0].id;
    await h.registry.query(`insert into integration_connections (id, provider, name, scope, school_id, state, settings, hook_token, created_by)
      values ('con_upi', 'upi', 'School UPI', 'school', $1, 'live', $2, 'tok_upi', 'test')`, [school, JSON.stringify({ vpa: 'school@bank', payee: 'Sunrise Valley School' })]);
    await h.registry.query("insert into integration_routes (id, capability, school_id, connection_id) values ('rte_upi', 'payments', $1, 'con_upi')", [school]);
    h.app.get(HubService).hub.forget();
    try {
      expect((await h.call('GET', '/v1/config', { token: parent })).json.payBy).toBe('upi');
      for (const title of ['UPI one', 'UPI two', 'UPI three']) expect((await h.call('POST', '/v1/students/assign-fee', { token: admin, body: { ids: [aarav], head: 'lab', title, amount: 700, dueOn: '2099-04-01' } })).status).toBe(200);
      const bill = async (title: string) => (await f(parent, `/students/${aarav}/fees`)).json.installments.find((i: any) => i.title === title);
      const [one, two, three] = [await bill('UPI one'), await bill('UPI two'), await bill('UPI three')];
      const order = (ids: string[]) => post(parent, '/fees/order', { studentId: aarav, invoiceIds: ids, payBy: 'upi' });
      const told = (id: string, body: unknown, token = parent) => post(token, `/orders/${id}/upi`, body);
      const decide = (id: string, body: unknown) => h.call('POST', `/v1/fees/upi/${id}/decide`, { token: admin, body });
      const paid = (utr: string) => ({ outcome: 'paid', utr });
      // An app that cannot ask for the UPI number is not given the link: the money would arrive and nobody would know whose it is.
      expect((await post(parent, '/fees/order', { studentId: aarav, invoiceIds: [one.id] })).status).toBe(409);
      const a = (await order([one.id])).json;
      expect(a.url).toMatch(/^upi:\/\/pay\?pa=school%40bank&pn=Sunrise%20Valley%20School&tr=[A-Za-z0-9]+&tn=[A-Za-z0-9%]+&am=700\.00&cu=INR$/);
      // Failed on the phone: nothing is paid, and the family may pay again.
      expect((await told(a.orderId, { outcome: 'failed' })).json.status).toBe('failed');
      expect((await bill('UPI one')).check).toBeUndefined();
      const b = (await order([one.id])).json;
      expect((await told(b.orderId, paid('12345'))).json.fields.utr).toMatch(/12-digit/);
      expect((await told(b.orderId, paid('400000000001'), teacher)).status).toBe(404);
      expect((await told(b.orderId, paid('400000000001'))).json.status).toBe('checking');
      // The phone's word pays nothing; the fee waits, and cannot be paid a second time.
      expect(await bill('UPI one')).toMatchObject({ paid: false, balance: 700, check: { status: 'checking', utr: '400000000001' } });
      expect((await order([one.id, two.id])).status).toBe(409);
      expect((await told(a.orderId, paid('400000000002'))).status).toBe(409);
      // One payment is one fee's, though two phones say so at once.
      const c = (await order([two.id])).json;
      expect((await told(c.orderId, paid('400000000001'))).json.fields.utr).toMatch(/already used/);
      const row = (await h.call('GET', '/v1/fees/upi', { token: admin })).json[0];
      expect(row).toMatchObject({ id: b.orderId, amount: 700, utr: '400000000001', titles: ['UPI one'], status: 'checking' });
      expect((await h.call('GET', '/v1/fees/upi', { token: parent })).status).toBe(403);
      // Received, pressed twice at once: one receipt, the office person's, cancelled at the desk and not refunded online.
      const both = await Promise.all([1, 2].map(() => decide(b.orderId, { received: true })));
      expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(both.find((r) => r.status === 200)!.json).toMatchObject({ status: 'received', receiptNo: expect.any(String) });
      expect(await bill('UPI one')).toMatchObject({ paid: true, reference: '400000000001' });
      const receipts = await h.schoolSql('select provider_payment_id, recorded_by, method from payments where invoice_id = $1', [one.id]);
      expect(receipts).toEqual([{ provider_payment_id: null, recorded_by: expect.any(String), method: 'upi' }]);
      expect((await f(parent, `/orders/${b.orderId}`)).json).toMatchObject({ status: 'paid', receipt: { amount: 700 } });
      // Not found in the bank: the family reads why, and may send the right number for the same payment.
      expect((await told(c.orderId, paid('400000000003'))).status).toBe(200);
      expect((await decide(c.orderId, { received: false })).json.fields.note).toBeTruthy();
      expect((await decide(c.orderId, { received: false, note: 'No such payment' })).json.status).toBe('not_received');
      expect(await bill('UPI two')).toMatchObject({ paid: false, check: { status: 'not_received', note: 'No such payment' } });
      expect((await told(c.orderId, paid('400000000004'))).json.status).toBe('checking');
      // Settled at the desk while it waited: the money is listed for the office to give back.
      expect((await h.call('POST', '/v1/fees/payments', { token: admin, body: { studentId: aarav, invoiceId: two.id, amount: 700, method: 'cash' } })).status).toBe(200);
      expect((await decide(c.orderId, { received: true })).json.status).toBe('review');
      expect((await h.call('GET', '/v1/fees/reconciliation', { token: admin })).json.find((r: any) => r.providerPaymentId === '400000000004')).toMatchObject({ providerAmount: 700, resolved: false });
      // Part of a fee by UPI: the office sees that amount, and once it is in the bank the rest is still owed.
      const part = (await post(parent, `/fees/${three.id}/order`, { studentId: aarav, payBy: 'upi', amount: 200 })).json;
      expect(part.url).toContain('&am=200.00&');
      await told(part.orderId, paid('400000000007'));
      expect((await decide(part.orderId, { received: true })).json).toMatchObject({ status: 'received', amount: 200 });
      expect(await bill('UPI three')).toMatchObject({ paid: false, balance: 500 });
      // Two orders for one bill, both said paid at once: one waits.
      const [d, e] = [(await order([three.id])).json, (await order([three.id])).json];
      const race = await Promise.all([told(d.orderId, paid('400000000005')), told(e.orderId, paid('400000000006'))]);
      expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
    } finally {
      await h.registry.query("delete from integration_routes where id = 'rte_upi'");
      await h.registry.query("delete from integration_connections where id = 'con_upi'");
      h.app.get(HubService).hub.forget();
    }
    expect((await h.call('GET', '/v1/config', { token: parent })).json.payBy).toBe('page');
  });

  it('lists published notices for the right people, and events with a reply', async () => {
    // The school posts this term's circulars: one to families, one to staff, one waiting as a draft.
    const at = (await h.openDay(12)) + 'T09:00:00+05:30';
    const notice = (b: Record<string, unknown>) => h.call('POST', '/v1/notices', { token: admin, body: { body: 'Please read this circular.', ...b } });
    expect((await notice({ title: 'Sports day on the main ground', audience: 'parents', publish: true })).status).toBeLessThan(300);
    expect((await notice({ title: 'PTM notice draft', audience: 'parents', publish: false })).status).toBeLessThan(300);
    expect((await h.call('POST', '/v1/events', { token: admin, body: { title: 'Sports day', startsAt: new Date(at).toISOString(), kind: 'event', audience: 'everyone', needsRsvp: true } })).status).toBe(201);
    expect((await h.call('POST', '/v1/events', { token: admin, body: { title: 'Staff meeting', startsAt: new Date(at).toISOString(), kind: 'event', audience: 'staff' } })).status).toBe(201);
    const notices = (await f(parent, '/notices')).json;
    expect(notices.some((n: any) => n.title.startsWith('Sports day'))).toBe(true);
    expect(notices.some((n: any) => /PTM notice/.test(n.title))).toBe(false);
    const events = (await f(parent, '/events')).json;
    const sports = events.find((e: any) => e.title === 'Sports day');
    expect(sports).toMatchObject({ date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), time: expect.stringMatching(/^\d{2}:\d{2}$/) });
    expect((await post(parent, `/events/${sports.id}/rsvp`, { status: 'going' })).status).toBe(200);
    expect((await f(parent, '/events')).json.find((e: any) => e.id === sports.id).rsvps).toEqual(
      (await f(parent, '/me')).json.childIds.map((studentId: string) => expect.objectContaining({ studentId, status: 'going', adults: 0 })));
    expect(events.some((e: any) => e.title === 'Staff meeting')).toBe(false);
    expect((await post(parent, `/events/${sports.id}/rsvp`, { status: 'sure' })).status).toBe(400);
    expect((await post(parent, '/notices', { title: 'Not allowed', body: 'A parent cannot post.' })).status).toBe(403);
    const posted = await post(admin, '/notices', { title: 'Posted from the app', body: 'Bring your books on Monday.' });
    expect(posted.status).toBe(200);
  });
  it('answers a press on something no longer there as not found, never a server error', async () => {
    // A notice taken down while the family had it open: the app reloads on a 404 and the notice leaves the list.
    for (const url of ['/notices/ntc_gone000/acknowledge', '/notices/ntc_gone000/read']) {
      const r = await post(parent, url);
      expect(r.status, url).toBe(404);
      expect(r.json.code).toBe('not_found');
    }
  });
});

describe('the reader’s language', () => {
  it('names the school’s lists and answers in the language the app asks for', async () => {
    const gu = async (token: string, url: string) => (await h.call('GET', `/v1/f${url}`, { token, headers: { 'accept-language': 'gu' } })).json;
    const gujarati = /\p{Script=Gujarati}/u;
    const kinds = (await gu(teacher, '/diary/classes')).kinds;
    expect(kinds.length).toBeGreaterThan(0);
    expect(kinds.filter((k: any) => !gujarati.test(k.name))).toEqual([]);
    expect((await f(teacher, '/diary/classes')).json.kinds.filter((k: any) => gujarati.test(k.name))).toEqual([]);
    const cats = await gu(admin, '/notices/categories');
    expect(cats.length).toBeGreaterThan(0);
    expect(cats.filter((c: any) => !gujarati.test(c.name))).toEqual([]);
    const refused = await h.call('POST', '/v1/f/notices', { token: parent, body: { title: 'x', body: 'y' }, headers: { 'accept-language': 'gu' } });
    expect(JSON.stringify(refused.json)).toMatch(gujarati);
  });
});

describe('chat, leave and the rest', () => {
  it('reads and answers a conversation with the school', async () => {
    const me = (await f(parent, '/me')).json;
    // The school writes first (its old system kept no conversations).
    expect((await h.call('POST', '/v1/messages', { token: admin, body: { studentId: aarav, subject: 'Science project', body: 'Please send the project file by Friday.' } })).status).toBe(201);
    const threads = (await f(parent, `/users/${me.id}/threads`)).json;
    expect(threads.length).toBeGreaterThan(0);
    const msgs = (await f(parent, `/threads/${threads[0].id}/messages`)).json;
    expect(msgs[0]).toMatchObject({ threadId: threads[0].id, read: expect.any(Boolean) });
    expect((await post(parent, `/threads/${threads[0].id}/messages`, { senderId: me.id, text: 'Thank you.' })).status).toBe(200);
    expect((await f(parent, `/threads/${threads[0].id}/messages`)).json.at(-1)).toMatchObject({ text: 'Thank you.', senderId: me.id });
    expect((await f(parent, `/users/${me.id}/messages`)).json.length).toBeGreaterThan(0);
    expect((await f(parent, '/threads/th_missing/messages')).status).toBe(404);
    const kav = (await f(teacher, '/me')).json.id;
    const started = await post(parent, '/threads', { userId: me.id, teacherId: kav });
    expect(started.status).toBe(200);
    expect((await post(parent, '/threads', { userId: me.id, teacherId: kav })).json.id).toBe(started.json.id);
  });
  it('keeps the newest messages of a long inbox, and says what a conversation is about in the reader’s language', async () => {
    const me = (await f(parent, '/me')).json;
    const thread = (await post(parent, '/threads', { userId: me.id, teacherId: (await f(teacher, '/me')).json.id })).json.id;
    await h.schoolSql(`insert into thread_messages (id, thread_id, from_kind, sender_name, body, created_at)
      select 'msg_long_' || n, '${thread}', 'guardian', 'A parent', 'Old ' || n, now() - interval '30 days' + n * interval '1 minute' from generate_series(1, 1000) n`);
    try {
      expect((await post(parent, `/threads/${thread}/messages`, { senderId: me.id, text: 'The newest.' })).status).toBe(200);
      const inbox = (await f(parent, `/users/${me.id}/messages`)).json;
      expect(inbox.at(-1)).toMatchObject({ threadId: thread, text: 'The newest.' });
      const about = async (lang: string) => (await h.call('GET', `/v1/f/users/${me.id}/threads`, { token: parent, headers: { 'accept-language': lang } })).json.find((x: any) => x.id === thread).subtitle;
      expect(await about('en')).toMatch(/^Message for /);
      expect(await about('hi')).toMatch(/[\u0900-\u097F]/);
    } finally {
      await h.schoolSql("delete from thread_messages where id like 'msg_long_%'");
    }
  });
  it('takes a leave request, shows it to the school and carries the class teacher’s answer back', async () => {
    const applied = await post(parent, '/leave', { studentId: aarav, from: '2099-02-01T00:00:00.000', to: '2099-02-02', reason: 'Family function' });
    expect(applied.status).toBe(200);
    const mine = (await f(parent, `/students/${aarav}/leave`)).json;
    expect(mine[0]).toMatchObject({ id: applied.json.id, status: 'pending', from: '2099-02-01', to: '2099-02-02', reason: 'Family function' });
    // A child's leave waits for their class teacher (the starting steps, Approvals → Settings), not for the principal or the office.
    const title = `Leave for ${h.people.parentOfTwo.children![0]!.name}`;
    expect((await h.call('GET', '/v1/approvals?status=pending&kind=leave', { token: admin })).json.some((a: any) => a.title === title)).toBe(false);
    const waiting = (await f(teacher, '/requests')).json;
    expect(waiting.find((a: any) => a.id === applied.json.id)).toMatchObject({ kind: 'leave', title });
    expect((await post(parent, `/leave/${applied.json.id}/review`, { status: 'approved' })).status).toBe(403);
    expect((await post(teacher, `/leave/${applied.json.id}/review`, { status: 'approved', note: 'Approved. Collect the notes.' })).status).toBe(200);
    expect((await f(parent, `/students/${aarav}/leave`)).json[0]).toMatchObject({ status: 'approved', reviewNote: 'Approved. Collect the notes.' });
    expect((await post(parent, '/leave', { studentId: diya, from: '2099-02-01', to: '2099-02-02', reason: 'Not mine' })).status).toBe(403);
  });
  it('answers the school, library, transport and gallery screens honestly', async () => {
    expect((await f(parent, '/school')).json).toMatchObject({ name: h.manifest.school.name });
    // The Koha catalogue: the child borrows a title at the desk, and the family reserves one that is out.
    const out = (await h.schoolSql("select b.id from library_books b where b.copies > 0 and not exists (select 1 from library_loans l where l.book_id = b.id and l.returned_on is null) order by b.title limit 2"));
    expect((await h.call('POST', '/v1/library/loans', { token: admin, body: { bookId: out[0].id, studentId: aarav } })).status).toBe(200);
    const lib = (await f(parent, '/library/books')).json;
    expect(lib.rules.maxLoans).toBeGreaterThan(0);
    const books = lib.books;
    expect(books.length).toBeGreaterThanOrEqual(h.manifest.expect.titles);
    expect(books.some((b: any) => b.borrowedBy === aarav && b.dueDate)).toBe(true);
    expect((await post(parent, `/library/books/${out[0].id}/reserve`, { studentId: ananya })).json).toMatchObject({ bookId: out[0].id });
    expect((await post(parent, `/library/books/${out[1].id}/reserve`, { studentId: diya })).status).toBe(403);
    // The bus the transport register puts the child on.
    const [ride] = await h.schoolSql('select r.name, r.vehicle, (select count(*)::int from transport_stops s where s.route_id = r.id) stops from transport_assignments a join transport_routes r on r.id = a.route_id where a.student_id = $1', [aarav]);
    const bus = (await f(parent, `/students/${aarav}/transport`)).json;
    expect(bus.stops.filter((s: any) => s.isMine).length, 'the app marks the child’s own stop').toBe(1);
    if (ride) {
      expect(bus).toMatchObject({ routeName: ride.name, busNumber: ride.vehicle });
      expect(bus.stops).toHaveLength(ride.stops);
    }
    expect((await f(parent, '/gallery')).json).toEqual([]);
    expect((await f(parent, '/users/' + (await f(parent, '/me')).json.id)).json.name).toBe(h.people.parentOfTwo.name);
  });
});

describe('the teacher’s class', () => {
  it('lists the class as a roster with attendance and results, and families see no contact details of classmates', async () => {
    const roster = (await f(teacher, `/classes/${cls}/students`)).json;
    const row = roster.find((s: any) => s.id === aarav);
    expect(row).toMatchObject({ guardianPhone: expect.any(String), attendancePct: expect.any(Number), absentToday: expect.any(Boolean) });
    expect(row).toHaveProperty('resultsPct');
    expect(row).toHaveProperty('photoFileId');
    const classmates = (await f(parent, `/classes/${cls}/students`)).json;
    const other = classmates.find((s: any) => s.id !== aarav && s.id !== ananya);
    expect(other).toMatchObject({ guardianPhone: '', address: '', dob: '' });
    expect(other).not.toHaveProperty('attendancePct');
  });
  it('fills approved leave into the roll call and keeps a past day within the correction window', async () => {
    // Yesterday, whose roll may be saved already: here whoever takes it may change it.
    const day = await h.openDay(-1);
    await h.setSettings({ 'attendance.changeSaved': 'taker' });
    // Marked absent first: the leave approved afterwards turns that absence into leave (and undoing it turns it back).
    expect((await post(teacher, `/attendance?date=${day}`, { [aarav]: 'absent' })).status).toBe(200);
    const applied = await post(parent, '/leave', { studentId: aarav, from: day, to: day, reason: 'Family function', note: 'A wedding in the family.' });
    // The class teacher sees the class's waiting requests in one call, with the family's note.
    expect((await f(teacher, `/classes/${cls}/leave`)).json.find((l: any) => l.id === applied.json.id)).toMatchObject({ note: 'A wedding in the family.', files: [] });
    expect((await f(parent, `/classes/${cls}/leave`)).status).toBe(403);
    expect((await post(teacher, `/leave/${applied.json.id}/review`, { status: 'approved' })).status).toBe(200);
    const roll = (await f(teacher, `/attendance/roll?classId=${cls}&date=${day}`)).json;
    const row = roll.marks.find((m: any) => m.studentId === aarav);
    expect(row.onLeave).toBe(true);
    expect(row.status).toBe('leave');
    expect((await h.call('POST', `/v1/approvals/${applied.json.id}/decision`, { token: admin, body: { decision: 'undo' } })).status).toBe(200);
    expect((await f(teacher, `/attendance/roll?classId=${cls}&date=${day}`)).json.marks.find((m: any) => m.studentId === aarav).status).toBe('absent');
    // A file someone else uploaded cannot be attached.
    expect((await post(parent, '/leave', { studentId: aarav, from: '2099-03-01', to: '2099-03-01', reason: 'Family function', fileIds: ['fil_nope'] })).status).toBe(400);
    await h.setSettings({ 'attendance.changeSaved': 'approver' });
    // Today, when the school is open: a child marked absent and then present is a correction the family hears about.
    if ((await h.openDay(0)) === schoolToday()) {
      await post(teacher, '/attendance', { [aarav]: 'absent' });
      // The teacher's saved roll stands; someone who approves requests corrects it.
      expect((await post(teacher, '/attendance', { [aarav]: 'present' })).status).toBe(423);
      expect((await h.call('PUT', '/v1/attendance/day', { token: admin, body: { classId: cls, date: schoolToday(), marks: [{ studentId: aarav, status: 'present' }] } })).status).toBe(200);
      expect((await h.registry.query("select 1 from message_log where message_key = 'attendance.corrected' and body like 'Correction:%'")).rowCount).toBeGreaterThan(0);
    }
    expect((await f(parent, `/attendance/roll?classId=${cls}&date=${day}`)).status).toBe(403);
    expect((await post(teacher, `/attendance?date=${addDays(schoolToday(), -20)}`, { [aarav]: 'present' })).status).toBe(423);
    expect((await post(teacher, `/attendance?date=${addDays(schoolToday(), 2)}`, { [aarav]: 'present' })).status).toBe(400);
  });
});

describe('attendance every period', () => {
  it('lets the period’s teacher mark it, and no one else but someone who approves', async () => {
    // The most recent day the class has lessons: a test run on a Sunday (or a day off) would otherwise find none.
    let day = schoolToday();
    let roll = await f(teacher, `/attendance/periods?classId=${cls}&date=${day}`);
    for (let back = 1; back < 7 && roll.status === 200 && !roll.json.periods.length; back++) {
      day = addDays(schoolToday(), -back);
      roll = await f(teacher, `/attendance/periods?classId=${cls}&date=${day}`);
    }
    expect(roll.status).toBe(200);
    const mine = roll.json.periods.find((p: any) => p.mine);
    const other = roll.json.periods.find((p: any) => !p.mine);
    if (mine) {
      const put = await h.call('PUT', '/v1/f/attendance/periods', { token: teacher, body: { classId: cls, date: day, period: mine.period, marks: [{ studentId: diya, status: 'absent' }] } });
      expect(put.status).toBe(200);
      expect(put.json.periods.find((p: any) => p.period === mine.period).marks[diya]).toBe('absent');
    }
    if (other) {
      expect((await h.call('PUT', '/v1/f/attendance/periods', { token: teacher, body: { classId: cls, date: day, period: other.period, marks: [{ studentId: diya, status: 'present' }] } })).status).toBe(403);
      expect((await h.call('PUT', '/v1/attendance/periods', { token: admin, body: { classId: cls, date: day, period: other.period, marks: [{ studentId: diya, status: 'present' }] } })).status).toBe(200);
    }
    expect(mine ?? other).toBeTruthy();
    expect((await f(parent, `/attendance/periods?classId=${cls}&date=${day}`)).status).toBe(403);
  });

  it('offers a head who approves but does not mark attendance only the saved periods, to correct', async () => {
    // A principal set up today (the test school's was given every permission) reads attendance and decides requests.
    const [was] = await h.schoolSql<{ permissions: string[] }>("select permissions from roles where key = 'principal'");
    await h.schoolSql("update roles set permissions = $1 where key = 'principal'", [JSON.stringify(ROLE_TEMPLATES.find((r) => r.key === 'principal')!.permissions)]);
    try {
      const head = await h.login(h.people.principal.email);
      let day = schoolToday();
      let roll = await h.call('GET', `/v1/attendance/periods?classId=${cls}&date=${day}`, { token: head });
      for (let back = 1; back < 7 && roll.status === 200 && !roll.json.periods.length; back++) {
        day = addDays(schoolToday(), -back);
        roll = await h.call('GET', `/v1/attendance/periods?classId=${cls}&date=${day}`, { token: head });
      }
      expect(roll.status).toBe(200);
      expect(roll.json.periods.length).toBeGreaterThan(0);
      // Only one already saved, to correct.
      expect(roll.json.periods.filter((p: any) => p.mine && !p.markedBy)).toEqual([]);
    } finally {
      await h.schoolSql("update roles set permissions = $1 where key = 'principal'", [JSON.stringify(was!.permissions)]);
    }
  });
});

describe('the school’s app link', () => {
  it('sends a phone to its store and a computer to a page', async () => {
    const page = await h.call('GET', `/hooks/app/${h.slug}`, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0)' } });
    expect(page.status).toBe(200);
    expect(page.text).toContain('not in the stores yet');
    await h.registry.query("insert into builds (id, school_id, platform, version, status, note, url) select 'bld_test', id, 'android', '1.0.0', 'done', '', null from schools where slug = $1", [h.slug]);
    const phone = await h.call('GET', `/hooks/app/${h.slug}`, { headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14)' } });
    expect(phone.status).toBe(302);
    expect(phone.headers.location).toBe(`https://play.google.com/store/apps/details?id=com.tangent.${h.slug.replace(/-/g, '')}`);
    expect((await h.call('GET', '/hooks/app/nowhere')).status).toBe(404);
  });
});

describe('family accounts', () => {
  const codeFor = async (identifier: string) => (await h.call('POST', '/v1/auth/code', { body: { identifier } })).json;
  it('gives a new student’s family an account that signs in with a code, and puts brothers and sisters under it', async () => {
    const add = (name: string) => h.call('POST', '/v1/students', { token: admin, body: { name, classId: cls, dob: '2013-05-02', guardianName: 'Meera Joshi', guardianPhone: '+91 99887 76655' } });
    expect((await add('Tara Joshi')).status).toBe(201);
    expect((await add('Vir Joshi')).status).toBe(201);
    const challenge = await codeFor('99887 76655');
    expect(challenge.maskedTo).toBeTruthy();
    const tokens = (await h.call('POST', '/v1/auth/verify', { body: { challengeId: challenge.challengeId, code: await h.codeSentTo('+919988776655'), client: 'mobile' } })).json;
    const me = (await h.call('GET', '/v1/f/me', { token: tokens.accessToken })).json;
    expect(me).toMatchObject({ role: 'parent', name: 'Meera Joshi' });
    expect(me.childIds).toHaveLength(2);
    expect((await h.call('POST', '/v1/auth/login', { body: { identifier: '9988776655', password: 'anything' } })).status).toBe(401);
  });
  it('keeps staff on their password, and a reset code only resets', async () => {
    const me = h.people.classTeacher;
    // Teachers may not use a code instead (app.signIn): the answer is the one anyone gets, and no code is sent.
    const before = await h.lastMessage(me.phone!);
    expect((await h.call('POST', '/v1/auth/code', { body: { identifier: me.email } })).status).toBe(200);
    expect(await h.lastMessage(me.phone!)).toEqual(before);
    const reset = (await h.call('POST', '/v1/auth/reset/start', { body: { identifier: me.email } })).json;
    expect((await h.call('POST', '/v1/auth/verify', { body: { challengeId: reset.challengeId, code: await h.codeSentTo(me.phone!) } })).status).toBe(401);
    const again = (await h.call('POST', '/v1/auth/reset/start', { body: { identifier: me.email } })).json;
    expect((await h.call('POST', '/v1/auth/reset/finish', { body: { challengeId: again.challengeId, code: await h.codeSentTo(me.phone!), password: 'a-new-pass-123' } })).status).toBe(204);
    expect((await h.call('GET', '/v1/f/me', { token: teacher })).status).toBe(401);
    expect(await h.login(me.email, 'a-new-pass-123')).toBeTruthy();
  });
  it('sends one account at most five codes in fifteen minutes', async () => {
    expect((await h.call('POST', '/v1/students', { token: admin, body: { name: 'Ira Rao', classId: cls, dob: '2013-06-02', guardianName: 'Anil Rao', guardianPhone: '+91 90000 11122' } })).status).toBe(201);
    for (let i = 0; i < 5; i++) expect((await h.call('POST', '/v1/auth/code', { body: { identifier: '90000 11122' } })).status).toBe(200);
    const sixth = await h.call('POST', '/v1/auth/code', { body: { identifier: '90000 11122' } });
    expect(sixth.status).toBe(429);
    expect(sixth.json.retryAfter).toBeGreaterThan(0);
    expect((await h.call('POST', '/v1/auth/reset/start', { body: { identifier: '90000 11122' } })).status).toBe(429);
  });
});

describe('what the console sets reaches families and the office', () => {
  it('leaves consent, its withdrawal and data requests to the family of a student below the age of consent', async () => {
    await h.setSettings({ 'app.roles': ['parent', 'teacher', 'student'] });
    const office = await h.login(h.people.office.email);
    const kid = (await h.schoolSql('select id from students where admission_no = $1', [h.people.student.admissionNo]))[0].id as string;
    const phone = '+919811100077';
    expect((await h.call('POST', `/v1/students/${kid}/app-account`, { token: office, body: { phone } })).status).toBe(200);
    const student = await h.login(phone);
    try {
      await h.setSettings({ 'privacy.consentAge': 99 });
      expect((await f(student, '/me')).json.consentFor).toBe('guardian');
      // Withdrawing would also file an erasure request with the school: never a young child's to make.
      for (const r of [await post(student, '/consent', { photos: true }), await h.call('DELETE', '/v1/f/consent', { token: student }),
        await post(student, '/data-requests', { kind: 'erasure', note: 'Delete me' })]) expect(r.status).toBe(403);
      // Old enough to decide for themself: their own answers.
      await h.setSettings({ 'privacy.consentAge': 1 });
      expect((await f(student, '/me')).json.consentFor).toBe('self');
      expect((await post(student, '/consent', { photos: false })).status).toBe(200);
      expect((await h.call('DELETE', '/v1/f/consent', { token: student })).status).toBe(200);
    } finally {
      await h.setSettings({ 'privacy.consentAge': 16, 'app.roles': ['parent', 'teacher'] });
    }
  });

  it('records a family’s consent once, with the photo answer, and counts it in Moving in', async () => {
    expect((await f(parent, '/me')).json.consentedAt).toBeNull();
    const c = (await post(parent, '/consent', { photos: false })).json;
    expect(c.photoConsent).toBe(false);
    const again = (await post(parent, '/consent', {})).json;
    expect(again).toEqual(c);
    expect((await f(parent, '/me')).json).toMatchObject({ consentedAt: c.consentedAt, photoConsent: false });
    expect((await h.call('GET', '/v1/moving-in/activation', { token: admin })).json.families.consented).toBeGreaterThan(0);
  });
  it('shows the privacy notice and the grievance officer before sign-in', async () => {
    await h.setSettings({ 'privacy.notice': 'We keep marks for five years.', 'privacy.officerName': 'R. Kulkarni' });
    expect((await h.call('GET', '/v1/brand')).json.privacy).toMatchObject({ notice: 'We keep marks for five years.', officerName: 'R. Kulkarni' });
  });
  it('lets only the roles the console chose use the app; staff keep the admin', async () => {
    await h.setSettings({ 'app.roles': ['parent'] });
    try {
      const app = await h.call('POST', '/v1/auth/login', { body: { identifier: h.people.classTeacher.email, password: 'a-new-pass-123', client: 'mobile' } });
      expect(app.status).toBe(403);
      expect(app.json.message).toMatch(/admin on the web/);
      const web = await h.call('POST', '/v1/auth/login', { body: { identifier: h.people.classTeacher.email, password: 'a-new-pass-123', client: 'web' } });
      expect(web.status).toBe(200);
      await h.setSettings({ 'app.roles': ['teacher'] });
      // The code goes out; that the school keeps families off the app is said once the code proves the phone is theirs.
      const family = await h.call('POST', '/v1/auth/code', { body: { identifier: '99887 76655' } });
      expect(family.status).toBe(200);
      const signIn = await h.call('POST', '/v1/auth/verify', { body: { challengeId: family.json.challengeId, code: await h.codeSentTo('+919988776655'), client: 'mobile' } });
      expect(signIn.status).toBe(403);
    } finally {
      await h.setSettings({ 'app.roles': ['parent', 'teacher'] });
    }
  });
  it('lets the office record only the ways the school takes money', async () => {
    await h.setSettings({ 'fees.paymentMethods': ['cash'] });
    try {
      // Checked before the invoice is even looked up.
      const r = await h.call('POST', '/v1/fees/payments', { token: admin, body: { studentId: aarav, invoiceId: 'inv_any', amount: 1, method: 'upi' } });
      expect(r.status).toBe(400);
      expect(r.json.fields.method).toBeTruthy();
      // A school saved before methods had names is read as the methods it always had.
      expect((await h.call('GET', '/v1/shell', { token: admin })).json.school.paymentMethods).toEqual([{ key: 'cash', name: 'Cash', kind: 'cash' }]);
      await h.setSettings({ 'fees.paymentMethods': [{ key: 'mpesa', name: 'M-Pesa', kind: 'wallet' }] });
      expect((await h.call('POST', '/v1/fees/payments', { token: admin, body: { studentId: aarav, invoiceId: 'inv_any', amount: 1, method: 'cash' } })).status).toBe(400);
      expect((await h.call('POST', '/v1/fees/payments', { token: admin, body: { studentId: aarav, invoiceId: 'inv_any', amount: 1, method: 'mpesa' } })).status).toBe(404);
    } finally {
      await h.setSettings({ 'fees.paymentMethods': ['cash', 'upi', 'card', 'netbanking', 'cheque'] });
    }
  });
  it('names students the school’s way in the admin menu', async () => {
    await h.setSettings({ 'vocab.words': { en: { student: { one: 'Pupil' } } } });
    try {
      expect((await h.call('GET', '/v1/config', { token: admin })).json.menu.flatMap((g: { pages: { label: string }[] }) => g.pages.map((p) => p.label))).toContain('Pupils');
    } finally {
      await h.setSettings({ 'vocab.words': {} });
    }
  });
  it('says the school’s own words in the menu’s plain names and in the messages Tangent words, never in what the school wrote', async () => {
    const { Messenger } = await import('../src/school/support.js');
    const tenant = await h.app.get((await import('../src/tenancy/tenant.js')).TenantService).resolve(h.slug);
    const late = async (custom: object) => {
      await h.setSettings({ 'templates.messages': custom });
      await h.app.get(Messenger).notify(tenant, 'bus.late', [{ to: '+919000000077', vars: { route: 'North', minutes: '10', reason: 'the bus lane is closed' } }]);
      return (await h.lastMessage('+919000000077'))!.body;
    };
    await h.setSettings({ 'vocab.words': { en: { bus: { one: 'van' } } } });
    try {
      const labels = (await h.call('GET', '/v1/shell', { token: admin })).json.menu.flatMap((g: { pages: { label: string; tabs?: { label: string }[] }[] }) => g.pages.flatMap((p) => [p.label, ...(p.tabs ?? []).map((x) => x.label)]));
      // What the server says goes the same way: an error, as a menu name.
      expect(schoolContext.run({ lang: 'en', vocab: { en: { subject: { one: 'learning area' } } } }, () => tx('You do not teach that subject to this class.'))).toBe('You do not teach that learning area to this class.');
      expect(labels).toContain('Live van');
      expect(labels.filter((l: string) => /\bbus/i.test(l))).toEqual([]);
      // The value it fills in is left as it was written; so is a message the school worded itself.
      expect(await late({})).toMatch(/The North van is running .*the bus lane is closed/);
      expect(await late({ 'bus.late': 'Our bus {route} is late.' })).toBe('Our bus North is late.');
    } finally {
      await h.setSettings({ 'vocab.words': {}, 'templates.messages': {} });
    }
  });
});

describe('the days a school is closed', () => {
  it('leaves the school’s weekly off days out of the attendance week', async () => {
    const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
    await h.setSettings({ 'calendar.weeklyOff': ['sun'] });
    const sundays = (await h.call('GET', '/v1/attendance/week', { token: admin })).json as { date: string }[];
    expect(sundays.some((p) => weekday(p.date) === 6)).toBe(true);
    expect(sundays.some((p) => weekday(p.date) === 0)).toBe(false);
    await h.setSettings({ 'calendar.weeklyOff': ['sun', 'sat'] });
    try {
      const week = (await h.call('GET', '/v1/attendance/week', { token: admin })).json as { date: string }[];
      expect(week).toHaveLength(sundays.length);
      expect(week.some((p) => [0, 6].includes(weekday(p.date)))).toBe(false);
    } finally {
      await h.setSettings({ 'calendar.weeklyOff': [] });
    }
  });
});

describe('a family asks for a recheck', () => {
  it('within the school’s days, paid for first, and the accepted mark corrected while results stay out', async () => {
    // Its own sessions: an earlier test may have signed these people out (and changes the class teacher's password).
    const [parent, admin] = [await h.login(h.people.parentOfTwo.phone), await h.login()];
    const teacher = admin;
    const day = addDays(schoolToday(), -1);
    const [{ id: maths }] = await h.schoolSql("select id from subjects where name = 'Mathematics'");
    const key = maths.replace(/^sub_/, '');
    const exam = (await h.call('POST', '/v1/exams', { token: admin, body: { name: `Recheck ${Date.now()}`, classId: cls, startsOn: day, endsOn: day, subjects: [{ subjectId: maths, maxMarks: 20 }] } })).json;
    const sheet = (await h.call('GET', `/v1/exams/${exam.id}/marks`, { token: admin })).json;
    const kids = sheet.students.filter((s: any) => !s.skips.includes(maths)).map((s: any) => s.studentId) as string[];
    expect(kids).toContain(aarav);
    const put = (marks: unknown[]) => h.call('PUT', `/v1/exams/${exam.id}/marks`, { token: teacher, body: { marks } });
    expect((await put(kids.map((studentId) => ({ studentId, subjectId: maths, score: 12 })))).status).toBe(200);
    expect((await h.call('POST', `/v1/exams/${exam.id}/publish`, { token: admin })).status).toBe(200);
    const ask = (body: unknown, who = parent) => post(who, `/results/${exam.id}/${aarav}/recheck`, body);
    const decide = (id: string, decision: string) => h.call('POST', `/v1/approvals/${id}/decision`, { token: admin, body: { decision, ...(decision === 'reject' ? { note: 'Bring the receipt to the office' } : {}) } });
    const asked = async () => (await h.schoolSql<{ id: string; payload: any }>("select id, payload from approvals where kind = 'recheck' and subject_ref = $1 and status in ('pending','approved') order by created_at desc", [exam.id]));
    const sent = async () => Number((await h.registry.query("select count(*) n from sandbox_messages where school_slug = $1", [h.slug])).rows[0].n);
    try {
      expect((await ask({ subject: key })).status, 'the school does not take rechecks yet').toBe(403);
      await h.setSettings({ 'exams.recheckDays': 7, 'exams.recheckFee': 50 });
      const res = (await f(parent, `/results/${exam.id}/${aarav}`)).json;
      expect(res).toMatchObject({ recheckFee: 50, recheckUntil: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
      expect(res.subjects.find((m: any) => m.subject === key).recheck).toBe('');
      expect((await ask({ subject: key }, admin)).status, 'a parent asks').toBe(403);
      expect((await ask({ subject: key, reason: 'The total looks wrong' })).status).toBe(200);
      expect((await ask({ subject: key })).status, 'asked once').toBe(409);
      const [first] = await asked();
      const bill = (await h.schoolSql<{ amount: string }>("select amount from fee_invoices where id = $1 and head = 'exams'", [first!.payload.invoiceId]))[0];
      expect(Number(bill!.amount)).toBeGreaterThanOrEqual(50);
      expect((await decide(first!.id, 'approve')).status, 'not paid yet').toBe(409);
      // Declined: the unpaid fee goes, the family is told, and they may ask again.
      let before = await sent();
      expect((await decide(first!.id, 'reject')).status).toBe(200);
      expect(await h.schoolSql('select 1 from fee_invoices where id = $1', [first!.payload.invoiceId])).toHaveLength(0);
      expect(await sent()).toBeGreaterThan(before);
      expect((await f(parent, `/results/${exam.id}/${aarav}`)).json.subjects.find((m: any) => m.subject === key).recheck).toBe('rejected');
      await h.setSettings({ 'exams.recheckFee': 0 });
      expect((await ask({ subject: key })).status).toBe(200);
      const [second] = await asked();
      expect(second!.payload.invoiceId).toBeNull();
      expect((await decide(second!.id, 'approve')).status).toBe(200);
      expect((await h.call('GET', `/v1/exams/${exam.id}/marks`, { token: teacher })).json.rechecks).toEqual([{ studentId: aarav, subjectId: maths }]);
      // Only the accepted mark opens; the results stay out.
      const other = kids.find((k) => k !== aarav)!;
      expect((await put([{ studentId: other, subjectId: maths, score: 19 }])).json.code).toBe('locked');
      before = await sent();
      expect((await put([{ studentId: aarav, subjectId: maths, score: 16 }])).status).toBe(200);
      expect(await sent()).toBeGreaterThan(before);
      const now = (await f(parent, `/results/${exam.id}/${aarav}`)).json;
      expect(now.subjects.find((m: any) => m.subject === key)).toMatchObject({ marks: 16, recheck: 'done' });
      expect((await h.call('GET', `/v1/exams/${exam.id}/marks`, { token: teacher })).json).toMatchObject({ exam: { status: 'published' }, rechecks: [] });
      expect((await put([{ studentId: aarav, subjectId: maths, score: 17 }])).json.code, 'done: locked again').toBe('locked');
      expect((await decide(second!.id, 'undo')).status, 'the family has the corrected mark').toBe(409);
      // A re-evaluation (the paper marked again) only where the school offers it, at its own fee, once, through its own steps.
      await h.setSettings({ 'exams.reevaluation': false });
      expect((await ask({ subject: key, kind: 'reevaluate' })).status).toBe(403);
      await h.setSettings({ 'exams.reevaluation': true, 'exams.reevaluationFee': 0 });
      expect((await f(parent, `/results/${exam.id}/${aarav}`)).json).toMatchObject({ reevaluation: true, reevaluationFee: 0 });
      expect((await ask({ subject: key, kind: 'reevaluate' })).status).toBe(200);
      expect((await ask({ subject: key, kind: 'reevaluate' })).status, 'asked once').toBe(409);
      const [again] = await asked();
      expect(again!.payload).toMatchObject({ kind: 'reevaluate', process: 'reevaluation' });
      expect((await h.schoolSql('select title from approvals where id = $1', [again!.id]))[0].title).toMatch(/^Mark .* paper again$/);
      expect((await decide(again!.id, 'approve')).status).toBe(200);
      expect((await f(parent, `/results/${exam.id}/${aarav}`)).json.subjects.find((m: any) => m.subject === key)).toMatchObject({ recheck: 'done', reevaluation: 'approved' });
      expect((await put([{ studentId: aarav, subjectId: maths, score: 18 }])).status, 'the re-evaluated mark opens').toBe(200);
      // After the school's days, the door is shut.
      await h.schoolSql("update exams set published_at = now() - interval '8 days' where id = $1", [exam.id]);
      expect((await f(parent, `/results/${exam.id}/${aarav}`)).json.recheckUntil).toBeNull();
      expect((await post(parent, `/results/${exam.id}/${ananya}/recheck`, { subject: key })).status).toBe(409);
    } finally {
      await h.setSettings({ 'exams.recheckDays': 0, 'exams.recheckFee': 0, 'exams.reevaluation': false, 'exams.reevaluationFee': 0 });
      await h.schoolSql('delete from exams where id = $1', [exam.id]);
    }
  });
});

describe('what each person may see on the dashboard', () => {
  it('gives a teacher no fee totals and no fee waivers, while the principal still has them', async () => {
    const res = await h.call('GET', '/v1/dashboard', { token: admin });
    expect(res.status, JSON.stringify(res.json).slice(0, 200)).toBe(200);
    const principal = res.json;
    expect(principal.modules).toContain('fees');
    // Mid-year, what families owe is past its date.
    expect(principal.fees.overdueFamilies).toBeGreaterThan(0);
    // A fresh sign-in: an earlier test reset this teacher's password, which ends her sessions.
    const fresh = await h.login(h.people.classTeacher.email, 'a-new-pass-123');
    const t = (await h.call('GET', '/v1/dashboard', { token: fresh })).json;
    expect(t.modules).not.toContain('fees');
    expect(t.modules).toContain('attendance');
    expect(t.fees).toMatchObject({ collected: 0, due: 0, overdueFamilies: 0 });
    expect(t.feeHeads).toEqual([]);
    expect(t.needsYou.some((n: { kind: string }) => n.kind === 'fee_waiver')).toBe(false);
  });
});

describe('messages and background work through the Hub', () => {
  const ist = (offsetMin: number) => { const d = new Date(Date.now() + 330 * 60_000 + offsetMin * 60_000); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };

  it('holds a non-urgent message in quiet hours and sends an urgent one', async () => {
    await h.setSettings({ 'notify.quietFrom': ist(-60), 'notify.quietTo': ist(60) });
    const n = await h.call('POST', '/v1/notices', { token: admin, body: { title: 'Held in quiet hours', body: 'Sports day is on Friday.', audience: 'everyone', publish: true } });
    expect(n.status).toBeLessThan(300);
    const held = (await h.registry.query("select status, send_after from message_log where message_key = 'notice.published' and body like '%Held in quiet hours%'")).rows;
    expect(held.length).toBeGreaterThan(0);
    expect(held.every((m) => m.status === 'held' && m.send_after > new Date())).toBe(true);
    await h.setSettings({ 'notify.quietFrom': '00:00', 'notify.quietTo': '00:00' });
  });

  it('refuses texts past the plan’s monthly limit, never a sign-in code', async () => {
    const limits = (await h.registry.query("select entitlement->'limits' l from schools where slug = $1", [h.slug])).rows[0].l;
    await h.entitle({ limits: { ...limits, smsPerMonth: 1 } });
    const sent = await h.call('POST', '/v1/students/message', { token: admin, body: { ids: [aarav], body: 'Over the limit test' } });
    expect(sent.status).toBe(200);
    const row = (await h.registry.query("select status, error from message_log where body like 'Over the limit test%' and channel = 'sms'")).rows[0];
    expect(row).toMatchObject({ status: 'refused' });
    expect(row.error).toContain('texts are used up');
    await h.call('POST', '/v1/auth/code', { body: { identifier: h.people.parentOfTwo.phone } });
    expect((await h.registry.query("select status from message_log where message_key = 'auth.code' order by created_at desc limit 1")).rows[0].status).toBe('delivered');
    await h.entitle({ limits });
  });

  it('charges a late fine once per invoice and month from the daily job', async () => {
    const { HubService } = await import('../src/school/hub.service.js');
    const hub = h.app.get(HubService);
    await h.setSettings({ 'fees.lateFeePct': 5 });
    await h.registry.query('delete from job_queue');
    expect(await hub.queueDaily()).toBeGreaterThan(0);
    expect(await hub.queueDaily()).toBe(0);
    // Only the job under test, not all nine daily jobs for every school.
    await h.registry.query("delete from job_queue where kind <> 'fees.lateFines'");
    await h.registry.query('update job_queue set run_at = now()');
    for (let i = 0; i < 4; i++) await hub.tick();
    const jobs = (await h.registry.query("select kind, status, result, last_error from job_queue where kind = 'fees.lateFines'")).rows;
    expect(jobs[0]).toMatchObject({ status: 'done' });
    const count = Number(/(\d+) late fees/.exec(jobs[0].result)![1]);
    expect(count).toBeGreaterThan(0);
    await h.registry.query("update job_queue set status = 'queued', run_at = now(), payload = payload || '{\"again\":true}' where kind = 'fees.lateFines'");
    await hub.tick();
    expect((await h.registry.query("select result from job_queue where kind = 'fees.lateFines'")).rows[0].result).toMatch(/^0 late fees/);
  // The job charges every overdue invoice of the moved-in school one by one: 7–14 s alone, past the 60 s default when 4 files run at once.
  }, 180_000);

  it('queues each school’s morning jobs for 09:00 on its own clock and its own day (§3.9.9)', async () => {
    const { HubService } = await import('../src/school/hub.service.js');
    const hub = h.app.get(HubService);
    await h.addSchool('dubai-clock', { plan: 'premium', data: 'empty' });
    await h.registry.query("update schools set timezone = 'America/New_York' where slug = $1", [h.slug]);
    await h.registry.query("update schools set timezone = 'Asia/Dubai' where slug = 'dubai-clock'");
    await h.registry.query('delete from job_queue');
    // 06:00 UTC: 01:00 in New York (its 09:00 is still to come) and 10:00 in Dubai (its 09:00 has passed).
    const now = new Date('2026-11-17T06:00:00Z');
    await hub.queueDaily(now);
    const jobs = (await h.registry.query<{ slug: string; run_at: Date; day: string }>(
      "select s.slug, j.run_at, j.payload->>'day' as day from job_queue j join schools s on s.id = j.school_id where j.kind = 'fees.reminders'")).rows;
    const at = (slug: string) => jobs.find((j) => j.slug === slug)!;
    expect(at(h.slug)).toMatchObject({ day: '2026-11-17' });
    expect(at(h.slug).run_at.toISOString()).toBe('2026-11-17T14:00:00.000Z');
    expect(at('dubai-clock')).toMatchObject({ day: '2026-11-17' });
    expect(at('dubai-clock').run_at.toISOString()).toBe(now.toISOString());
    await h.registry.query("update schools set timezone = 'Asia/Kolkata' where slug = $1", [h.slug]);
    await h.registry.query('delete from job_queue');
  });

  it('opens a receipt outside the app from a signed link, only for the family’s own children', async () => {
    const t = (await h.app.get((await import('../src/tenancy/tenant.js')).TenantService).resolve(h.slug)).pool;
    const mine = (await t.query("select p.id from payments p join fee_invoices i on i.id = p.invoice_id where i.student_id = $1 limit 1", [aarav])).rows[0]?.id;
    const other = (await t.query("select p.id from payments p join fee_invoices i on i.id = p.invoice_id where i.student_id = $1 limit 1", [diya])).rows[0]?.id;
    expect(mine).toBeTruthy();
    const link = await post(parent, `/receipts/${mine}/link`);
    expect(link.status).toBe(200);
    const path = new URL(link.json.url).pathname;
    const pdf = await h.call('GET', path);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect((await h.call('GET', `${path}x`)).status).toBe(410);
    if (other) expect((await post(parent, `/receipts/${other}/link`)).status).toBe(404);
  });

  it('adds an event and a week of lessons to the phone’s calendar from a calendar file', async () => {
    const one = await post(parent, '/calendar/link', { events: [{ title: 'Sports day; bring water', start: '2026-12-04', details: 'Line 1\nLine 2', alarmMinutes: 60 }] });
    expect(one.status).toBe(200);
    const file = await h.call('GET', new URL(one.json.url).pathname);
    expect(file.headers['content-type']).toContain('text/calendar');
    expect(file.text).toContain('SUMMARY:Sports day\\; bring water');
    expect(file.text).toContain('DESCRIPTION:Line 1\\nLine 2');
    expect(file.text).toContain('DTSTART;VALUE=DATE:20261204');
    expect(file.text).toContain('TRIGGER:-PT60M');
    const week = await post(parent, '/timetable/calendar-link', { classId: cls });
    const lessons = (await h.call('GET', new URL(week.json.url).pathname)).text;
    expect(lessons).toMatch(/RRULE:FREQ=WEEKLY;UNTIL=\d{8}T235959Z/);
    expect(lessons).toMatch(/DTSTART;TZID=Asia\/Kolkata:\d{8}T\d{6}/);
    // A family cannot ask for another class's week.
    expect((await post(parent, '/timetable/calendar-link', { classId: await h.classId('8 B') })).status).toBe(403);
  });
});

