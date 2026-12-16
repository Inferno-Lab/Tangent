import { addDays } from '@tangent/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from './harness.js';

// Year-end changes the whole school (classes, students, the current year), so it runs on a database of its own.
let h: Harness;
let token: string;
beforeAll(async () => {
  h = await startHarness();
  token = await h.login();
}, 240_000);
afterAll(async () => {
  await h?.close();
});

describe('mediums', () => {
  it('names each class’s medium from the school’s list, keeps it a year on, and finds its students', async () => {
    const settings = (await h.call('GET', '/v1/settings', { token })).json;
    const mediums = [{ key: 'english', name: 'English' }, { key: 'gujarati', name: 'Gujarati' }];
    expect((await h.call('PATCH', '/v1/settings', { token, body: { expectedVersion: settings.version, changes: { 'classes.mediums': mediums } } })).status).toBe(200);
    const classes = (await h.call('GET', '/v1/classes', { token })).json as { id: string; name: string; grade: number; section: string; medium: string | null; studentCount: number }[];
    expect(classes.every((c) => c.medium === null)).toBe(true);
    // A class with students whose next grade exists: it moves to Gujarati, and the next grade gains a Gujarati class of its own.
    const from = classes.find((c) => c.studentCount > 0 && classes.some((x) => x.grade === c.grade + 1))!;
    const put = (row: Record<string, string>) => h.call('PUT', '/v1/setup/classes', { token, body: { row } });
    expect((await put({ class: from.name, grade: String(from.grade), section: from.section, medium: 'Gujarati' })).status).toBe(200);
    for (const c of classes.filter((x) => x.grade === from.grade + 1)) expect((await put({ class: c.name, grade: String(c.grade), section: c.section, medium: 'english' })).status).toBe(200);
    expect((await put({ class: `${from.grade + 1} G`, grade: String(from.grade + 1), section: 'G', medium: 'Gujarati' })).status).toBe(200);
    // A medium the school does not teach in is refused, by name.
    const odd = await put({ class: from.name, grade: String(from.grade), section: from.section, medium: 'Hindi' });
    expect(odd.status).toBe(400);
    expect(JSON.stringify(odd.json)).toContain('Gujarati');

    const after = (await h.call('GET', '/v1/classes', { token })).json as typeof classes;
    expect(after.find((c) => c.id === from.id)!.medium).toBe('gujarati');
    const gujarati = after.find((c) => c.name === `${from.grade + 1} G`)!;
    expect(gujarati.medium).toBe('gujarati');
    // A year on, the class goes to the next grade's class in its own medium, not the one with its letter.
    const preview = (await h.call('GET', '/v1/year/promotion', { token })).json;
    expect(preview.classes.find((c: any) => c.fromClassId === from.id).toClassId).toBe(gujarati.id);

    const list = (await h.call('GET', '/v1/students?medium=gujarati&limit=100', { token })).json;
    expect(list.total).toBe(from.studentCount);
    expect(list.items.every((s: any) => s.classId === from.id)).toBe(true);
    expect((await h.call('GET', '/v1/students/summary?medium=gujarati', { token })).status).toBe(200);
  }, 120_000);
});

describe('year-end', () => {
  it('promotes only into a drafted year, and starts the year only after a promotion into it', async () => {
    const view = (await h.call('GET', '/v1/year', { token })).json;
    const current = view.years.find((y: any) => y.status === 'current');
    const preview = (await h.call('GET', '/v1/year/promotion', { token })).json;
    const moves = preview.classes.map((c: any) => ({ fromClassId: c.fromClassId, toClassId: c.toClassId }));
    // Into the current year: refused (a promotion goes into the next year).
    expect((await h.call('POST', '/v1/year/promotion', { token, body: { toYear: current.id, moves, detained: [], leaving: [] } })).status).toBe(409);
    const startsOn = addDays(current.endsOn, 1);
    expect((await h.call('POST', '/v1/year', { token, body: { label: 'Next year', startsOn, endsOn: addDays(startsOn, 364) } })).status).toBe(204);
    const draft = (await h.call('GET', '/v1/year', { token })).json.years.find((y: any) => y.status === 'draft');
    expect((await h.call('POST', `/v1/year/${draft.id}/start`, { token })).status).toBe(409);
    // The school numbers its rolls by name (its pack): each class it moves into is numbered 1, 2… in order of name, and undo puts the old numbers back.
    const rolls = () => h.schoolSql<{ id: string; class_id: string; roll_no: string; name: string }>("select id, class_id, roll_no, name from students where status = 'active' order by id");
    const before = await rolls();
    const first = await h.call('POST', '/v1/year/promotion', { token, body: { toYear: draft.id, moves, detained: [], leaving: [] } });
    expect(first.status).toBe(200);
    const numbered = await rolls();
    for (const cls of new Set(numbered.map((s) => s.class_id))) {
      const inIt = numbered.filter((s) => s.class_id === cls).sort((a, b) => Number(a.roll_no) - Number(b.roll_no));
      expect(inIt.map((s) => s.roll_no)).toEqual(inIt.map((_, i) => String(i + 1)));
      const byName = await h.schoolSql<{ id: string }>("select id from students where class_id = $1 and status = 'active' order by name, id", [cls]);
      expect(inIt.map((s) => s.id)).toEqual(byName.map((s) => s.id));
    }
    // Each student moved up keeps the move in their class history, dated the day the new year starts; undo takes it away.
    const movedUp = numbered.find((s) => before.find((b) => b.id === s.id)!.class_id !== s.class_id)!;
    const history = async () => (await h.call('GET', `/v1/students/${movedUp.id}`, { token })).json.classHistory;
    expect(await history()).toEqual([expect.objectContaining({ on: startsOn })]);
        expect((await h.call('POST', `/v1/year/promotion/${first.json.runId}/undo`, { token })).status).toBeLessThan(300);
    expect(await history()).toEqual([]);
    expect(await rolls()).toEqual(before);
    const run = await h.call('POST', '/v1/year/promotion', { token, body: { toYear: draft.id, moves, detained: [], leaving: [] } });
    expect(run.status).toBe(200);
    expect(run.json.moved + run.json.left).toBeGreaterThan(0);
    expect((await h.call('POST', `/v1/year/${draft.id}/start`, { token })).status).toBe(204);
    const after = (await h.call('GET', '/v1/year', { token })).json.years;
    expect(after.find((y: any) => y.id === draft.id).status).toBe('current');
    expect(after.find((y: any) => y.id === current.id).status).toBe('archived');
  }, 120_000);
});
