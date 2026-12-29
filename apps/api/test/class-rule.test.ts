import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, schoolToday } from '@tangent/contracts';
import { startHarness, type Harness } from './harness.js';

// Which classes a person works with is one rule (support.ts classReach): on the web and in the app, and for a role with every class
// (`classes.all`), as a preschool gives its teachers, whether or not there is a timetable to be found in.
let h: Harness;
let admin: string;
let teacher: string;
let parent: string;
let me: string;
let classes: { id: string; name: string; class_teacher_id: string | null }[];
/** A class this teacher neither teaches nor looks after. */
let other: { id: string; name: string };

beforeAll(async () => {
  h = await startHarness();
  admin = await h.login();
  parent = await h.login(h.people.parentOfTwo.phone);
  me = await h.userId(h.people.classTeacher.email);
  teacher = await h.login(h.people.classTeacher.email);
  classes = await h.schoolSql('select id, name, class_teacher_id from classes order by grade, section');
  const mine = (await h.call('GET', `/v1/f/teachers/${me}/classes`, { token: teacher })).json.map((c: any) => c.id);
  other = classes.find((c) => !mine.includes(c.id))!;
}, 240_000);
afterAll(async () => { await h?.close(); });

const call = (token: string, method: string, path: string, body?: unknown) => h.call(method, path, { token, body });

describe('a teacher of some classes', () => {
  it('reads their day in one answer, for their own classes only', async () => {
    const day = (await call(teacher, 'GET', '/v1/f/teach/day')).json;
    const own = (await call(teacher, 'GET', `/v1/f/teachers/${me}/classes`)).json;
    expect(day.map((d: any) => d.class.id)).toEqual(own.map((c: any) => c.id));
    expect(day.length).toBeLessThan(classes.length);
    expect(day[0].students.length).toBe(day[0].class.studentIds.length);
    expect(day.some((d: any) => d.timetable.length > 0)).toBe(true);
    // Roll call is offered on their own class, not on the others they teach.
    expect(day.filter((d: any) => d.rolls).map((d: any) => d.class.id)).toEqual(classes.filter((c) => c.class_teacher_id === me).map((c) => c.id));
    expect((await call(teacher, 'GET', `/v1/f/classes/${other.id}/students`)).status).toBe(403);
    expect((await call(teacher, 'POST', '/v1/notices', { title: 'Not mine', body: 'A class I do not teach', category: 'general', audience: 'class', classId: other.id })).status).toBe(403);
  });
  it('has their day with a module off, without its part', async () => {
    const was = (await h.registry.query("select entitlement->'modules' m from schools where slug = $1", [h.slug])).rows[0].m as string[];
    await h.entitle({ modules: was.filter((m) => !['timetable', 'exams', 'homework'].includes(m)) });
    try {
      const day = (await call(teacher, 'GET', '/v1/f/teach/day')).json;
      expect(day.length).toBeGreaterThan(0);
      for (const d of day) expect([d.timetable, d.homework, d.marks, d.students.length > 0]).toEqual([[], [], 0, true]);
    } finally {
      await h.entitle({ modules: was });
    }
  });
  it('is the only one who asks for their classes', async () => {
    expect((await call(parent, 'GET', `/v1/f/teachers/${me}/classes`)).status).toBe(403);
    expect((await call(parent, 'GET', '/v1/f/teach/day')).status).toBe(403);
  });
});

describe('a teacher of every class', () => {
  beforeAll(async () => {
    await h.schoolSql(`update roles set permissions = permissions || '["classes.all"]' where key = 'teacher'`);
    teacher = await h.login(h.people.classTeacher.email);
  });
  afterAll(async () => { await h.schoolSql("update roles set permissions = permissions - 'classes.all' where key = 'teacher'"); });

  it('has every class in the app as on the web', async () => {
    const day = (await call(teacher, 'GET', '/v1/f/teach/day')).json;
    expect(day.map((d: any) => d.class.id).sort()).toEqual(classes.map((c) => c.id).sort());
    expect(day.every((d: any) => d.rolls)).toBe(true);
    expect((await call(teacher, 'GET', `/v1/f/classes/${other.id}/students`)).status).toBe(200);
    expect((await call(teacher, 'GET', `/v1/f/attendance/roll?classId=${other.id}&date=${schoolToday()}`)).status).toBe(200);
  });
  it('writes the diary and notices for every class, and adds to its homework', async () => {
    expect((await call(teacher, 'GET', '/v1/f/diary/classes')).json.classes.map((c: any) => c.classId)).toContain(other.id);
    const cat = (await call(teacher, 'GET', '/v1/f/notices/categories')).json[0]?.key ?? 'general';
    const sent = await call(teacher, 'POST', '/v1/f/notices', { title: 'Bring a leaf', body: 'For tomorrow’s activity.', category: cat, audience: 'class', classId: other.id });
    expect(sent.status, sent.text).toBeLessThan(300);
  });
  it('may be written to by any family of the school where it says so', async () => {
    const child = (await h.schoolSql('select s.class_id from students s where s.admission_no = $1', [h.people.parentOfTwo.children![0]!.admissionNo]))[0];
    const someone = (await h.schoolSql(`select u.id from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where r.key = 'teacher' and u.status = 'active'
      and u.id not in (select teacher_id from live_slots where class_id = $1) and u.id <> (select class_teacher_id from classes where id = $1) limit 1`, [child.class_id]))[0].id;
    const ids = async () => (await call(parent, 'GET', '/v1/f/contacts')).json.map((c: any) => c.id);
    expect(await ids()).not.toContain(someone);
    try {
      await h.setSettings({ 'chat.familiesWriteTo': ['classTeacher', 'subjectTeachers', 'anyTeacher'] });
      const all = await ids();
      expect(all).toContain(someone);
      expect(new Set(all).size).toBe(all.length);
    } finally {
      await h.setSettings({ 'chat.familiesWriteTo': ['classTeacher', 'subjectTeachers'] });
    }
  });
});

describe('the roll-call reminder', () => {
  it('reaches a teacher who may take the roll where the class has no class teacher', async () => {
    const cls = classes.find((c) => c.class_teacher_id)!;
    const day = schoolToday();
    await h.schoolSql('update classes set class_teacher_id = null where id = $1', [cls.id]);
    try {
      const { last } = (await h.schoolSql("select max(date)::text last from attendance_sessions where date <= $1", [day]))[0];
      const { classStaff } = await import('../src/school/support.js');
      const t = await h.app.get((await import('../src/tenancy/tenant.js')).TenantService).resolve(h.slug);
      const staff = await classStaff(t, [cls.id], 'attendance.mark');
      expect(staff.some((s) => !s.every), 'its subject teachers').toBe(true);
      expect(last <= addDays(day, 1)).toBe(true);
      const list = (await call(admin, 'POST', '/v1/attendance/remind')).json;
      if (list.classes.includes(cls.name)) expect(list.sent).toBeGreaterThan(0);
    } finally {
      await h.schoolSql('update classes set class_teacher_id = $2 where id = $1', [cls.id, cls.class_teacher_id]);
    }
  });
});
