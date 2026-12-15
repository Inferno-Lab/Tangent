import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, schoolToday } from '@tangent/contracts';
import { startHarness, type Harness } from './harness.js';

let h: Harness;
let token: string;
beforeAll(async () => { h = await startHarness(); token = await h.login(); }, 240_000);
afterAll(async () => { await h?.close(); });
const call = (method: string, url: string, body?: object, as = token) => h.call(method as 'GET', url, { token: as, body });

const STRUCTURE = { key: 'upper', name: 'Upper', grades: [10], passPct: 40, graceMarks: 3, graceSubjects: 1, retakeUpTo: 1, minAttendancePct: 0, words: { repeat: 'Detained' },
  parts: [{ key: 'final', name: 'Final paper', max: 80, kinds: ['yf'], how: 'latest' }, { key: 'class', name: 'Class tests', max: 20, kinds: ['yt'], how: 'best', best: 1 }] };

describe('the year’s result', () => {
  it('is worked out from its parts, waits for every mark, goes out once and can be taken back', async () => {
    const classId = await h.classId('10 A');
    const types = (await h.schoolSql<{ value: object[] }>("select value from settings where key = 'exams.types'"))[0]?.value ?? [];
    await h.setSettings({ 'exams.types': [...types, { key: 'yf', name: 'Finals' }, { key: 'yt', name: 'Class test' }], 'exams.structures': [STRUCTURE], 'results.areas': [{ key: 'art', name: 'Art', group: 'Beside the marks', scale: ['A', 'B', 'C'] }, { key: 'self', name: 'In their own words' }] });
    const view = async () => (await call('GET', `/v1/results/year?classId=${classId}`)).json;
    const before = await view();
    expect(before.structured).toBe(true);
    expect(before.releasedAt).toBeNull();
    expect((await call('POST', `/v1/results/year/${classId}/release`)).status).toBe(409);

    const kids = before.students as any[];
    const subjects = [...new Set(kids.flatMap((k) => k.subjects.map((s: any) => s.subjectId)))] as string[];
    const sit = async (kind: string, score: (i: number, j: number) => number) => {
      const day = addDays(schoolToday(), -1);
      const ids: string[] = [];
      for (let at = 0; at < subjects.length; at += 12) ids.push((await call('POST', '/v1/exams', { name: `${kind} exam ${at}`, kind, classId, startsOn: day, endsOn: day, subjects: subjects.slice(at, at + 12).map((subjectId) => ({ subjectId, maxMarks: 50 })) })).json.id);
      for (const id of ids) {
        const m = (await call('GET', `/v1/exams/${id}/marks`)).json;
        const marks = m.students.flatMap((s: any) => m.exam.subjects.filter((x: any) => !s.skips?.includes(x.subjectId)).map((x: any) => {
          const i = kids.findIndex((k) => k.studentId === s.studentId), j = kids[i].subjects.findIndex((y: any) => y.subjectId === x.subjectId);
          const grade = x.grades?.length ? { score: null, grade: x.grades[0] } : { score: score(i, j) };
          return { studentId: s.studentId, subjectId: x.subjectId, absent: false, ...grade };
        }));
        const put = await call('PUT', `/v1/exams/${id}/marks`, { marks });
        expect(put.status, put.text).toBe(200);
        const out = await call('POST', `/v1/exams/${id}/publish`);
        expect(out.status, out.text).toBeLessThan(300);
      }
    };
    // The first student is two marks short in one subject, the second far short in one, the third in two; the rest pass.
    await sit('yf', (i, j) => (i === 0 && j === 0 ? 19 : i === 1 && j === 0 ? 5 : i === 2 && j < 2 ? 5 : 30));
    expect((await view()).students.every((s: any) => s.outcome === 'incomplete')).toBe(true);
    await sit('yt', (i, j) => (i === 0 && j === 0 ? 19 : i === 1 && j === 0 ? 5 : i === 2 && j < 2 ? 5 : 30));
    const now = await view();
    const of = (i: number) => now.students.find((s: any) => s.studentId === kids[i].studentId);
    expect(of(3).outcome).toBe('passed');
    expect(of(3).subjects[0].parts.map((p: any) => p.got)).toEqual([48, 12]);
    // Each term from its own marks: every mark of the fourth student is 60%, all sat yesterday.
    const day = addDays(schoolToday(), -1);
    const spans = await h.schoolSql<{ id: string; on: boolean }>('select id, $1::date between starts_on and ends_on "on" from terms where year_id = (select id from academic_years where current)', [day]);
    expect(Object.keys(of(3).termPcts).sort()).toEqual(spans.map((x) => x.id).sort());
    for (const x of spans) expect(of(3).termPcts[x.id].pct, x.id).toBe(x.on ? 60 : null);
    expect(of(0)).toMatchObject({ outcome: 'grace', outcomeName: 'Passed with grace marks' });
    expect(of(0).subjects[0]).toMatchObject({ grace: 2, pass: true });
    expect([of(1).outcome, of(2).outcome]).toEqual(['retake', 'repeat']);
    // The school's own word for an outcome, the usual one where it has none.
    expect([of(1).outcomeName, of(2).outcomeName, of(3).outcomeName]).toEqual(['To retake the subjects not passed', 'Detained', 'Passed']);

    const term = now.terms[0]?.id ?? null;
    const rate = (area: string, value: string) => call('PUT', '/v1/results/year/areas', { classId, termId: term, ratings: [{ studentId: kids[0].studentId, area, value }] });
    expect((await rate('art', 'Z')).status).toBe(400);
    expect((await rate('music', 'A')).status).toBe(400);
    expect((await rate('art', 'A')).status).toBe(200);
    expect((await rate('', 'Keep it up.')).json.students.find((s: any) => s.studentId === kids[0].studentId)).toMatchObject({ remark: 'Keep it up.', areas: { [term ?? '']: { art: 'A' } } });

    // A class teacher rates their own class from the app and writes each child's remark; another class is not theirs.
    const teacher = await h.login(h.people.classTeacher.email);
    const own = (await h.schoolSql<{ id: string }>('select c.id from classes c join users u on u.id = c.class_teacher_id where lower(u.email) = lower($1) limit 1', [h.people.classTeacher.email]))[0]!.id;
    const other = (await h.schoolSql<{ id: string }>('select id from classes where id <> $1 and coalesce(class_teacher_id, \'\') <> (select class_teacher_id from classes where id = $1) limit 1', [own]))[0]!.id;
    const mine = await call('GET', `/v1/f/classes/${own}/report-areas`, undefined, teacher);
    expect(mine.status, mine.text).toBe(200);
    expect(mine.json.areas.map((a: any) => a.key)).toContain('art');
    expect(Object.keys(mine.json.students[0])).not.toContain('subjects');
    const child = mine.json.students[0].studentId;
    const put = await call('PUT', `/v1/f/classes/${own}/report-areas`, { termId: mine.json.terms[0]?.id ?? null, ratings: [{ studentId: child, area: 'art', value: 'B' }, { studentId: child, area: '', value: 'Reads well.' }] }, teacher);
    expect(put.status, put.text).toBe(200);
    expect(put.json.students.find((x: any) => x.studentId === child)).toMatchObject({ remark: 'Reads well.', areas: { [mine.json.terms[0]?.id ?? '']: { art: 'B' } } });
    expect((await call('GET', `/v1/f/classes/${other}/report-areas`, undefined, teacher)).status).toBe(403);
    expect((await call('PUT', `/v1/f/classes/${other}/report-areas`, { termId: null, ratings: [{ studentId: child, area: '', value: 'x' }] }, teacher)).status).toBe(403);

    const out = await call('POST', `/v1/results/year/${classId}/release`);
    expect(out.status, out.text).toBe(200);
    expect(out.json.results.releasedAt).toBeTruthy();
    // Promotion starts from the results that went out: the detained student stays, the one retaking moves up and is named.
    const preview = (await call('GET', '/v1/year/promotion')).json;
    expect(preview.repeating.map((k: any) => k.id)).toContain(kids[2].studentId);
    expect(preview.retaking.map((k: any) => k.id)).toEqual(expect.arrayContaining([kids[1].studentId]));
    expect(preview.retaking.map((k: any) => k.id)).not.toContain(kids[2].studentId);
    expect((await rate('art', 'B')).status).toBe(423);
    const pdf = await h.app.inject({ method: 'GET', url: `/v1/results/year/${classId}/cards`, headers: { 'x-school': h.slug, authorization: `Bearer ${token}` } });
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');

    // A family reads its own child's, without why the school let anyone sit.
    const phone = (await h.schoolSql<{ phone: string }>('select g.phone from guardians g join student_guardians sg on sg.guardian_id = g.id join users u on u.id = g.user_id where sg.student_id = $1 and g.phone is not null limit 1', [kids[0].studentId]))[0]?.phone;
    if (phone) {
      const parent = await h.login(phone);
      const mine = await call('GET', `/v1/f/results/year?studentId=${kids[0].studentId}`, undefined, parent);
      expect(mine.status, mine.text).toBe(200);
      expect(mine.json[0]).toMatchObject({ outcome: 'grace', outcomeName: 'Passed with grace marks', remark: 'Keep it up.' });
      expect(Object.keys(mine.json[0])).not.toContain('waiver');
      expect((await call('GET', `/v1/f/results/year?studentId=${kids[1].studentId}`, undefined, parent)).status).toBe(403);
      const link = await call('POST', `/v1/f/results/year/${mine.json[0].yearId}/link?studentId=${kids[0].studentId}`, undefined, parent);
      const doc = await h.app.inject({ method: 'GET', url: link.json.url.replace(/^https?:\/\/[^/]+/, '') });
      expect(doc.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    }
    expect((await call('POST', `/v1/results/year/${classId}/take-back`)).json.releasedAt).toBeNull();
    expect((await call('POST', `/v1/results/year/${classId}/take-back`)).status).toBe(409);
  }, 60_000);

  it('counts marked homework where a part names it: each piece by its marks, work not handed in by its day as nothing', async () => {
    const classId = await h.classId('10 A');
    const had = (await h.schoolSql<{ value: object[] }>("select value from settings where key = 'exams.structures'"))[0]?.value ?? [];
    await h.setSettings({ 'exams.structures': [{ key: 'nb', name: 'Notebook', grades: [10], passPct: 0, parts: [{ key: 'nb', name: 'Notebook', max: 10, kinds: ['homework'], how: 'average' }] }] });
    let hw = '';
    try {
      const view = async () => (await call('GET', `/v1/results/year?classId=${classId}`)).json.students as any[];
      const kids = await view();
      const subjectId = kids[0].subjects[0].subjectId as string;
      // This file's own copy of the school: the subject's other homework goes, so the part reads this piece alone.
      await h.schoolSql('delete from homework where class_id = $1 and subject_id = $2', [classId, subjectId]);
      const made = await call('POST', '/v1/homework', { classId, subjectId, title: 'Notebook check', dueOn: schoolToday(), maxMarks: 20 });
      expect(made.status, made.text).toBe(201);
      hw = made.json.id;
      expect((await call('PUT', `/v1/homework/${hw}/marks`, { marks: [{ studentId: kids[0].studentId, handed: true, score: 15 }, { studentId: kids[2].studentId, handed: true }] })).status).toBe(200);
      const got = (list: any[], i: number) => list.find((s) => s.studentId === kids[i].studentId).subjects.find((x: any) => x.subjectId === subjectId)?.parts[0].got;
      // Not due yet: only what is marked counts.
      let now = await view();
      expect([got(now, 0), got(now, 1), got(now, 2)]).toEqual([7.5, null, null]);
      await h.schoolSql('update homework set due_on = $2 where id = $1', [hw, addDays(schoolToday(), -1)]);
      now = await view();
      // Past its day: not handed in counts as nothing; handed in and waiting for marks does not count yet.
      expect([got(now, 0), got(now, 1), got(now, 2)]).toEqual([7.5, 0, null]);
    } finally {
      await h.setSettings({ 'exams.structures': had });
      if (hw) await call('DELETE', `/v1/homework/${hw}`);
    }
  });

  it('says who is short of the attendance asked, and lets one sit with a reason', async () => {
    const classId = await h.classId('10 A');
    await h.setSettings({ 'exams.structures': [{ ...STRUCTURE, minAttendancePct: 100 }] });
    const short = (await call('GET', `/v1/results/year?classId=${classId}`)).json.students.find((s: any) => s.short);
    expect(short).toBeTruthy();
    const let_ = await call('PUT', '/v1/results/year/waivers', { studentId: short.studentId, reason: 'In hospital' });
    expect(let_.json.students.find((s: any) => s.studentId === short.studentId)).toMatchObject({ short: true, waiver: 'In hospital' });
    await h.entitle({ features: { 'exams.hpc': false } });
    try { expect((await call('GET', `/v1/results/year?classId=${classId}`)).json.areas).toEqual([]); } finally { await h.entitle({ features: {} }); }
  });

  it('lets a family ask the school to excuse attendance below the minimum, and the yes lets the student sit', async () => {
    const classId = await h.classId('10 A');
    await h.setSettings({ 'exams.structures': [{ ...STRUCTURE, minAttendancePct: 100 }] });
    const kids = (await call('GET', `/v1/results/year?classId=${classId}`)).json.students as any[];
    const kid = kids.find((s) => s.short && !s.waiver)!;
    expect(kid, 'a student short of 100% and not yet let sit').toBeTruthy();
    const [g] = await h.schoolSql<{ phone: string }>(`select u.phone from student_guardians sg join guardians g on g.id = sg.guardian_id join users u on u.kind = 'guardian' and u.phone = g.phone
      where sg.student_id = $1 limit 1`, [kid.studentId]);
    const parent = await h.login(g!.phone);
    const standing = async () => (await call('GET', `/v1/f/attendance/standing?studentId=${kid.studentId}`, undefined, parent)).json;
    const ask = (reason: string, as = parent) => call('POST', '/v1/f/attendance/standing', { studentId: kid.studentId, reason }, as);
    const first = await standing();
    expect(first).toMatchObject({ minPct: 100, short: true, excused: false, request: null, canAsk: true });
    expect(first.terms.length).toBeGreaterThan(0);
    expect(first.workingDays).toBeGreaterThan(first.present);
    expect((await ask('', parent)).status, 'says why').toBe(400);
    expect((await ask('In hospital', token)).status, 'a parent asks').toBe(403);
    await h.entitle({ features: { 'attendance.condonation': false } });
    try {
      expect((await ask('In hospital')).status, 'the school does not take these requests').toBe(423);
      expect((await standing()).canAsk).toBe(false);
    } finally { await h.entitle({ features: {} }); }
    expect((await ask('In hospital for three weeks')).status).toBe(200);
    expect((await ask('Again')).status, 'asked once').toBe(409);
    const [r] = await h.schoolSql<{ id: string; title: string }>("select id, title from approvals where kind = 'condonation' and status = 'pending' and payload->>'studentId' = $1", [kid.studentId]);
    expect(r!.title).toContain(kid.name);
    const decide = (decision: string) => call('POST', `/v1/approvals/${r!.id}/decision`, { decision, ...(decision === 'reject' ? { note: 'Bring the doctor’s note' } : {}) });
    expect((await decide('approve')).status).toBe(200);
    expect(await standing()).toMatchObject({ excused: true, canAsk: false, request: { status: 'approved' } });
    expect((await call('GET', `/v1/results/year?classId=${classId}`)).json.students.find((s: any) => s.studentId === kid.studentId).waiver).toBe('In hospital for three weeks');
    // Taken back: the student is short again and the request waits for a new decision; declined, the family hears why and may ask again.
    expect((await decide('undo')).status).toBe(200);
    expect(await standing()).toMatchObject({ excused: false, canAsk: false, request: { status: 'pending' } });
    expect((await decide('reject')).status).toBe(200);
    expect(await standing()).toMatchObject({ excused: false, canAsk: true, request: { status: 'rejected', note: 'Bring the doctor’s note' } });
  });

  it('prints a block of a student’s document for the wings it names only', async () => {
    await h.setSettings({ 'classes.wings': [{ key: 'primary', name: 'Primary', grades: [1, 2, 3, 4, 5] }, { key: 'senior', name: 'Senior', grades: [9, 10, 11, 12] }] });
    const { DocumentsService } = await import('../src/school/documents.service.js');
    const { TenantService } = await import('../src/tenancy/tenant.js');
    const docs = h.app.get(DocumentsService) as any;
    const tenant = await h.app.get(TenantService).resolve(h.slug);
    const at = async (grade: number) => (await h.schoolSql<{ id: string }>("select s.id from students s join classes c on c.id = s.class_id where c.grade = $1 and s.status = 'active' limit 1", [grade]))[0]!.id;
    const seen: string[][] = [];
    const lines = docs.lines.bind(docs);
    docs.lines = (...a: unknown[]) => { const out = lines(...a); seen.push(out.map((l: { text: string }) => l.text)); return out; };
    try {
      await docs.renderAll(tenant, 'reportCard', [{ fill: {}, items: [], student: await at(2) }, { fill: {}, items: [], student: await at(10) }, { fill: {}, items: [] }],
        { size: 'A4', blocks: [{ kind: 'text', text: 'For the little ones', wings: ['primary'] }, { kind: 'text', text: 'For everyone' }] });
    } finally { docs.lines = lines; }
    // The primary child gets both, the senior one only what is for everyone, a page of no student (a preview) everything.
    expect(seen.map((x) => x.filter((w) => w.startsWith('For ')))).toEqual([['For the little ones', 'For everyone'], ['For everyone'], ['For the little ones', 'For everyone']]);
  });
});
