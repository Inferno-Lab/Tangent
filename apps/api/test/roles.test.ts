import { KEYS_TO_THE_SCHOOL, ROLE_TEMPLATES, defaultSteps } from '@tangent/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STAFF_PASSWORD, startHarness, type Harness } from './harness.js';
import { DECIDES } from '../src/school/approvals.service.js';

// Who does what (docs/roles-and-flows.md): each starting role holds its job, the head oversees and decides, a request goes to the
// person the school's steps name, and what a role may not see is left out of every answer, not only hidden on the page.
let h: Harness;
const as = (token: string, method: string, url: string, body?: unknown) => h.call(method, url, { token, body });

beforeAll(async () => {
  h = await startHarness();
}, 240_000);
afterAll(async () => h?.close());

describe('the starting roles', () => {
  it('give the head oversight and the keys to the school, not the daily work of others', async () => {
    const head = ROLE_TEMPLATES.find((r) => r.key === 'principal')!.permissions;
    for (const k of KEYS_TO_THE_SCHOOL) expect(head).toContain(k);
    for (const work of ['attendance.mark', 'diary.write', 'homework.write', 'fees.collect', 'library.write', 'transport.write', 'visitors.manage', 'admissions.write']) expect(head).not.toContain(work);
    // A new school's principal gets that role, not everything.
    await h.addSchool('roles-school', { plan: 'premium', data: 'empty' });
    const s = await h.call('POST', '/v1/auth/login', { school: 'roles-school', body: { identifier: 'asha.rao@lakeside.example', password: STAFF_PASSWORD } });
    const token = s.json.tokens?.accessToken ?? s.json.accessToken;
    const me = (await h.call('GET', '/v1/me', { token, school: 'roles-school' })).json;
    expect(me.permissions).toContain('settings.manage');
    expect(me.permissions).not.toContain('attendance.mark');
  });

  it('let one starting role do each piece of work that needs two modules at once', () => {
    // The admin's controls gated on two modules' permissions (Transport → Bill riders); a new one goes here.
    const together: [string, string[]][] = [['bill a route’s riders their bus fee', ['transport.read', 'fees.collect']]];
    for (const [work, need] of together) expect(ROLE_TEMPLATES.some((r) => need.every((p) => (r.permissions as readonly string[]).includes(p))), `no starting role can ${work}`).toBe(true);
  });
  it('let a starting role decide every kind of request, so none waits for a person no new school has', () => {
    for (const [kind, need] of Object.entries(DECIDES)) {
      expect(ROLE_TEMPLATES.some((r) => need.every((p) => (r.permissions as readonly string[]).includes(p))), `no starting role can decide ${kind} (${need.join(' + ')})`).toBe(true);
    }
  });
  it('send a child’s leave and early pick-up to the class teacher and a colleague’s leave to the line manager, escalating after days', () => {
    expect(defaultSteps('leave')[0]).toMatchObject({ who: 'classTeacher', then: 'escalate' });
    expect(defaultSteps('gate_pass')[0]).toMatchObject({ who: 'classTeacher', then: 'escalate' });
    expect(defaultSteps('staff_leave')[0]).toMatchObject({ who: 'lineManager', then: 'escalate' });
    expect(defaultSteps('fee_waiver')[0]).toMatchObject({ who: 'permission' });
  });
});

describe('what each role sees', () => {
  it('shows fees only to people who see fees, and families’ contact details only to those allowed', async () => {
    const teacher = await h.login(h.people.classTeacher.email);
    const list = (await as(teacher, 'GET', '/v1/students?limit=50')).json;
    expect(list.items.every((s: any) => s.amountDue === 0 && s.feeStatus === 'paid')).toBe(true);
    expect((await as(teacher, 'GET', '/v1/students?feeStatus=overdue&limit=50')).json.total).toBe(list.total);
    const accountant = await h.login(h.people.accountant.email);
    expect((await as(accountant, 'GET', '/v1/students?feeStatus=overdue&limit=5')).json.items.some((s: any) => s.amountDue > 0)).toBe(true);
    // The librarian sees students to lend them books, never their families' phone, email or address.
    const librarian = await h.login(h.people.librarian.email);
    const one = list.items[0].id;
    const seen = (await as(librarian, 'GET', `/v1/students/${one}`)).json;
    expect(seen.guardianPhone).toBeNull();
    expect(seen.guardians.every((g: any) => g.phone === '' && g.email === '')).toBe(true);
    expect((await as(librarian, 'POST', `/v1/students/${one}/reveal`)).status).toBe(403);
    expect((await as(teacher, 'GET', `/v1/students/${one}`)).json.guardianPhone).not.toBeNull();
  });

  it('lists only the reports a role may read', async () => {
    const accountant = await h.login(h.people.accountant.email);
    const areas = new Set((await as(accountant, 'GET', '/v1/reports')).json.map((r: any) => r.area));
    expect(areas.has('Fees')).toBe(true);
    expect(areas.has('Attendance')).toBe(false);
    expect((await as(accountant, 'GET', '/v1/reports/attendance-class')).status).toBe(404);
    // The office manager here also runs admissions (which reads reports): a money report is still not theirs.
    const office = await h.login(h.people.office.email);
    expect((await as(office, 'GET', '/v1/reports/fees-collection')).status).toBe(404);
  });
});

describe('who does the work', () => {
  it('keeps fee structures to whoever sets up fees, and fee settings with them', async () => {
    const office = await h.login(h.people.office.email);
    expect((await as(office, 'PUT', '/v1/setup/fee_structures', { row: { title: 'x' } })).status).toBe(403);
    const accountant = await h.login(h.people.accountant.email);
    expect((await as(accountant, 'PUT', '/v1/setup/fee_structures', { row: { title: '' } })).status).not.toBe(403);
    const view = (await as(accountant, 'GET', '/v1/settings/edit')).json;
    expect((await as(accountant, 'PATCH', '/v1/settings', { expectedVersion: view.version, changes: { 'fees.receiptNote': 'Thank you.' } })).status).toBe(200);
    const again = (await as(accountant, 'GET', '/v1/settings/edit')).json;
    expect((await as(accountant, 'PATCH', '/v1/settings', { expectedVersion: again.version, changes: { 'library.loanDays': 9 } })).status).toBe(403);
  });

  it('lets the class teacher take the daily roll call and a subject teacher only read it, as the school sets', async () => {
    const maths = await h.login(h.people.mathsTeacher.email);
    const cls = await h.classId(h.people.mathsTeacher.classes![0]!);
    // Today: the days before it are saved already, and a saved roll is the approver's to change.
    const day = await h.openDay(0);
    const roll = (await as(maths, 'GET', `/v1/attendance/day?classId=${cls}&date=${day}`)).json;
    const marks = roll.marks.map((m: any) => ({ studentId: m.studentId, status: 'present' }));
    expect((await as(maths, 'PUT', '/v1/attendance/day', { classId: cls, date: day, marks })).status).toBe(403);
    await h.setSettings({ 'attendance.rollBy': 'teachers' });
    expect((await as(maths, 'PUT', '/v1/attendance/day', { classId: cls, date: day, marks })).status).toBe(200);
    await h.setSettings({ 'attendance.rollBy': 'classTeacher' });
  });

  it('reaches the classes a coordinator looks after', async () => {
    const principal = await h.login();
    const coordinatorId = await h.userId(h.people.coordinator.email);
    const sixA = await h.classId('6 A');
    const coordinator = () => h.login(h.people.coordinator.email);
    const before = (await as(await coordinator(), 'GET', `/v1/students?classId=${sixA}&limit=5`)).json;
    expect((await as(principal, 'PATCH', `/v1/staff/${coordinatorId}`, { looksAfter: [sixA] })).status).toBe(200);
    const after = (await as(await coordinator(), 'GET', `/v1/students?classId=${sixA}&limit=5`)).json;
    expect(after.total).toBeGreaterThan(0);
    expect(after.total).toBeGreaterThanOrEqual(before.total ?? 0);
  });
});
