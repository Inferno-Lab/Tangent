import { schoolToday } from '@tangent/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from './harness.js';

// A school marks only present and absent (Attendance → Settings): lateness is offered nowhere, and leave the office approved is
// written with the mark the school has, without telling the family their child is missing.
let h: Harness;
let admin: string;
let teacher: string;
let parent: string;
let cls: string;
let child: string;
let day: string;
const call = (token: string, method: string, path: string, body?: unknown) => h.call(method, path, { token, body });
const absences = async () => Number((await h.registry.query("select count(*) n from sandbox_messages where school_slug = $1 and body like '%marked%today%'", [h.slug])).rows[0].n);

beforeAll(async () => {
  h = await startHarness();
  day = schoolToday(); // the school's day: its time zone is known once it is up
  admin = await h.login();
  teacher = await h.login(h.people.classTeacher.email);
  parent = await h.login(h.people.parentOfTwo.phone);
  cls = await h.classId('8 A');
  child = (await call(parent, 'GET', '/v1/f/me')).json.childIds?.[0] ?? (await h.schoolSql('select sg.student_id id from student_guardians sg join guardians g on g.id = sg.guardian_id where g.phone = $1 limit 1', [h.people.parentOfTwo.phone]))[0].id;
  await h.setSettings({ 'attendance.statuses': [{ key: 'P', name: 'Here', code: 'H', meaning: 'present' }, { key: 'absent', name: 'Away', code: 'A', meaning: 'absent' }] });
}, 240_000);
afterAll(async () => { await h?.close(); });

describe('a school that marks only present and absent', () => {
  it('has no late arrivals: no tab, and none taken', async () => {
    const tabs = (await call(admin, 'GET', '/v1/shell')).json.menu.flatMap((g: any) => g.pages).find((p: any) => p.href === '/visitors').tabs.map((t: any) => t.key);
    expect(tabs).toContain('passes');
    expect(tabs).not.toContain('late');
    expect((await call(admin, 'POST', '/v1/late-arrivals', { studentId: child, reason: 'Traffic' })).status).toBe(400);
  });
  it('writes approved leave as absent, says the leave was approved, and tells no one the child is missing', async () => {
    const asked = await call(parent, 'POST', '/v1/f/leave', { studentId: child, from: `${day}T00:00:00.000`, to: `${day}T00:00:00.000`, reason: 'Family function' });
    expect(asked.status, asked.text).toBeLessThan(300);
    expect((await call(teacher, 'POST', `/v1/f/leave/${asked.json.id}/review`, { status: 'approved' })).status).toBeLessThan(300);
    const roll = (await call(teacher, 'GET', `/v1/f/attendance/roll?classId=${cls}&date=${day}`)).json;
    expect(roll.marks.find((m: any) => m.studentId === child)).toMatchObject({ status: 'absent', onLeave: true });
    const before = await absences();
    const marks = Object.fromEntries(roll.marks.map((m: any) => [m.studentId, m.status ?? 'P']));
    const saved = await call(teacher, 'POST', '/v1/f/attendance', marks);
    expect(saved.status, saved.text).toBeLessThan(300);
    expect(await absences()).toBe(before);
    expect((await call(parent, 'GET', `/v1/f/students/${child}/attendance`)).json.at(-1)).toMatchObject({ date: day, status: 'absent', label: 'Leave approved' });
    expect((await call(teacher, 'POST', '/v1/f/attendance', { ...marks, [child]: 'late' })).status).toBe(400);
  });
  it('keeps a saved roll as it is: the same roll sent again is taken, a change is the approver’s, unless the school says otherwise', async () => {
    const read = async (as: string) => (await call(as, 'GET', `/v1/f/attendance/roll?classId=${cls}&date=${day}`)).json;
    const roll = await read(teacher);
    expect(roll).toMatchObject({ submitted: true, mayChange: false });
    const marks = Object.fromEntries(roll.marks.map((m: any) => [m.studentId, m.status]));
    const other = Object.keys(marks).find((id) => id !== child)!;
    const turned = { ...marks, [other]: marks[other] === 'P' ? 'absent' : 'P' };
    expect((await call(teacher, 'POST', '/v1/f/attendance', marks)).status).toBeLessThan(300);
    const refused = await call(teacher, 'POST', '/v1/f/attendance', turned);
    expect(refused.status).toBe(423);
    expect(refused.text).toContain('already saved');
    // Left out is a change too.
    expect((await call(teacher, 'PUT', '/v1/attendance/day', { classId: cls, date: day, marks: [{ studentId: other, status: marks[other] }] })).status).toBe(423);
    const day2 = (await call(admin, 'GET', `/v1/attendance/day?classId=${cls}&date=${day}`)).json;
    expect(day2.mayChange).toBe(true);
    expect((await call(admin, 'PUT', '/v1/attendance/day', { classId: cls, date: day, marks: Object.entries(turned).map(([studentId, status]) => ({ studentId, status })) })).status).toBe(200);
    // The vice-principal takes no roll, but approves requests: they correct a saved one and cannot start one.
    const vice = await h.login(h.people.vicePrincipal.email);
    const back = (marksOf: Record<string, unknown>) => ({ classId: cls, date: day, marks: Object.entries(marksOf).map(([studentId, status]) => ({ studentId, status })) });
    expect((await call(vice, 'PUT', '/v1/attendance/day', back(turned))).status).toBe(200);
    const office = await h.login(h.people.office.email);
    expect((await call(office, 'PUT', '/v1/attendance/day', back(marks))).status).toBe(403);
    const [free] = await h.schoolSql<{ id: string; student: string }>("select c.id, min(s.id) student from classes c join students s on s.class_id = c.id and s.status = 'active' where not exists (select 1 from attendance_sessions x where x.class_id = c.id and x.date = $1) group by c.id limit 1", [day]);
    if (free) expect((await call(vice, 'PUT', '/v1/attendance/day', { classId: free.id, date: day, marks: [{ studentId: free.student, status: 'absent' }] })).status).toBe(403);
    await h.setSettings({ 'attendance.changeSaved': 'taker' });
    expect((await read(teacher)).mayChange).toBe(true);
    expect((await call(teacher, 'POST', '/v1/f/attendance', marks)).status).toBeLessThan(300);
    await h.setSettings({ 'attendance.changeSaved': 'approver' });
  });
  it('reports only the marks it uses', async () => {
    const r = (await call(admin, 'GET', `/v1/reports/attendance-class?from=${day}&to=${day}`)).json;
    expect(r.columns.map((c: any) => c.key)).toEqual(['class', 'students', 'days', 'present', 'absent']);
    expect(r.bar.keys.map((k: any) => k.key)).toEqual(['present', 'absent']);
  });
});
