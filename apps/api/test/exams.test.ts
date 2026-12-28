import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, schoolInstant, schoolToday } from '@tangent/contracts';
import { startHarness, type Harness } from './harness.js';

let h: Harness;
let token: string;
beforeAll(async () => {
  h = await startHarness();
  token = await h.login();
}, 240_000);
afterAll(async () => {
  await h?.close();
});

const call = (method: string, path: string, body?: unknown) => h.call(method, path, { token, body });
/** Subjects every class from grade 6 is taught and nobody chooses between, so any of them can sit a paper in one. */
const subjects = async () => {
  const taught = (await call('GET', '/v1/subjects/taught')).json as { classId: string; subjectId: string; examined: boolean; optional: boolean }[];
  const classes = (await h.schoolSql<{ id: string }>('select id from classes where grade >= 6')).map((c) => c.id);
  const fits = (id: string) => classes.every((c) => taught.some((x) => x.classId === c && x.subjectId === id && x.examined && !x.optional));
  return [...new Set(taught.map((x) => x.subjectId))].filter(fits).sort();
};

describe('exams brought in from the old system', () => {
  it('count in the results report, though they came in already published', async () => {
    const pub = (await call('GET', '/v1/exams')).json.filter((e: any) => e.status === 'published');
    expect(pub.length).toBeGreaterThan(10);
    const report = (await call('GET', '/v1/reports/results')).json;
    expect(report.rows.length).toBeGreaterThanOrEqual(pub.length);
  });
});

describe('subjects', () => {
  it('say how many periods a week, how many teachers and which grades the timetable has them in', async () => {
    const all = (await call('GET', '/v1/subjects')).json as { name: string; perWeek: number; teachers: number; gradeFrom: number | null; gradeTo: number | null }[];
    const taught = all.filter((s) => s.gradeFrom !== null);
    expect(taught.length).toBeGreaterThan(0);
    for (const s of taught) { expect(s.teachers).toBeGreaterThan(0); expect(s.gradeTo!).toBeGreaterThanOrEqual(s.gradeFrom!); expect(s.perWeek).toBeGreaterThan(0); }
  });
});

describe('exams the school’s way', () => {
  it('takes its kind from the school’s list and keeps an invigilator to one room at a time', async () => {
    const [a, b] = await subjects();
    const day = addDays(schoolToday(), 20);
    const kavita = await h.userId(h.people.classTeacher.email);
    const cls7a = await h.classId('7 A');
    const exam = (kind: string, papers: unknown[]) => call('POST', '/v1/exams', { name: `Check ${kind || 'none'} ${Math.random().toString(36).slice(2, 6)}`, kind, classId: cls7a, startsOn: day, endsOn: day, subjects: papers });
    expect((await exam('nonsense', [{ subjectId: a, onDate: day, maxMarks: 50 }])).status).toBe(400);
    const twice = [{ subjectId: a, onDate: day, startsAt: '09:00', endsAt: '10:00', invigilatorId: kavita }, { subjectId: b, onDate: day, startsAt: '09:30', endsAt: '10:30', invigilatorId: kavita }];
    expect((await exam('term', twice)).status).toBe(409);
    const made = await exam('term', [{ subjectId: a, onDate: day, startsAt: '09:00', endsAt: '10:00', invigilatorId: kavita }]);
    expect(made.status).toBe(201);
    expect(made.json).toMatchObject({ kind: 'term' });
    expect(made.json.subjects[0]).toMatchObject({ invigilatorId: kavita, invigilatorName: expect.stringContaining(h.people.classTeacher.name.split(' ')[0]!) });
    // Another exam that day cannot take her at the same time.
    expect((await call('POST', '/v1/exams', { name: 'Clash', classId: await h.classId('7 B'), startsOn: day, endsOn: day, subjects: [{ subjectId: a, onDate: day, startsAt: '09:45', endsAt: '10:15', invigilatorId: kavita }] })).status).toBe(409);
    await call('DELETE', `/v1/exams/${made.json.id}`);
  });

  it('grades a subject straight away where its scheme says so, and counts the grade as its band', async () => {
    const [a, b] = await subjects();
    await h.setSettings({ 'grading.schemes': [{ key: 'early', name: 'Early years', kind: 'bands', passPct: 40, entry: 'grade', subjects: [b], bands: [{ grade: 'Exceeding', minPct: 80 }, { grade: 'Expected', minPct: 50 }, { grade: 'Emerging', minPct: 0 }] }] });
    try {
      const day = addDays(schoolToday(), -2);
      const e = (await call('POST', '/v1/exams', { name: `Mixed ${Date.now()}`, classId: await h.classId('6 B'), startsOn: day, endsOn: day, subjects: [{ subjectId: a, maxMarks: 50 }, { subjectId: b, maxMarks: 50 }] })).json;
      expect(e.subjects.find((s: any) => s.subjectId === b).grades).toEqual(['Exceeding', 'Expected', 'Emerging']);
      const stu = (await call('GET', `/v1/exams/${e.id}/marks`)).json.students[0].studentId;
      expect((await call('PUT', `/v1/exams/${e.id}/marks`, { marks: [{ studentId: stu, subjectId: b, score: 40 }] })).status).toBe(400);
      expect((await call('PUT', `/v1/exams/${e.id}/marks`, { marks: [{ studentId: stu, subjectId: b, score: null, grade: 'Brilliant' }] })).status).toBe(400);
      expect((await call('PUT', `/v1/exams/${e.id}/marks`, { marks: [{ studentId: stu, subjectId: a, score: null, grade: 'Expected' }] })).status).toBe(400);
      // Two decimals are kept; a third is refused under its field, never rounded away.
      const third = await call('PUT', `/v1/exams/${e.id}/marks`, { marks: [{ studentId: stu, subjectId: a, score: 12.345 }] });
      expect([third.status, third.json.fields?.score]).toEqual([400, 'Two decimals at most.']);
      const put = await call('PUT', `/v1/exams/${e.id}/marks`, { marks: [{ studentId: stu, subjectId: b, score: null, grade: 'expected' }, { studentId: stu, subjectId: a, score: 45.5 }] });
      expect(put.json.students.find((s: any) => s.studentId === stu).marks[b]).toMatchObject({ grade: 'Expected', score: null });
      // 45.5 of 50 and "Expected" (50%) of 50: 70.5 of 100.
      const row = (await call('GET', `/v1/exams/${e.id}/results`)).json.rows.find((r: any) => r.studentId === stu);
      expect(row).toMatchObject({ total: 70.5, max: 100, pct: 71 });
      // A remark, shown on the report card.
      expect((await call('PUT', `/v1/exams/${e.id}/remarks`, { remarks: [{ studentId: stu, remark: 'Reads widely and well.' }] })).json.students.find((s: any) => s.studentId === stu).remark).toBe('Reads widely and well.');
      expect((await call('PUT', `/v1/exams/${e.id}/remarks`, { remarks: [{ studentId: 'stu_nobody', remark: 'x' }] })).status).toBe(400);
      await call('DELETE', `/v1/exams/${e.id}`);
    } finally {
      await h.setSettings({ 'grading.schemes': [] });
    }
  });

  it('marks a rubric subject on its criteria: every level within its top, the mark worked out on the paper’s maximum', async () => {
    const [a] = await subjects();
    await h.setSettings({ 'grading.schemes': [{ key: 'myp', name: 'Criteria', kind: 'rubric', passPct: 40, subjects: [a],
      criteria: [{ key: 'a', name: 'Knowing', max: 8 }, { key: 'b', name: 'Inquiring', max: 8 }], bands: [{ grade: '7', minPct: 85 }, { grade: '4', minPct: 50 }, { grade: '1', minPct: 0 }] }] });
    try {
      const day = addDays(schoolToday(), -2);
      const e = (await call('POST', '/v1/exams', { name: `Rubric ${Date.now()}`, classId: await h.classId('6 A'), startsOn: day, endsOn: day, subjects: [{ subjectId: a, maxMarks: 40 }] })).json;
      expect(e.subjects[0].criteria.map((c: any) => c.key)).toEqual(['a', 'b']);
      const stu = (await call('GET', `/v1/exams/${e.id}/marks`)).json.students[0].studentId;
      const put = (criteria: Record<string, number>) => call('PUT', `/v1/exams/${e.id}/marks`, { marks: [{ studentId: stu, subjectId: a, score: null, criteria }] });
      expect((await put({ a: 6 })).status).toBe(400);
      expect((await put({ a: 6, b: 9 })).status).toBe(400);
      expect((await put({ a: 6, b: 5, z: 1 })).status).toBe(400);
      // 11 of 16 on a paper out of 40: 27.5.
      expect((await put({ a: 6, b: 5 })).json.students.find((s: any) => s.studentId === stu).marks[a]).toMatchObject({ score: 27.5, criteria: { a: 6, b: 5 } });
      // A total typed straight in (the teachers' app) is taken as it is.
      const plain = await call('PUT', `/v1/exams/${e.id}/marks`, { marks: [{ studentId: stu, subjectId: a, score: 30 }] });
      expect(plain.json.students.find((s: any) => s.studentId === stu).marks[a]).toMatchObject({ score: 30, criteria: null });
      await call('DELETE', `/v1/exams/${e.id}`);
    } finally {
      await h.setSettings({ 'grading.schemes': [] });
    }
  });
  it('ranks across the year group when the school says so, and weighs each kind of exam in the year’s result', async () => {
    const [a] = await subjects();
    const day = addDays(schoolToday(), -3);
    const name = `Year check ${Date.now()}`;
    const made = (await call('POST', '/v1/exams', { name, kind: 'term', classId: await h.classId('9 A'), alsoClassIds: [await h.classId('9 B')], startsOn: day, endsOn: day, subjects: [{ subjectId: a, maxMarks: 10 }] })).json;
    const ids = (await call('GET', '/v1/exams')).json.filter((x: any) => x.name === name).map((x: any) => x.id);
    expect(ids).toHaveLength(2);
    for (const [i, id] of ids.entries()) {
      const stus = (await call('GET', `/v1/exams/${id}/marks`)).json.students;
      await call('PUT', `/v1/exams/${id}/marks`, { marks: stus.map((s: any, j: number) => ({ studentId: s.studentId, subjectId: a, score: i === 0 ? Math.min(10, 2 + (j % 3)) : 10 })) });
    }
    const classOnly = (await call('GET', `/v1/exams/${made.id}/results`)).json.rows;
    await h.setSettings({ 'results.rankWithin': 'year' });
    try {
      const across = (await call('GET', `/v1/exams/${ids.find((x: string) => x !== made.id) ?? ids[0]}/results`)).json.rows;
      // The other class scored 10 of 10 everywhere, so its best are first in the year either way; the first class's best fall back.
      expect(across.every((r: any) => r.rank === 1)).toBe(true);
      const mine = (await call('GET', `/v1/exams/${ids[0]}/results`)).json.rows;
      if (mine[0].pct < 100) expect(Math.min(...mine.map((r: any) => r.rank))).toBeGreaterThan(Math.min(...classOnly.map((r: any) => r.rank)));
    } finally {
      await h.setSettings({ 'results.rankWithin': 'class' });
    }
    for (const id of ids) await call('POST', `/v1/exams/${id}/publish`);
    await h.setSettings({ 'exams.structures': [], 'exams.weights': { term: 2, unit: 1 } });
    try {
      const r = (await call('GET', `/v1/reports/results-year?classId=${await h.classId('9 B')}`)).json;
      expect(r.columns.map((c: any) => c.key)).toEqual(['student', 'class', 'exams', 'pct', 'grade']);
      expect(r.rows.length).toBeGreaterThan(10);
      // Only the best term exam counts: every 9B student scored full marks in this one.
      await h.setSettings({ 'exams.weights': { term: 1 }, 'exams.bestOf': { term: 1 }, 'results.decimals': 1 });
      const best = (await call('GET', `/v1/reports/results-year?classId=${await h.classId('9 B')}`)).json;
      expect(best.rows.filter((x: any) => x.pct !== '–').every((x: any) => x.pct === '100%')).toBe(true);
    } finally {
      await h.setSettings({ 'exams.weights': {}, 'exams.bestOf': {}, 'results.decimals': 0 });
    }
  });

  it('takes marks from the teachers’ app: absent as -1 both ways, a half mark kept whole on the way out and back, grades for a graded subject', async () => {
    // The teacher who teaches 8 A its maths, on the aSc timetable the school brought.
    const cls = await h.classId('8 A');
    const [{ id: maths }] = await h.schoolSql("select id from subjects where name = 'Mathematics'");
    const [{ email }] = await h.schoolSql('select u.email from timetable_slots s join users u on u.id = s.teacher_id where s.class_id = $1 and s.subject_id = $2 limit 1', [cls, maths]);
    const teacher = await h.login(email);
    const key = maths.replace(/^sub_/, '');
    const app = (method: string, path: string, body?: unknown) => h.call(method, `/v1/f${path}`, { token: teacher, body });
    const day = addDays(schoolToday(), -1);
    const e = (await call('POST', '/v1/exams', { name: `App marks ${Date.now()}`, classId: cls, startsOn: day, endsOn: day, subjects: [{ subjectId: maths, maxMarks: 50 }] })).json;
    const [a, b] = (await call('GET', `/v1/exams/${e.id}/marks`)).json.students.map((s: any) => s.studentId);
    expect((await app('POST', `/classes/${cls}/marks`, { subject: key, values: { [a]: -1, [b]: 40 } })).status).toBe(200);
    expect((await app('GET', `/classes/${cls}/marks?subject=${key}`)).json.marks).toMatchObject({ [a]: -1, [b]: 40 });
    await call('PUT', `/v1/exams/${e.id}/marks`, { marks: [{ studentId: b, subjectId: maths, score: 45.5 }] });
    expect((await app('GET', `/classes/${cls}/marks?subject=${key}`)).json.marks[b]).toBe(45.5);
    await app('POST', `/classes/${cls}/marks`, { subject: key, values: { [b]: 45.5 } });
    expect((await call('GET', `/v1/exams/${e.id}/marks`)).json.students.find((s: any) => s.studentId === b).marks[maths].score).toBe(45.5);
    await h.setSettings({ 'grading.schemes': [{ key: 'm', name: 'Maths', kind: 'bands', passPct: 40, entry: 'grade', subjects: [maths], bands: [{ grade: 'Secure', minPct: 60 }, { grade: 'Developing', minPct: 0 }] }] });
    try {
      const draft = (await app('GET', `/classes/${cls}/marks?subject=${key}`)).json;
      expect(draft.grades).toEqual(['Secure', 'Developing']);
      expect((await app('POST', `/classes/${cls}/marks`, { subject: key, values: {}, grades: { [b]: 'secure' } })).status).toBe(200);
      expect((await app('GET', `/classes/${cls}/marks?subject=${key}`)).json.gradeMarks[b]).toBe('Secure');
    } finally {
      await h.setSettings({ 'grading.schemes': [] });
      await call('DELETE', `/v1/exams/${e.id}`);
    }
  });
});

describe('a subject marked in parts, from the teachers’ app', () => {
  it('offers every exam open in the subject, takes marks into the one chosen, and says which subjects the teacher may mark', async () => {
    const cls = await h.classId('8 A');
    const [{ id: maths }] = await h.schoolSql("select id from subjects where name = 'Mathematics'");
    const [{ email }] = await h.schoolSql('select u.email from timetable_slots s join users u on u.id = s.teacher_id where s.class_id = $1 and s.subject_id = $2 limit 1', [cls, maths]);
    const teacher = await h.login(email);
    const key = maths.replace(/^sub_/, '');
    const app = (method: string, path: string, body?: unknown) => h.call(method, `/v1/f${path}`, { token: teacher, body });
    const day = addDays(schoolToday(), -1), tag = Date.now();
    const theory = (await call('POST', '/v1/exams', { name: `Theory ${tag}`, classId: cls, startsOn: day, endsOn: day, subjects: [{ subjectId: maths, maxMarks: 80 }] })).json;
    const practical = (await call('POST', '/v1/exams', { name: `Practical ${tag}`, classId: cls, startsOn: day, endsOn: day, subjects: [{ subjectId: maths, maxMarks: 20 }] })).json;
    try {
      const [a] = (await call('GET', `/v1/exams/${practical.id}/marks`)).json.students.map((s: any) => s.studentId);
      const draft = (await app('GET', `/classes/${cls}/marks?subject=${key}`)).json;
      expect(draft.exams.map((x: any) => x.id)).toEqual(expect.arrayContaining([theory.id, practical.id]));
      expect(draft.markable).toBeNull();
      expect((await app('POST', `/classes/${cls}/marks`, { subject: key, examId: practical.id, values: { [a]: 17 } })).status).toBe(200);
      const p = (await app('GET', `/classes/${cls}/marks?subject=${key}&examId=${practical.id}`)).json;
      expect([p.examId, p.maxMarks, p.marks[a]]).toEqual([practical.id, 20, 17]);
      expect((await app('GET', `/classes/${cls}/marks?subject=${key}&examId=${theory.id}`)).json.marks[a]).toBeUndefined();
      // An exam that is not open in the subject is refused, never quietly swapped for another.
      expect((await app('POST', `/classes/${cls}/marks`, { subject: key, examId: 'exm_none', values: { [a]: 1 } })).status).toBe(409);
      await h.setSettings({ 'exams.marksBy': 'subject' });
      try {
        const mine = (await app('GET', `/classes/${cls}/marks?subject=${key}`)).json.markable;
        expect(mine === null || mine.includes(key)).toBe(true);
      } finally {
        await h.setSettings({ 'exams.marksBy': 'teachers' });
      }
    } finally {
      await call('DELETE', `/v1/exams/${theory.id}`);
      await call('DELETE', `/v1/exams/${practical.id}`);
    }
  });
});

describe('who enters a subject’s marks', () => {
  it('keeps a subject to its own teacher when the school says so, and lets the class teacher enter any', async () => {
    const cls = await h.classId('8 A');
    const [{ id: maths }] = await h.schoolSql("select id from subjects where name = 'Mathematics'");
    const [{ id: other }] = await h.schoolSql('select subject_id id from live_slots where class_id = $1 and subject_id <> $2 and teacher_id <> (select teacher_id from live_slots where class_id = $1 and subject_id = $2 limit 1) limit 1', [cls, maths]);
    const [{ email, id: mathsTeacher }] = await h.schoolSql('select u.email, u.id from live_slots s join users u on u.id = s.teacher_id where s.class_id = $1 and s.subject_id = $2 limit 1', [cls, maths]);
    const [{ email: ctEmail }] = await h.schoolSql('select u.email from classes c join users u on u.id = c.class_teacher_id where c.id = $1', [cls]);
    const day = addDays(schoolToday(), -1);
    const e = (await call('POST', '/v1/exams', { name: `Who marks ${Date.now()}`, classId: cls, startsOn: day, endsOn: day, subjects: [{ subjectId: maths, maxMarks: 50 }, { subjectId: other, maxMarks: 50 }] })).json;
    const [a] = (await call('GET', `/v1/exams/${e.id}/marks`)).json.students.map((s: any) => s.studentId);
    const put = (tok: string, subjectId: string) => h.call('PUT', `/v1/exams/${e.id}/marks`, { token: tok, body: { marks: [{ studentId: a, subjectId, score: 30 }] } });
    const teacher = await h.login(email);
    const ct = await h.login(ctEmail);
    try {
      expect((await put(teacher, other)).status, 'any teacher of the class, by default').toBe(200);
      await h.setSettings({ 'exams.marksBy': 'subject' });
      const view = (await h.call('GET', `/v1/exams/${e.id}/marks`, { token: teacher })).json;
      const ownClass = (await h.schoolSql<{ c: string }>('select count(*) c from classes where id = $1 and class_teacher_id = $2', [cls, mathsTeacher]))[0]!.c !== '0';
      if (!ownClass) {
        expect(view.markable).toContain(maths);
        expect(view.markable).not.toContain(other);
        expect((await put(teacher, other)).status).toBe(403);
      }
      expect((await put(teacher, maths)).status).toBe(200);
      expect((await put(ct, other)).status).toBe(200);
      expect((await call('GET', `/v1/exams/${e.id}/marks`)).json.markable).toBeNull();
    } finally {
      await h.setSettings({ 'exams.marksBy': 'teachers' });
      await call('DELETE', `/v1/exams/${e.id}`);
    }
  });
});

describe('results checked before they go out', () => {
  it('the class teacher sends them once, a changed mark calls it off, and the yes sends them to families', async () => {
    const cls = await h.classId('8 A');
    const [{ id: maths }] = await h.schoolSql("select id from subjects where name = 'Mathematics'");
    const day = addDays(schoolToday(), -1);
    const teacher = await h.login(h.people.classTeacher.email);
    const as = (tok: string) => (method: string, path: string, body?: unknown) => h.call(method, path, { token: tok, body });
    const ct = as(teacher);
    const e = (await call('POST', '/v1/exams', { name: `Checked ${Date.now()}`, classId: cls, startsOn: day, endsOn: day, subjects: [{ subjectId: maths, maxMarks: 20 }] })).json;
    const kids = (await call('GET', `/v1/exams/${e.id}/marks`)).json.students.filter((s: any) => !s.skips.includes(maths)).map((s: any) => s.studentId) as string[];
    await ct('PUT', `/v1/exams/${e.id}/marks`, { marks: kids.map((studentId) => ({ studentId, subjectId: maths, score: 15 })) });
    const waiting = async () => (await h.schoolSql<{ id: string }>("select id from approvals where kind = 'results' and subject_ref = $1 and status = 'pending'", [e.id])).map((r) => r.id);
    try {
      expect((await ct('POST', `/v1/exams/${e.id}/publish`)).status, 'not theirs to publish while the school does not check').toBe(403);
      await h.setSettings({ 'approvals.results': 'required' });
      const asked = (await ct('POST', `/v1/exams/${e.id}/publish`)).json;
      expect(asked).toMatchObject({ families: 0, exam: { status: 'marking', checking: true } });
      await ct('POST', `/v1/exams/${e.id}/publish`);
      expect(await waiting(), 'asked once').toHaveLength(1);
      // A mark changed while it waits: what was asked about is gone.
      await ct('PUT', `/v1/exams/${e.id}/marks`, { marks: [{ studentId: kids[0], subjectId: maths, score: 16 }] });
      expect(await waiting()).toHaveLength(0);
      expect((await call('GET', `/v1/exams/${e.id}/marks`)).json.exam.checking).toBe(false);
      await ct('POST', `/v1/exams/${e.id}/publish`);
      const [id] = await waiting();
      const before = Number((await h.registry.query('select count(*) n from sandbox_messages where school_slug = $1', [h.slug])).rows[0].n);
      expect((await call('POST', `/v1/approvals/${id}/decision`, { decision: 'approve' })).status).toBe(200);
      expect((await call('GET', `/v1/exams/${e.id}/marks`)).json.exam).toMatchObject({ status: 'published', checking: false });
      expect(Number((await h.registry.query('select count(*) n from sandbox_messages where school_slug = $1', [h.slug])).rows[0].n)).toBeGreaterThan(before);
      expect((await call('POST', `/v1/approvals/${id}/decision`, { decision: 'undo' })).status, 'families were told').toBe(409);
      // An exam removed while its results wait takes the request with it.
      const gone = (await call('POST', '/v1/exams', { name: `Gone ${Date.now()}`, classId: cls, startsOn: day, endsOn: day, subjects: [{ subjectId: maths, maxMarks: 20 }] })).json;
      await ct('PUT', `/v1/exams/${gone.id}/marks`, { marks: kids.map((studentId) => ({ studentId, subjectId: maths, score: 15 })) });
      await ct('POST', `/v1/exams/${gone.id}/publish`);
      expect((await call('DELETE', `/v1/exams/${gone.id}`)).status).toBeLessThan(300);
      expect(await h.schoolSql("select 1 from approvals where kind = 'results' and subject_ref = $1 and status = 'pending'", [gone.id])).toHaveLength(0);
    } finally {
      await h.setSettings({ 'approvals.results': 'off' });
      await call('DELETE', `/v1/exams/${e.id}`);
    }
  });

  it('prints admit cards for the class, gives a family its own child’s only, and stops when the school turns them off', async () => {
    const [a] = await subjects();
    const day = addDays(schoolToday(), 30);
    const classId = await h.classId('8 A');
    const e = (await call('POST', '/v1/exams', { name: `Admit ${Date.now()}`, kind: 'term', classId, startsOn: day, endsOn: day, subjects: [{ subjectId: a, onDate: day, startsAt: '09:00', endsAt: '11:00', room: 'Hall 1', maxMarks: 80 }] })).json;
    const pdf = (path: string, as = token) => h.app.inject({ method: 'GET', url: path, headers: { 'x-school': h.slug, authorization: `Bearer ${as}` } });
    const all = await pdf(`/v1/exams/${e.id}/admit-cards`);
    expect([all.statusCode, all.rawPayload.subarray(0, 5).toString()]).toEqual([200, '%PDF-']);
    // Where the school keeps the head's signature, it is printed on the head's line; without one the line is signed by hand.
    const images = (b: Buffer) => b.toString('latin1').split('/Subtype /Image').length - 1;
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082', 'hex');
    const { HubService } = await import('../src/school/hub.service.js');
    const school = (await h.registry.query('select id from schools where slug = $1', [h.slug])).rows[0].id;
    const store = await h.app.get(HubService).hub.resolve('storage', school, h.slug);
    await store.adapter.storage!.put(store.ctx, `schools/${h.slug}/signature/fil_headsign/sign.png`, png, 'image/png');
    await h.schoolSql("insert into files (id, kind, owner_id, name, mime, bytes, storage_key, status) values ('fil_headsign', 'logo', 'school', 'sign.png', 'image/png', $1, $2, 'clean') on conflict (id) do nothing",
      [png.length, `schools/${h.slug}/signature/fil_headsign/sign.png`]);
    await h.setSettings({ 'documents.signatureFileId': 'fil_headsign' });
    try {
      expect(images((await pdf(`/v1/exams/${e.id}/admit-cards`)).rawPayload)).toBeGreaterThan(images(all.rawPayload));
    } finally {
      await h.setSettings({ 'documents.signatureFileId': '' });
    }
    const kids = await h.schoolSql<{ id: string; phone: string }>(`select s.id, g.phone from students s join student_guardians sg on sg.student_id = s.id join guardians g on g.id = sg.guardian_id
      where s.class_id = $1 and s.status = 'active' and g.phone is not null order by s.roll_no limit 1`, [classId]);
    const other = (await h.schoolSql<{ id: string }>("select id from students where class_id <> $1 and status = 'active' limit 1", [classId]))[0]!.id;
    const parent = await h.login(kids[0]!.phone);
    const link = await h.call('POST', `/v1/f/exams/${e.id}/admit-card/link?studentId=${kids[0]!.id}`, { token: parent });
    expect(link.status, link.text).toBe(200);
    const doc = await h.app.inject({ method: 'GET', url: link.json.url.replace(/^https?:\/\/[^/]+/, '') });
    expect(doc.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    // Another family's child is not theirs to print.
    expect((await h.call('POST', `/v1/f/exams/${e.id}/admit-card/link?studentId=${other}`, { token: parent })).status).toBeGreaterThanOrEqual(400);
    await h.entitle({ features: { 'exams.admitCards': false } });
    try {
      expect((await pdf(`/v1/exams/${e.id}/admit-cards`)).statusCode).toBe(423);
      expect((await h.call('POST', `/v1/f/exams/${e.id}/admit-card/link?studentId=${kids[0]!.id}`, { token: parent })).status).toBe(423);
    } finally { await h.entitle({ features: {} }); }
    await call('DELETE', `/v1/exams/${e.id}`);
  });

  it('seats a sitting of two classes in the rooms chosen, and says what is missing', async () => {
    const [a] = await subjects();
    const day = addDays(schoolToday(), 31);
    const [c1, c2] = [await h.classId('8 A'), await h.classId('9 A')];
    const name = `Seated ${Date.now()}`;
    const made = (await call('POST', '/v1/exams', { name, kind: 'term', classId: c1, alsoClassIds: [c2], startsOn: day, endsOn: day,
      subjects: [{ subjectId: a, onDate: day, startsAt: '13:30', endsAt: '15:30', room: 'Hall 1', maxMarks: 80 }] })).json;
    expect(made.id).toBeTruthy();
    const n = (await h.schoolSql<{ n: string }>("select count(*) n from students where class_id = any($1) and status = 'active'", [[c1, c2]]))[0]!.n;
    await h.schoolSql("insert into rooms (id, name, capacity) values ('room_seat_s', 'Seat test small', 5), ('room_seat_b', 'Seat test big', 500), ('room_seat_n', 'Seat test bare', null) on conflict do nothing");
    try {
      const opts = (await call('GET', '/v1/exams/seating')).json;
      const sitting = opts.sittings.find((x: { date: string; startsAt: string }) => x.date === day && x.startsAt === '13:30');
      expect([sitting?.students, sitting?.classes]).toEqual([Number(n), ['8 A', '9 A']]);
      const few = await call('POST', '/v1/exams/seating', { date: day, startsAt: '13:30', roomIds: ['room_seat_s'], mix: true });
      expect([few.status, typeof few.json.fields?.roomIds]).toEqual([400, 'string']);
      expect((await call('POST', '/v1/exams/seating', { date: day, startsAt: '13:30', roomIds: ['room_seat_n'], mix: true })).json.fields?.roomIds).toMatch(/Seat test bare/);
      const plan = await h.app.inject({ method: 'POST', url: '/v1/exams/seating', headers: { 'x-school': h.slug, authorization: `Bearer ${token}` }, payload: { date: day, startsAt: '13:30', roomIds: ['room_seat_s', 'room_seat_b'], mix: true } });
      expect([plan.statusCode, plan.rawPayload.subarray(0, 5).toString()]).toEqual([200, '%PDF-']);
      await h.entitle({ features: { 'exams.seating': false } });
      try { expect((await call('GET', '/v1/exams/seating')).status).toBe(423); } finally { await h.entitle({ features: {} }); }
    } finally {
      await h.schoolSql("delete from rooms where id like 'room_seat_%'");
      for (const e of (await call('GET', '/v1/exams')).json.filter((x: { name: string }) => x.name === name)) await call('DELETE', `/v1/exams/${e.id}`);
    }
  });
});


describe('who sets a subject’s homework', () => {
  it('keeps a subject’s homework to its own teacher when the school says so, in the admin and the app alike', async () => {
    const cls = await h.classId('8 A');
    const [{ id: maths }] = await h.schoolSql("select id from subjects where name = 'Mathematics'");
    // A maths teacher of 8 A who is not its class teacher, and a subject of 8 A someone else takes.
    const [{ email, id: mathsTeacher }] = await h.schoolSql('select u.email, u.id from live_slots s join users u on u.id = s.teacher_id join classes c on c.id = s.class_id where s.class_id = $1 and s.subject_id = $2 and c.class_teacher_id is distinct from s.teacher_id limit 1', [cls, maths]);
    const [{ id: other }] = await h.schoolSql('select subject_id id from live_slots where class_id = $1 and subject_id is not null and subject_id not in (select subject_id from live_slots where class_id = $1 and $2 in (teacher_id, cover_teacher_id) and subject_id is not null) limit 1', [cls, mathsTeacher]);
    const [{ email: ctEmail }] = await h.schoolSql('select u.email from classes c join users u on u.id = c.class_teacher_id where c.id = $1', [cls]);
    const teacher = await h.login(email), ct = await h.login(ctEmail);
    const dueOn = addDays(schoolToday(), 2), made: string[] = [];
    const set = async (tok: string, subjectId: string) => { const r = await h.call('POST', '/v1/homework', { token: tok, body: { classId: cls, subjectId, title: `Who sets ${Date.now()}`, dueOn } }); if (r.status === 201) made.push(r.json.id); return r; };
    try {
      expect((await set(teacher, other)).status, 'any teacher of the class, by default').toBe(201);
      expect((await h.call('GET', `/v1/homework/subjects?classId=${cls}`, { token: teacher })).json.mine).toBeNull();
      expect((await h.call('GET', `/v1/f/classes/${cls}/homework-subjects`, { token: teacher })).json.subjects).toBeNull();
      // Every subject the class takes comes with it: a school with no timetable has nowhere else to offer them from.
      expect((await h.call('GET', `/v1/f/classes/${cls}/homework-subjects`, { token: teacher })).json.takes).toContain(other.replace(/^sub_/, ''));
      await h.setSettings({ 'homework.setBy': 'subject' });
      const mine = (await h.call('GET', `/v1/homework/subjects?classId=${cls}`, { token: teacher })).json.mine;
      expect(mine).toContain(maths);
      expect(mine).not.toContain(other);
      const app = (await h.call('GET', `/v1/f/classes/${cls}/homework-subjects`, { token: teacher })).json.subjects;
      expect(app).toContain(maths.replace(/^sub_/, ''));
      const refused = await set(teacher, other);
      expect([refused.status, refused.json.fields?.subjectId]).toEqual([403, 'Choose one of your subjects.']);
      // Nor can they change, grade or delete what another teacher set in a subject that is not theirs.
      expect((await h.call('DELETE', `/v1/homework/${made[0]}`, { token: teacher })).status).toBe(403);
      expect((await h.call('POST', '/v1/f/homework', { token: teacher, body: { classId: cls, subject: other.replace(/^sub_/, ''), title: 'From the app', dueOn } })).status).toBe(403);
      expect((await set(teacher, maths)).status).toBe(201);
      expect((await set(ct, other)).status, 'the class teacher sets any').toBe(201);
      expect((await call('GET', `/v1/homework/subjects?classId=${cls}`)).json.mine, 'someone on every class sets any').toBeNull();
    } finally {
      await h.setSettings({ 'homework.setBy': 'teachers' });
      for (const id of made) await call('DELETE', `/v1/homework/${id}`);
    }
  });
});

describe('holiday homework', () => {
  it('is set for a holiday on the calendar, due after it, kept through a correction and printed as one set', async () => {
    const cls = await h.classId('8 A');
    const [{ id: maths }] = await h.schoolSql("select id from subjects where name = 'Mathematics'");
    const from = addDays(schoolToday(), 10), to = addDays(schoolToday(), 14), id = `evt_hol${Date.now()}`;
    await h.schoolSql("insert into events (id, title, starts_at, ends_at, kind) values ($1, 'Winter break', $2, $3, 'holiday')", [id, schoolInstant(from), schoolInstant(to, '23:59')]);
    const base = { classId: cls, subjectId: maths, title: 'Fractions revision', dueOn: to, breakId: id };
    let hw = '';
    try {
      expect((await call('GET', '/v1/homework/breaks')).json).toContainEqual({ id, name: 'Winter break', startsOn: from, endsOn: to });
      const early = await call('POST', '/v1/homework', base);
      expect([early.status, Object.keys(early.json.fields ?? {})]).toEqual([400, ['dueOn']]);
      expect((await call('POST', '/v1/homework', { ...base, breakId: 'evt_none' })).json.fields?.breakId).toBe('Choose a holiday from the calendar.');
      const made = await call('POST', '/v1/homework', { ...base, dueOn: addDays(to, 1) });
      expect(made.status).toBe(201);
      hw = made.json.id;
      expect([made.json.breakId, made.json.breakName]).toEqual([id, 'Winter break']);
      // A correction that leaves the holiday out keeps it; the set lists only that holiday's work.
      const { breakId: _, ...fix } = base;
      expect((await call('PUT', `/v1/homework/${hw}`, { ...fix, dueOn: addDays(to, 2) })).json.breakName).toBe('Winter break');
      expect((await call('GET', `/v1/homework?classId=${cls}&breakId=${id}`)).json.map((r: any) => r.id)).toEqual([hw]);
      const parent = await h.login(h.people.parentOfTwo.phone);
      const [{ class_id: kidClass }] = await h.schoolSql('select class_id from students where admission_no = $1', [h.people.parentOfTwo.children![0]!.admissionNo]);
      if (kidClass === cls) expect((await h.call('GET', `/v1/f/classes/${cls}/homework`, { token: parent })).json.find((x: any) => x.id === hw)?.breakName).toBe('Winter break');
      else expect((await h.call('GET', `/v1/f/homework/${hw}`, { token: await h.login() })).json.breakName).toBe('Winter break');
      await h.entitle({ features: { 'homework.holiday': false } });
      try {
        expect((await call('GET', '/v1/homework/breaks')).status).toBe(423);
        expect((await call('POST', '/v1/homework', { ...base, dueOn: addDays(to, 1) })).json.fields?.breakId).toBe('Your school does not set holiday homework.');
      } finally { await h.entitle({ features: {} }); }
    } finally {
      if (hw) await call('DELETE', `/v1/homework/${hw}`);
      await h.schoolSql('delete from events where id = $1', [id]);
    }
  });
});

describe('a class’s busy day', () => {
  it('names the homework due and the papers sat on a day, busy past the school’s homework.busyDay or on an exam day', async () => {
    const cls = await h.classId('8 A');
    const [{ id: maths }] = await h.schoolSql("select id from subjects where name = 'Mathematics'");
    const [{ id: sci }] = await h.schoolSql("select id from subjects where name = 'Science'");
    const quiet = addDays(schoolToday(), 40), exam = addDays(schoolToday(), 41);
    const made: string[] = [];
    const e = (await call('POST', '/v1/exams', { name: `Busy ${Date.now()}`, classId: cls, startsOn: exam, endsOn: exam, subjects: [{ subjectId: sci, maxMarks: 20 }] })).json;
    try {
      const day = async (d: string) => (await call('GET', `/v1/homework/day?classId=${cls}&day=${d}`)).json;
      const before = await day(quiet);
      made.push((await call('POST', '/v1/homework', { classId: cls, subjectId: maths, title: 'Busy day sums', dueOn: quiet })).json.id);
      const after = await day(quiet);
      expect(after.homework.length).toBe(before.homework.length + 1);
      expect(after.homework.map((x: any) => x.title)).toContain('Busy day sums');
      await h.setSettings({ 'homework.busyDay': after.homework.length });
      expect((await day(quiet)).busy, 'as much homework as the school counts busy').toBe(true);
      await h.setSettings({ 'homework.busyDay': 0 });
      expect((await day(quiet)).busy, '0: only exam days').toBe(false);
      const onExam = await day(exam);
      expect([onExam.busy, onExam.papers.map((p: any) => p.subjectName)]).toEqual([true, ['Science']]);
      // The app reads the same day, its subjects by key.
      const [{ email }] = await h.schoolSql('select u.email from classes c join users u on u.id = c.class_teacher_id where c.id = $1', [cls]);
      const app = (await h.call('GET', `/v1/f/classes/${cls}/homework-day?day=${exam}`, { token: await h.login(email) })).json;
      expect([app.busy, app.papers]).toEqual([true, [{ subject: sci.replace(/^sub_/, ''), exam: e.name }]]);
      expect((await call('GET', `/v1/homework/day?classId=${cls}&day=someday`)).status).toBe(400);
    } finally {
      await h.setSettings({ 'homework.busyDay': 3 });
      for (const id of made) await call('DELETE', `/v1/homework/${id}`);
      await call('DELETE', `/v1/exams/${e.id}`);
    }
  });
});
