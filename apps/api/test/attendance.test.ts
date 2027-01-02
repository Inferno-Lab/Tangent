import { addDays, schoolToday } from '@tangent/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

describe('a morning and an afternoon register', () => {
  it('keeps each half on its own, puts them together where one mark a day is shown, and refuses a half the school does not keep', async () => {
    const date = (await call('GET', '/v1/dashboard')).json.day.date as string;
    const cls = await h.classId('5 B');
    const day = (q = '') => call('GET', `/v1/attendance/day?classId=${cls}&date=${date}${q}`);
    expect((await day('&part=am')).status).toBe(400);
    expect((await day()).json).toMatchObject({ part: 'day', parts: ['day'] });
    await h.setSettings({ 'attendance.registers': 'ampm' });
    try {
      const am = (await day('&part=am')).json;
      expect(am).toMatchObject({ part: 'am', parts: ['am', 'pm'] });
      const [first, second] = am.marks.map((m: any) => m.studentId);
      const mark = (part: string, a: string, b: string) => call('PUT', '/v1/attendance/day', { classId: cls, date, part,
        marks: am.marks.map((m: any) => ({ studentId: m.studentId, status: m.studentId === first ? a : m.studentId === second ? b : 'present' })) });
      expect((await mark('am', 'present', 'absent')).status).toBe(200);
      // The afternoon is still unmarked; the morning's marks stay the morning's.
      expect((await day('&part=pm')).json.submitted).toBe(false);
      expect((await mark('pm', 'absent', 'absent')).status).toBe(200);
      // Each register has an ordinary id, and marking it again keeps that id (and so its marks' links).
      const ids = async () => (await h.schoolSql<{ part: string; id: string }>('select part, id from attendance_sessions where class_id = $1 and date = $2 order by part', [cls, date]));
      const was = await ids();
      expect(was.map((r) => r.part)).toEqual(['am', 'pm']);
      for (const r of was) expect(r.id).toMatch(/^ses_[0-9a-z]{10}$/);
      expect((await mark('am', 'present', 'absent')).status).toBe(200);
      expect(await ids()).toEqual(was);
      expect((await day('&part=am')).json.marks.find((m: any) => m.studentId === first).status).toBe('present');
      // One line a day: present for one half is a half day; absent both halves is absent.
      const record = async (id: string) => (await call('GET', `/v1/students/${id}`)).json.attendance10.at(-1);
      expect(await record(first)).toBe('half_day');
      expect(await record(second)).toBe('absent');
      expect((await call('PUT', '/v1/attendance/day', { classId: cls, date, part: 'day', marks: [{ studentId: first, status: 'present' }] })).status).toBe(400);
    } finally {
      await h.setSettings({ 'attendance.registers': 'day' });
    }
  });
});

describe('persistent absence', () => {
  it('lists students below the school’s limit for the year so far', async () => {
    await h.setSettings({ 'attendance.persistentPct': 99 });
    try {
      const r = (await call('GET', '/v1/reports/attendance-persistent')).json;
      expect(r.columns.map((c: any) => c.key)).toEqual(['student', 'class', 'n', 'missed', 'rate']);
      expect(r.rows.length).toBeGreaterThan(0);
      expect(r.rows.every((x: any) => Number(x.rate.replace('%', '')) < 99)).toBe(true);
    } finally {
      await h.setSettings({ 'attendance.persistentPct': 90 });
    }
  });
});

describe('days the school is closed', () => {
  it('has no roll call on a week the rules close or on a staff day, and the app is told which days those are', async () => {
    const today = (await call('GET', '/v1/dashboard')).json.day.date as string;
    const cls = await h.classId('5 B');
    const roll = async () => {
      const marks = (await call('GET', `/v1/attendance/day?classId=${cls}&date=${today}`)).json.marks ?? [];
      return call('PUT', '/v1/attendance/day', { classId: cls, date: today, marks: marks.map((m: any) => ({ studentId: m.studentId, status: 'present' })) });
    };
    const config = async () => (await call('GET', '/v1/config')).json.closed as string[];
    const day = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(`${today}T00:00:00Z`).getUTCDay()]!;
    const week = String(Math.ceil(Number(today.slice(8)) / 7));
    expect(await config()).not.toContain(today);
    // Today's weekday in today's week of the month (as the 2nd Saturday is to India's schools).
    await h.setSettings({ 'calendar.weeksOffDay': day, 'calendar.weeksOff': [week] });
    try {
      expect((await roll()).status).toBe(400);
      expect(await config()).toContain(today);
    } finally {
      await h.setSettings({ 'calendar.weeksOffDay': '', 'calendar.weeksOff': [] });
    }
    // A staff day: students stay home, so no roll call, and it is said by its name.
    const e = (await call('POST', '/v1/events', { title: 'INSET day', kind: 'staff', audience: 'everyone', startsAt: `${today}T00:00:00.000Z` })).json;
    try {
      const r = await roll();
      expect([r.status, JSON.stringify(r.json)]).toEqual([400, expect.stringContaining('INSET day')]);
      expect(await config()).toContain(today);
      // A school whose students come on staff days.
      await h.setSettings({ 'calendar.studentsAway': [] });
      expect(await config()).not.toContain(today);
    } finally {
      await h.setSettings({ 'calendar.studentsAway': ['staff'] });
      await call('DELETE', `/v1/events/${e.id}`);
    }
  });

  it('lets a teacher correct the last school day after a break longer than the correction window', async () => {
    const teacher = await h.login(h.people.classTeacher.email);
    const as = (method: string, path: string, body?: unknown) => h.call(method, path, { token: teacher, body });
    const me = (await as('GET', '/v1/me')).json.id as string;
    const cls = (await as('GET', '/v1/classes')).json.find((c: any) => c.classTeacherId === me).id as string;
    const save = async (date: string) => {
      const marks = (await as('GET', `/v1/attendance/day?classId=${cls}&date=${date}`)).json.marks;
      return as('PUT', '/v1/attendance/day', { classId: cls, date, marks: marks.map((m: any) => ({ studentId: m.studentId, status: 'present' })) });
    };
    // Five closed days up to today, with two days to correct: the page opens on the day before them. That day's roll may be saved already,
    // which is another rule.
    await h.setSettings({ 'attendance.changeSaved': 'taker' });
    const e = (await call('POST', '/v1/events', { title: 'Winter break', kind: 'holiday', audience: 'everyone', startsAt: `${addDays(schoolToday(), -4)}T06:00:00.000Z`, endsAt: `${schoolToday()}T06:00:00.000Z` })).json;
    try {
      const last = (await as('GET', '/v1/dashboard')).json.day.date as string;
      expect(last < addDays(schoolToday(), -4)).toBe(true);
      const r = await save(last);
      expect([r.status, r.json.message]).toEqual([200, undefined]);
      expect((await save(addDays(last, -3))).json.code, 'older than the window').toBe('locked');
      // The break itself still has no roll call.
      expect((await save(schoolToday())).status).toBe(400);
    } finally {
      await call('DELETE', `/v1/events/${e.id}`);
      await h.setSettings({ 'attendance.changeSaved': 'approver' });
    }
  });
});
