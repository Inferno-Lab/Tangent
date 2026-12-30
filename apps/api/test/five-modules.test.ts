import { readXlsx } from '@tangent/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, schoolInstant, schoolList, schoolToday, DEFAULT_ID_TYPES } from '@tangent/contracts';
import { startHarness, type Harness } from './harness.js';

// The five modules of the one shot: staff attendance and leave, the class diary, parent-teacher meetings, visitors with gate
// passes and pick-up, and certificates. Each is checked on the paths that go wrong, not only the one that works.
let h: Harness;
let admin: string;
let parent: string;
let teacher: string;
let kavita: string;
/** The first child of the parent with two at the school. */
let aarav: string;
let aaravName: string;
beforeAll(async () => {
  h = await startHarness();
  admin = await h.login();
  parent = await h.login(h.people.parentOfTwo.phone);
  teacher = await h.login(h.people.classTeacher.email);
  kavita = await h.userId(h.people.classTeacher.email);
  const child = h.people.parentOfTwo.children![0]!;
  aarav = (await h.schoolSql('select id from students where admission_no = $1', [child.admissionNo]))[0].id;
  aaravName = child.name;
}, 240_000);
afterAll(async () => {
  await h?.close();
});

const today = () => schoolToday(new Date(), 'Asia/Kolkata');
const call = (token: string, method: string, path: string, body?: unknown) => h.call(method, path, { token, body });
const decide = (token: string, id: string, decision: string) => call(token, 'POST', `/v1/approvals/${id}/decision`, { decision, note: '' });
// A certificate is prepared by the office and signed by the head (the starting steps): the head's answer is the one that counts.
const issue = async (id: string) => { await decide(await h.login(h.people.office.email), id, 'approve'); return decide(admin, id, 'approve'); };
const approvalOf = async (kind: string, key: string, value: string) => (await h.schoolSql(`select id from approvals where kind = $1 and payload->>'${key}' = $2 order by created_at desc limit 1`, [kind, value]))[0]?.id as string;

describe('staff attendance', () => {
  it('checks in once inside the window, late after its time, and out; refuses when the office marks or the day is off', async () => {
    await h.setSettings({ 'staffAttendance.from': '00:00', 'staffAttendance.until': '23:59', 'staffAttendance.lateAfter': '00:00', 'staffAttendance.earlyBefore': '23:59', 'staffAttendance.radius': 0 });
    await h.schoolSql('delete from staff_attendance where user_id = $1 and date = $2', [kavita, today()]);
    expect((await call(teacher, 'POST', '/v1/f/staff/check-out')).status).toBe(409);
    const a = await call(teacher, 'POST', '/v1/f/staff/check-in', {});
    expect(a.status).toBe(200);
    expect(a.json.checkIn).toBeTruthy();
    expect(a.json.late).toBe(true);
    // A second press keeps the first time.
    const again = await call(teacher, 'POST', '/v1/f/staff/check-in', {});
    expect(again.json.checkIn).toBe(a.json.checkIn);
    const out = await call(teacher, 'POST', '/v1/f/staff/check-out');
    expect(out.json.checkOut).toBeTruthy();
    expect(out.json.early).toBe(true);
    // A family cannot use it.
    expect((await call(parent, 'GET', '/v1/f/staff/me')).status).toBe(403);
    await h.schoolSql('delete from staff_attendance where user_id = $1 and date = $2', [kavita, today()]);
    await h.setSettings({ 'staffAttendance.checkIn': 'office' });
    expect((await call(teacher, 'POST', '/v1/f/staff/check-in', {})).status).toBe(409);
    await h.setSettings({ 'staffAttendance.checkIn': 'app', 'staffAttendance.from': '23:59' });
    const closed = await call(teacher, 'POST', '/v1/f/staff/check-in', {});
    expect(closed.status).toBe(409);
    expect(closed.json.message).toMatch(/opens at 23:59/);
  });

  it('asks for a location within the radius when the school sets one', async () => {
    await h.setSettings({ 'staffAttendance.from': '00:00', 'staffAttendance.place': '18.5590, 73.7868', 'staffAttendance.radius': 200 });
    await h.schoolSql('delete from staff_attendance where user_id = $1 and date = $2', [kavita, today()]);
    expect((await call(teacher, 'POST', '/v1/f/staff/check-in', {})).status).toBe(400);
    const far = await call(teacher, 'POST', '/v1/f/staff/check-in', { lat: 18.6, lng: 73.79 });
    expect(far.status).toBe(409);
    expect(far.json.message).toMatch(/m from school/);
    // About 280 m out with a phone unsure by 100 m: inside the default allowance, refused where the school counts none.
    const rough = { lat: 18.5615, lng: 73.7868, accuracy: 100 };
    await h.setSettings({ 'staffAttendance.accuracy': 0 });
    expect((await call(teacher, 'POST', '/v1/f/staff/check-in', rough)).status).toBe(409);
    await h.setSettings({ 'staffAttendance.accuracy': 100 });
    expect((await call(teacher, 'POST', '/v1/f/staff/check-in', rough)).status).toBe(200);
    await h.schoolSql('delete from staff_attendance where user_id = $1 and date = $2', [kavita, today()]);
    expect((await call(teacher, 'POST', '/v1/f/staff/check-in', { lat: 18.5595, lng: 73.7870, accuracy: 30 })).status).toBe(200);
    await h.setSettings({ 'staffAttendance.radius': 0 });
  });

  it('checks out at school where it asks, until check-out closes, and not at all where staff do not check out', async () => {
    const near = { lat: 18.5595, lng: 73.7870, accuracy: 30 };
    const fresh = async () => {
      await h.schoolSql('delete from staff_attendance where user_id = $1 and date = $2', [kavita, today()]);
      expect((await call(teacher, 'POST', '/v1/f/staff/check-in', near)).status).toBe(200);
    };
    await h.setSettings({ 'staffAttendance.checkIn': 'app', 'staffAttendance.from': '00:00', 'staffAttendance.until': '23:59', 'staffAttendance.outUntil': '23:59',
      'staffAttendance.place': '18.5590, 73.7868', 'staffAttendance.radius': 200, 'staffAttendance.outAtSchool': true, 'staffAttendance.checkOut': true });
    await fresh();
    const me = (await call(teacher, 'GET', '/v1/f/staff/me')).json;
    expect(me).toMatchObject({ mode: 'app', canCheckOut: true, checksOut: true, needsPlaceOut: true });
    expect((await call(teacher, 'POST', '/v1/f/staff/check-out', {})).status).toBe(400);
    expect((await call(teacher, 'POST', '/v1/f/staff/check-out', { lat: 18.6, lng: 73.79 })).status).toBe(409);
    const out = await call(teacher, 'POST', '/v1/f/staff/check-out', near);
    expect(out.status).toBe(200);
    expect(out.json.checkOut).toBeTruthy();
    expect(out.json.canCheckOut).toBe(false);
    // From anywhere, where the school does not ask for it.
    await h.setSettings({ 'staffAttendance.outAtSchool': false });
    await fresh();
    expect((await call(teacher, 'POST', '/v1/f/staff/check-out', { lat: 18.6, lng: 73.79 })).status).toBe(200);
    // After check-out closes: refused, and the app says why.
    await h.setSettings({ 'staffAttendance.outUntil': '00:00' });
    await fresh();
    const late = await call(teacher, 'POST', '/v1/f/staff/check-out', {});
    expect(late.status).toBe(409);
    expect(late.json.message).toMatch(/Check-out closed at 00:00/);
    // A school where a check-in is the whole day: no check-out.
    await h.setSettings({ 'staffAttendance.outUntil': '23:59', 'staffAttendance.checkOut': false });
    expect((await call(teacher, 'GET', '/v1/f/staff/me')).json).toMatchObject({ canCheckOut: false, checksOut: false, outWhy: '' });
    expect((await call(teacher, 'POST', '/v1/f/staff/check-out', {})).status).toBe(409);
    await h.setSettings({ 'staffAttendance.checkOut': true, 'staffAttendance.radius': 0, 'staffAttendance.outAtSchool': true });
  });

  it('takes the school’s attendance machine’s punches through its connection, by each person’s number on it', async () => {
    // Yesterday's punches, so the day's times are all past whatever time the test runs.
    const day = addDays(today(), -1);
    const other = (await call(admin, 'GET', '/v1/staff')).json.find((s: any) => s.id !== kavita && s.status === 'active');
    expect((await call(admin, 'PATCH', `/v1/staff/${kavita}`, { machineId: '1042' })).status).toBe(200);
    // Two people never share a number.
    const taken = await call(admin, 'PATCH', `/v1/staff/${other.id}`, { machineId: '1042' });
    expect(taken.status).toBe(400);
    expect(taken.json.message).toMatch(/attendance machine/);
    const school = (await h.registry.query('select id from schools where slug = $1', [h.slug])).rows[0].id;
    await h.registry.query(`insert into integration_connections (id, provider, name, scope, school_id, state, settings, hook_token, created_by)
      values ('con_machine', 'attendance-machine', 'Front gate machine', 'school', $1, 'live', $2, 'tok_machine', 'test') on conflict (id) do nothing`,
      [school, JSON.stringify({ format: 'json', listPath: 'punches', personPath: 'id', timePath: 'time' })]);
    const punch = (...p: [string, string][]) => h.call('POST', '/hooks/con_machine/tok_machine', { body: { punches: p.map(([id, time]) => ({ id, time: `${day} ${time}` })) } });
    await h.schoolSql('delete from staff_attendance where user_id = $1 and date = $2', [kavita, day]);
    await h.setSettings({ 'staffAttendance.checkIn': 'device', 'staffAttendance.lateAfter': '08:15', 'staffAttendance.earlyBefore': '14:00', 'staffAttendance.checkOut': true });
    expect((await h.call('POST', '/hooks/con_machine/wrong', { body: { punches: [] } })).status).toBe(404);
    expect((await punch(['1042', '08:02:11'], ['1042', '17:30:00'], ['9999', '08:00:00'])).status).toBe(200);
    const row = async () => (await call(admin, 'GET', `/v1/staff-attendance?date=${day}`)).json.find((r: any) => r.userId === kavita);
    const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
    let r = await row();
    expect([time(r.checkIn), time(r.checkOut), r.late, r.early, r.source]).toEqual(['08:02', '17:30', false, false, 'device']);
    // An earlier punch moves the check-in; the day's last stays the check-out.
    await punch(['1042', '07:50:00']);
    r = await row();
    expect([time(r.checkIn), time(r.checkOut)]).toEqual(['07:50', '17:30']);
    // A punch timed after now (the machine's clock set wrong) is left, and the connection's log says so.
    await h.call('POST', '/hooks/con_machine/tok_machine', { body: { punches: [{ id: '1042', time: `${addDays(today(), 1)} 08:00:00` }] } });
    expect((await call(admin, 'GET', `/v1/staff-attendance?date=${addDays(today(), 1)}`)).json.find((x: any) => x.userId === kavita)?.checkIn ?? null).toBeNull();
    const last = (await h.registry.query("select summary from integration_hook_events where connection_id = 'con_machine' order by at desc limit 1")).rows[0].summary;
    expect(last).toMatch(/0 applied · 1 timed after now/);
    // In the app, the machine records the day: no button.
    expect((await call(teacher, 'GET', '/v1/f/staff/me')).json).toMatchObject({ mode: 'device', canCheckIn: false, canCheckOut: false });
    await h.schoolSql('delete from staff_attendance where user_id = $1 and date = $2', [kavita, today()]);
    expect((await call(teacher, 'POST', '/v1/f/staff/check-in', {})).status).toBe(409);
    // Where the app records days, the machine's punches are not taken.
    await h.setSettings({ 'staffAttendance.checkIn': 'app' });
    await h.schoolSql('delete from staff_attendance where user_id = $1 and date = $2', [kavita, day]);
    await punch(['1042', '08:00:00']);
    expect((await row()).checkIn).toBeNull();
    expect((await h.registry.query("select 1 from integration_hook_events where connection_id = 'con_machine' and summary like '%not on the machine list: 9999%'")).rowCount).toBeGreaterThan(0);
    // The day ends checked in on the app, as the next test reads it.
    expect((await call(teacher, 'POST', '/v1/f/staff/check-in', {})).status).toBe(200);
  });

  it('the office marks a day with the school’s marks, never a day to come, and the month counts it', async () => {
    const day = today();
    expect((await call(admin, 'PUT', `/v1/staff-attendance/${addDays(day, 1)}`, { marks: [{ userId: kavita, status: 'present' }] })).status).toBe(400);
    expect((await call(admin, 'PUT', `/v1/staff-attendance/${day}`, { marks: [{ userId: kavita, status: 'holiday' }] })).status).toBe(400);
    expect((await call(admin, 'PUT', `/v1/staff-attendance/${day}`, { marks: [{ userId: 'usr_nobody', status: 'present' }] })).status).toBe(400);
    expect((await call(admin, 'PUT', `/v1/staff-attendance/${day}`, { marks: [{ userId: kavita, status: 'duty', note: 'Sports meet' }] })).status).toBe(200);
    const row = (await call(admin, 'GET', `/v1/staff-attendance?date=${day}`)).json.find((r: any) => r.userId === kavita);
    expect(row.status).toBe('duty');
    // The check-in time stays when the office changes the mark.
    expect(row.checkIn).toBeTruthy();
    const month = (await call(admin, 'GET', `/v1/staff-attendance/month?month=${day.slice(0, 7)}`)).json.find((r: any) => r.userId === kavita);
    expect(month.present).toBeGreaterThanOrEqual(1);
    const sheet = await call(admin, 'GET', `/v1/staff-attendance/month.xlsx?month=${day.slice(0, 7)}`);
    expect(readXlsx(sheet.raw).flat()).toContain(h.people.classTeacher.name);
    // A teacher without the permission cannot mark.
    expect((await call(teacher, 'PUT', `/v1/staff-attendance/${day}`, { marks: [{ userId: kavita, status: 'present' }] })).status).toBe(403);
  });
});

describe('staff leave', () => {
  // These count days, so the school's holidays (its own calendar, brought in) are taken out of this copy of the school.
  // They also ask up to four months ahead, so this copy's year runs on: late in a year those days would fall after it ends.
  beforeAll(async () => {
    await h.schoolSql("delete from events where kind = 'holiday'");
    await h.schoolSql(`update academic_years set ends_on = greatest(ends_on, date '${addDays(today(), 150)}') where current`);
  });
  const from = () => addDays(today(), 40);
  it('refuses leave that overlaps, runs past the balance, takes half a day of a whole-day type, or falls on closed days', async () => {
    const ask = (b: Record<string, unknown>) => call(teacher, 'POST', '/v1/f/staff/leave', { reason: 'Family', halfDay: null, ...b });
    const a = await ask({ type: 'casual', from: from(), to: addDays(from(), 1) });
    expect(a.status).toBe(200);
    expect(a.json.days).toBe(2);
    expect(a.json.status).toBe('pending');
    expect((await ask({ type: 'casual', from: addDays(from(), 1), to: addDays(from(), 1) })).status).toBe(409);
    expect((await ask({ type: 'casual', from: addDays(from(), 3), to: addDays(from(), 30) })).status).toBe(400);
    expect((await ask({ type: 'earned', from: addDays(from(), 5), to: addDays(from(), 5), halfDay: 'am' })).status).toBe(400);
    expect((await ask({ type: 'nosuch', from: addDays(from(), 5), to: addDays(from(), 5) })).status).toBe(400);
    expect((await ask({ type: 'casual', from: addDays(from(), 5), to: addDays(from(), 3) })).status).toBe(400);
    // Unpaid leave keeps no balance: any number of days.
    expect((await ask({ type: 'unpaid', from: addDays(from(), 10), to: addDays(from(), 20) })).status).toBe(200);
    // Half a day of the same date in the other half is fine.
    expect((await ask({ type: 'sick', from: addDays(from(), 25), to: addDays(from(), 25), halfDay: 'am' })).status).toBe(200);
    expect((await ask({ type: 'sick', from: addDays(from(), 25), to: addDays(from(), 25), halfDay: 'pm' })).status).toBe(200);
    await h.setSettings({ 'calendar.weeklyOff': ['sun', 'mon', 'tue', 'wed', 'thu', 'fri'] });
    const sat = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(from(), 50 + n)).find((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0)!;
    expect((await ask({ type: 'casual', from: sat, to: sat })).status).toBe(400);
    await h.setSettings({ 'calendar.weeklyOff': [] });
  });

  it('is decided by someone else, counts once approved, and approval checks the balance again', async () => {
    const id = (await call(teacher, 'GET', '/v1/f/staff/me')).json.requests.find((r: any) => r.from === from() && r.type === 'casual').id;
    expect((await decide(teacher, id, 'approve')).status).toBe(403);
    expect((await decide(admin, id, 'approve')).status).toBe(200);
    const me = (await call(teacher, 'GET', '/v1/f/staff/me')).json;
    const casual = me.balances.find((b: any) => b.type === 'casual');
    expect(casual.used).toBeGreaterThanOrEqual(2);
    // Ask for everything left, then the office takes a day away: approving it now would go below nothing.
    const left = casual.available;
    const big = await call(teacher, 'POST', '/v1/f/staff/leave', { type: 'casual', from: addDays(from(), 60), to: addDays(from(), 60 + left - 1), reason: '', halfDay: null });
    expect(big.status).toBe(200);
    expect((await call(admin, 'POST', '/v1/staff-leave/adjust', { userId: kavita, type: 'casual', days: -1, note: 'Correction' })).status).toBe(200);
    expect((await call(admin, 'POST', '/v1/staff-leave/adjust', { userId: kavita, type: 'casual', days: 0.3, note: 'Bad' })).status).toBe(400);
    const refused = await decide(admin, big.json.id, 'approve');
    expect(refused.status).toBe(409);
    // Withdrawn by its asker while it waits; approved leave only the office cancels.
    expect((await call(teacher, 'POST', `/v1/f/staff/leave/${big.json.id}/withdraw`)).status).toBe(200);
    expect((await call(teacher, 'POST', `/v1/f/staff/leave/${id}/withdraw`)).status).toBe(409);
    expect((await call(admin, 'POST', `/v1/staff-leave/${id}/cancel`, { note: 'Plans changed' })).status).toBe(200);
    expect((await call(teacher, 'GET', '/v1/f/staff/me')).json.balances.find((b: any) => b.type === 'casual').used).toBe(casual.used - 2);
  });

  it('the office records leave approved at once, and a switched-off module leaves no trace', async () => {
    const r = await call(admin, 'POST', '/v1/staff-leave', { userId: kavita, type: 'sick', from: addDays(today(), 120), to: addDays(today(), 120), halfDay: null, reason: 'Recorded by phone' });
    expect(r.status).toBe(200);
    expect(r.json.status).toBe('approved');
    const mods = (await h.registry.query("select entitlement->'modules' m from schools where slug = $1", [h.slug])).rows[0].m as string[];
    await h.entitle({ modules: mods.filter((m) => m !== 'staffAttendance') });
    expect((await call(teacher, 'GET', '/v1/f/staff/me')).status).toBe(423);
    expect((await call(admin, 'GET', '/v1/staff-leave')).status).toBe(423);
    expect((await call(admin, 'GET', '/v1/approvals?view=waiting')).json.some((a: any) => a.kind === 'staff_leave')).toBe(false);
    await h.entitle({ modules: mods });
    // Leave has its own switch: without it the day is still kept, and nobody is offered or asked for leave.
    await h.entitle({ features: { 'staffAttendance.leave': false } });
    const me = (await call(teacher, 'GET', '/v1/f/staff/me')).json;
    expect([me.types, me.balances, me.requests]).toEqual([[], [], []]);
    expect((await call(teacher, 'POST', '/v1/f/staff/leave', { type: 'sick', from: addDays(today(), 130), to: addDays(today(), 130), halfDay: null, reason: 'Checkup' })).status).toBe(423);
    expect((await call(admin, 'GET', '/v1/approvals?view=waiting')).json.some((a: any) => a.kind === 'staff_leave')).toBe(false);
    await h.entitle({ features: {} });
  });
});

describe('diary', () => {
  it('a teacher writes for her class only; a family reads its own child’s remark and acknowledges', async () => {
    const mine = (await h.schoolSql("select c.id from classes c where c.class_teacher_id = $1 limit 1", [kavita]))[0]?.id;
    const other = (await h.schoolSql('select c.id from classes c where c.class_teacher_id is distinct from $1 and not exists (select 1 from timetable_slots t where t.class_id = c.id and t.teacher_id = $1) limit 1', [kavita]))[0]?.id;
    const kids = await h.schoolSql("select id from students where class_id = $1 and status = 'active' order by roll_no limit 2", [mine]);
    const outsider = (await h.schoolSql("select id from students where class_id = $1 limit 1", [other]))[0].id;
    const base = { classId: mine, date: today(), kind: 'note', subjectId: null, text: 'Bring your library books back on Friday.', fileIds: [] };
    expect((await call(teacher, 'POST', '/v1/f/diary', { ...base, classId: other })).status).toBe(403);
    expect((await call(teacher, 'POST', '/v1/f/diary', { ...base, kind: 'nosuch' })).status).toBe(400);
    expect((await call(teacher, 'POST', '/v1/f/diary', { ...base, remarks: [{ studentId: outsider, text: 'Not mine' }] })).status).toBe(400);
    expect((await call(teacher, 'POST', '/v1/f/diary', { ...base, date: addDays(today(), 60) })).status).toBe(400);
    const mineClasses = (await call(teacher, 'GET', '/v1/f/diary/classes')).json;
    expect(mineClasses.classes.map((c: any) => c.classId)).toContain(mine);
    expect(mineClasses.kinds.map((k: any) => k.key)).toContain('note');
    const e = await call(teacher, 'POST', '/v1/f/diary', { ...base, remarks: [{ studentId: kids[0].id, text: 'Lovely reading today.' }, { studentId: kids[1].id, text: 'Forgot the homework.' }] });
    expect(e.status).toBe(200);
    expect(e.json.remarks).toHaveLength(2);
    expect((await call(parent, 'POST', '/v1/f/diary', base)).status).toBe(403);
    // A family sees only its own child's remark.
    await h.schoolSql("insert into student_guardians (student_id, guardian_id, is_primary) select $1, g.id, false from guardians g join users u on u.id = g.user_id where u.phone = $2 on conflict do nothing", [kids[0].id, h.people.parentOfTwo.phone]);
    const read = await call(parent, 'GET', `/v1/f/diary/student/${kids[0].id}`);
    const entry = read.json.find((x: any) => x.id === e.json.id);
    expect(entry.remark).toBe('Lovely reading today.');
    expect(entry.needsAck).toBe(true);
    expect((await call(parent, 'GET', `/v1/f/diary/student/${outsider}`)).status).toBe(404);
    expect((await call(parent, 'POST', `/v1/f/diary/${e.json.id}/ack`, { studentId: kids[0].id })).status).toBe(200);
    expect((await call(parent, 'POST', `/v1/f/diary/${e.json.id}/ack`, { studentId: kids[0].id })).status).toBe(200);
    expect((await call(parent, 'POST', `/v1/f/diary/${e.json.id}/ack`, { studentId: outsider })).status).toBe(404);
    const acks = (await call(teacher, 'GET', `/v1/diary/${e.json.id}/acks`)).json;
    expect(acks.filter((a: any) => a.at)).toHaveLength(1);
    // Only its writer (or the office) changes it.
    expect((await call(teacher, 'PUT', `/v1/f/diary/${e.json.id}`, { ...base, text: 'Changed.' })).json.text).toBe('Changed.');
    expect((await call(teacher, 'DELETE', `/v1/f/diary/${e.json.id}`)).status).toBe(204);
  });
});

describe('diary pages', () => {
  it('print a class’s year, the school’s rules and each child’s leave and late days, for whoever sees the class', async () => {
    const mine = (await h.schoolSql('select c.id from classes c where c.class_teacher_id = $1 limit 1', [kavita]))[0]?.id;
    const other = (await h.schoolSql('select c.id from classes c where c.class_teacher_id is distinct from $1 and not exists (select 1 from timetable_slots t where t.class_id = c.id and t.teacher_id = $1) limit 1', [kavita]))[0]?.id;
    // The year's days: a holiday over two days for everyone, an event for this class, and one for another class it never shows.
    const on = (await h.schoolSql<{ d: string }>('select (starts_on + 10)::text d from academic_years where current'))[0]!.d;
    await h.schoolSql(`insert into events (id, title, kind, starts_at, ends_at, audience, class_id) values
      ('evt_pages_h', 'Pages holiday', 'holiday', $3, $4, 'everyone', null),
      ('evt_pages_c', 'Pages class day', 'event', $5, null, 'class', $1),
      ('evt_pages_o', 'Pages other class', 'event', $5, null, 'class', $2)`, [mine, other, schoolInstant(on, '09:00'), schoolInstant(addDays(on, 1), '09:00'), schoolInstant(on, '10:00')]);
    await h.setSettings({ 'diary.rules': 'Be in school by 7:50.\n\n  Wear the full uniform on Mondays.  ' });
    const got = await call(teacher, 'GET', `/v1/diary/pages?classId=${mine}`);
    expect(got.status, got.text).toBe(200);
    expect(got.json.rules).toEqual(['Be in school by 7:50.', 'Wear the full uniform on Mondays.']);
    expect(got.json.days.map((d: any) => d.name)).toEqual(expect.arrayContaining(['Pages holiday', 'Pages class day']));
    expect(got.json.days.map((d: any) => d.name)).not.toContain('Pages other class');
    for (const d of got.json.days) expect(d.from <= d.to, d.name).toBe(true);
    // Each child's record is what the register says, from the year's start to today.
    const want = await h.schoolSql<{ name: string; leave: string; late: string }>(
      `select s.name, count(*) filter (where d.status = 'leave')::text leave, count(*) filter (where d.status = 'late')::text late from students s
       left join attendance_days d on d.student_id = s.id and d.class_id = s.class_id and d.date between (select starts_on from academic_years where current) and current_date
       where s.class_id = $1 and s.status = 'active' group by s.id, s.name`, [mine]);
    expect(got.json.students.length).toBe(want.length);
    for (const w of want) {
      const s = got.json.students.find((x: any) => x.name === w.name);
      expect([s.leave.length, s.late.length], w.name).toEqual([Number(w.leave), Number(w.late)]);
    }
    expect(want.some((w) => Number(w.leave) + Number(w.late) > 0)).toBe(true);
    // A teacher sees only their classes; a family never reads the office's pages.
    expect((await call(teacher, 'GET', `/v1/diary/pages?classId=${other}`)).status).toBe(403);
    expect((await call(parent, 'GET', `/v1/diary/pages?classId=${mine}`)).status).toBe(403);
    expect((await call(admin, 'GET', '/v1/diary/pages?classId=nosuch')).status).toBe(404);
    await h.setSettings({ 'diary.rules': '' });
    await h.schoolSql("delete from events where id like 'evt_pages_%'");
  });
});

describe('meeting register', () => {
  it('marks who came, class by class, from the meeting day on, for whoever sees the class', async () => {
    const mine = (await h.schoolSql('select c.id from classes c where c.class_teacher_id = $1 limit 1', [kavita]))[0]?.id;
    const other = (await h.schoolSql('select c.id from classes c where c.class_teacher_id is distinct from $1 and not exists (select 1 from timetable_slots t where t.class_id = c.id and t.teacher_id = $1) limit 1', [kavita]))[0]?.id;
    const made = await call(admin, 'POST', '/v1/meetings', { title: 'Register day', date: await h.openDay(3), from: '09:00', to: '10:00', slotMinutes: 10, gapMinutes: 0, mode: 'inPerson',
      place: '', link: '', classIds: [mine, other], teacherIds: [], closesAt: null, status: 'open' });
    expect(made.status, made.text).toBe(200);
    const id = made.json.id;
    try {
      // A teacher sees the register of their own class only; the head sees every class of the day.
      const reg = (await call(teacher, 'GET', `/v1/meetings/${id}/register`)).json;
      expect([reg.classes.map((c: any) => c.id), reg.classId]).toEqual([[mine], mine]);
      expect(reg.students.length).toBeGreaterThan(1);
      expect(reg.students.every((s: any) => s.came === null)).toBe(true);
      expect((await call(admin, 'GET', `/v1/meetings/${id}/register`)).json.classes.map((c: any) => c.id).sort()).toEqual([mine, other].sort());
      expect((await call(teacher, 'GET', `/v1/meetings/${id}/register?classId=${other}`)).status).toBe(403);
      const [a, b] = reg.students;
      const mark = { classId: mine, rows: [{ studentId: a.studentId, came: true, who: 'mother' }, { studentId: b.studentId, came: false, who: 'kept only for one who came' }] };
      // Not before the day.
      expect((await call(teacher, 'PUT', `/v1/meetings/${id}/register`, mark)).status).toBe(400);
      await h.schoolSql('update meetings set date = $2 where id = $1', [id, today()]);
      const put = await call(teacher, 'PUT', `/v1/meetings/${id}/register`, mark);
      expect(put.status, put.text).toBe(200);
      const got = (sid: string) => put.json.students.find((s: any) => s.studentId === sid);
      expect([got(a.studentId), got(b.studentId)].map((s) => [s.came, s.who])).toEqual([[true, 'mother'], [false, '']]);
      // Who came is one of the school's relationships.
      expect((await call(teacher, 'PUT', `/v1/meetings/${id}/register`, { classId: mine, rows: [{ studentId: a.studentId, came: true, who: 'the neighbour' }] })).status).toBe(400);
      // Another class's child is refused; unmarked again, a child has no mark.
      const outsider = (await h.schoolSql("select id from students where class_id = $1 and status = 'active' limit 1", [other]))[0].id;
      expect((await call(teacher, 'PUT', `/v1/meetings/${id}/register`, { classId: mine, rows: [{ studentId: outsider, came: true }] })).status).toBe(400);
      const undone = await call(teacher, 'PUT', `/v1/meetings/${id}/register`, { classId: mine, rows: [{ studentId: a.studentId, came: null }] });
      expect(undone.json.students.find((s: any) => s.studentId === a.studentId).came).toBeNull();
      // A school without the register has no such route.
      await h.entitle({ features: { 'ptm.register': false } });
      expect((await call(admin, 'GET', `/v1/meetings/${id}/register`)).status).toBe(423);
    } finally {
      await h.entitle({ features: {} });
      await call(admin, 'DELETE', `/v1/meetings/${id}`);
    }
  });
});

describe('parent-teacher meetings', () => {
  it('families book one time per teacher per child, never two at once, and the day stays once booked', async () => {
    const kids = await h.schoolSql(
      "select s.id, s.class_id from students s join student_guardians sg on sg.student_id = s.id join guardians g on g.id = sg.guardian_id join users u on u.id = g.user_id where u.phone = $1 and s.status = 'active' order by s.id", [h.people.parentOfTwo.phone]);
    const classes = [...new Set(kids.map((k: any) => k.class_id))];
    const day = await h.openDay(3);
    const m = { title: 'Mid-term meeting', date: day, from: '09:00', to: '10:00', slotMinutes: 10, gapMinutes: 0, mode: 'either', place: 'Hall', link: '', classIds: classes, teacherIds: [], closesAt: null, status: 'open' };
    expect((await call(teacher, 'POST', '/v1/meetings', m)).status).toBe(403);
    expect((await call(admin, 'POST', '/v1/meetings', { ...m, to: '09:05' })).status).toBe(400);
    expect((await call(admin, 'POST', '/v1/meetings', { ...m, date: addDays(today(), -1) })).status).toBe(400);
    const made = await call(admin, 'POST', '/v1/meetings', m);
    expect(made.status).toBe(200);
    expect(made.json.slots).toBeGreaterThanOrEqual(6);
    const list = (await call(parent, 'GET', '/v1/f/meetings')).json.find((x: any) => x.id === made.json.id);
    const first = list.children[0];
    const slot = first.teachers[0].slots[0];
    expect((await call(parent, 'POST', '/v1/f/meetings/book', { slotId: slot.id, studentId: first.studentId })).status).toBe(400);
    const booked = await call(parent, 'POST', '/v1/f/meetings/book', { slotId: slot.id, studentId: first.studentId, mode: 'inPerson' });
    expect(booked.status).toBe(200);
    expect((await call(parent, 'POST', '/v1/f/meetings/book', { slotId: first.teachers[0].slots[1].id, studentId: first.studentId, mode: 'inPerson' })).status).toBe(409);
    // The office cannot give the same time to another child.
    const other = (await h.schoolSql("select id from students where class_id = (select class_id from students where id = $1) and id <> all($2) and status = 'active' limit 1", [first.studentId, kids.map((k: any) => k.id)]))[0].id;
    expect((await call(admin, 'POST', '/v1/meetings/book', { slotId: slot.id, studentId: other, mode: 'inPerson' })).status).toBe(409);
    // The second child, with another teacher at the same time: one family cannot be in two rooms.
    const second = list.children.find((c: any) => c.studentId !== first.studentId && c.teachers[0]?.teacherId !== first.teachers[0].teacherId);
    if (second) {
      const same = second.teachers[0].slots.find((s: any) => s.startsAt === slot.startsAt);
      expect((await call(parent, 'POST', '/v1/f/meetings/book', { slotId: same.id, studentId: second.studentId, mode: 'online' })).status).toBe(409);
    }
    expect((await call(admin, 'PUT', `/v1/meetings/${made.json.id}`, { ...m, from: '09:30' })).status).toBe(409);
    expect((await call(admin, 'PUT', `/v1/meetings/${made.json.id}`, { ...m, place: 'Library' })).status).toBe(200);
    // The family cancels; the teacher closes a time; a closed time cannot be booked.
    expect((await call(parent, 'POST', `/v1/f/meetings/slots/${slot.id}/cancel`)).status).toBe(200);
    const tToken = await h.login((await h.schoolSql('select email from users where id = $1', [first.teachers[0].teacherId]))[0].email);
    expect((await call(tToken, 'PATCH', `/v1/f/meetings/slots/${slot.id}`, { closed: true })).status).toBe(200);
    // The head, who oversees every class, sees every teacher's times; a teacher sees their own.
    await h.schoolSql(`update roles set permissions = permissions - 'meetings.manage' where key = 'principal'`);
    const head = await h.login(h.people.principal.email);
    expect((await call(head, 'GET', `/v1/meetings/${made.json.id}/slots`)).json).toHaveLength(made.json.slots);
    await h.schoolSql(`update roles set permissions = permissions || '["meetings.manage"]' where key = 'principal'`);
    const own = await call(tToken, 'GET', `/v1/meetings/${made.json.id}/slots`);
    if (own.status === 200) expect(own.json.every((x: { teacherId: string }) => x.teacherId === first.teachers[0].teacherId)).toBe(true);
    expect((await call(parent, 'POST', '/v1/f/meetings/book', { slotId: slot.id, studentId: first.studentId, mode: 'inPerson' })).status).toBe(409);
    expect((await call(parent, 'PATCH', `/v1/f/meetings/slots/${slot.id}`, { closed: false })).status).toBe(403);
  });
});

describe('visitors, gate passes and pick-up', () => {
  // The plain flow first: the India pack asks for a visitor's photo and document and named people at pick-up, tested on their own below.
  const PLAIN = { 'visitors.require': [], 'visitors.pickupNamedOnly': false, 'visitors.pickupPhoto': false };
  beforeAll(() => h.setSettings(PLAIN));
  it('signs a visitor in with a badge and out once; an invitation waits for its day and, where asked, for approval', async () => {
    const v = await call(admin, 'POST', '/v1/visitors', { name: 'Grace Lin', phone: '', purpose: 'meeting', hostId: kavita, expectedOn: null });
    expect(v.status).toBe(200);
    expect(v.json.state).toBe('in');
    expect(v.json.badgeNo).toMatch(/^VIS-\d{4}-\d{4}$/);
    expect((await call(admin, 'POST', '/v1/visitors', { name: 'X Y', purpose: 'nosuch', expectedOn: null })).status).toBe(400);
    expect((await call(admin, 'POST', `/v1/visitors/${v.json.id}/out`)).status).toBe(200);
    expect((await call(admin, 'POST', `/v1/visitors/${v.json.id}/out`)).status).toBe(409);
    expect((await call(admin, 'GET', `/v1/visitors/${v.json.id}/badge.pdf`)).headers['content-type']).toContain('pdf');
    const inv = await call(admin, 'POST', '/v1/visitors', { name: 'Omar Haddad', purpose: 'interview', hostId: kavita, expectedOn: addDays(today(), 2) });
    expect(inv.json.state).toBe('invited');
    expect((await call(admin, 'POST', '/v1/visitors/code', { code: inv.json.code })).json.id).toBe(inv.json.id);
    expect((await call(admin, 'POST', `/v1/visitors/${inv.json.id}/in`)).status).toBe(409);
    await h.setSettings({ 'visitors.invitesNeedApproval': true });
    const asked = await call(teacher, 'POST', '/v1/f/visitors', { name: 'Ken Ito', purpose: 'meeting', expectedOn: addDays(today(), 1) });
    expect(asked.json.state).toBe('pending');
    expect((await call(admin, 'POST', `/v1/visitors/${asked.json.id}/in`)).status).toBe(409);
    const aid = (await h.schoolSql("select id from approvals where kind = 'visitor' and subject_ref = $1", [asked.json.id]))[0].id;
    expect((await decide(admin, aid, 'approve')).status).toBe(200);
    const mine = (await call(teacher, 'GET', '/v1/f/visitors')).json;
    expect(mine.visitors.find((x: any) => x.id === asked.json.id).state).toBe('invited');
    expect(mine.purposes.map((p: any) => p.key)).toContain('meeting');
    expect((await call(teacher, 'POST', '/v1/f/visitors', { name: 'No Day', purpose: 'meeting', expectedOn: null })).status).toBe(400);
    await h.setSettings({ 'visitors.invitesNeedApproval': false });
  });

  it('a child leaves early only on an approved pass, the school’s own pass waits for the family, and pick-up needs the code', async () => {
    const leaveAt = new Date(Date.now() + 3 * 3600_000).toISOString();
    const p = await call(parent, 'POST', '/v1/f/gate-pass', { studentId: aarav, leaveAt, reason: 'Dentist', collector: 'Mother', pickupId: null, returns: false });
    expect(p.status).toBe(200);
    expect(p.json.state).toBe('pending');
    expect((await call(parent, 'POST', '/v1/f/gate-pass', { studentId: aarav, leaveAt, reason: 'Again', collector: 'Mother' })).status).toBe(409);
    expect((await call(parent, 'POST', '/v1/f/gate-pass', { studentId: 'stu_nobody', leaveAt, reason: 'x y z', collector: 'Me' })).status).toBe(404);
    expect((await call(admin, 'POST', `/v1/gate-passes/${p.json.id}/out`)).status).toBe(409);
    // An early pick-up waits for the child's class teacher (the starting steps): not the principal's to decide, the teacher's.
    const passApproval = await approvalOf('gate_pass', 'passId', p.json.id);
    expect((await decide(admin, passApproval, 'approve')).status).toBe(403);
    expect((await call(teacher, 'POST', `/v1/f/requests/${passApproval}/decision`, { decision: 'approve' })).status).toBe(200);
    const out = await call(admin, 'POST', `/v1/gate-passes/${p.json.id}/out`);
    expect(out.json.state).toBe('left');
    expect(out.json.number).toMatch(/^GP-/);
    expect((await call(parent, 'POST', `/v1/f/gate-pass/${p.json.id}/cancel`)).status).toBe(409);
    // The school asks; the family answers first.
    const s = await call(admin, 'POST', '/v1/gate-passes', { studentId: aarav, leaveAt: new Date(Date.now() + 26 * 3600_000).toISOString(), reason: 'Unwell in class', collector: 'Father' });
    expect(s.json.state).toBe('consent');
    expect((await call(teacher, 'POST', `/v1/f/gate-pass/${s.json.id}/consent`, { yes: true })).status).toBe(403);
    expect((await call(parent, 'POST', `/v1/f/gate-pass/${s.json.id}/consent`, { yes: true })).json.state).toBe('pending');
    expect((await call(parent, 'POST', `/v1/f/gate-pass/${s.json.id}/consent`, { yes: true })).status).toBe(409);
    // Pick-up: the family's code for today, checked at the gate.
    const mine = (await call(parent, 'GET', '/v1/f/gate-pass')).json;
    expect(mine.code).toMatch(/^\d{6}$/);
    expect((await call(parent, 'GET', '/v1/f/gate-pass')).json.code).toBe(mine.code);
    const checked = await call(admin, 'POST', '/v1/pickup/check', { code: `TP:${mine.code}` });
    expect(checked.json.students.map((x: any) => x.id)).toContain(aarav);
    expect((await call(admin, 'POST', '/v1/pickup/check', { code: '000000' === mine.code ? '000001' : '000000' })).status).toBe(404);
    expect((await call(admin, 'POST', '/v1/pickup', { studentId: aarav, name: 'Uncle', code: '' })).status).toBe(400);
    expect((await call(admin, 'POST', '/v1/pickup', { studentId: aarav, name: 'Uncle', code: mine.code === '123456' ? '654321' : '123456' })).status).toBe(400);
    expect((await call(admin, 'POST', '/v1/pickup', { studentId: aarav, name: 'Uncle', code: mine.code })).status).toBe(200);
    const named = await call(parent, 'POST', '/v1/f/pickup-people', { studentIds: [aarav], name: 'Sam Rivera', relation: 'Neighbour', phone: '' });
    expect(named.json.some((x: any) => x.name === 'Sam Rivera')).toBe(true);
    expect((await call(parent, 'POST', '/v1/f/pickup-people', { studentIds: ['stu_nobody'], name: 'Sam Rivera', relation: 'Neighbour' })).status).toBe(404);
    // Leaving early and who collects are switched on their own: the family's page holds what the school kept.
    await h.entitle({ features: { 'visitors.pickup': false } });
    const passesOnly = (await call(parent, 'GET', '/v1/f/gate-pass')).json;
    expect([passesOnly.code, passesOnly.people, passesOnly.passes.length > 0]).toEqual([null, [], true]);
    await h.entitle({ features: { 'visitors.gatePass': false } });
    const pickupOnly = (await call(parent, 'GET', '/v1/f/gate-pass')).json;
    expect([pickupOnly.code, pickupOnly.people.length > 0, pickupOnly.passes]).toEqual([mine.code, true, []]);
    await h.entitle({ features: {} });
  });

  it('asks for what the school requires: a visitor’s photo and document, and only named people, with photos, at pick-up', async () => {
    await h.setSettings({ 'visitors.require': ['photo', 'id'], 'visitors.pickupNamedOnly': true, 'visitors.pickupPhoto': true });
    try {
      // At the desk: not in without the photo and the document; an invitation waits for them when they arrive.
      const bare = await call(admin, 'POST', '/v1/visitors', { name: 'Asha Rao', purpose: 'meeting', expectedOn: null });
      expect(bare.status).toBe(400);
      expect(Object.keys(bare.json.fields).sort()).toEqual(['idNumber', 'idType', 'photoFileId']);
      const inv = await call(admin, 'POST', '/v1/visitors', { name: 'Asha Rao', purpose: 'meeting', expectedOn: today() });
      expect(inv.json.state).toBe('invited');
      expect((await call(admin, 'POST', `/v1/visitors/${inv.json.id}/in`)).status).toBe(400);
      // The school's documents as the server reads them (a pack's names become keys).
      const raw = (await h.schoolSql("select value from settings where key = 'visitors.idTypes'"))[0]?.value ?? DEFAULT_ID_TYPES;
      const ids = schoolList(DEFAULT_ID_TYPES).parse(raw).map((x) => x.key);
      const photo = (await h.schoolSql("insert into files (id, kind, owner_id, name, mime, bytes, storage_key, status) values ('fil_visreq', 'visitor_photo', 'x', 'a.jpg', 'image/jpeg', 1, 'k', 'clean') returning id"))[0].id;
      const saved = await call(admin, 'PUT', `/v1/visitors/${inv.json.id}`, { name: 'Asha Rao', purpose: 'meeting', idType: ids[0], idNumber: '1234', photoFileId: photo, expectedOn: today() });
      expect(saved.status, saved.text).toBe(200);
      const went = await call(admin, 'POST', `/v1/visitors/${inv.json.id}/in`);
      expect(went.json.state, went.text).toBe('in');
      // Pick-up: a family's code alone is not enough, and a person is named with a photo.
      const mine = (await call(parent, 'GET', '/v1/f/gate-pass')).json;
      expect(mine.photoRequired).toBe(true);
      const nope = await call(admin, 'POST', '/v1/pickup', { studentId: aarav, name: 'Uncle', code: mine.code });
      expect([nope.status, Object.keys(nope.json.fields ?? {})]).toEqual([400, ['pickupId']]);
      const noPhoto = await call(parent, 'POST', '/v1/f/pickup-people', { studentIds: [aarav], name: 'Rina Shah', relation: 'Aunt' });
      expect([noPhoto.status, Object.keys(noPhoto.json.fields ?? {})]).toEqual([400, ['photoFileId']]);
    } finally {
      await h.setSettings(PLAIN);
    }
  });

  it('writes a late arrival once a day and lists everyone on site', async () => {
    const st = (await h.schoolSql("select id from students where status = 'active' and id <> $1 order by id limit 1", [aarav]))[0].id;
    expect((await call(admin, 'POST', '/v1/late-arrivals', { studentId: st, reason: 'Traffic' })).status).toBe(200);
    expect((await call(admin, 'POST', '/v1/late-arrivals', { studentId: st, reason: 'Again' })).status).toBe(409);
    expect((await call(admin, 'POST', '/v1/late-arrivals', { studentId: st, at: new Date(Date.now() - 3 * 86_400_000).toISOString() })).status).toBe(400);
    const roll = (await call(admin, 'GET', '/v1/visitors/roll-call')).json;
    expect(roll.students.length).toBeGreaterThan(0);
    expect(roll.students.map((x: any) => x.id)).not.toContain(aarav);
    expect((await call(admin, 'GET', '/v1/visitors/roll-call.pdf')).headers['content-type']).toContain('pdf');
    expect((await call(parent, 'GET', '/v1/visitors/roll-call')).status).toBe(403);
  });

  it('turns an absence into a late arrival by what the school’s marks mean, whatever it calls them', async () => {
    const was = (await h.schoolSql("select value from settings where key = 'attendance.statuses'"))[0]?.value ?? null;
    const [st] = await h.schoolSql("select id, class_id from students where status = 'active' and id <> $1 and id not in (select student_id from late_arrivals) order by id limit 1", [aarav]);
    const day = today();
    try {
      await h.setSettings({ 'attendance.statuses': [{ key: 'P', name: 'Present', short: 'P', meaning: 'present' }, { key: 'A', name: 'Absent', short: 'A', meaning: 'absent' }, { key: 'T', name: 'Tardy', short: 'T', meaning: 'late' }] });
      await h.schoolSql("insert into attendance_sessions (id, class_id, date, part, submitted_at) values ('ses_late', $1, $2, 'day', now()) on conflict (class_id, date, part) do nothing", [st.class_id, day]);
      await h.schoolSql(`insert into attendance_marks (session_id, student_id, status, code) select id, $1, 'absent', 'A' from attendance_sessions where class_id = $2 and date = $3
        on conflict (session_id, student_id) do update set status = 'absent', code = 'A'`, [st.id, st.class_id, day]);
      expect((await call(admin, 'POST', '/v1/late-arrivals', { studentId: st.id, reason: 'Traffic' })).status).toBe(200);
      expect(await h.schoolSql('select m.status, m.code from attendance_marks m join attendance_sessions x on x.id = m.session_id where m.student_id = $1 and x.date = $2', [st.id, day])).toEqual([{ status: 'late', code: 'T' }]);
    } finally {
      await h.schoolSql("delete from attendance_sessions where id = 'ses_late'");
      if (was) await h.setSettings({ 'attendance.statuses': was });
      else await h.schoolSql("delete from settings where key = 'attendance.statuses'");
    }
  });
});

describe('event results', () => {
  it('keeps who took part and who won, counts each house’s places, and asks for their certificates', async () => {
    const kids = await h.schoolSql("select id, name, house from students where status = 'active' and house is not null order by house, name limit 4");
    const made = await call(admin, 'POST', '/v1/events', { title: 'Sports Day', kind: 'event', audience: 'staff', startsAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect(made.status, made.text).toBe(201);
    const id = made.json.id;
    try {
      const rows = [{ studentId: kids[0].id, item: '100 m race', place: 1 }, { studentId: kids[1].id, item: '100 m race', place: 2 }, { studentId: kids[2].id, item: 'Long jump', place: 1 },
        { studentId: kids[3].id, item: 'Long jump', place: null }];
      expect((await call(teacher, 'PUT', `/v1/events/${id}/results`, { rows })).status).toBe(403);
      expect((await call(admin, 'PUT', `/v1/events/${id}/results`, { rows: [rows[0], rows[0]] })).status).toBe(400);
      const put = await call(admin, 'PUT', `/v1/events/${id}/results`, { rows });
      expect(put.status, put.text).toBe(200);
      expect(put.json.entries.length).toBe(4);
      // Each house's places: firsts, seconds, thirds.
      const want = new Map<string, number[]>();
      rows.forEach((r, i) => { const p = want.get(kids[i].house) ?? [0, 0, 0]; if (r.place) p[r.place - 1] += 1; want.set(kids[i].house, p); });
      expect(Object.fromEntries(put.json.houses.map((x: any) => [x.house, x.places]))).toEqual(Object.fromEntries(want));
      expect(put.json.houses[0].places[0]).toBeGreaterThanOrEqual(put.json.houses.at(-1).places[0]);
      // A changed place keeps the entry; one left out goes.
      const again = await call(admin, 'PUT', `/v1/events/${id}/results`, { rows: [{ ...rows[0], place: 3 }, rows[1], rows[2]] });
      const first = put.json.entries.find((e: any) => e.studentId === kids[0].id);
      expect(again.json.entries.find((e: any) => e.studentId === kids[0].id)).toMatchObject({ id: first.id, place: 3 });
      expect(again.json.entries.length).toBe(3);
      // Certificates go through the school's certificate steps, one per entry, never twice.
      const entries = again.json.entries.map((e: any) => ({ entryId: e.id, purpose: `${e.item}, Sports Day` }));
      expect((await call(admin, 'POST', `/v1/events/${id}/certificates`, { type: 'no-such', rows: entries })).status).toBe(400);
      const asked = await call(admin, 'POST', `/v1/events/${id}/certificates`, { type: 'participation', rows: entries });
      expect(asked.status, asked.text).toBe(200);
      expect(asked.json).toEqual({ asked: 3, skipped: [] });
      const after = (await call(admin, 'GET', `/v1/events/${id}/results`)).json.entries.filter((e: any) => e.certificateId);
      expect(after.length).toBe(asked.json.asked);
      expect(after.every((e: any) => e.certificateState === 'pending')).toBe(true);
      expect((await call(admin, 'POST', `/v1/events/${id}/certificates`, { type: 'participation', rows: entries })).json).toEqual({ asked: 0, skipped: [] });
      // Whoever does not ask for certificates cannot ask through an event.
      expect((await call(teacher, 'POST', `/v1/events/${id}/certificates`, { type: 'participation', rows: entries })).status).toBe(403);
      // The teacher reads the results; a school without them has no such route.
      expect((await call(teacher, 'GET', `/v1/events/${id}/results`)).status).toBe(200);
      await h.entitle({ features: { 'events.results': false } });
      expect((await call(admin, 'GET', `/v1/events/${id}/results`)).status).toBe(423);
    } finally {
      await h.entitle({ features: {} });
      await h.schoolSql("delete from approvals where kind = 'certificate' and payload->>'certificateId' in (select certificate_id from event_entries where event_id = $1)", [id]);
      await h.schoolSql('delete from certificates where id in (select certificate_id from event_entries where event_id = $1)', [id]);
      await call(admin, 'DELETE', `/v1/events/${id}`);
    }
  });
});

describe('certificates', () => {
  it('a family asks, the school issues it with a number and a QR page, and can revoke it', async () => {
    const mine = (await call(parent, 'GET', '/v1/f/certificates')).json;
    expect(mine.types.map((x: any) => x.key)).not.toContain('participation');
    const r = await call(parent, 'POST', '/v1/f/certificates', { type: 'bonafide', studentId: aarav, purpose: 'a bank account' });
    expect(r.status).toBe(200);
    expect((await call(parent, 'POST', '/v1/f/certificates', { type: 'bonafide', studentId: aarav, purpose: 'again' })).status).toBe(409);
    expect((await call(parent, 'POST', '/v1/f/certificates', { type: 'participation', studentId: aarav })).status).toBe(400);
    expect((await call(parent, 'GET', `/v1/f/certificates/${r.json.id}/certificate.pdf`)).status).toBe(409);
    // The office prepares it before the head signs: the head cannot sign it first.
    expect((await decide(admin, await approvalOf('certificate', 'certificateId', r.json.id), 'approve')).status).toBe(403);
    expect((await issue(await approvalOf('certificate', 'certificateId', r.json.id))).status).toBe(200);
    const issued = (await call(parent, 'GET', '/v1/f/certificates')).json.certificates.find((c: any) => c.id === r.json.id);
    expect(issued.state).toBe('issued');
    expect(issued.number).toMatch(/^CERT-\d{4}-\d{4}$/);
    const file = await call(parent, 'GET', `/v1/f/certificates/${r.json.id}/certificate.pdf`);
    expect(file.headers['content-type']).toContain('pdf');
    // The phone opens it outside the app from a ten-minute link, as receipts are.
    const link = await call(parent, 'POST', `/v1/f/certificates/${r.json.id}/link`, {});
    const opened = await h.call('GET', new URL(link.json.url).pathname);
    expect(opened.headers['content-type']).toContain('pdf');
    const token = (await h.schoolSql('select token from certificates where id = $1', [r.json.id]))[0].token;
    const check = await h.call('GET', `/v1/certificates/verify/${token}`);
    expect(check.json.genuine).toBe(true);
    expect(check.json.student).toBe(aaravName);
    expect((await h.call('GET', '/v1/certificates/verify/not-a-real-token-at-all')).json.genuine).toBe(false);
    expect((await call(admin, 'POST', `/v1/certificates/${r.json.id}/revoke`, { note: '' })).status).toBe(400);
    expect((await call(admin, 'POST', `/v1/certificates/${r.json.id}/revoke`, { note: 'Issued in error' })).status).toBe(200);
    const after = await h.call('GET', `/v1/certificates/verify/${token}`);
    expect(after.json).toMatchObject({ genuine: false, revoked: true });
  });

  it('waits for its fee and, where asked, for nothing to be owed; a cancelled request drops its unpaid fee', async () => {
    const types = (await call(admin, 'GET', '/v1/certificates/types')).json;
    await h.setSettings({ 'certificates.types': types.map((x: any) => (x.key === 'character' ? { ...x, fee: 150 } : x)) });
    const c = await call(admin, 'POST', '/v1/certificates', { type: 'character', studentId: aarav, purpose: '' });
    expect(c.json.feeDue).toBeGreaterThan(0);
    const aid = await approvalOf('certificate', 'certificateId', c.json.id);
    // The office asked, so someone else decides; the fee is still owed.
    const meera = await h.login(h.people.vicePrincipal.email);
    const refused = await decide(meera === admin ? admin : meera, aid, 'approve');
    expect([403, 409]).toContain(refused.status);
    const invoice = (await h.schoolSql('select invoice_id from certificates where id = $1', [c.json.id]))[0].invoice_id;
    expect((await call(admin, 'POST', `/v1/certificates/${c.json.id}/cancel`)).json.state).toBe('cancelled');
    expect(await h.schoolSql('select 1 from fee_invoices where id = $1', [invoice])).toHaveLength(0);
    // A fee the family began paying online stays with its payment order; the request is still called off, all of it.
    const online = await call(admin, 'POST', '/v1/certificates', { type: 'character', studentId: aarav, purpose: '' });
    const onlineInvoice = (await h.schoolSql('select invoice_id from certificates where id = $1', [online.json.id]))[0].invoice_id;
    await h.schoolSql("insert into payment_orders (id, invoice_id, student_id, amount, provider) values ('pay_ord_cert', $1, $2, 150, 'razorpay')", [onlineInvoice, aarav]);
    expect((await call(admin, 'POST', `/v1/certificates/${online.json.id}/cancel`)).json.state).toBe('cancelled');
    expect(await h.schoolSql('select 1 from fee_invoices where id = $1', [onlineInvoice])).toHaveLength(1);
    expect((await h.schoolSql("select status from approvals where kind = 'certificate' and payload->>'certificateId' = $1", [online.json.id]))[0].status).toBe('withdrawn');
    // A leaving certificate with fees owed is refused at approval (this school gives it to students still on the roll).
    await h.setSettings({ 'certificates.types': types.map((x: any) => (x.key === 'transfer' ? { ...x, leavers: false, once: false } : x)) });
    await h.schoolSql("insert into fee_invoices (id, student_id, head, title, amount, due_on) values ('inv_owed', $2, 'tuition', 'Owed', 500, $1)", [addDays(today(), -5), aarav]);
    const lc = await call(parent, 'POST', '/v1/f/certificates', { type: 'transfer', studentId: aarav, purpose: '' });
    const owed = await issue(await approvalOf('certificate', 'certificateId', lc.json.id));
    expect(owed.status).toBe(409);
    expect(owed.json.message).toMatch(/owed/);
    // What counts is the school's: without fees on its list, the same request goes through.
    await h.setSettings({ 'certificates.dues': ['library'] });
    // Whether a book of the child's is out depends on the day the data was made: they are all back here.
    await h.schoolSql('update library_loans set returned_on = current_date where student_id = $1 and returned_on is null', [aarav]);
    try {
      expect((await issue(await approvalOf('certificate', 'certificateId', lc.json.id))).status).toBe(200);
    } finally {
      await h.setSettings({ 'certificates.dues': ['fees', 'library'] });
    }
  });

  it('takes a leaving certificate request while the child is on the roll, issues it only once they are marked as left, and only once', async () => {
    await h.schoolSql("delete from settings where key = 'certificates.types'"); await h.setSettings({});
    const types = (await call(admin, 'GET', '/v1/certificates/types')).json;
    expect(types.find((x: any) => x.key === 'transfer')).toMatchObject({ leavers: true, once: true });
    await h.setSettings({ 'certificates.types': types.map((x: any) => (x.key === 'transfer' ? { ...x, noDues: false, text: '{student} left on {leftOn}: {leavingReason}, to {transferTo}.' } : x)) });
    const child = h.people.parentOfTwo.children!.at(-1)!;
    const id = (await h.schoolSql('select id from students where admission_no = $1', [child.admissionNo]))[0].id as string;
    // The family applies while the child is still on the roll; the school issues it once it has marked them as left.
    const lc = await call(parent, 'POST', '/v1/f/certificates', { type: 'transfer', studentId: id, purpose: '' });
    expect(lc.status, lc.text).toBe(200);
    const approval = await approvalOf('certificate', 'certificateId', lc.json.id);
    const early = await issue(approval);
    expect(early.status).toBe(409);
    expect(early.json.message).toMatch(/still on the roll/);
    expect((await call(admin, 'POST', '/v1/year/leavers', { studentId: id, leftOn: today(), reason: 'The family moved to Pune', kind: 'transferred', transferTo: 'Kendriya Vidyalaya, Pune' })).status).toBe(204);
    try {
      expect((await issue(approval)).status).toBe(200);
      const body = (await h.schoolSql('select body, number from certificates where id = $1', [lc.json.id]))[0];
      expect(body.body).toContain('The family moved to Pune, to Kendriya Vidyalaya, Pune.');
      const again = await call(parent, 'POST', '/v1/f/certificates', { type: 'transfer', studentId: id, purpose: '' });
      expect(again.status).toBe(409);
      expect(again.json.message).toContain(body.number);
      // Lost: a duplicate keeps the first one's number and words, says it is a duplicate, and both stand.
      const copy = await call(parent, 'POST', '/v1/f/certificates', { type: 'transfer', studentId: id, purpose: '', duplicate: true });
      expect(copy.status, copy.text).toBe(200);
      expect((await issue(await approvalOf('certificate', 'certificateId', copy.json.id))).status).toBe(200);
      const second = (await h.schoolSql('select body, number, state from certificates where id = $1', [copy.json.id]))[0];
      expect(second).toMatchObject({ number: body.number, state: 'issued' });
      expect(second.body).toContain(body.body);
      expect(second.body).toMatch(/Duplicate, issued on/);
      const mine = (await call(parent, 'GET', '/v1/f/certificates')).json;
      expect(mine.types.find((x: any) => x.key === 'transfer').held).toContain(id);
      // Where the school gives no duplicates, it is refused.
      await h.setSettings({ 'certificates.types': types.map((x: any) => (x.key === 'transfer' ? { ...x, duplicates: false } : x)) });
      expect((await call(parent, 'POST', '/v1/f/certificates', { type: 'transfer', studentId: id, duplicate: true })).status).toBe(400);
    } finally {
      await call(admin, 'POST', `/v1/year/leavers/${id}/rejoin`);
      await h.schoolSql("delete from certificates where student_id = $1", [id]);
      await h.schoolSql("delete from settings where key = 'certificates.types'"); await h.setSettings({});
    }
  });

  it('marks a student as left by issuing their leaving certificate, from the day the request says, and puts them back when that is undone', async () => {
    await h.schoolSql("delete from settings where key = 'certificates.types'"); await h.setSettings({});
    const types = (await call(admin, 'GET', '/v1/certificates/types')).json;
    await h.setSettings({ 'certificates.types': types.map((x: any) => (x.key === 'transfer' ? { ...x, noDues: false, text: '{student} left on {leftOn}: {leavingReason}, to {transferTo}.' } : x)) });
    const id = (await h.schoolSql('select id from students where admission_no = $1', [h.people.parentOfTwo.children!.at(-1)!.admissionNo]))[0].id as string;
    // The front desk asks, the head decides: nobody decides their own request.
    const office = await h.login(h.people.frontDesk.email);
    const ask = (leaving: object) => call(office, 'POST', '/v1/certificates', { type: 'transfer', studentId: id, purpose: '', leaving });
    const status = async () => (await h.schoolSql('select status, left_on::text, transfer_to from students where id = $1', [id]))[0];
    try {
      const bad = await ask({ leftOn: today(), reason: 'Moving', kind: 'transferred' });
      expect(bad.status).toBe(400);
      expect(Object.keys(bad.json.fields)).toContain('leaving.transferTo');
      // Not before their last day.
      const soon = await ask({ leftOn: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), reason: 'Moving to Surat', kind: 'withdrawn' });
      expect(soon.status, soon.text).toBe(200);
      const accounts = await h.login(h.people.accountant.email);
      const soonId = await approvalOf('certificate', 'certificateId', soon.json.id);
      expect((await decide(accounts, soonId, 'approve')).status).toBe(200);
      const wait = await decide(admin, soonId, 'approve');
      expect(wait.status, wait.text).toBe(409);
      expect(wait.json.message).toMatch(/at school until/);
      expect((await status()).status).toBe('active');
      await call(admin, 'POST', `/v1/certificates/${soon.json.id}/cancel`);
      const c = await ask({ leftOn: today(), reason: 'Moving to Surat', kind: 'transferred', transferTo: 'Riverside School' });
      const approval = await approvalOf('certificate', 'certificateId', c.json.id);
      // Leaving takes its own steps: the accounts check the dues first, so the head cannot issue it ahead of them.
      expect((await decide(admin, approval, 'approve')).status).toBe(403);
      expect((await call(accounts, 'GET', '/v1/approvals?view=waiting')).json.map((x: any) => x.id)).toContain(approval);
      expect((await decide(accounts, approval, 'approve')).status).toBe(200);
      expect((await status()).status).toBe('active');
      expect((await decide(admin, approval, 'approve')).status).toBe(200);
      expect(await status()).toMatchObject({ status: 'left', left_on: today(), transfer_to: 'Riverside School' });
      expect((await h.schoolSql('select body from certificates where id = $1', [c.json.id]))[0].body).toContain('Moving to Surat, to Riverside School.');
      expect((await decide(admin, approval, 'undo')).status).toBe(200);
      expect(await status()).toMatchObject({ status: 'active', left_on: null, transfer_to: null });
      // A step for a role nobody holds goes to anyone allowed to decide, never waits out its days.
      await h.setSettings({ 'workflows.steps': { withdrawal: [{ key: 'bursar', name: 'Bursar', who: 'role', ref: 'bursar' }] } });
      await call(admin, 'POST', `/v1/certificates/${c.json.id}/cancel`);
      const d = await ask({ leftOn: today(), reason: 'Moving to Surat', kind: 'transferred', transferTo: 'Riverside School' });
      expect((await decide(admin, await approvalOf('certificate', 'certificateId', d.json.id), 'approve')).status).toBe(200);
    } finally {
      await h.schoolSql("update students set status = 'active', left_on = null, leaving_reason = null, leaving_kind = null, transfer_to = null where id = $1", [id]);
      await h.schoolSql('delete from certificates where student_id = $1', [id]);
      await h.schoolSql("delete from settings where key in ('certificates.types', 'workflows.steps')"); await h.setSettings({});
    }
  });

  it('passes over a starting step for a role nobody holds, so the head of a school with no office signs once', async () => {
    const holders = "user_id in (select ur.user_id from user_roles ur join roles ro on ro.id = ur.role_id where ro.key = 'office') and role_id = (select id from roles where key = 'office')";
    const office = await h.schoolSql(`select user_id, role_id from user_roles where ${holders}`);
    const id = (await h.schoolSql('select id from students where admission_no = $1', [h.people.parentOfTwo.children!.at(-1)!.admissionNo]))[0].id as string;
    const row = async (approval: string, view = 'waiting') => (await call(admin, 'GET', `/v1/approvals?view=${view}`)).json.find((x: any) => x.id === approval);
    let cert = '';
    try {
      await h.schoolSql(`delete from user_roles where ${holders}`);
      cert = (await call(parent, 'POST', '/v1/f/certificates', { type: 'bonafide', studentId: id, purpose: 'a passport' })).json.id;
      const approval = await approvalOf('certificate', 'certificateId', cert);
      expect((await row(approval)).step).toMatchObject({ name: 'Head signs', at: 2, of: 2, done: [] });
      expect((await decide(admin, approval, 'approve')).json.status).toBe('approved');
      expect((await h.schoolSql('select state from certificates where id = $1', [cert]))[0].state).toBe('issued');
      // Undone, it waits for the head again, not for an office that is not there.
      expect((await decide(admin, approval, 'undo')).status).toBe(200);
      expect((await row(approval)).step).toMatchObject({ name: 'Head signs', at: 2 });
    } finally {
      for (const o of office) await h.schoolSql('insert into user_roles (user_id, role_id) values ($1, $2) on conflict do nothing', [o.user_id, o.role_id]);
      await h.schoolSql("delete from approvals where kind = 'certificate' and payload->>'certificateId' = $1", [cert]);
      await h.schoolSql('delete from certificates where id = $1', [cert]);
    }
  });

  it('prints ID cards for a class at card size', async () => {
    const cls = (await h.schoolSql('select class_id from students where id = $1', [aarav]))[0].class_id;
    const r = await call(admin, 'POST', '/v1/certificates/id-cards', { classIds: [cls], studentIds: [], staff: false, validUntil: null });
    expect(r.headers['content-type']).toContain('pdf');
    expect(r.raw.length).toBeGreaterThan(1000);
    expect((await call(admin, 'POST', '/v1/certificates/id-cards', { classIds: [], studentIds: [], staff: false })).status).toBe(400);
    expect((await call(teacher, 'POST', '/v1/certificates/id-cards', { classIds: [cls] })).status).toBe(403);
  });
});


describe('what a student document prints', () => {
  it('fills from the record, the parents, the school numbers and the year, in words where asked, and leaves a line for what is not kept', async () => {
    const v = (await call(admin, 'GET', '/v1/settings')).json;
    // A UDISE code is checked for its shape; the school's own number is kept as written.
    expect((await call(admin, 'PATCH', '/v1/settings', { expectedVersion: v.version, changes: { 'school.numbers': { udise: '123' } } })).json.message ?? '').toMatch(/11 digits/);
    const types = (await call(admin, 'GET', '/v1/certificates/types')).json;
    const text = 'Born {dob} ({dobInWords}). Father {father}, mother {mother}. UDISE {school.udise}. Trust {school.trust}. Here {daysPresent} of {workingDays} days ({attendancePct}). Owes {dues}. Class {classInWords}. Not kept {custom.nothing}.';
    await h.setSettings({ 'certificates.types': types.map((x: any) => (x.key === 'bonafide' ? { ...x, text, fee: 0, once: false, noDues: false } : x)), 'school.numbers': { udise: '27251234567' } });
    await h.schoolSql("update students set dob = '2016-05-12' where id = $1", [aarav]);
    await h.schoolSql("update guardians g set relation = 'father' from student_guardians sg where sg.guardian_id = g.id and sg.student_id = $1 and sg.is_primary", [aarav]);
    await h.schoolSql("insert into guardians (id, name, phone, relation) values ('gdn_mum_doc', 'Mina Doc', '9000000777', 'mother')");
    await h.schoolSql("insert into student_guardians (student_id, guardian_id, is_primary) values ($1, 'gdn_mum_doc', false)", [aarav]);
    const c = await call(parent, 'POST', '/v1/f/certificates', { type: 'bonafide', studentId: aarav, purpose: 'a passport' });
    expect(c.status).toBe(200);
    expect((await issue(await approvalOf('certificate', 'certificateId', c.json.id))).status).toBe(200);
    const body: string = (await h.schoolSql('select body from certificates where id = $1', [c.json.id]))[0].body;
    const father = (await h.schoolSql('select g.name from guardians g join student_guardians sg on sg.guardian_id = g.id where sg.student_id = $1 and sg.is_primary', [aarav]))[0].name;
    expect(body).toContain('(Twelfth May Two Thousand and Sixteen)');
    expect(body).toContain(`Father ${father}, mother Mina Doc.`);
    expect(body).toContain('UDISE 27251234567.');
    expect(body).toMatch(/Here \d+ of \d+ days \(\d+(\.\d)?%\)\./);
    expect(body).toMatch(/Owes \S+/);
    expect(body).toMatch(/Class (First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth|Eleventh|Twelfth)\b/);
    // What the school does not keep prints as a line to fill by hand, never as {placeholder}.
    expect(body).toContain('Trust ____________.');
    expect(body).toContain('Not kept ____________.');
    expect(body).not.toMatch(/\{/);
    expect((await call(admin, 'GET', `/v1/certificates/${c.json.id}/certificate.pdf`)).headers['content-type']).toContain('pdf');
  });
});
