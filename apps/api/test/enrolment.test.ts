import { schoolToday } from '@tangent/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from './harness.js';

let h: Harness;
let token: string;
let cls: string;
beforeAll(async () => {
  h = await startHarness();
  token = await h.login();
  cls = await h.classId('4 A');
}, 240_000);
afterAll(async () => { await h?.close(); });

const get = (url: string) => h.call('GET', url, { token });
const send = (method: string, url: string, body?: unknown, as = token) => h.call(method, url, { token: as, body });
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082', 'hex');
/** Uploads a picture the way the admin does: an address, the bytes, then its check. */
async function upload(kind: string, ownerId: string, doc = ''): Promise<string> {
  const start = await send('POST', '/v1/files', { kind, ownerId, name: 'scan.png', mime: 'image/png', bytes: PNG.length, doc });
  expect(start.status).toBe(200);
  const { HubService } = await import('../src/school/hub.service.js');
  const school = (await h.registry.query('select id from schools where slug = $1', [h.slug])).rows[0].id;
  const r = await h.app.get(HubService).hub.resolve('storage', school, h.slug);
  await r.adapter.storage!.put(r.ctx, (await h.schoolSql<{ k: string }>('select storage_key k from files where id = $1', [start.json.fileId]))[0]!.k, PNG, 'image/png');
  expect((await send('POST', `/v1/files/${start.json.fileId}/done`)).status).toBeLessThan(300);
  return start.json.fileId;
}
const me = async () => (await get('/v1/me')).json.id;
let n = 0;
const child = (more: object = {}) => ({ name: `Form Child ${++n}`, classId: cls, dob: '2017-05-01', guardianName: 'Asha Form', guardianPhone: `98220${String(70000 + n)}`, ...more });
const enquiry = async (more: object = {}) => (await send('POST', '/v1/admissions', { childName: `Phase Child ${++n}`, gradeSought: 4, guardianName: 'Ravi Phase', phone: `98220${String(70000 + n)}`, source: 'walk-in', ...more })).json;

describe('the student form a school chooses', () => {
  it('needs what the school needs, never what it leaves out, and says so under each field', async () => {
    await h.setSettings({ 'students.required': ['gender', 'guardianEmail', 'second', 'photo'], 'students.off': [] });
    try {
      const bad = await send('POST', '/v1/students', child());
      expect(bad.status).toBe(400);
      expect(Object.keys(bad.json.fields).sort()).toEqual(['gender', 'guardianEmail', 'photo', 'second.name']);
      // Left out wins over needed: the form has no field for it, so nothing may ask for it.
      await h.setSettings({ 'students.off': ['gender', 'guardianEmail', 'second', 'photo'] });
      expect((await send('POST', '/v1/students', child())).status).toBe(201);
    } finally { await h.setSettings({ 'students.required': [], 'students.off': [] }); }
  });

  it('keeps the papers and the photo that came with a child, and holds one without a needed paper', async () => {
    await h.setSettings({ 'students.documents': [{ key: 'birth', name: 'Birth certificate', needed: true }, { key: 'card', name: 'Vaccination card', needed: false }] });
    try {
      const mine = `new:${await me()}`;
      const without = await send('POST', '/v1/students', child());
      expect(without.status).toBe(400);
      expect(without.json.fields).toHaveProperty(['papers.birth']);
      const scan = await upload('student_document', mine, 'birth');
      const photo = await upload('student_photo', mine);
      const made = await send('POST', '/v1/students', child({ files: [{ doc: 'birth', fileId: scan }], papers: { card: true }, photoId: photo }));
      expect(made.status).toBe(201);
      expect((await get(`/v1/students/${made.json.id}`)).json.papers).toEqual({ birth: schoolToday(), card: schoolToday() });
      expect((await get(`/v1/files?kind=student_document&owner=${made.json.id}`)).json).toEqual([expect.objectContaining({ id: scan, doc: 'birth' })]);
      expect((await get(`/v1/files?kind=student_photo&owner=${made.json.id}`)).json).toEqual([expect.objectContaining({ id: photo })]);
      // Unticked on the record: gone; a paper with a file stays, and one the school does not ask for is refused.
      expect((await send('PATCH', `/v1/students/${made.json.id}`, { papers: { card: false, birth: false } })).status).toBe(200);
      expect((await get(`/v1/students/${made.json.id}`)).json.papers).toEqual({ birth: schoolToday() });
      expect((await send('PATCH', `/v1/students/${made.json.id}`, { papers: { passport: true } })).status).toBe(400);
      // A file uploaded for one child cannot be claimed again for another.
      expect((await send('POST', '/v1/students', child({ files: [{ doc: 'birth', fileId: scan }] }))).status).toBe(400);
    } finally { await h.setSettings({ 'students.documents': [] }); }
  });

  it('lets nobody upload ahead in someone else’s name', async () => {
    const file = (ownerId: string) => send('POST', '/v1/files', { kind: 'student_document', ownerId, name: 'a.png', mime: 'image/png', bytes: 100 });
    expect((await file('new:usr_someone_else')).status).toBe(403);
  });
});

describe('a school’s own phases', () => {
  it('goes from enquiry straight to enrolled where the school has only those two, with the form filled in on the way', async () => {
    await h.setSettings({ 'admissions.stages': [], 'students.required': ['gender', 'bloodGroup'], 'students.documents': [{ key: 'birth', name: 'Birth certificate', needed: true }] });
    try {
      const e = await enquiry();
      expect(e.stage).toBe('enquiry');
      expect((await send('PATCH', `/v1/admissions/${e.id}`, { stage: 'applied' })).status).toBe(400);
      // What the application does not have is asked for by name, not refused without a way to give it.
      const short = await send('POST', `/v1/admissions/${e.id}/enrol`, { classId: cls, dob: '2017-05-01' });
      expect(Object.keys(short.json.fields).sort()).toEqual(['bloodGroup', 'gender']);
      const scan = await upload('student_document', `new:${await me()}`, 'birth');
      const done = await send('POST', `/v1/admissions/${e.id}/enrol`, { classId: cls, dob: '2017-05-01', name: 'Phase Child Corrected', gender: 'female', bloodGroup: 'O+', files: [{ doc: 'birth', fileId: scan }] });
      expect(done.status).toBe(200);
      expect((await get(`/v1/students/${done.json.id}`)).json).toMatchObject({ name: 'Phase Child Corrected', gender: 'female', bloodGroup: 'O+', papers: { birth: schoolToday() } });
    } finally { await h.setSettings({ 'admissions.stages': ['applied', 'test', 'offer'], 'students.required': [], 'students.documents': [] }); }
  });

  it('names the first and last phase the school’s way, tells the family at the end, and holds a child until a needed paper is in', async () => {
    await h.setSettings({ 'students.documents': [{ key: 'birth', name: 'Birth certificate', needed: true }], 'admissions.stages': [
      { key: 'enquiry', name: 'First visit', documents: ['Birth certificate'], needed: ['Birth certificate'] }, { key: 'offer', name: 'Offer' }, { key: 'enrolled', name: 'Joined', tellFamily: true }] });
    try {
      const e = await enquiry();
      const held = await send('PATCH', `/v1/admissions/${e.id}`, { stage: 'offer' });
      expect(held.status).toBe(400);
      expect(held.json.fields.docs).toContain('Birth certificate');
      expect((await send('POST', `/v1/admissions/${e.id}/enrol`, { classId: cls, dob: '2017-05-01' })).status).toBe(400);
      expect((await send('PATCH', `/v1/admissions/${e.id}`, { stage: 'declined' })).status, 'saying no needs no papers').toBe(200);
      expect((await send('PATCH', `/v1/admissions/${e.id}`, { stage: 'enquiry' })).status).toBe(200);
      await upload('student_document', e.id, 'Birth certificate');
      expect((await send('PATCH', `/v1/admissions/${e.id}`, { stage: 'offer' })).json.stage).toBe('offer');
      const done = await send('POST', `/v1/admissions/${e.id}/enrol`, { classId: cls, dob: '2017-05-01' });
      expect(done.status).toBe(200);
      // The application's paper is the student's, under the school's own name for it.
      expect((await get(`/v1/students/${done.json.id}`)).json.papers).toEqual({ birth: schoolToday() });
      expect((await get(`/v1/files?kind=student_document&owner=${done.json.id}`)).json).toEqual([expect.objectContaining({ doc: 'birth' })]);
      expect((await h.registry.query("select 1 from message_log where message_key = 'admissions.stage' and body like '%Joined%'")).rowCount).toBeGreaterThan(0);
    } finally { await h.setSettings({ 'admissions.stages': ['applied', 'test', 'offer'], 'students.documents': [] }); }
  });
});
