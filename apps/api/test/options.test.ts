import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, schoolToday } from '@tangent/contracts';
import { startHarness, type Harness } from './harness.js';

/** What each class is taught, what students choose between, and everything that follows it: marks, homework, the timetable, the app. */
let h: Harness;
let token: string;
let subjects: { id: string; name: string }[];
beforeAll(async () => {
  h = await startHarness();
  token = await h.login();
  subjects = (await call('GET', '/v1/subjects')).json;
}, 240_000);
afterAll(async () => {
  await h?.close();
});

const call = (method: string, path: string, body?: unknown, as = token) => h.call(method, path, { token: as, body });
const sub = (name: string) => subjects.find((s) => s.name === name)!.id;
const setup = (kind: string, row: Record<string, string>) => call('PUT', `/v1/setup/${kind}`, { row });
const group = async (name: string) => (await call('GET', '/v1/options')).json.find((g: any) => g.name === name);

describe('the subjects of each class', () => {
  it('keeps a grade’s, a section’s own, and offers every subject where nobody has said', async () => {
    const taught = (await call('GET', '/v1/subjects/taught')).json;
    const of = async (cls: string) => { const id = await h.classId(cls); return taught.filter((x: any) => x.classId === id).map((x: any) => subjects.find((s) => s.id === x.subjectId)!.name); };
    expect(await of('11 A')).toContain('Biology');
    expect(await of('11 A')).not.toContain('Computer Science');
    expect(await of('11 B')).toContain('Computer Science');
    expect(await of('8 A')).not.toContain('Physics');
    await h.schoolSql("delete from class_subjects where grade = 1 or class_id in (select id from classes where grade = 1)");
    const open = (await call('GET', '/v1/subjects/taught')).json.filter((x: any) => !x.set);
    expect(new Set(open.map((x: any) => x.subjectId)).size).toBe(subjects.length);
  });

  it('keeps an exam and homework to what the class is taught', async () => {
    const day = addDays(schoolToday(), 7);
    const paper = (name: string) => ({ subjectId: sub(name), onDate: day, startsAt: null, endsAt: null, room: '', maxMarks: 50, invigilatorId: null });
    const exam = async (names: string[]) => call('POST', '/v1/exams', { name: 'Only what is taught', kind: '', classId: await h.classId('8 A'), alsoClassIds: [], startsOn: day, endsOn: day, subjects: names.map(paper) });
    expect((await exam(['Science', 'Physics'])).status).toBe(400);
    expect((await exam(['Science'])).status).toBeLessThan(300);
    const work = await call('POST', '/v1/homework', { classId: await h.classId('8 A'), subjectId: sub('Physics'), title: 'Not ours', description: '', dueOn: day, maxMarks: 10, graded: true, draft: false, fileIds: [] });
    expect(work.status).toBe(400);
    expect(work.json.fields.subjectId).toBeTruthy();
  });
});

describe('what students choose', () => {
  let kids: any[];
  beforeAll(async () => {
    for (const [choice, places] of [['Kannada', '1'], ['Hindi', '']]) {
      const r = await setup('options', { option: 'Second language', choice: choice!, grades: '9', subjects: choice!, places: places!, choose: '1', chosen_by: 'office' });
      expect(r.status, r.text).toBe(200);
    }
    const g = await group('Second language');
    kids = (await call('GET', `/v1/options/${g.id}/students`)).json.filter((s: any) => s.className === '9 A');
  });

  it('gives the last place once, refuses two where one is chosen, and leaves marks and homework to who takes the subject', async () => {
    const g = await group('Second language');
    const kannada = g.choices.find((c: any) => c.name === 'Kannada').id, hindi = g.choices.find((c: any) => c.name === 'Hindi').id;
    expect(g).toMatchObject({ choose: 1, chosenBy: 'office', waiting: g.students });
    const choose = (rows: [number, string[]][]) => call('PUT', `/v1/options/${g.id}/students`, { students: rows.map(([i, choiceIds]) => ({ studentId: kids[i].studentId, choiceIds })) });
    expect((await choose([[0, [kannada, hindi]]])).status).toBe(400);
    expect((await choose([[0, [kannada]], [1, [kannada]]])).status).toBe(409);
    expect((await group('Second language')).waiting).toBe(g.students); // the refused save left nothing behind
    expect((await choose([[0, [kannada]], ...kids.slice(1).map((_, i) => [i + 1, [hindi]] as [number, string[]])])).status).toBe(200);

    const day = addDays(schoolToday(), 7), classId = await h.classId('9 A');
    const paper = (name: string) => ({ subjectId: sub(name), onDate: day, startsAt: null, endsAt: null, room: '', maxMarks: 50, invigilatorId: null });
    const exam = (await call('POST', '/v1/exams', { name: 'Languages test', kind: '', classId, alsoClassIds: [], startsOn: day, endsOn: day, subjects: [paper('Kannada'), paper('Hindi')] })).json;
    expect(exam.expected).toBe(kids.length);
    const view = (await call('GET', `/v1/exams/${exam.id}/marks`)).json;
    expect(view.students.find((s: any) => s.studentId === kids[0].studentId).skips).toEqual([sub('Hindi')]);
    const mark = (studentId: string, name: string) => call('PUT', `/v1/exams/${exam.id}/marks`, { marks: [{ studentId, subjectId: sub(name), score: 40, absent: false }] });
    expect((await mark(kids[0].studentId, 'Hindi')).status).toBe(400);
    expect((await mark(kids[0].studentId, 'Kannada')).status).toBe(200);

    const work = (await call('POST', '/v1/homework', { classId, subjectId: sub('Kannada'), title: 'Read page 12', description: '', dueOn: day, maxMarks: 10, graded: true, draft: false, fileIds: [] })).json;
    expect(work.total).toBe(1);
    // A subject students choose between stays until it is off the option.
    const row = (await call('GET', '/v1/setup')).json.find((s: any) => s.kind === 'subjects').rows.find((r: any) => r.name === 'Kannada');
    expect((await call('DELETE', `/v1/setup/subjects/${row.id}`)).status).toBe(409);
  });

  it('bills an extra the school charges for to whoever chooses it, and drops its fee to come when it is given up', async () => {
    // An option with no subjects is an extra (lunch, the swimming club); its fee is for the students who choose it.
    expect((await setup('options', { option: 'Extras', choice: 'Lunch', grades: '9', subjects: '', places: '', choose: '2', chosen_by: 'office' })).status).toBe(200);
    const year = (await call('GET', '/v1/setup')).json.find((s: any) => s.kind === 'years').rows.find((r: any) => r.current === 'yes' || r.current === true)?.label ?? '';
    const due = addDays(schoolToday(), 20);
    const fee = await setup('fee_structures', { grade: '9', head: 'activity', title: 'Lunch for the term', amount: '3000', due_on: due, option_choice: 'Extras: Lunch', ...(year ? { year } : {}) });
    expect(fee.status, fee.text).toBe(200);
    const g = await group('Extras');
    const lunch = g.choices.find((c: any) => c.name === 'Lunch').id;
    const kid = kids[2].studentId;
    const bills = async () => (await call('GET', `/v1/fees/invoices?studentId=${kid}`)).json.filter((i: any) => i.title === 'Lunch for the term');
    expect(await bills()).toHaveLength(0);
    expect((await call('PUT', `/v1/options/${g.id}/students`, { students: [{ studentId: kid, choiceIds: [lunch] }] })).status).toBe(200);
    expect(await bills()).toMatchObject([{ amount: 3000 }]);
    expect((await call('PUT', `/v1/options/${g.id}/students`, { students: [{ studentId: kid, choiceIds: [] }] })).status).toBe(200);
    expect(await bills()).toHaveLength(0);
  });

  it('splits a lesson by choice, joins two classes under one teacher, and calls neither a clash', async () => {
    const g = await group('Second language');
    const [kannada, hindi] = ['Kannada', 'Hindi'].map((n) => g.choices.find((c: any) => c.name === n).id);
    const [a, b] = [await h.classId('9 A'), await h.classId('9 B')];
    const view = async (id: string) => (await call('GET', `/v1/timetable?classId=${id}`)).json;
    const before = (await view(a)).clashes.length;
    const at = (await view(a)).slots.find((s: any) => s.subjectName === 'Kannada');
    const place = async (classId: string, subject: string, teacherId: string, more: object = {}) => call('POST', '/v1/timetable/slots', { classId, day: at.day, period: at.period, subjectId: sub(subject), teacherId, room: null, over: true, ...more });
    const free = async (classId: string) => { const s = (await view(classId)).slots.filter((x: any) => x.day === at.day && x.period === at.period); for (const x of s) expect((await call('DELETE', `/v1/timetable/slots/${x.id}`)).status).toBeLessThan(300); };
    await free(a); await free(b);
    const idle = (await h.schoolSql<{ id: string }>(`select u.id from users u join staff st on st.user_id = u.id where u.kind = 'staff' and u.status = 'active' and exists (select 1 from staff_subjects x where x.user_id = u.id)
      and not exists (select 1 from draft_slots d where d.day = $1 and d.period = $2 and coalesce(d.cover_teacher_id, d.teacher_id) = u.id) limit 3`, [at.day, at.period])).map((x) => x.id);
    expect((await place(a, 'Hindi', idle[0]!, { choiceId: kannada })).status).toBe(400); // not a subject of that choice
    expect((await place(a, 'Kannada', idle[0]!, { choiceId: kannada })).status).toBeLessThan(300);
    expect((await place(a, 'Hindi', idle[1]!)).status).toBe(409); // the whole class, over a split one
    expect((await place(a, 'Hindi', idle[1]!, { choiceId: hindi })).status).toBeLessThan(300);
    // The same Hindi teacher for 9 B in that period: asked first, then one lesson for both classes.
    const asked = await place(b, 'Hindi', idle[1]!);
    expect(asked.status).toBe(409);
    expect(asked.json.fields.together).toContain('9 A');
    expect((await place(b, 'Hindi', idle[1]!, { together: true })).status).toBeLessThan(300);
    const now = await view(a);
    expect(now.slots.filter((s: any) => s.day === at.day && s.period === at.period).map((s: any) => s.choiceName).sort()).toEqual(['Hindi', 'Kannada']);
    expect(now.clashes.length).toBe(before);
    // Given to someone else, the lesson is its own again.
    const inB = (await view(b)).slots.find((s: any) => s.day === at.day && s.period === at.period);
    expect(inB.together).toBeTruthy();
    expect((await call('PATCH', `/v1/timetable/slots/${inB.id}`, { teacherId: idle[2] })).status).toBeLessThan(300);
    expect((await view(b)).slots.find((s: any) => s.id === inB.id).together).toBeNull();
  });

  it('lets a family choose while choosing is open, for its own child only', async () => {
    const parent = await h.login(h.people.parentOfTwo.phone);
    const child = h.people.parentOfTwo.children!.find((c) => c.class === '8 A')!;
    const [me] = await h.schoolSql<{ id: string }>('select id from students where admission_no = $1', [child.admissionNo]);
    const mine = () => call('GET', `/v1/f/options?studentId=${me!.id}`, undefined, parent);
    const club = (await mine()).json.find((g: any) => g.name === 'Saturday club');
    expect(club).toMatchObject({ open: true, choose: 1 });
    const pick = (studentId: string) => call('PUT', `/v1/f/options/${club.id}`, { students: [{ studentId, choiceIds: [club.choices[1].id] }] }, parent);
    expect((await pick(me!.id)).status).toBe(200);
    expect((await mine()).json.find((g: any) => g.id === club.id).choices.filter((c: any) => c.chosen).map((c: any) => c.id)).toEqual([club.choices[1].id]);
    expect((await pick(kids[0].studentId)).status).toBe(404);
    await h.schoolSql('update option_groups set closes_on = $1 where id = $2', [addDays(schoolToday(), -1), club.id]);
    expect((await pick(me!.id)).status).toBe(409);
  });

  it('is gone for a school without the feature', async () => {
    await h.entitle({ features: { 'school.options': false } });
    try { expect((await call('GET', '/v1/options')).status).toBe(423); } finally { await h.entitle({ features: {} }); }
  });
});

describe('a wing of the school', () => {
  it('reaches its classes for whoever looks after it, and follows the wing', async () => {
    const id = await h.userId(h.people.coordinator.email);
    // A class they do not teach in: only the wing can bring it to them.
    const [{ id: seven, grade }] = await h.schoolSql<{ id: string; grade: number }>('select c.id, c.grade from classes c where c.class_teacher_id is distinct from $1 and not exists (select 1 from live_slots s where s.class_id = c.id and $1 in (s.teacher_id, s.cover_teacher_id)) limit 1', [id]) as [{ id: string; grade: number }];
    const other = grade === 1 ? 2 : 1;
    const count = async () => (await call('GET', `/v1/students?classId=${seven}&limit=1`, undefined, await h.login(h.people.coordinator.email))).json.total ?? 0;
    await h.setSettings({ 'classes.wings': [{ key: 'middle', name: 'Middle', grades: [grade] }] });
    expect((await call('PATCH', `/v1/staff/${id}`, { looksAfter: ['wing:nursery'] })).status).toBe(400);
    expect((await call('PATCH', `/v1/staff/${id}`, { looksAfter: ['wing:middle'] })).status).toBe(200);
    expect(await count()).toBeGreaterThan(0);
    await h.setSettings({ 'classes.wings': [{ key: 'middle', name: 'Middle', grades: [other] }] });
    expect(await count()).toBe(0);
  });
});
