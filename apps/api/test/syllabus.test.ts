import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, schoolToday, type SyllabusTopicRow } from '@tangent/contracts';
import { startHarness, type Harness } from './harness.js';

/** The syllabus: planning, marking, approval, who sees what, and a new year starting from last year's plan. */
let h: Harness, admin: string, teacher: string, parent: string;
let own: string, other: string, subject: string, child: string;
const today = () => schoolToday(new Date(), 'Asia/Kolkata');
beforeAll(async () => {
  h = await startHarness();
  admin = await h.login();
  teacher = await h.login(h.people.classTeacher.email);
  parent = await h.login(h.people.parentOfTwo.phone);
  const kid = (await h.schoolSql<{ id: string; class_id: string }>(`select s.id, s.class_id from students s join student_guardians sg on sg.student_id = s.id join guardians g on g.id = sg.guardian_id join users u on u.id = g.user_id where u.phone = $1 and s.status = 'active' order by s.id limit 1`, [h.people.parentOfTwo.phone]))[0]!;
  child = kid.id;
  own = await h.classId(h.people.classTeacher.class!);
  await h.schoolSql('update students set class_id = $1 where id = $2', [own, child]);
  const id = await h.userId(h.people.classTeacher.email);
  const { classReach } = await import('../src/school/support.js');
  other = (await h.schoolSql<{ id: string }>(`select id from classes where not id in (select class_id from (${classReach('$2')}) r where user_id = $1) and grade = (select grade from classes where id = $3) order by id limit 1`, [id, today(), own]))[0]?.id
    ?? (await h.schoolSql<{ id: string }>(`select id from classes where not id in (select class_id from (${classReach('$2')}) r where user_id = $1) order by id limit 1`, [id, today()]))[0]!.id;
  subject = (await h.schoolSql<{ subject_id: string }>('select subject_id from class_takes where class_id = $1 and subject_id in (select subject_id from class_takes where class_id = $2) order by subject_id limit 1', [own, other]))[0]!.subject_id;
}, 240_000);
afterAll(async () => { await h?.close(); });

async function set(changes: Record<string, unknown>) {
  const v = (await h.call('GET', '/v1/settings', { token: admin })).json;
  const r = await h.call('PATCH', '/v1/settings', { token: admin, body: { expectedVersion: v.version, changes } });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
}
const add = (token: string, classIds: string[], titles: string[], x: object = {}) => h.call('POST', '/v1/syllabus', { token, body: { classIds, subjectId: subject, unit: 'Animals', titles, ...x } });
const page = async (token: string, classId: string) => (await h.call('GET', `/v1/syllabus?classId=${classId}`, { token })).json as { topics: SyllabusTopicRow[]; plans: { subjectId: string; state: string }[] };
const topic = async (title: string) => (await page(admin, own)).topics.find((r) => r.title === title)!;

describe('a topic’s files', () => {
  it('say what kind of file each is, so the admin shows a picture as a picture', async () => {
    expect((await add(admin, [own], ['Leaf prints'])).status).toBe(200);
    const who = await h.userId(h.people.classTeacher.email);
    for (const [id, name, mime] of [['fil_leaf', 'IMG 4021', 'image/jpeg'], ['fil_plan', 'plan.pdf', 'application/pdf']]) await h.schoolSql("insert into files (id, kind, owner_id, name, mime, bytes, storage_key, created_by, status) values ($1, 'syllabus_attachment', $2, $3, $4, 10, $1, $5, 'clean')", [id, own, name, mime, who]);
    const id = (await topic('Leaf prints')).id;
    const marked = await h.call('POST', `/v1/syllabus/${id}/mark`, { token: teacher, body: { state: 'started', note: '', fileIds: ['fil_leaf', 'fil_plan'] } });
    expect(marked.status, JSON.stringify(marked.json)).toBeLessThan(300);
    expect((await topic('Leaf prints')).files).toEqual([{ id: 'fil_leaf', name: 'IMG 4021', mime: 'image/jpeg' }, { id: 'fil_plan', name: 'plan.pdf', mime: 'application/pdf' }]);
    await h.schoolSql('delete from syllabus_topics where id = $1', [id]);
  });
});

describe('the plan', () => {
  it('takes many topics at once for the classes a person works with, and never a topic twice', async () => {
    const now = { from: addDays(today(), -2), to: addDays(today(), 2) };
    expect((await add(admin, [own, other], ['Farm animals', 'Birds'], now)).json).toEqual({ added: 4 });
    expect((await add(admin, [own], ['farm animals'], now)).status).toBe(409);
    expect((await add(teacher, [own], ['Wild animals'], { from: addDays(today(), -30), to: addDays(today(), -10) })).json).toEqual({ added: 1 });
    expect((await add(teacher, [other], ['Fish'])).status).toBe(403);
    expect((await add(admin, [own], ['Backwards'], { from: today(), to: addDays(today(), -1) })).json.fields.to).toBeTruthy();
    expect((await add(admin, [own], ['With a goal'], { goals: ['nothing'] })).status).toBe(400);
  });
  it('shows what is late, class by class, and copies a plan as not started', async () => {
    const row = (await h.call('GET', '/v1/syllabus/coverage', { token: admin })).json.find((r: { classId: string }) => r.classId === own);
    expect(row).toMatchObject({ topics: 3, done: 0, due: 1, late: 1 });
    expect((await h.call('POST', '/v1/syllabus/copy', { token: admin, body: { fromClassId: own, toClassId: other } })).json).toEqual({ added: 1 });
  });
});

describe('teaching it', () => {
  it('is marked from the app by who teaches the class, with a note; a family sees it only where the school shows it', async () => {
    const week = (await h.call('GET', '/v1/f/syllabus/week', { token: teacher })).json;
    expect(week.topics.filter((r: SyllabusTopicRow) => r.classId === own).map((r: SyllabusTopicRow) => r.title).sort()).toEqual(['Birds', 'Farm animals', 'Wild animals']);
    expect(week.topics.some((r: SyllabusTopicRow) => r.classId === other)).toBe(false);
    const t = await topic('Birds');
    expect((await h.call('POST', `/v1/f/syllabus/${t.id}/mark`, { token: teacher, body: { state: 'done', note: 'We made paper birds.' } })).json).toMatchObject({ means: 'done', doneOn: today(), late: false });
    const there = (await page(admin, other)).topics.find((r) => r.title === 'Birds')!;
    expect((await h.call('POST', `/v1/f/syllabus/${there.id}/mark`, { token: teacher, body: { state: 'done' } })).status).toBe(403);
    expect((await h.call('GET', `/v1/f/syllabus/student/${child}`, { token: parent })).status).toBe(403);
    await set({ 'syllabus.families': true });
    const learning = (await h.call('GET', `/v1/f/syllabus/student/${child}`, { token: parent })).json;
    expect(learning.topics.map((x: { title: string; done: boolean; note: string }) => [x.title, x.done, x.note]).sort()).toEqual([['Birds', true, 'We made paper birds.'], ['Farm animals', false, '']]);
    expect((await h.call('POST', `/v1/f/syllabus/${t.id}/mark`, { token: parent, body: { state: 'planned' } })).status).toBe(403);
  });
  it('goes back to not started, and the school’s own states work; one in use cannot be taken off the list', async () => {
    const t = await topic('Birds');
    expect((await h.call('POST', `/v1/syllabus/${t.id}/mark`, { token: admin, body: { state: 'planned' } })).json).toMatchObject({ means: 'none', doneOn: null });
    await set({ 'syllabus.states': [{ key: 'planned', name: 'To do', means: 'none' }, { key: 'revised', name: 'Revised', means: 'done' }, { key: 'done', name: 'Done', means: 'done' }] });
    expect((await h.call('POST', `/v1/syllabus/${t.id}/mark`, { token: admin, body: { state: 'revised' } })).json).toMatchObject({ stateName: 'Revised', means: 'done' });
    const v = (await h.call('GET', '/v1/settings', { token: admin })).json;
    expect((await h.call('PATCH', '/v1/settings', { token: admin, body: { expectedVersion: v.version, changes: { 'syllabus.states': [{ key: 'planned', name: 'To do', means: 'none' }, { key: 'done', name: 'Done', means: 'done' }] } } })).status).toBe(400);
  });
});

describe('approving a plan first', () => {
  it('hides a plan until it is approved, and a change sends it back to a draft', async () => {
    await set({ 'syllabus.approval': true });
    const birds = await topic('Birds');
    expect((await h.call('GET', '/v1/f/syllabus/week', { token: teacher })).json.topics).toEqual([]);
    expect((await h.call('POST', `/v1/syllabus/${birds.id}/mark`, { token: admin, body: { state: 'done' } })).status).toBe(409);
    expect((await h.call('POST', '/v1/syllabus/send', { token: teacher, body: { classId: own, subjectId: subject } })).status).toBe(200);
    expect((await h.call('POST', '/v1/syllabus/send', { token: teacher, body: { classId: own, subjectId: subject } })).status).toBe(409);
    expect((await add(teacher, [own], ['Insects'])).status).toBe(409);
    const ask = (await h.schoolSql<{ id: string }>("select id from approvals where kind = 'syllabus' and status = 'pending'"))[0]!;
    const done = await h.call('POST', `/v1/approvals/${ask.id}/decision`, { token: admin, body: { decision: 'approve' } });
    expect(done.status, JSON.stringify(done.json)).toBe(200);
    expect((await h.call('GET', '/v1/f/syllabus/week', { token: teacher })).json.topics.length).toBeGreaterThan(0);
    expect((await add(teacher, [own], ['Insects'])).status).toBe(200);
    expect((await page(admin, own)).plans[0]).toMatchObject({ state: 'draft' });
    await set({ 'syllabus.approval': false });
  });
});

it('a new year starts from last year’s plan, a year on, with nothing marked', async () => {
  const { copyTopics } = await import('../src/school/syllabus.service.js');
  const y = (await h.schoolSql<{ id: string; s: string; e: string }>("select id, starts_on::text s, ends_on::text e from academic_years where status = 'current'"))[0]!;
  const on = (d: string) => `${Number(d.slice(0, 4)) + 1}${d.slice(4)}`;
  await h.schoolSql("insert into academic_years (id, label, starts_on, ends_on, current, status) values ('yr_next', 'next', $1, $2, false, 'draft')", [on(y.s), on(y.e)]);
  await h.schoolSql("update syllabus_topics set planned_from = '2026-07-01', planned_to = '2026-07-31' where class_id = $1 and title = 'Birds'", [own]);
  await copyTopics({ query: async (sql: string, v?: unknown[]) => ({ rowCount: (await h.schoolSql(sql, v)).length }) }, { from: y.id, into: 'yr_next' });
  const next = await h.schoolSql<{ f: string; t: string; state: string | null }>("select planned_from::text f, planned_to::text t, state from syllabus_topics where year_id = 'yr_next' and class_id = $1 and title = 'Birds'", [own]);
  expect(next).toEqual([{ f: '2027-07-01', t: '2027-07-31', state: null }]);
});
