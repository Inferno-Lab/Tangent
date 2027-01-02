import { COUNTRY_PACKS, SchoolSettingsSchema, packVersion } from '@tangent/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, wizardPayload, type Harness } from './harness.js';

// Configuration belongs to Tangent: changed in the console, followed by the school's own API, never changed by the school.
let h: Harness;
let t: string;
let second: string;
let id: string;
let school: string;

async function launch(slug: string, payload: object = wizardPayload(slug)) {
  const r = await h.c('POST', '/console/v1/wizard/launch', { token: t, body: { payload } });
  for (let i = 0; i < 400; i++) {
    const run = (await h.c('GET', `/console/v1/runs/${r.json.id}`, { token: t })).json;
    if (run.status === 'succeeded' || run.status === 'failed') return run;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  throw new Error('run did not finish');
}

const cfg = () => h.c('GET', `/console/v1/schools/${id}/config`, { token: t });
const patch = (body: object, token = t) => h.c('PATCH', `/console/v1/schools/${id}/config`, { token, body });
const wait = () => new Promise((r) => setTimeout(r, 5_100)); // the school API caches settings for five seconds

beforeAll(async () => {
  h = await startHarness();
  t = await h.signIn();
  await h.invite(t, { name: 'Second Admin', email: 'second@tangent.uno', roles: ['super_admin'] }, 'another-long-pass');
  second = await h.signIn('second@tangent.uno', 'another-long-pass');
  expect((await launch('cfgschool')).status).toBe('succeeded');
  id = (await h.c('GET', '/console/v1/schools', { token: t })).json.find((s: { slug: string }) => s.slug === 'cfgschool').id;
  school = await h.schoolSignIn('cfgschool');
}, 240_000);
afterAll(async () => {
  await h?.close();
});

describe('configuration from the console', () => {
  it('changes settings the school then follows, refuses a stale version, and keeps a history', async () => {
    const before = (await cfg()).json;
    const r = await patch({ expectedVersion: before.version, changes: { 'brand.color': '#0E7490', 'app.layout': { parent: { dock: ['home', 'fees'], home: [], quick: [] }, student: { dock: [], home: [], quick: [] }, teacher: { dock: [], home: [], quick: [] }, driver: { dock: [], home: [], quick: [] } }, 'fees.receiptPrefix': 'GF/{year}/' }, note: 'Brand refresh' });
    expect(r.status).toBe(200);
    expect(r.json.version).toBe(before.version + 1);
    expect(r.json.versions[0]).toMatchObject({ note: 'Brand refresh', by: 'kaushal@tangent.uno' });
    expect((await patch({ expectedVersion: before.version, changes: { 'brand.color': '#1F2937' } })).status).toBe(409);
    // Any colour is allowed (text on it is white or ink, whichever reads); something that is not a colour is not.
    expect((await patch({ expectedVersion: r.json.version, changes: { 'brand.color': 'teal' } })).status).toBe(400);
    expect((await patch({ expectedVersion: r.json.version, changes: { 'modules.enabled': ['people', 'gallery'] } })).status).toBe(400);
    await wait();
    const seen = (await h.s('GET', '/v1/config', { school: 'cfgschool', token: school })).json;
    expect(seen.school.color).toBe('#0E7490');
    expect(seen.app.layout.parent.dock).toEqual(['home', 'fees']);
  });

  it('keeps a phone number in full wherever one is typed: the contact, a setting, a fixed setting and the school’s own numbers', async () => {
    const d = (await h.c('GET', `/console/v1/schools/${id}`, { token: t })).json;
    const saved = await h.c('PATCH', `/console/v1/schools/${id}/details`, { token: t, body: { contact: { ...d.contact, phone: '098200 11001' }, taxNumber: d.taxNumber, board: d.board } });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect((await h.c('GET', `/console/v1/schools/${id}`, { token: t })).json.contact.phone).toBe('+919820011001');
    const set = async (changes: object) => (await patch({ expectedVersion: (await cfg()).json.version, changes })).json.values;
    expect((await set({ 'school.phone': '98200 11001' }))['school.phone']).toBe('+919820011001');
    // Written in full it stays as the school writes it on its letterhead.
    expect((await set({ 'school.phone': '+91 98200 11001' }))['school.phone']).toBe('+91 98200 11001');
    const fix = (locked: boolean) => h.c('PUT', `/console/v1/schools/${id}/config/locks`, { token: t, body: { key: 'school.phone', locked, value: '98200 11001', note: '' } });
    expect((await fix(true)).json.locks).toContainEqual({ key: 'school.phone', value: '+919820011001', note: '' });
    expect((await fix(false)).status).toBe(200);
    const fields = (await cfg()).json.values['fields.custom'] ?? {};
    await set({ 'fields.custom': { ...fields, school: [...(fields.school ?? []), { key: 'hotline', label: 'Hotline', kind: 'phone' }] } });
    expect((await set({ 'school.numbers': { hotline: '98200 11001' } }))['school.numbers']).toMatchObject({ hotline: '+919820011001' });
  });

  it('shows the logo it saved, read back from storage, and the school serves the same logo', async () => {
    expect((await cfg()).json.logoUrl ?? null).toBeNull();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    const { version } = (await cfg()).json;
    const saved = await h.c('POST', `/console/v1/schools/${id}/logo`, { token: t, body: { name: 'logo.png', mime: 'image/png', data: png.toString('base64') } });
    expect(saved.status).toBe(200);
    // The console saves the settings changed with it on top of this version: on the page's own they were refused as stale.
    expect(saved.json.version).toBe(version + 1);
    const url = (await cfg()).json.logoUrl as string;
    expect(url).toMatch(/^https?:\/\//);
    await wait();
    const brand = (await h.s('GET', '/v1/brand', { school: 'cfgschool' })).json;
    expect(brand.logoUrl).toMatch(/^https?:\/\//);
    expect(brand.logoId).toBe((await cfg()).json.values['brand.logoFileId']);
  });

  it('asks who is signing in only where the roles differ, until it is set to always ask', async () => {
    const ask = async () => (await h.s('GET', '/v1/brand', { school: 'cfgschool' })).json.askRole;
    expect(await ask()).toBe(false);
    expect((await patch({ expectedVersion: (await cfg()).json.version, changes: { 'app.askRole': true } })).status).toBe(200);
    await wait();
    expect(await ask()).toBe(true);
  });

  it('gives a new school a splash screen, and the app the one set here', async () => {
    const splash = async () => (await h.s('GET', '/v1/brand', { school: 'cfgschool' })).json.splash;
    expect(await splash()).toEqual({ ground: 'school', tagline: true, poweredBy: true });
    expect((await patch({ expectedVersion: (await cfg()).json.version, changes: { 'app.splashGround': 'pink' } })).status).toBe(400);
    expect((await patch({ expectedVersion: (await cfg()).json.version, changes: { 'app.splashGround': 'night', 'app.splashTagline': false, 'app.splashPoweredBy': false } })).status).toBe(200);
    await wait();
    expect(await splash()).toEqual({ ground: 'night', tagline: false, poweredBy: false });
  });

  it('rolls back to an earlier version', async () => {
    const now = (await cfg()).json;
    const first = now.versions[now.versions.length - 1];
    await patch({ expectedVersion: now.version, changes: { 'school.tagline': 'A new tagline' } });
    const back = await h.c('POST', `/console/v1/schools/${id}/config/rollback`, { token: t, body: { versionId: first.id } });
    expect(back.status).toBe(200);
    expect(back.json.values['school.tagline']).not.toBe('A new tagline');
    expect(back.json.versions[0].note).toBe(`Rolled back to version ${first.version}`);
  });

  it('sends a risky change to a second person, and applies it when they approve', async () => {
    const now = (await cfg()).json;
    const r = await patch({ expectedVersion: now.version, changes: { 'security.twoFactor': false } });
    expect(r.json).toMatchObject({ pending: true });
    expect((await cfg()).json.values['security.twoFactor']).not.toBe(false);
    expect((await h.c('POST', `/console/v1/actions/${r.json.actionId}/approve`, { token: second })).status).toBe(200);
    for (let i = 0; i < 50 && (await cfg()).json.values['security.twoFactor'] !== false; i++) await new Promise((ok) => setTimeout(ok, 100));
    expect((await cfg()).json.values['security.twoFactor']).toBe(false);
    await h.c('POST', `/console/v1/actions/${(await patch({ expectedVersion: (await cfg()).json.version, changes: { 'security.twoFactor': true } })).json.actionId}/approve`, { token: second });
  });

  it('makes roles, decides who holds them, and the school follows', async () => {
    const roles = (await h.c('POST', `/console/v1/schools/${id}/roles`, { token: t, body: { name: 'Fee desk', description: 'Collects fees', permissions: ['fees.read', 'fees.collect', 'students.read'] } })).json;
    const exam = roles.find((r: { key: string }) => r.key === 'custom_fee_desk');
    expect(exam).toMatchObject({ people: 0, locked: false });
    expect((await h.c('POST', `/console/v1/schools/${id}/roles`, { token: t, body: { name: 'Bad', permissions: ['settings.write'] } })).status).toBe(400);
    const principal = roles.find((r: { key: string }) => r.key === 'principal');
    // The principal's role is changed like any other but always keeps the keys to the school.
    expect((await h.c('PUT', `/console/v1/schools/${id}/roles/${principal.id}`, { token: t, body: { name: 'Principal', permissions: [] } })).status).toBe(400);
    // The school adds a teacher of its own; the console decides the role they hold.
    expect((await h.s('POST', '/v1/staff', { school: 'cfgschool', token: school, body: { name: 'Ravi Kumar', email: 'ravi@cfgschool.test', phone: '+91 90000 33333', designation: 'Teacher', roleIds: ['role_teacher'] } })).status).toBe(201);
    const staff = (await cfg()).json.staff.find((s: { designation: string }) => s.designation !== 'Principal');
    expect((await h.c('PUT', `/console/v1/schools/${id}/staff/${staff.id}/role`, { token: t, body: { roleId: exam.id } })).status).toBe(204);
    expect((await cfg()).json.staff.find((s: { id: string }) => s.id === staff.id).roleId).toBe(exam.id);
    expect((await h.s('GET', '/v1/roles', { school: 'cfgschool', token: school })).json.some((r: { key: string }) => r.key === 'custom_fee_desk')).toBe(true);
    const preview = (await h.c('GET', `/console/v1/schools/${id}/config/preview?roleId=${exam.id}`, { token: t })).json;
    const labels = preview.menu.flatMap((g: { pages: { label: string }[] }) => g.pages.map((p) => p.label));
    expect(labels).toContain('Fees');
    expect(labels).not.toContain('Timetable');
  });

  it('saves a setup as a template and applies it to another school, but never who the school is', async () => {
    const saved = (await h.c('POST', '/console/v1/config-templates', { token: t, body: { schoolId: id, name: 'Cfg standard' } })).json;
    const tpl = saved.find((x: { name: string }) => x.name === 'Cfg standard');
    expect(tpl.roles).toBeGreaterThan(0);
    expect((await launch('cfgtwo')).status).toBe('succeeded');
    const two = (await h.c('GET', '/console/v1/schools', { token: t })).json.find((s: { slug: string }) => s.slug === 'cfgtwo').id;
    expect((await h.c('POST', `/console/v1/config-templates/${tpl.id}/apply`, { token: t, body: { schoolIds: [two] } })).json.applied).toBe(1);
    const after = (await h.c('GET', `/console/v1/schools/${two}/config`, { token: t })).json;
    expect(after.values['fees.receiptPrefix']).toBe('GF/{year}/');
    expect(after.values['school.name']).not.toBe((await cfg()).json.values['school.name']);
    expect(after.roles.some((r: { key: string }) => r.key === 'custom_fee_desk')).toBe(true);
  });

  it('answers what a school asks for, and keeps configuration away from support and the school', async () => {
    await h.s('POST', '/v1/change-requests', { school: 'cfgschool', token: school, body: { area: 'App layout', message: 'Please add Events to the bottom tabs.' } });
    const open = (await h.c('GET', '/console/v1/change-requests', { token: t })).json;
    const req = open.find((x: { schoolSlug: string }) => x.schoolSlug === 'cfgschool');
    expect(req).toMatchObject({ area: 'App layout', status: 'open' });
    expect((await h.c('POST', `/console/v1/change-requests/${req.id}/answer`, { token: t, body: { status: 'done', answer: 'Added Events to the tabs.' } })).status).toBe(204);
    expect((await h.s('GET', '/v1/change-requests', { school: 'cfgschool', token: school })).json[0]).toMatchObject({ status: 'done', answer: 'Added Events to the tabs.' });
    await h.invite(t, { name: 'Sam Support', email: 'sam@tangent.uno', roles: ['support'] }, 'long-enough-pass');
    const sam = await h.signIn('sam@tangent.uno', 'long-enough-pass');
    expect((await patch({ expectedVersion: 1, changes: { 'school.tagline': 'x' } }, sam)).status).toBe(403);
    await h.invite(t, { name: 'Ira Implement', email: 'ira@tangent.uno', roles: ['implementation'] }, 'long-enough-pass');
    const ira = await h.signIn('ira@tangent.uno', 'long-enough-pass');
    expect((await patch({ expectedVersion: (await cfg()).json.version, changes: { 'school.tagline': 'Set by implementation' } }, ira)).status).toBe(200);
    // The school changes its own settings now, never Tangent's (the app's look stays with Tangent).
    const own = await h.s('GET', '/v1/settings/edit', { school: 'cfgschool', token: school });
    expect((await h.s('PATCH', '/v1/settings', { school: 'cfgschool', token: school, body: { expectedVersion: own.json.version, changes: { 'brand.color': '#123456' } } })).status).toBe(400);
  });
});

describe('modules per school', () => {
  const push = (params: object) => h.c('POST', '/console/v1/actions', { token: t, body: { action: 'entitlements.push', schoolId: id, params } });
  const row = async () => (await h.c('GET', '/console/v1/entitlements', { token: t })).json.find((r: { id: string }) => r.id === id);

  it('gives a module at once, and takes anything away only after a second person approves', async () => {
    const before = await row();
    expect(before.active).not.toContain('library');
    const give = await push({ modules: [...before.modules, 'library'], dates: { library: { until: '2099-12-31' } } });
    expect(give.json.status).toBe('done');
    expect(give.json.summary).toMatch(/added Library/);
    const take = await push({ features: { 'fees.onlinePayment': false } });
    expect(take.json.status).toBe('pending_approval');
    expect(take.json.summary).toMatch(/takes away Fees: Families pay in the app/);
    expect((await h.c('POST', `/console/v1/actions/${take.json.id}/approve`, { token: t })).status).toBe(403);
    expect((await h.c('POST', `/console/v1/actions/${take.json.id}/approve`, { token: second })).json.status).toBe('done');
    const after = (await h.c('GET', `/console/v1/schools/${id}`, { token: t })).json.entitlement;
    expect(after.active).toContain('library');
    expect(after.features).toEqual({ 'fees.onlinePayment': false });
    expect(after.dates.library).toEqual({ until: '2099-12-31' });
    // The school's own API follows: paying in the app is refused, the rest of Fees still works.
    const paid = await h.s('POST', '/v1/f/fees/x/pay', { school: 'cfgschool', token: school, body: {} });
    expect(paid.status).toBe(423);
    expect((await h.s('GET', '/v1/fees/summary', { school: 'cfgschool', token: school })).status).toBe(200);
  }, 60_000);

  it('refuses a module that is not built yet, before anyone approves anything', async () => {
    const r = await push({ modules: ['people', 'fees', 'hostel'] });
    expect(r.status).toBe(400);
    expect(r.json.message).toMatch(/not built yet/);
  });

  it('bills the plan plus each module added on top of it, and nothing during a trial', async () => {
    await h.c('POST', '/console/v1/billing/generate', { token: t, body: { period: '2030-01' } });
    const inv = (await h.c('GET', '/console/v1/billing/invoices', { token: t })).json.find((i: { schoolId: string; period: string }) => i.schoolId === id && i.period === '2030-01');
    expect(inv.lines.map((l: { label: string }) => l.label)).toEqual([expect.stringMatching(/plan/), 'Library (added)']);
    expect(inv.amount).toBe(inv.lines.reduce((a: number, l: { amount: number }) => a + l.amount, 0));
    expect((await push({ trialUntil: '2031-12-31' })).json.status).toBe('done');
    await h.c('POST', '/console/v1/billing/generate', { token: t, body: { period: '2031-06' } });
    const none = (await h.c('GET', '/console/v1/billing/invoices', { token: t })).json.filter((i: { schoolId: string; period: string }) => i.schoolId === id && i.period === '2031-06');
    expect(none).toEqual([]);
  }, 60_000);

  it('re-applies part of a starter pack only after a second person approves, and only what differs', async () => {
    const parts = (await h.c('GET', `/console/v1/schools/${id}/packs/preview?country=GB&curriculum=IB`, { token: t })).json;
    const exams = parts.find((p: { group: string }) => p.group === 'exams');
    expect(exams.changes.some((c: { key: string }) => c.key === 'grading.scale')).toBe(true);
    expect((await h.c('POST', `/console/v1/schools/${id}/packs/apply`, { token: t, body: { country: 'GB', curriculum: 'IB', groups: [] } })).status).toBe(400);
    const asked = await h.c('POST', `/console/v1/schools/${id}/packs/apply`, { token: t, body: { country: 'GB', curriculum: 'IB', groups: ['exams'], note: 'Moving to IB grading' } });
    expect(asked.json.status).toBe('pending_approval');
    // Nothing changes until someone else approves.
    expect((await h.c('GET', `/console/v1/schools/${id}/packs/preview?country=GB&curriculum=IB`, { token: t })).json.some((p: { group: string }) => p.group === 'exams')).toBe(true);
    const done = await h.c('POST', `/console/v1/actions/${asked.json.actionId}/approve`, { token: second });
    expect(done.json.status, JSON.stringify(done.json)).toBe('done');
    const after = (await h.c('GET', `/console/v1/schools/${id}/packs/preview?country=GB&curriculum=IB`, { token: t })).json;
    expect(after.some((p: { group: string }) => p.group === 'exams')).toBe(false);
    // The other parts were left as they were.
    expect(after.length).toBe(parts.length - 1);
    // The school records which pack it was given and that pack's version then.
    const cfg = (await h.c('GET', `/console/v1/schools/${id}/config`, { token: t })).json;
    expect(cfg.pack).toMatchObject({ country: 'GB', curriculum: 'IB', version: packVersion('GB', 'IB') });
    expect(packVersion('GB', 'IB')).not.toBe(packVersion('GB', 'British'));
  }, 60_000);
  it('bills in the contract’s currency at its rate, never mixing currencies, and keeps the data in its region', async () => {
    await push({ trialUntil: null });
    const d = (await h.c('GET', `/console/v1/schools/${id}`, { token: t })).json;
    const details = (b: Record<string, unknown>) => h.c('PATCH', `/console/v1/schools/${id}/details`, { token: t,
      body: { contact: { name: d.contact.name || 'Office', phone: d.contact.phone || '+14155550100', email: d.contact.email || 'office@example.org' }, taxNumber: d.taxNumber, board: d.board, ...b } });
    const price = (b: Record<string, unknown>) => h.c('PATCH', `/console/v1/schools/${id}/price`, { token: t, body: b });
    expect((await price({ currency: 'USD' })).status).toBe(400);
    expect((await details({ residency: 'somewhere-else' })).status).toBe(400);
    const ok = await details({ residency: d.region });
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    expect((await price({ currency: 'USD', rate: 0.012 })).status).toBe(200);
    await h.c('POST', '/console/v1/billing/generate', { token: t, body: { period: '2032-01' } });
    const inv = (await h.c('GET', '/console/v1/billing/invoices', { token: t })).json.find((i: { schoolId: string; period: string }) => i.schoolId === id && i.period === '2032-01');
    expect(inv.currency).toBe('USD');
    expect(inv.amount).toBeCloseTo(inv.lines.reduce((a: number, l: { amount: number }) => a + l.amount, 0), 2);
    // Its own price for the plan and for a module added on top replaces the list's, in the next invoice.
    const list = inv.lines.length;
    expect((await price({ perStudentYear: 120, modules: { nosuch: 1 } })).status).toBe(400);
    expect((await price({ perStudentYear: 120 })).status).toBe(200);
    await h.registry.query('update schools set students_count = 100 where id = $1', [id]);
    await h.c('POST', '/console/v1/billing/generate', { token: t, body: { period: '2032-02' } });
    const own = (await h.c('GET', '/console/v1/billing/invoices', { token: t })).json.find((i: { schoolId: string; period: string }) => i.schoolId === id && i.period === '2032-02');
    expect(own.lines).toHaveLength(list);
    expect(own.lines[0].amount).toBe(1000);
    // The rest of the contract is another form's: neither one writes over the other.
    await details({ contract: { endsOn: '2033-01-31', noticeDays: 30 } });
    expect((await h.c('GET', `/console/v1/schools/${id}`, { token: t })).json.contract).toMatchObject({ perStudentYear: 120, endsOn: '2033-01-31', noticeDays: 30 });
    await price({});
    await details({ residency: '' });
  }, 60_000);

  // A test per pack (docs/module-plan.md §7): a new school in each country starts with every value its pack fills, and nothing of India.
  const INDIA = /₹|\bINR\b|en-IN|Asia\/Kolkata|\+91\b|\bGST\b|\bUPI\b|\bCBSE\b|\bICSE\b|\bRTE\b|\bPAN\b|gstin|udise|aadhaar|apaar|\blakhs?\b|\bcrores?\b/i;
  const COUNTRIES = [
    { country: 'GB', timezone: 'Europe/London', locale: 'en-GB', currency: 'GBP', board: 'British', contactPhone: '+44 20 7946 0000' },
    { country: 'US', timezone: 'America/New_York', locale: 'en-US', currency: 'USD', board: 'American', contactPhone: '+1 415 555 0100' },
    { country: 'AE', timezone: 'Asia/Dubai', locale: 'en-AE', currency: 'AED', board: 'International', contactPhone: '+971 4 555 0100' },
  ];
  for (const b of COUNTRIES) {
    it(`starts a school in ${b.country} with its own ways, every value its pack fills, and nothing of India`, async () => {
      const slug = `pack${b.country.toLowerCase()}`;
      const base = wizardPayload(slug);
      const run = await launch(slug, { ...base, basics: { ...base.basics, ...b } });
      expect(run.status).toBe('succeeded');
      const school = (await h.c('GET', '/console/v1/schools', { token: t })).json.find((x: any) => x.slug === slug);
      const v = (await h.c('GET', `/console/v1/schools/${school.id}/config`, { token: t })).json.values;
      expect(v['school.timezone']).toBe(b.timezone);
      expect(v['school.currency']).toBe(b.currency);
      expect(v['fees.paymentMethods'].map((m: any) => m.key)).not.toContain('upi');
      if (b.country === 'GB') expect(v['grading.scale'][0].grade).toBe('9');
      expect(JSON.stringify(v).match(INDIA)?.[0] ?? null).toBeNull();
      // Every setting the pack fills arrives as the pack wrote it: none left empty.
      const pack = COUNTRY_PACKS[b.country]!;
      expect(Object.keys(pack).filter((k) => JSON.stringify(v[k]) !== JSON.stringify(SchoolSettingsSchema.shape[k as keyof typeof SchoolSettingsSchema.shape].parse(pack[k])))).toEqual([]);
      expect((await h.registry.query('select timezone, currency from schools where slug = $1', [slug])).rows[0]).toEqual({ timezone: b.timezone, currency: b.currency });
    }, 120_000);
  }
});
