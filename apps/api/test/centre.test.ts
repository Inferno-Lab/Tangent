import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, schoolToday, type CommitteePage, type InspectionPage, type StockItem } from '@tangent/contracts';
import { startHarness, type Harness } from './harness.js';

/** The rest of a small centre: daycare and its bill, the menu, stock, the inspection folder, the committee, follow-ups and branches. */
let h: Harness, admin: string, teacher: string, parent: string, stranger: string, child: string, other: string;
const today = () => schoolToday(new Date(), 'Asia/Kolkata');
const get = (url: string, token = admin) => h.call('GET', url, { token });
const send = (method: string, url: string, body?: unknown, token = admin) => h.call(method, url, { token, body });

beforeAll(async () => {
  h = await startHarness();
  await h.entitle({ features: { 'people.followups': true, 'ptm.committee': true } });
  admin = await h.login();
  teacher = await h.login(h.people.classTeacher.email);
  parent = await h.login(h.people.parentOfTwo.phone);
  stranger = await h.login(h.people.parentOfOne.phone);
  const id = async (no: string) => (await h.schoolSql<{ id: string }>('select id from students where admission_no = $1', [no]))[0]!.id;
  child = await id(h.people.parentOfTwo.children![0]!.admissionNo);
  other = await id(h.people.parentOfOne.children![0]!.admissionNo);
}, 240_000);
afterAll(async () => { await h?.close(); });

describe('daycare', () => {
  const plans = [{ key: 'full', name: 'Till six', from: '08:00', to: '18:00', by: 'month', price: 3000 }, { key: 'extra', name: 'By the hour', from: '08:00', to: '17:00', by: 'hour', price: 100 }];
  const month = () => addDays(`${today().slice(0, 7)}-01`, -1).slice(0, 7);
  it('is asked for in the app and answered by the school, never twice for the same days', async () => {
    await h.setSettings({ 'daycare.plans': plans, 'daycare.lateCharge': 50, 'daycare.lateEvery': 30, 'daycare.graceMinutes': 10 });
    const ask = { studentId: child, plan: 'full', from: today(), days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] };
    expect((await send('POST', '/v1/f/daycare/bookings', ask, stranger)).status).toBe(404);
    const b = (await send('POST', '/v1/f/daycare/bookings', ask, parent)).json;
    expect(b).toMatchObject({ status: 'asked', planName: 'Till six' });
    expect((await send('POST', '/v1/f/daycare/bookings', ask, parent)).status).toBe(409);
    expect((await send('POST', `/v1/daycare/bookings/${b.id}/answer`, { yes: false })).json.fields.note).toBeTruthy();
    expect((await send('POST', `/v1/daycare/bookings/${b.id}/answer`, { yes: true })).json.status).toBe('on');
    expect((await send('POST', `/v1/daycare/bookings/${b.id}/answer`, { yes: true })).status).toBe(409);
    await h.setSettings({ 'daycare.familiesAsk': false });
    expect((await send('POST', '/v1/f/daycare/bookings', { ...ask, plan: 'extra' }, parent)).status).toBe(403);
  });
  it('keeps the hours, charges a late pick-up past the grace, and tells the family', async () => {
    const day = addDays(today(), -1);
    const mark = (x: object) => send('POST', '/v1/daycare/mark', { studentId: other, date: day, ...x });
    expect((await mark({ in: '14:00' })).json.fields.plan).toBeTruthy();
    expect((await mark({ plan: 'extra', out: '16:00' })).json.fields.in).toBeTruthy();
    const one = async (x: object) => (await mark(x)).json.find((r: { studentId: string }) => r.studentId === other);
    expect(await one({ plan: 'extra', in: '14:00', out: '17:08' })).toMatchObject({ lateMinutes: 0, lateCharge: 0 });
    expect(await one({ out: '17:40' })).toMatchObject({ lateMinutes: 40, lateCharge: 100 });
    expect((await h.lastMessage(h.people.parentOfOne.phone!))?.body).toMatch(/5:40/);
    expect((await mark({ out: '13:00' })).json.fields.out).toBeTruthy();
    expect((await mark({ date: addDays(today(), 1), in: '09:00' })).status).toBe(400);
  });
  it('bills what was used once, and a second time only what is new', async () => {
    const m = month();
    await h.schoolSql("insert into daycare_days (student_id, on_date, plan, in_at, out_at) values ($1, $2, 'extra', '14:00', '16:30') on conflict (student_id, on_date) do update set in_at = '14:00', out_at = '16:30', late_charge = 0", [other, `${m}-05`]);
    const before = Number((await h.schoolSql<{ n: string }>("select count(*) n from fee_invoices where student_id = $1 and head = 'daycare'", [other]))[0]!.n);
    expect((await get(`/v1/daycare/bill?month=${m}`)).json.find((l: { studentId: string }) => l.studentId === other)).toMatchObject({ days: expect.any(Number), billed: 0 });
    const [a, b] = await Promise.all([send('POST', '/v1/daycare/bill', { month: m, dueOn: today() }), send('POST', '/v1/daycare/bill', { month: m, dueOn: today() })]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(Number((await h.schoolSql<{ n: string }>("select count(*) n from fee_invoices where student_id = $1 and head = 'daycare'", [other]))[0]!.n)).toBe(before + 1);
    await h.schoolSql("insert into daycare_days (student_id, on_date, plan, in_at, out_at) values ($1, $2, 'extra', '14:00', '15:00') on conflict do nothing", [other, `${m}-06`]);
    const more = await send('POST', '/v1/daycare/bill', { month: m, dueOn: today() });
    expect(more.json.billed).toBe(1);
    expect((await send('POST', '/v1/daycare/bill', { month: m, dueOn: today() })).status).toBe(409);
    expect((await send('POST', '/v1/daycare/bill', { month: m, dueOn: today() }, teacher)).status).toBe(403);
  });
});

describe('the menu', () => {
  it('is written by the week, shows what children must not eat, and reaches families only where the school shares it', async () => {
    await send('POST', '/v1/health/notes', { studentId: child, kind: 'allergy', text: 'Peanuts' });
    const w = (await send('PUT', '/v1/menu', { days: [{ date: today(), meals: { snack: 'Poha' } }] })).json;
    expect(w.days).toHaveLength(7);
    expect(w.days.find((d: { date: string }) => d.date === today()).meals.snack).toBe('Poha');
    expect(w.avoid).toContainEqual({ text: 'Peanuts', children: 1 });
    expect((await send('PUT', '/v1/menu', { days: [{ date: today(), meals: { supper: 'Soup' } }] })).status).toBe(400);
    const mine = (await get('/v1/f/menu', parent)).json;
    expect(mine.days.find((d: { date: string }) => d.date === today()).meals.snack).toBe('Poha');
    expect(mine.avoid).toEqual([]);
    await h.setSettings({ 'menu.families': false });
    expect((await get('/v1/f/menu', parent)).status).toBe(403);
    const cleared = (await send('PUT', '/v1/menu', { days: [{ date: today(), meals: { snack: '' } }] })).json;
    expect(cleared.days.find((d: { date: string }) => d.date === today()).meals).toEqual({});
  });
});

describe('stock, kits and uniforms', () => {
  let shirt: StockItem;
  const now = async () => ((await get('/v1/stock/items')).json as StockItem[]).find((i) => i.id === shirt.id)!;
  it('never gives out more than is left, even when two people give at once', async () => {
    shirt = (await send('POST', '/v1/stock/items', { name: 'Shirt', kind: 'uniform', unit: '', price: 400, lowAt: 2 })).json.find((i: StockItem) => i.name === 'Shirt');
    expect((await send('POST', '/v1/stock/items', { name: 'shirt', kind: 'uniform' })).status).toBe(409);
    expect((await send('POST', '/v1/stock/items', { name: 'Rocket', kind: 'space' })).json.fields.kind).toBeTruthy();
    await send('POST', '/v1/stock/count', { itemId: shirt.id, qty: 3 });
    expect((await send('POST', '/v1/stock/count', { itemId: shirt.id, qty: -4 })).json.fields.qty).toBeTruthy();
    const give = (id: string) => send('POST', '/v1/stock/give', { itemId: shirt.id, studentIds: [id], qty: 2, charge: true, dueOn: today() });
    expect([(await Promise.all([give(child), give(other)])).map((r) => r.status).sort()][0]).toEqual([200, 400]);
    expect(await now()).toMatchObject({ left: 1, given: 2, low: true });
  });
  it('takes one back once, with a charge nobody has paid', async () => {
    const m = (await get(`/v1/stock/moves?itemId=${shirt.id}`)).json.find((x: { qty: number; student: string }) => x.qty === -2 && x.student);
    expect(m).toMatchObject({ charged: 800, paid: false, back: false });
    expect((await send('POST', `/v1/stock/moves/${m.id}/back`)).json).toEqual({ stillCharged: false });
    expect((await send('POST', `/v1/stock/moves/${m.id}/back`)).status).toBe(409);
    expect(await now()).toMatchObject({ left: 3, given: 0 });
    expect(await h.schoolSql("select 1 from fee_invoices where head = 'kit'")).toHaveLength(0);
  });
  it('leaves a paid charge for the fees office', async () => {
    await send('POST', '/v1/stock/give', { itemId: shirt.id, studentIds: [child], qty: 1, charge: true, dueOn: today() });
    const inv = (await h.schoolSql<{ id: string }>("select id from fee_invoices where head = 'kit'"))[0]!.id;
    expect((await send('POST', '/v1/fees/payments', { studentId: child, invoiceId: inv, amount: 400, method: 'cash' })).status).toBeLessThan(300);
    const m = (await get(`/v1/stock/moves?studentId=${child}`)).json[0];
    expect((await send('POST', `/v1/stock/moves/${m.id}/back`)).json).toEqual({ stillCharged: true });
    expect(await h.schoolSql("select 1 from fee_invoices where head = 'kit'")).toHaveLength(1);
  });
});

describe('the inspection folder', () => {
  it('says what is missing and what runs out, and how many grown-ups each class has', async () => {
    const page = async () => (await get('/v1/inspection')).json as InspectionPage;
    expect((await page()).missing.map((m) => m.key)).toContain('fire');
    const p = (await send('POST', '/v1/inspection/papers', { type: 'fire', number: 'F-1', issuedOn: addDays(today(), -300), expiresOn: addDays(today(), 20) })).json as InspectionPage;
    expect(p.missing.map((m) => m.key)).not.toContain('fire');
    expect(p.papers[0]).toMatchObject({ typeName: 'Fire safety certificate', state: 'soon' });
    expect((await send('PUT', `/v1/inspection/papers/${p.papers[0]!.id}`, { type: 'fire', expiresOn: addDays(today(), -1) })).json.missing.map((m: { key: string }) => m.key)).toContain('fire');
    await h.setSettings({ 'inspection.childrenPerTeacher': 20 });
    const r = (await page()).ratio[0]!;
    expect(r.needTeachers).toBe(Math.ceil(r.children / 20));
    expect((await get('/v1/inspection', teacher)).status).toBe(403);
  });
  it('reminds whoever keeps the folder on the day a paper runs out, and stops once it is renewed or the module is off', async () => {
    const id = ((await get('/v1/inspection')).json as InspectionPage).papers[0]!.id;
    await send('PUT', `/v1/inspection/papers/${id}`, { type: 'fire', expiresOn: today() });
    expect(await h.job('inspection.due')).toMatch(/^1 papers run out soon, [1-9]\d* told$/);
    await send('PUT', `/v1/inspection/papers/${id}`, { type: 'fire', expiresOn: addDays(today(), 300) });
    expect(await h.job('inspection.due')).toBe('Nothing runs out soon.');
    const mods = (await h.registry.query<{ m: string[] }>("select entitlement->'modules' m from schools where slug = $1", [h.slug])).rows[0]!.m;
    await h.entitle({ modules: mods.filter((m) => m !== 'inspection') });
    try { expect(await h.job('inspection.due')).toBe('off'); } finally { await h.entitle({ modules: mods }); }
  });
  it('prints the registers in one file', async () => {
    const f = await get('/v1/inspection/registers.xlsx');
    expect(f.status).toBe(200);
    expect(f.raw.subarray(0, 2).toString()).toBe('PK');
  });
  it('keeps a concern to few people, and keeps who read it', async () => {
    const list = (await send('POST', '/v1/inspection/concerns', { studentId: child, at: today(), what: 'Came in with a bruise.', done: 'Spoke to the family.' })).json;
    expect(JSON.stringify(list)).not.toContain('bruise');
    expect((await get('/v1/inspection/concerns', teacher)).status).toBe(403);
    const c = (await get(`/v1/inspection/concerns/${list[0].id}`)).json;
    expect(c.what).toContain('bruise');
    expect(c.seen).toHaveLength(1);
    expect((await send('POST', `/v1/inspection/concerns/${list[0].id}/notes`, { note: 'All is well.', close: true })).json).toMatchObject({ status: 'closed', notes: [{ note: 'All is well.' }] });
    expect(JSON.stringify(await h.schoolSql("select detail from audit_log where entity = 'concern'"))).not.toContain('bruise');
  });
});

describe('the parent committee', () => {
  it('checks the school’s own make-up, records meetings, and tells the members', async () => {
    await h.setSettings({ 'ptm.committeeParents': 75, 'ptm.committeeWomen': 50 });
    const member = (x: object) => send('POST', '/v1/committee/members', { role: 'member', from: addDays(today(), -30), ...x });
    await member({ name: 'Meera Shah', side: 'parent', woman: true, phone: '9811100001' });
    const p = (await member({ name: 'Head Teacher', side: 'staff' })).json as CommitteePage;
    expect(p.mix).toMatchObject({ parents: 1, staff: 1, women: 1, needParents: 2, needWomen: 1 });
    expect(p.dueOn).toBe(today());
    const meera = p.members.find((m) => m.name === 'Meera Shah')!;
    expect((await send('POST', '/v1/committee/meetings', { on: addDays(today(), 3), came: [meera.id] })).json.fields.came).toBeTruthy();
    const next = await send('POST', '/v1/committee/meetings', { on: addDays(today(), 3), at: '16:00', place: 'Hall', agenda: 'Annual day', tell: true });
    expect(next.status, JSON.stringify(next.json)).toBe(200);
    expect((await h.lastMessage('+919811100001'))?.body).toContain('Hall');
    const held = (await send('POST', '/v1/committee/meetings', { on: addDays(today(), -40), minutes: 'We met.', came: [meera.id] })).json as CommitteePage;
    expect(held.meetings.find((m) => m.minutes === 'We met.')!.came).toEqual([meera.id]);
    expect((await send('DELETE', `/v1/committee/members/${meera.id}`)).status).toBe(409);
    expect((await member({ name: 'Backwards', to: addDays(today(), -60) })).json.fields.to).toBeTruthy();
  });
});

describe('following up enquiries', () => {
  it('plans what is next, lists who has nothing planned, and keeps why a family said no', async () => {
    const e = (await send('POST', '/v1/admissions', { childName: 'Tara Iyer', gradeSought: 1, guardianName: 'Ravi Iyer', phone: '9811100002' })).json;
    expect((await get('/v1/followups')).json.waiting.map((w: { enquiryId: string }) => w.enquiryId)).toContain(e.id);
    const kind = (await h.app.get((await import('../src/school/support.js')).SettingsService).value(await h.app.get((await import('../src/tenancy/tenant.js')).TenantService).resolve(h.slug), 'admissions.followupKinds', []) as { key: string }[])[0]!.key;
    expect((await send('POST', '/v1/followups', { enquiryId: e.id, kind, on: addDays(today(), -1) })).json.fields.on).toBeTruthy();
    const p = (await send('POST', '/v1/followups', { enquiryId: e.id, kind, on: today(), at: '11:00', note: 'Ask about a visit' })).json;
    const f = p.open.find((x: { enquiryId: string }) => x.enquiryId === e.id);
    expect(f).toMatchObject({ child: 'Tara Iyer', late: false });
    expect(p.waiting.map((w: { enquiryId: string }) => w.enquiryId)).not.toContain(e.id);
    // Due today and for nobody in particular: the admissions office hears of it in the morning, and of nothing once it is done.
    expect(await h.job('admissions.followups')).toMatch(/^[1-9]\d* told$/);
    expect((await send('POST', `/v1/followups/${f.id}/done`, { outcome: 'Coming on Monday' })).json.done[0]).toMatchObject({ outcome: 'Coming on Monday' });
    expect(await h.job('admissions.followups')).toBe('0 told');
    expect((await send('DELETE', `/v1/followups/${f.id}`)).status).toBe(404);
    expect((await send('PATCH', `/v1/admissions/${e.id}`, { stage: 'declined', declineReason: 'Too far' })).json.declineReason).toBe('Too far');
    expect((await get('/v1/followups')).json.reasons).toContainEqual({ name: 'Too far', n: 1 });
    expect((await get('/v1/followups', teacher)).status).toBe(403);
  });
});

describe('branches', () => {
  it('shows a group’s schools side by side, only what each shares and only where it has the module', async () => {
    expect((await get('/v1/branches')).json).toEqual({ group: '', rows: [] });
    await h.addSchool('second-centre', { plan: 'premium', data: 'empty', status: 'live' });
    await h.registry.query("insert into school_groups (id, name) values ('grp_a', 'Two Centres')");
    await h.registry.query("update schools set group_id = 'grp_a'");
    await h.entitle({ modules: ['students', 'staff', 'year', 'campuses'] }, 'second-centre');
    await h.setSettings({ 'campuses.share': ['staff'] }, 'second-centre');
    const p = (await get('/v1/branches')).json;
    expect(p.group).toBe('Two Centres');
    expect(p.rows[0]).toMatchObject({ here: true, reachable: true });
    expect(p.rows[0].students).toBeGreaterThan(100);
    expect(p.rows[1]).toMatchObject({ slug: 'second-centre', here: false, reachable: true, shares: ['staff'], students: 0 });
    await h.entitle({ modules: ['students', 'staff', 'year'] }, 'second-centre');
    expect((await get('/v1/branches')).json.rows[1].reachable).toBe(false);
    expect((await get('/v1/branches', teacher)).status).toBe(403);
  });
});
