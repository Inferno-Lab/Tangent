import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { totp } from '@tangent/security';
import { Cockpit } from '../src/cockpit.js';
import { Vault } from '../src/vault.js';
import { startHarness, wizardPayload, type Harness } from './harness.js';

// The vault (super admins, nothing more to type) and the founders' cockpit (money, costs, school health, sales).
let h: Harness;
let t: string;
let id: string;
const KEY = 'JBSWY3DPEHPK3PXP';
const login = { kind: 'login', title: 'Render', folder: 'Platform', url: 'https://dashboard.render.com', username: 'ops@tangent.uno', password: 'correct horse battery staple 9!', totp: '' };

beforeAll(async () => {
  h = await startHarness();
  t = await h.signIn();
  const r = await h.c('POST', '/console/v1/wizard/launch', { token: t, body: { payload: wizardPayload('cockpitschool') } });
  for (let i = 0; i < 400; i++) {
    const run = (await h.c('GET', `/console/v1/runs/${r.json.id}`, { token: t })).json;
    if (run.status === 'succeeded') break;
    if (run.status === 'failed') throw new Error('launch failed');
    await new Promise((ok) => setTimeout(ok, 100));
  }
  id = (await h.c('GET', '/console/v1/schools', { token: t })).json.find((s: { slug: string }) => s.slug === 'cockpitschool').id;
  // A known size and a live school with a plan, so the sums can be checked.
  await h.registry.query("update schools set students_count = 300, status = 'live', went_live_at = now() - interval '60 days' where id = $1", [id]);
}, 240_000);
afterAll(async () => {
  await h?.close();
});

describe('who opens the vault', () => {
  it('is every super admin, with nothing more to type; every other role is refused', async () => {
    expect((await h.c('GET', '/console/v1/vault', { token: t })).status).toBe(200);
    for (const role of ['support', 'implementation', 'finance', 'auditor', 'compliance', 'release_manager']) {
      await h.invite(t, { name: `${role} person`, email: `${role}@tangent.uno`, roles: [role] }, 'a-long-password-1');
      const other = await h.signIn(`${role}@tangent.uno`, 'a-long-password-1');
      expect((await h.c('GET', '/console/v1/vault', { token: other })).status).toBe(403);
      expect((await h.c('POST', '/console/v1/vault/items', { token: other, body: login })).status).toBe(403);
    }
  });
});

describe('the vault', () => {
  let item: string;
  it('keeps an item sealed: the list shows no secret, opening shows it, the database shows neither', async () => {
    const made = await h.c('POST', '/console/v1/vault/items', { token: t, body: login });
    expect(made.status).toBe(200);
    item = made.json.id;
    const view = (await h.c('GET', '/console/v1/vault', { token: t })).json;
    const row = view.items.find((i: { id: string }) => i.id === item);
    expect(row).toMatchObject({ title: 'Render', folder: 'Platform', hasSecret: true, version: 1 });
    expect(JSON.stringify(row)).not.toContain('battery');
    expect((await h.c('GET', `/console/v1/vault/items/${item}`, { token: t })).json.password).toBe(login.password);
    const raw = (await h.registry.query('select * from vault_items where id = $1', [item])).rows[0];
    expect(JSON.stringify(raw)).not.toContain('battery');
    expect(JSON.stringify(raw)).not.toContain('Render');
    const opened = (await h.registry.query("select count(*)::int n from console_audit where entity = 'vault' and entity_id = $1 and action = 'vault.opened'", [item])).rows[0].n;
    expect(opened).toBe(1);
  });

  it('never overwrites another founder’s change, keeps every earlier version, and puts one back', async () => {
    const save = (body: object) => h.c('PUT', `/console/v1/vault/items/${item}`, { token: t, body: { ...login, ...body } });
    expect((await save({ password: 'a-second-long-password-77', expectedVersion: 1 })).json.version).toBe(2);
    const stale = await save({ password: 'a-third-long-password-88', expectedVersion: 1 });
    expect(stale.status).toBe(409);
    const open = (await h.c('GET', `/console/v1/vault/items/${item}`, { token: t })).json;
    expect(open.password).toBe('a-second-long-password-77');
    expect(open.openedThisMonth).toBe(2);
    // shown by name, not by email
    expect(open.versions[0].changedBy).not.toContain('@');
    expect(open.versions.map((v: { version: number }) => v.version)).toEqual([1]);
    const back = await h.c('POST', `/console/v1/vault/items/${item}/versions/${open.versions[0].id}/restore`, { token: t, body: { expectedVersion: 2 } });
    expect(back.json.version).toBe(3);
    expect((await h.c('GET', `/console/v1/vault/items/${item}`, { token: t })).json.password).toBe(login.password);
  });

  it('takes an authenticator key or its otpauth link, refuses anything else, and shows the live code', async () => {
    const open = (await h.c('GET', `/console/v1/vault/items/${item}`, { token: t })).json;
    expect((await h.c('PUT', `/console/v1/vault/items/${item}`, { token: t, body: { ...login, totp: 'not a key', expectedVersion: open.version } })).status).toBe(400);
    const ok = await h.c('PUT', `/console/v1/vault/items/${item}`, { token: t, body: { ...login, totp: `otpauth://totp/Render:ops?secret=${KEY.toLowerCase()}&issuer=Render`, expectedVersion: open.version } });
    expect(ok.status).toBe(200);
    expect((await h.c('GET', `/console/v1/vault/items/${item}`, { token: t })).json.totp).toBe(KEY);
    const code = (await h.c('GET', `/console/v1/vault/items/${item}/code`, { token: t })).json;
    expect([totp(KEY), totp(KEY, Date.now() - 30_000)]).toContain(code.code);
    expect(code.secondsLeft).toBeGreaterThan(0);
  });

  it('keeps files, refuses one too large, and downloads each exactly', async () => {
    const data = Buffer.from('incorporation certificate %PDF-1.4').toString('base64');
    const f = await h.c('POST', `/console/v1/vault/items/${item}/files`, { token: t, body: { name: 'cert.pdf', mime: 'application/pdf', data } });
    expect(f.status).toBe(200);
    const got = await h.console.inject({ method: 'GET', url: `/console/v1/vault/files/${f.json.id}`, headers: { authorization: `Bearer ${t}` } });
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-disposition']).toContain('attachment');
    expect(got.rawPayload.toString()).toBe('incorporation certificate %PDF-1.4');
    expect((await h.c('POST', `/console/v1/vault/items/${item}/files`, { token: t, body: { name: 'big.bin', mime: 'application/octet-stream', data: 'A'.repeat(14_500_000) } })).status).toBe(400);
    expect((await h.c('DELETE', `/console/v1/vault/files/${f.json.id}`, { token: t })).status).toBe(204);
  });

  it('finds weak and reused passwords, and reminds once as an item nears its end', async () => {
    await h.c('POST', '/console/v1/vault/items', { token: t, body: { ...login, title: 'Neon', password: 'short1' } });
    await h.c('POST', '/console/v1/vault/items', { token: t, body: { ...login, title: 'Neon copy', password: 'short1' } });
    const soon = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const cert = (await h.c('POST', '/console/v1/vault/items', { token: t, body: { kind: 'certificate', title: 'Domain certificate', expiresOn: soon } })).json.id;
    const health = (await h.c('GET', '/console/v1/vault', { token: t })).json.health;
    expect(health.weak.length).toBe(2);
    expect(health.reused.some((g: string[]) => g.length === 2)).toBe(true);
    expect(health.expiring).toContain(cert);
    const vault = h.console.get(Vault);
    await vault.daily();
    expect((await h.registry.query('select reminded_days from vault_items where id = $1', [cert])).rows[0].reminded_days).toBe(7);
    await vault.daily();
    expect((await h.registry.query('select reminded_days from vault_items where id = $1', [cert])).rows[0].reminded_days).toBe(7);
  });

  it('bins, restores, and deletes for good only from the bin', async () => {
    const x = (await h.c('POST', '/console/v1/vault/items', { token: t, body: { kind: 'note', title: 'Bank manager' } })).json.id;
    expect((await h.c('DELETE', `/console/v1/vault/items/${x}/purge`, { token: t })).status).toBe(409);
    expect((await h.c('DELETE', `/console/v1/vault/items/${x}`, { token: t })).status).toBe(204);
    expect((await h.c('GET', '/console/v1/vault', { token: t })).json.bin.map((b: { id: string }) => b.id)).toContain(x);
    expect((await h.c('PUT', `/console/v1/vault/items/${x}`, { token: t, body: { kind: 'note', title: 'Bank manager 2', expectedVersion: 1 } })).status).toBe(409);
    expect((await h.c('POST', `/console/v1/vault/items/${x}/restore`, { token: t })).status).toBe(204);
    await h.c('DELETE', `/console/v1/vault/items/${x}`, { token: t });
    expect((await h.c('DELETE', `/console/v1/vault/items/${x}/purge`, { token: t })).status).toBe(204);
    expect((await h.c('GET', `/console/v1/vault/items/${x}`, { token: t })).status).toBe(404);
  });

  it('imports a Bitwarden list, and a locked copy comes back only with its passphrase', async () => {
    const csv = 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\nStores,,login,Google Play,,,,https://play.google.com,dev@tangent.uno,a-long-store-password-1,\n,,note,Wifi code,On the router,,,,,,\n,,login,Broken,,,,https://x.test,me,pw-long-enough-1234,not-a-key\n';
    const imp = (await h.c('POST', '/console/v1/vault/import', { token: t, body: { csv } })).json;
    expect(imp).toMatchObject({ added: 3, totpDropped: 1 });
    const before = (await h.c('GET', '/console/v1/vault', { token: t })).json.items.length;
    expect((await h.c('POST', '/console/v1/vault/export', { token: t, body: { passphrase: 'short' } })).status).toBe(400);
    const copy = (await h.c('POST', '/console/v1/vault/export', { token: t, body: { passphrase: 'a very long passphrase' } })).json;
    expect(copy.name).toMatch(/\.tangentvault$/);
    expect(copy.file).not.toContain('Google Play');
    expect((await h.c('POST', '/console/v1/vault/restore', { token: t, body: { file: copy.file, passphrase: 'the wrong passphrase' } })).status).toBe(400);
    // Everything is there already: nothing is added twice.
    expect((await h.c('POST', '/console/v1/vault/restore', { token: t, body: { file: copy.file, passphrase: 'a very long passphrase' } })).json).toEqual({ added: 0, skipped: before });
  });
});

describe('the console’s own messages', () => {
  it('are read only by super admins in the Test inbox and in Activity', async () => {
    await h.invite(t, { name: 'Ivy Impl', email: 'ivy@tangent.uno', roles: ['implementation'] }, 'ivy-long-password');
    const ivy = await h.signIn('ivy@tangent.uno', 'ivy-long-password');
    // An invitation is waiting in the Test inbox.
    await h.c('POST', '/console/v1/team', { token: t, body: { name: 'Pending One', email: 'pending@tangent.uno', roles: ['support'] } });
    const mine = (await h.c('GET', '/console/v1/sandbox', { token: t })).json as { schoolSlug: string }[];
    const theirs = (await h.c('GET', '/console/v1/sandbox', { token: ivy })).json as { schoolSlug: string }[];
    expect(mine.some((m) => m.schoolSlug === 'console')).toBe(true);
    expect(theirs.some((m) => m.schoolSlug === 'console')).toBe(false);
    const act = (await h.c('GET', '/console/v1/integrations/activity', { token: ivy })).json.rows as { schoolSlug: string; body: string }[];
    expect(act.filter((r) => r.schoolSlug === 'console').every((r) => !r.body.includes('/join?token='))).toBe(true);
  });
});

describe('money', () => {
  let inv: string;
  it('records part payments, then paid, takes the last one back, and shows a credit when paid more', async () => {
    expect((await h.c('POST', '/console/v1/billing/generate', { token: t, body: { period: '2026-01' } })).json.created).toBe(1);
    const all = (await h.c('GET', '/console/v1/billing/invoices', { token: t })).json;
    const i = all.find((x: { schoolId: string; period: string }) => x.schoolId === id && x.period === '2026-01');
    inv = i.id;
    const pay = (amount: number | null) => h.c('POST', `/console/v1/billing/invoices/${inv}/paid`, { token: t, body: { amount, paidOn: '2026-02-01', reference: 'NEFT 1' } });
    expect((await pay(100)).status).toBe(204);
    let now = (await h.c('GET', '/console/v1/billing/invoices', { token: t })).json.find((x: { id: string }) => x.id === inv);
    expect(now).toMatchObject({ paid: 100, status: 'overdue' });
    expect(now.left).toBe(i.amount - 100);
    expect((await pay(now.left + 50)).status).toBe(204);
    now = (await h.c('GET', '/console/v1/billing/invoices', { token: t })).json.find((x: { id: string }) => x.id === inv);
    expect(now.status).toBe('paid');
    expect((await h.c('GET', '/console/v1/cockpit/owed', { token: t })).json.credits).toEqual([expect.objectContaining({ schoolId: id, amount: 50 })]);
    expect((await pay(10)).status).toBe(409);
    expect((await h.c('DELETE', `/console/v1/billing/invoices/${inv}/paid`, { token: t })).status).toBe(204);
    expect((await h.c('DELETE', `/console/v1/billing/invoices/${inv}/paid`, { token: t })).status).toBe(204);
    // Both taken back: nothing paid, and (never sent) not yet owed.
    expect((await h.c('GET', '/console/v1/billing/invoices', { token: t })).json.find((x: { id: string }) => x.id === inv)).toMatchObject({ paid: 0, left: i.amount, status: 'draft' });
    expect((await h.c('GET', '/console/v1/cockpit/owed', { token: t })).json.rows.some((r: { invoiceId: string }) => r.invoiceId === inv)).toBe(false);
  });

  it('cancels with a credit note (never while paid), and the month is made again', async () => {
    await h.c('POST', `/console/v1/billing/invoices/${inv}/paid`, { token: t, body: { amount: 1, paidOn: '2026-02-01', reference: 'cash' } });
    expect((await h.c('POST', `/console/v1/billing/invoices/${inv}/cancel`, { token: t, body: { note: 'Wrong student count' } })).status).toBe(409);
    await h.c('DELETE', `/console/v1/billing/invoices/${inv}/paid`, { token: t });
    expect((await h.c('POST', `/console/v1/billing/invoices/${inv}/cancel`, { token: t, body: { note: 'Wrong student count' } })).status).toBe(204);
    expect((await h.c('POST', '/console/v1/billing/generate', { token: t, body: { period: '2026-01' } })).json.created).toBe(1);
    expect((await h.c('GET', '/console/v1/cockpit/owed', { token: t })).json.rows.some((r: { invoiceId: string }) => r.invoiceId === inv)).toBe(false);
  });

  it('reminds an unpaid invoice once per stage, never while it is disputed', async () => {
    const all = (await h.c('GET', '/console/v1/billing/invoices', { token: t })).json;
    const fresh = all.find((x: { schoolId: string; period: string; status: string }) => x.schoolId === id && x.period === '2026-01' && x.status !== 'cancelled');
    await h.registry.query("update invoices set status = 'sent', sent_at = now() where id = $1", [fresh.id]);
    const cockpit = h.console.get(Cockpit);
    expect((await h.c('PUT', `/console/v1/billing/invoices/${fresh.id}/dispute`, { token: t, body: { note: 'They say the count was 280' } })).status).toBe(204);
    expect(await cockpit.remindInvoices()).toBe(0);
    await h.c('DELETE', `/console/v1/billing/invoices/${fresh.id}/dispute`, { token: t });
    expect(await cockpit.remindInvoices()).toBe(1);
    expect(await cockpit.remindInvoices()).toBe(0);
    const reminded = (await h.c('GET', '/console/v1/billing/invoices', { token: t })).json.find((x: { id: string }) => x.id === fresh.id).reminders;
    // Months late: only the latest stage is due, and earlier ones are never sent after it.
    expect(reminded.map((r: { stage: string }) => r.stage)).toEqual(['call20']);
    // A founder can remind now: it goes to the school's contact and counts as a reminder; never while disputed.
    const now = await h.c('POST', `/console/v1/cockpit/owed/${fresh.id}/remind`, { token: t });
    expect(now.status).toBe(200);
    expect(now.json.to).toContain('@');
    const owed = (await h.c('GET', '/console/v1/cockpit/owed', { token: t })).json;
    expect(owed.rows.find((r: { invoiceId: string }) => r.invoiceId === fresh.id).reminders.map((r: { stage: string }) => r.stage)).toEqual(['call20', 'manual']);
    await h.c('PUT', `/console/v1/billing/invoices/${fresh.id}/dispute`, { token: t, body: { note: 'Count' } });
    expect((await h.c('POST', `/console/v1/cockpit/owed/${fresh.id}/remind`, { token: t })).status).toBe(409);
    await h.c('DELETE', `/console/v1/billing/invoices/${fresh.id}/dispute`, { token: t });
    // A payment in the last week is listed as paid this week.
    const today = new Date().toISOString().slice(0, 10);
    await h.c('POST', `/console/v1/billing/invoices/${fresh.id}/paid`, { token: t, body: { amount: 1, paidOn: today, reference: 'NEFT 9' } });
    expect((await h.c('GET', '/console/v1/cockpit/owed', { token: t })).json.paidWeek).toEqual([expect.objectContaining({ invoiceId: fresh.id, amount: 1, paidOn: today, reference: 'NEFT 9' })]);
    await h.c('DELETE', `/console/v1/billing/invoices/${fresh.id}/paid`, { token: t });
  });

  it('works out recurring revenue from the price list, and the same as billing', async () => {
    const rev = (await h.c('GET', '/console/v1/cockpit/revenue', { token: t })).json;
    expect(rev.paying).toBe(1);
    expect(rev.mrr).toBeGreaterThan(0);
    expect(rev.arr).toBeCloseTo(rev.mrr * 12, 1);
    expect(rev.byPlan[0]).toMatchObject({ key: 'standard', schools: 1 });
    expect(rev.forecast).toHaveLength(3);
    expect(rev.top[0]).toMatchObject({ schoolId: id, students: expect.any(Number) });
    // A contract that ends next month is named in that month, pays it, and is gone from the month after.
    const next = rev.forecast[0].month;
    await h.registry.query(`update schools set contract = jsonb_set(contract, '{endsOn}', to_jsonb($2::text)) where id = $1`, [id, `${next}-15`]);
    const ending = (await h.c('GET', '/console/v1/cockpit/revenue', { token: t })).json;
    expect(ending.ending).toEqual([expect.objectContaining({ schoolId: id, endsOn: `${next}-15`, amount: rev.mrr, dealId: null })]);
    expect(ending.forecast[0]).toMatchObject({ steady: rev.mrr, ending: [expect.any(String)] });
    expect(ending.forecast[1].steady).toBe(0);
    await h.registry.query("update schools set contract = jsonb_set(contract, '{endsOn}', 'null') where id = $1", [id]);
    // What was invoiced, month by month, oldest first; and a module added on top is told apart from more students.
    expect(rev.history.map((x: { period: string }) => x.period)).toEqual([...rev.history.map((x: { period: string }) => x.period)].sort());
    const [prev, last] = ['2031-01', '2031-02'];
    await h.registry.query("insert into invoices (id, school_id, school_name, period, amount, status, lines, currency) values ('inv_t1', $1, 'T', $2, 100, 'sent', $3, 'INR'), ('inv_t2', $1, 'T', $4, 160, 'sent', $5, 'INR')",
      [id, prev, JSON.stringify([{ label: 'Plan', amount: 100 }]), last, JSON.stringify([{ label: 'Plan', amount: 130 }, { label: 'Library (added)', amount: 30 }])]);
    const grown = (await h.c('GET', '/console/v1/cockpit/revenue', { token: t })).json.change;
    expect(grown).toMatchObject({ period: last, previous: prev, modules: 30, grew: 30, who: { modules: [expect.any(String)], grew: [expect.any(String)] } });
    expect(grown.net).toBe(grown.added + grown.modules + grown.grew - grown.shrank - grown.left);
    await h.registry.query("delete from invoices where id in ('inv_t1', 'inv_t2')");
    // In a trial it pays nothing yet, and shows what it would.
    await h.registry.query(`update schools set entitlement = jsonb_set(entitlement, '{trialUntil}', to_jsonb((current_date + 20)::text)) where id = $1`, [id]);
    const trial = (await h.c('GET', '/console/v1/cockpit/revenue', { token: t })).json;
    expect(trial.paying).toBe(0);
    expect(trial.trials[0]).toMatchObject({ schoolId: id, wouldPay: rev.mrr });
    await h.registry.query("update schools set entitlement = entitlement - 'trialUntil' where id = $1", [id]);
  });

  it('keeps cost settings, prices storage per gigabyte, and reads every school’s size', async () => {
    const bad = await h.c('PUT', '/console/v1/cockpit/costs/settings', { token: t, body: { budget: -1 } });
    expect(bad.status).toBe(400);
    await h.c('PUT', '/console/v1/cockpit/costs/settings', { token: t, body: { budget: 5000, storagePerGb: 10, databasePerGb: 20, platform: [{ label: 'Render', amount: 700 }] } });
    const c = (await h.c('GET', '/console/v1/cockpit/costs', { token: t })).json;
    expect(c.unread).toEqual([]);
    const row = c.rows.find((r: { schoolId: string }) => r.schoolId === id);
    expect(row.databaseBytes).toBeGreaterThan(0);
    expect(row.database).toBeGreaterThan(0);
    expect(c.total).toBeCloseTo(c.rows.reduce((a: number, r: { total: number }) => a + r.total, 0) + 700, 1);
  });

  it('scores school health, and the summary goes to whoever asks', async () => {
    const rows = (await h.c('GET', '/console/v1/cockpit/health?fresh=1', { token: t })).json;
    const me = rows.find((r: { schoolId: string }) => r.schoolId === id);
    expect(['good', 'watch', 'risk']).toContain(me.state);
    expect(me.score).toBeGreaterThanOrEqual(0);
    expect(me.signals.schoolDays).toBeGreaterThan(0);
    // School days follow the school's own week as its servers read it, a setting Tangent fixed for it included: open only on
    // Saturdays, the two weeks before today hold two of them (less any holiday).
    const ent = (await h.registry.query<{ entitlement: { overrides?: Record<string, unknown> } }>('select entitlement from schools where id = $1', [id])).rows[0]!.entitlement;
    await h.registry.query('update schools set entitlement = $2 where id = $1', [id, JSON.stringify({ ...ent, overrides: { ...ent.overrides, 'calendar.weeklyOff': ['sun', 'mon', 'tue', 'wed', 'thu', 'fri'] } })]);
    const saturdays = (await h.c('GET', '/console/v1/cockpit/health?fresh=1', { token: t })).json.find((r: { schoolId: string }) => r.schoolId === id).signals.schoolDays;
    expect(saturdays).toBeLessThanOrEqual(2);
    expect(saturdays).toBeLessThan(me.signals.schoolDays);
    await h.registry.query('update schools set entitlement = $2 where id = $1', [id, JSON.stringify(ent)]);
    await h.registry.query("update schools set went_live_at = now() where id = $1", [id]);
    expect((await h.c('GET', '/console/v1/cockpit/health?fresh=1', { token: t })).json.find((r: { schoolId: string }) => r.schoolId === id).state).toBe('settling');
    // The cached answer ends as soon as a school is paused (and comes back when it is live again), without ?fresh.
    const state = async () => (await h.c('GET', '/console/v1/cockpit/health', { token: t })).json.find((r: { schoolId: string }) => r.schoolId === id).state;
    expect(await state()).toBe('settling');
    await h.registry.query("update schools set status = 'suspended' where id = $1", [id]);
    expect(await state()).toBe('paused');
    await h.registry.query("update schools set status = 'live' where id = $1", [id]);
    expect(await state()).toBe('settling');
    const sent = await h.c('POST', '/console/v1/cockpit/summary/send', { token: t });
    expect(sent.json.to).toEqual(['kaushal@tangent.uno']);
  });
});

describe('sales and renewals', () => {
  it('warns about a school entered twice, needs a reason to lose one, and sets an agreed one up once', async () => {
    const deal = { schoolName: 'Hillview Academy', contactName: 'Ana Ruiz', contactEmail: 'ana@hillview.test', contactPhone: '+44 7700 900123', country: 'GB', students: 400, plan: 'standard', modules: ['people'], discountPct: 10 };
    const made = await h.c('POST', '/console/v1/sales/deals', { token: t, body: deal });
    expect(made.status).toBe(200);
    expect(made.json.yearly).toBeGreaterThan(0);
    expect(made.json.monthly).toBeCloseTo(made.json.yearly / 12, 1);
    expect((await h.c('POST', '/console/v1/sales/deals', { token: t, body: { ...deal, schoolName: 'The Hillview School' } })).status).toBe(409);
    expect((await h.c('POST', '/console/v1/sales/deals', { token: t, body: { ...deal, schoolName: 'The Hillview School', force: true } })).status).toBe(200);
    expect((await h.c('PUT', `/console/v1/sales/deals/${made.json.id}`, { token: t, body: { ...deal, stage: 'lost' } })).status).toBe(400);
    expect((await h.c('POST', `/console/v1/sales/deals/${made.json.id}/setup`, { token: t })).status).toBe(409);
    await h.c('PUT', `/console/v1/sales/deals/${made.json.id}`, { token: t, body: { ...deal, stage: 'agreed' } });
    const draft = (await h.c('POST', `/console/v1/sales/deals/${made.json.id}/setup`, { token: t })).json.draftId;
    expect((await h.c('POST', `/console/v1/sales/deals/${made.json.id}/setup`, { token: t })).json.draftId).toBe(draft);
    const d = (await h.c('GET', `/console/v1/wizard/drafts/${draft}`, { token: t })).json;
    expect(d.data.basics).toMatchObject({ name: 'Hillview Academy', contactEmail: 'ana@hillview.test', country: 'GB' });
  });

  it('lists each contract’s end and notice, and reminds once as it nears', async () => {
    const det = (await h.c('GET', `/console/v1/schools/${id}`, { token: t })).json;
    const ends = new Date(Date.now() + 50 * 86_400_000).toISOString().slice(0, 10);
    const r = await h.c('PATCH', `/console/v1/schools/${id}/details`, { token: t, body: { contact: det.contact, taxNumber: det.taxNumber, board: det.board, residency: det.residency, contract: { ...det.contract, endsOn: ends, noticeDays: 60 } } });
    expect(r.status).toBe(200);
    const row = (await h.c('GET', '/console/v1/sales/renewals', { token: t })).json.find((x: { schoolId: string }) => x.schoolId === id);
    expect(row).toMatchObject({ endsOn: ends, state: 'notice', daysLeft: 50 });
    const cockpit = h.console.get(Cockpit);
    expect(await cockpit.remindRenewals()).toBe(1);
    expect(await cockpit.remindRenewals()).toBe(0);
    // A renewal deal belongs to its school: the school's own name is no twin, the cockpit finds it, and it is never set up.
    const renewal = await h.c('POST', '/console/v1/sales/deals', { token: t, body: { schoolName: det.name, renews: id, stage: 'proposal', nextStep: 'Renewal call', nextOn: ends } });
    expect(renewal.status).toBe(200);
    expect(renewal.json).toMatchObject({ schoolId: id, renews: id, draftId: null });
    expect((await h.c('GET', '/console/v1/cockpit/revenue', { token: t })).json.ending.find((e: { schoolId: string }) => e.schoolId === id)).toMatchObject({ dealId: renewal.json.id, nextOn: ends });
    await h.c('PUT', `/console/v1/sales/deals/${renewal.json.id}`, { token: t, body: { schoolName: det.name, stage: 'agreed' } });
    expect((await h.c('POST', `/console/v1/sales/deals/${renewal.json.id}/setup`, { token: t })).status).toBe(409);
    expect((await h.c('POST', '/console/v1/sales/deals', { token: t, body: { schoolName: 'Nowhere', renews: 'sch_missing' } })).status).toBe(404);
    await h.c('DELETE', `/console/v1/sales/deals/${renewal.json.id}`, { token: t });
  });
});
