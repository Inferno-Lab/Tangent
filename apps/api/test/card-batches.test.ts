import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from './harness.js';

let h: Harness;
let admin: string;
let teacher: string;
beforeAll(async () => {
  h = await startHarness();
  admin = await h.login();
  teacher = await h.login(h.people.classTeacher.email);
}, 240_000);
afterAll(async () => {
  await h?.close();
});

describe('report cards made in bulk', () => {
  it('makes the chosen classes’ year cards into one PDF in the background, for the office only', async () => {
    const classes = (await h.schoolSql<{ id: string }>("select c.id from classes c where exists (select 1 from students s where s.class_id = c.id and s.status = 'active') order by c.grade, c.name limit 2")).map((c) => c.id);
    expect((await h.call('POST', '/v1/results/year/batches', { token: teacher, body: { classIds: classes } })).status).toBe(403);
    const bad = await h.call('POST', '/v1/results/year/batches', { token: admin, body: { classIds: ['cls_nothing'] } });
    expect([bad.status, typeof bad.json.fields?.classIds]).toEqual([400, 'string']);
    const started = await h.call('POST', '/v1/results/year/batches', { token: admin, body: { classIds: classes } });
    expect(started.status, JSON.stringify(started.json)).toBe(200);
    expect(started.json[0]).toMatchObject({ status: 'waiting', total: 2, done: 0 });
    expect((await h.call('POST', '/v1/results/year/batches', { token: admin, body: { classIds: classes } })).status).toBe(409);
    // The worker's turn, run here.
    const school = (await h.registry.query('select id from schools where slug = $1', [h.slug])).rows[0].id;
    const { CardBatches } = await import('../src/school/card-batches.js');
    expect(await (h.app.get(CardBatches) as any).run({ id: 'job_t', schoolId: school, kind: 'exams.yearCards', payload: { batchId: started.json[0].id }, attempts: 0 })).toBe('2 classes.');
    const row = (await h.call('GET', '/v1/results/year/batches', { token: admin })).json[0];
    expect(row).toMatchObject({ status: 'done', total: 2, done: 2 });
    const file = (await h.schoolSql<{ name: string; bytes: number }>('select name, bytes from files where id = $1', [row.fileId]))[0]!;
    expect([file.name.endsWith('.pdf'), file.bytes > 1000]).toEqual([true, true]);
    expect((await h.call('GET', `/v1/files/${row.fileId}/url`, { token: admin })).status).toBe(200);
    expect((await h.call('GET', `/v1/files/${row.fileId}/url`, { token: teacher })).status).toBe(403);
    // A batch running again finds nothing to do.
    expect(await (h.app.get(CardBatches) as any).run({ id: 'job_t2', schoolId: school, kind: 'exams.yearCards', payload: { batchId: row.id }, attempts: 1 })).toBe('Nothing to do.');
    await h.entitle({ features: { 'exams.reportCards': false } });
    try { expect((await h.call('GET', '/v1/results/year/batches', { token: admin })).status).toBe(423); } finally { await h.entitle({ features: {} }); }
  });
});
