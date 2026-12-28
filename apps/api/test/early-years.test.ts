import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE_REGISTERS, addDays, schoolToday, type AttendanceDay, type DailyPage, type ObservationRow, type ProgressPage } from '@tangent/contracts';
import { startHarness, type Harness } from './harness.js';

/** A small child's day: the daily report, the progress card without exams, health, and handing over at the gate. */
let h: Harness, admin: string, teacher: string, parent: string, stranger: string;
let own: string, other: string, child: string, outside: string;
const today = () => schoolToday(new Date(), 'Asia/Kolkata');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082', 'hex');
async function photo(token: string, kind: string, ownerId: string): Promise<string> {
  const start = await h.call('POST', '/v1/files', { token, body: { kind, ownerId, name: 'photo.png', mime: 'image/png', bytes: PNG.length } });
  expect(start.status, JSON.stringify(start.json)).toBeLessThan(300);
  const { HubService } = await import('../src/school/hub.service.js');
  const school = (await h.registry.query('select id from schools where slug = $1', [h.slug])).rows[0].id;
  const r = await h.app.get(HubService).hub.resolve('storage', school, h.slug);
  await r.adapter.storage!.put(r.ctx, (await h.schoolSql<{ k: string }>('select storage_key k from files where id = $1', [start.json.fileId]))[0]!.k, PNG, 'image/png');
  expect((await h.call('POST', `/v1/files/${start.json.fileId}/done`, { token })).status).toBeLessThan(300);
  return start.json.fileId;
}
/** Whether this person may open a file: the app shows a photo only by an address the server gives it. */
async function sees(phone: string, id: string): Promise<number> {
  const [{ FilesService }, { TenantService }] = [await import('../src/school/files.service.js'), await import('../src/tenancy/tenant.js')];
  const t = await h.app.get(TenantService).resolve(h.slug);
  return h.app.get(FilesService).url(t, { id: await h.userId(phone), name: '', permissions: [] } as never, id).then(() => 200, (e) => e.getStatus());
}

beforeAll(async () => {
  h = await startHarness();
  await h.entitle({ features: { 'visitors.handover': true } });
  admin = await h.login();
  teacher = await h.login(h.people.classTeacher.email);
  parent = await h.login(h.people.parentOfTwo.phone);
  stranger = await h.login(h.people.parentOfOne.phone);
  child = (await h.schoolSql<{ id: string }>('select id from students where admission_no = $1', [h.people.parentOfTwo.children![0]!.admissionNo]))[0]!.id;
  own = await h.classId(h.people.classTeacher.class!);
  await h.schoolSql('update students set class_id = $1 where id = $2', [own, child]);
  const id = await h.userId(h.people.classTeacher.email);
  const { classReach } = await import('../src/school/support.js');
  other = (await h.schoolSql<{ id: string }>(`select c.id from classes c where c.id not in (select class_id from (${classReach('$2')}) r where user_id = $1) and exists (select 1 from students s where s.class_id = c.id and s.status = 'active') order by c.id limit 1`, [id, today()]))[0]!.id;
  outside = (await h.schoolSql<{ id: string }>("select id from students where class_id = $1 and status = 'active' limit 1", [other]))[0]!.id;
}, 240_000);
afterAll(async () => { await h?.close(); });

describe('the daily report', () => {
  const day = async (token = admin): Promise<DailyPage> => (await h.call('GET', `/v1/daily?classId=${own}&date=${today()}`, { token })).json;
  it('is filled by who teaches the class, on the school’s own items, and never for another class', async () => {
    const pic = await photo(teacher, 'daily_photo', own);
    const r = await h.call('PUT', '/v1/f/daily/class', { token: teacher, body: { classId: own, date: today(), rows: [{ studentId: child, values: { meals: 'Ate some', toilet: '2', activity: 'We made a boat.' }, note: 'A happy day.', fileIds: [pic] }] } });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect((await day()).students.find((s) => s.studentId === child)).toMatchObject({ values: { meals: 'Ate some', toilet: '2' }, note: 'A happy day.', files: [{ id: pic }], sentAt: null });
    expect((await h.call('PUT', '/v1/f/daily/class', { token: teacher, body: { classId: own, date: today(), rows: [{ studentId: child, values: { meals: 'Ate the plate' } }] } })).status).toBe(400);
    expect((await h.call('PUT', '/v1/f/daily/class', { token: teacher, body: { classId: own, date: addDays(today(), 1), rows: [{ studentId: child, values: {} }] } })).status).toBe(400);
    expect((await h.call('GET', `/v1/f/daily/class?classId=${other}&date=${today()}`, { token: teacher })).status).toBe(403);
    expect((await h.call('PUT', '/v1/f/daily/class', { token: teacher, body: { classId: own, date: today(), rows: [{ studentId: outside, values: {} }] } })).status).toBeGreaterThanOrEqual(400);
    // Nobody at home sees it, or its photo, until it is sent.
    expect((await h.call('GET', `/v1/f/daily/student/${child}`, { token: parent })).json.days).toEqual([]);
    expect(await sees(h.people.parentOfTwo.phone!, pic)).toBe(403);
  });
  it('reaches the child’s own family once sent, and tells them once', async () => {
    expect((await h.call('POST', '/v1/f/daily/class/send', { token: teacher, body: { classId: own, date: today() } })).json).toEqual({ sent: 1 });
    const mine = (await h.call('GET', `/v1/f/daily/student/${child}`, { token: parent })).json;
    expect(mine.days[0]).toMatchObject({ date: today(), note: 'A happy day.' });
    expect(mine.days[0].items.map((i: { value: string }) => i.value)).toContain('We made a boat.');
    expect(mine.days[0].files[0].url).toMatch(/^http|^\//);
    expect(await sees(h.people.parentOfTwo.phone!, mine.days[0].files[0].id)).toBe(200);
    expect(await sees(h.people.parentOfOne.phone!, mine.days[0].files[0].id)).toBe(403);
    expect((await h.call('GET', `/v1/f/daily/student/${child}`, { token: stranger })).status).toBe(404);
    expect((await h.lastMessage(h.people.parentOfTwo.phone!))?.body).toContain('day');
    expect((await h.call('POST', '/v1/f/daily/class/send', { token: teacher, body: { classId: own, date: today() } })).status).toBe(409);
  });
  it('goes by itself at the school’s own time, and only where the school asked for that', async () => {
    await h.schoolSql('update daily_reports set sent_at = null where student_id = $1', [child]);
    expect(await h.job('daily.send')).toBe('off');
    await h.setSettings({ 'daily.send': 'time', 'daily.sendAt': '00:00' });
    try {
      expect(await h.job('daily.send')).toBe('1 sent');
      expect(await h.job('daily.send'), 'never twice').toBe('0 sent');
    } finally { await h.setSettings({ 'daily.send': 'hand' }); }
  });
  it('is not there for a school without it', async () => {
    const [{ entitlement }] = (await h.registry.query<{ entitlement: { modules: string[] } }>('select entitlement from schools where slug = $1', [h.slug])).rows as [{ entitlement: { modules: string[] } }];
    await h.entitle({ modules: entitlement.modules.filter((m) => m !== 'daily') });
    try { expect((await h.call('GET', `/v1/daily?classId=${own}&date=${today()}`, { token: admin })).status).toBe(423); } finally { await h.entitle({ modules: entitlement.modules }); }
  });
});

describe('the progress card without exams', () => {
  const page = async (): Promise<ProgressPage> => (await h.call('GET', `/v1/progress?classId=${own}`, { token: admin })).json;
  let note: ObservationRow;
  it('keeps what a teacher saw during the term, and levels from the school’s list only', async () => {
    const pic = await photo(teacher, 'observation_photo', child);
    const r = await h.call('POST', '/v1/f/progress/notes', { token: teacher, body: { studentId: child, on: today(), skill: 'd2_1', text: 'Shared the red blocks.', fileIds: [pic] } });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    note = r.json;
    expect(await sees(h.people.parentOfTwo.phone!, pic)).toBe(403);
    expect((await h.call('POST', '/v1/f/progress/notes', { token: teacher, body: { studentId: outside, on: today(), text: 'Not my class.' } })).status).toBeGreaterThanOrEqual(403);
    const p = await page();
    expect((await h.call('PUT', '/v1/f/progress/class', { token: teacher, body: { classId: own, termId: p.termId, rows: [{ studentId: child, ratings: { d2_1: 'proficient' }, remark: 'Kind and curious.', child: { like: 'draw' } }] } })).status).toBe(200);
    expect((await h.call('PUT', '/v1/f/progress/class', { token: teacher, body: { classId: own, termId: p.termId, rows: [{ studentId: child, ratings: { d2_1: 'topper' } }] } })).status).toBe(400);
  });
  it('goes out with no exam behind it, stays as it was sent, and comes back when the school takes it back', async () => {
    const p = await page();
    expect((await h.call('GET', `/v1/f/progress/student/${child}`, { token: parent })).json.cards ?? []).toEqual([]);
    const sent = await h.call('POST', '/v1/progress/send', { token: admin, body: { classId: own, termId: p.termId } });
    expect(sent.json).toMatchObject({ sent: 1 });
    const read = async () => (await h.call('GET', `/v1/f/progress/student/${child}`, { token: parent })).json.cards[0];
    expect(await read()).toMatchObject({ remark: 'Kind and curious.', observations: [{ text: 'Shared the red blocks.' }] });
    expect(await sees(h.people.parentOfTwo.phone!, note.files[0]!.id)).toBe(200);
    // The phone opens the card outside the app, from a link only this family can ask for.
    const link = await h.call('POST', `/v1/f/progress/student/${child}/link?termId=${p.termId}`, { token: parent });
    const pdf = await h.call('GET', new URL(link.json.url).pathname);
    expect(pdf.raw.subarray(0, 4).toString()).toBe('%PDF');
    expect((await h.call('POST', `/v1/f/progress/student/${child}/link?termId=${p.termId}`, { token: stranger })).status).toBe(404);
    expect((await h.call('POST', `/v1/f/progress/student/${child}/answers`, { token: parent, body: { termId: p.termId, answers: { enjoys: 'Cooking with me.' } } })).status).toBe(200);
    expect((await read()).parent.find((x: { key: string }) => x.key === 'enjoys').answer).toBe('Cooking with me.');
    expect((await h.call('POST', '/v1/progress/take-back', { token: admin, body: { classId: own, termId: p.termId, studentId: child } })).json).toMatchObject({ back: 1 });
    expect((await h.call('GET', `/v1/f/progress/student/${child}`, { token: parent })).json.cards).toEqual([]);
  });
});

describe('health', () => {
  it('shows an allergy on the roll call to who takes it, and to nobody else’s family', async () => {
    expect((await h.call('POST', '/v1/health/notes', { token: admin, body: { studentId: child, kind: 'allergy', text: 'Peanuts', action: 'Call the family.' } })).status).toBe(200);
    const roll = (await h.call('GET', `/v1/attendance/day?classId=${own}&date=${today()}`, { token: admin })).json as AttendanceDay;
    expect(roll.marks.find((m) => m.studentId === child)!.alerts.join()).toContain('Peanuts');
    expect((await h.call('GET', `/v1/f/health/student/${child}`, { token: parent })).json.notes[0]).toMatchObject({ text: 'Peanuts' });
    expect((await h.call('GET', `/v1/f/health/student/${child}`, { token: stranger })).status).toBe(404);
  });
  it('gives a medicine only with the family’s consent, once each time', async () => {
    const body = { studentId: child, name: 'Cough syrup', dose: '5 ml', times: ['12:00'], from: today(), to: today() };
    const m = (await h.call('POST', '/v1/health/medicine', { token: admin, body })).json;
    expect(m.status).toBe('waiting');
    expect((await h.call('POST', `/v1/health/medicine/${m.id}/give`, { token: admin, body: { time: '12:00' } })).status).toBe(409);
    expect((await h.call('POST', `/v1/f/health/medicine/${m.id}/answer`, { token: stranger, body: { yes: true } })).status).toBeGreaterThanOrEqual(403);
    expect((await h.call('POST', `/v1/f/health/medicine/${m.id}/answer`, { token: parent, body: { yes: true } })).json.status).toBe('agreed');
    expect((await h.call('POST', `/v1/health/medicine/${m.id}/give`, { token: admin, body: { time: '12:00' } })).json.today[0].givenAt).toBeTruthy();
    expect((await h.call('POST', `/v1/health/medicine/${m.id}/give`, { token: admin, body: { time: '12:00' } })).status).toBe(409);
  });
  it('tells the family of an accident, and keeps when they read it', async () => {
    const a = await h.call('POST', '/v1/health/accidents', { token: admin, body: { studentId: child, at: new Date(Date.now() - 60_000).toISOString(), place: 'Slide', what: 'Grazed a knee.', done: 'Washed and covered it.' } });
    expect(a.status, JSON.stringify(a.json)).toBe(200);
    expect((await h.lastMessage(h.people.parentOfTwo.phone!))?.body).toContain('Grazed a knee');
    expect((await h.call('POST', `/v1/f/health/accidents/${a.json.id}/read`, { token: parent })).status).toBeLessThan(300);
    expect((await h.call('GET', `/v1/health/accidents?studentId=${child}`, { token: admin })).json[0].readAt).toBeTruthy();
    expect((await h.call('POST', '/v1/health/accidents', { token: admin, body: { studentId: child, at: new Date(Date.now() + 3 * 3_600_000).toISOString(), what: 'Not yet.', done: 'Nothing' } })).status).toBe(400);
  });
  it('keeps check-ups by class and says which class is due', async () => {
    const due = async () => (await h.call('GET', '/v1/health/checkups/due', { token: admin })).json.find((c: { classId: string }) => c.classId === own);
    expect((await due()).due).toBe(true);
    expect((await h.call('PUT', '/v1/health/checkups', { token: admin, body: { classId: own, on: today(), rows: [{ studentId: child, values: { height: '104', eyes: 'Fine' } }] } })).status).toBe(200);
    expect((await h.call('PUT', '/v1/health/checkups', { token: admin, body: { classId: own, on: today(), rows: [{ studentId: child, values: { height: 'tall' } }] } })).status).toBe(400);
    expect((await due()).due).toBe(false);
  });
  it('is in the accident book, only for who may see health', async () => {
    await h.setSettings({ 'reports.registers': BASE_REGISTERS });
    const r = await h.call('GET', '/v1/reports/accident-book', { token: admin });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(JSON.stringify(r.json)).toContain('Grazed a knee');
    expect((await h.call('GET', '/v1/reports/accident-book', { token: teacher })).status).toBeGreaterThanOrEqual(400);
  });
});

describe('handing over at the gate', () => {
  it('shows a teacher their own children, checks the code, and keeps who took the child', async () => {
    await h.schoolSql(`delete from attendance_marks where student_id = $1 and session_id in (select id from attendance_sessions where date = $2)`, [child, today()]);
    const list = await h.call('GET', '/v1/f/handover', { token: teacher });
    expect(list.status, JSON.stringify(list.json)).toBe(200);
    expect(list.json.map((c: { classId: string }) => c.classId)).toContain(own);
    expect(list.json.map((c: { classId: string }) => c.classId)).not.toContain(other);
    const { code } = (await h.call('GET', '/v1/f/gate-pass', { token: parent })).json;
    const found = await h.call('GET', `/v1/f/handover/code/${code}`, { token: teacher });
    expect(found.json.students.map((s: { id: string }) => s.id)).toContain(child);
    expect((await h.call('GET', '/v1/f/handover', { token: parent })).status).toBe(403);
    expect((await h.call('POST', '/v1/f/handover', { token: teacher, body: { studentId: outside, name: 'Someone', code } })).status).toBeGreaterThanOrEqual(400);
    // This school lets only the people a family named collect a child: the gate in the app keeps to it too.
    expect((await h.call('POST', '/v1/f/handover', { token: teacher, body: { studentId: child, name: 'Grandfather', code } })).json.fields.pickupId).toBeTruthy();
    // A parent whose record says they may collect is on that list by right; one the office unticked is not, code or no code.
    const kid = (s: any) => s.json.flatMap((c: any) => c.students).find((x: any) => x.studentId === child);
    const mother = kid(list).people.find((p: { guardian?: boolean }) => p.guardian);
    expect(mother.name).toBeTruthy();
    const collects = (yes: boolean) => h.schoolSql('update student_guardians set can_collect = $2 where student_id = $1', [child, yes]);
    await collects(false);
    expect(kid(await h.call('GET', '/v1/f/handover', { token: teacher })).people.some((p: { guardian?: boolean }) => p.guardian)).toBe(false);
    for (const body of [{ studentId: child, name: mother.name, pickupId: mother.id }, { studentId: child, name: mother.name, code }]) {
      expect((await h.call('POST', '/v1/f/handover', { token: teacher, body })).status).toBe(400);
    }
    // Their code still opens the other child they may collect, never this one.
    expect(((await h.call('GET', `/v1/f/handover/code/${code}`, { token: teacher })).json.students ?? []).map((s: { id: string }) => s.id)).not.toContain(child);
    expect((await h.call('POST', '/v1/f/pickup-people', { token: parent, body: { studentIds: [child], name: 'A friend', relation: 'Friend' } })).status).toBe(403);
    await collects(true);
    expect((await h.call('POST', '/v1/f/handover', { token: teacher, body: { studentId: child, name: mother.name, pickupId: mother.id } })).status).toBe(200);
    await h.schoolSql('delete from pickups where student_id = $1', [child]);
    await h.setSettings({ 'visitors.pickupNamedOnly': false });
    const done = await h.call('POST', '/v1/f/handover', { token: teacher, body: { studentId: child, name: 'Grandfather', code } });
    expect(done.status, JSON.stringify(done.json)).toBe(200);
    const after = (await h.call('GET', '/v1/f/handover', { token: teacher })).json.find((c: { classId: string }) => c.classId === own);
    expect(after.students.find((s: { studentId: string }) => s.studentId === child).collected).toMatchObject({ name: 'Grandfather' });
  });
});
