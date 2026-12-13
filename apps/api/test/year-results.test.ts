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

    const out = await call('POST', `/v1/results/year/${classId}/release`);
    expect(out.status, out.text).toBe(200);
    expect(out.json.results.releasedAt).toBeTruthy();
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
});
