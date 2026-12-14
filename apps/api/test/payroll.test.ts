import { readXlsx } from '@tangent/db';
import { schoolToday } from '@tangent/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from './harness.js';

let h: Harness;
let head: string;
let mods: string[];
beforeAll(async () => {
  h = await startHarness();
  head = await h.login();
  mods = (await h.registry.query("select entitlement->'modules' m from schools where slug = $1", [h.slug])).rows[0].m as string[];
}, 240_000);
afterAll(async () => {
  await h?.entitle({ modules: mods, features: {} });
  await h?.close();
});

/** Last month: always over, whatever day the tests run. */
const lastMonth = () => { const [y, m] = schoolToday().split('-').map(Number) as [number, number]; return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };

describe('payroll', () => {
  it('is closed until the console turns it on', async () => {
    await h.entitle({ modules: mods.filter((m) => m !== 'payroll') });
    expect((await h.call('GET', '/v1/payroll/runs', { token: head })).status).toBe(423);
    await h.entitle({ modules: [...new Set([...mods, 'payroll'])] });
    expect((await h.call('GET', '/v1/payroll/runs', { token: head })).status).toBe(200);
  });

  it('sets pay, works out a month from the register, has a second person approve it, pays it and gives each person their payslip', async () => {
    await h.entitle({ modules: [...new Set([...mods, 'payroll'])] });
    const cfg = (await h.call('GET', '/v1/config', { token: head })).json.settings;
    expect(cfg['payroll.rules'].map((r: any) => r.key), 'the India pack').toEqual(['epf', 'esi', 'tds']);
    const accountant = await h.login(h.people.accountant.email);
    const teacher = await h.login(h.people.classTeacher.email);
    const as = (token: string) => ({ get: (u: string) => h.call('GET', u, { token }), send: (m: string, u: string, body?: unknown) => h.call(m, u, { token, body }) });
    const acc = as(accountant), hd = as(head);
    const tid = await h.userId(h.people.classTeacher.email);
    const mid = await h.userId(h.people.mathsTeacher.email);

    // Pay by the school's heads only; a deduction that is not the school's is dropped.
    expect((await acc.send('PUT', `/v1/payroll/pay/${tid}`, { amounts: { bonus: 10 } })).status).toBe(400);
    const set = await acc.send('PUT', `/v1/payroll/pay/${tid}`, { amounts: { basic: 30000, da: 5000, hra: 12000 }, skip: ['nope'], account: '000123456789', bankCode: 'SBIN0001234', bank: 'State Bank' });
    expect(set.json).toMatchObject({ gross: 47000, skip: [], set: true });
    await acc.send('PUT', `/v1/payroll/pay/${mid}`, { amounts: { basic: 15000, hra: 3000 }, skip: ['epf'] });
    const pays = (await acc.get('/v1/payroll/pay')).json;
    expect(pays.find((p: any) => p.userId === tid).set).toBe(true);
    expect(pays.filter((p: any) => !p.set).length).toBeGreaterThan(0);
    // A teacher sees nobody's pay here.
    expect((await h.call('GET', '/v1/payroll/pay', { token: teacher })).status).toBe(403);

    const future = schoolToday().slice(0, 4) === '2099' ? '2100-01' : `${Number(schoolToday().slice(0, 4)) + 1}-01`;
    expect((await acc.send('POST', '/v1/payroll/runs', { month: future })).json.fields).toHaveProperty('month');
    const month = lastMonth();
    const made = await acc.send('POST', '/v1/payroll/runs', { month });
    expect(made.status).toBe(201);
    const run = made.json;
    expect(run).toMatchObject({ month, status: 'draft', people: 2, secondPerson: true, canDecide: false });
    // Unpaid days are the register's absence and unpaid leave; earnings come down by them, and EPF is on the capped basic and DA.
    const reg = (await hd.get(`/v1/staff-attendance/month?month=${month}`)).json.find((r: any) => r.userId === tid);
    const mine = run.slips.find((s: any) => s.userId === tid);
    const unpaid = (reg?.absent ?? 0) + (reg?.leaveUnpaid ?? 0);
    expect(mine.days).toEqual({ base: Number(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()), unpaid, paid: mine.days.base - unpaid });
    expect(mine.gross).toBeCloseTo(47000 * (mine.days.base - unpaid) / mine.days.base, 1);
    expect(mine.lines.find((l: any) => l.key === 'epf')).toMatchObject({ amount: 1800, employer: 1800 });
    expect(mine.net).toBeCloseTo(mine.gross - mine.deductions, 2);
    const other = run.slips.find((s: any) => s.userId === mid);
    expect(other.lines.some((l: any) => l.key === 'epf'), 'left out of EPF').toBe(false);
    expect(other.lines.find((l: any) => l.key === 'esi')?.amount).toBeGreaterThan(0);
    // Worked out again while a draft, it stays one run.
    expect((await acc.send('POST', '/v1/payroll/runs', { month })).json.id).toBe(run.id);
    expect((await acc.get(`/v1/payroll/runs/${run.id}/bank.xlsx`)).status, 'no bank file before approval').toBe(409);

    // It goes to Approvals: the one who sent it cannot decide it, the head can.
    const sent = await acc.send('POST', `/v1/payroll/runs/${run.id}/approve`);
    expect(sent.json.status).toBe('waiting');
    expect((await acc.send('POST', '/v1/payroll/runs', { month })).status).toBe(409);
    expect((await acc.send('DELETE', `/v1/payroll/runs/${run.id}`)).status).toBe(409);
    const ask = (await hd.get('/v1/approvals?view=waiting')).json.find((a: any) => a.kind === 'payroll');
    expect(ask.title).toMatch(/^Pay for /);
    expect((await acc.send('POST', `/v1/approvals/${ask.id}/decision`, { decision: 'approve' })).status).toBe(403);
    expect((await hd.send('POST', `/v1/approvals/${ask.id}/decision`, { decision: 'approve' })).status).toBe(200);
    expect((await acc.get(`/v1/payroll/runs/${run.id}`)).json).toMatchObject({ status: 'approved', approvedBy: h.people.principal.name });

    const bank = await acc.get(`/v1/payroll/runs/${run.id}/bank.xlsx`);
    expect(bank.status).toBe(200);
    const rows = readXlsx(bank.raw);
    expect(rows.find((r) => r.includes('000123456789'))).toEqual(expect.arrayContaining(['SBIN0001234', 'State Bank']));
    expect(rows.some((r) => r.includes('IFSC')), 'the pack’s name for a branch code').toBe(true);
    expect((await acc.get(`/v1/payroll/runs/${run.id}/register.xlsx`)).status).toBe(200);

    // Not in the app until it is paid; then the person reads their own, and nobody else's.
    expect((await h.call('GET', '/v1/f/payslips', { token: teacher })).json).toEqual([]);
    expect((await acc.send('POST', `/v1/payroll/runs/${run.id}/paid`)).json).toMatchObject({ status: 'paid', paidOn: schoolToday() });
    expect((await acc.send('POST', `/v1/payroll/runs/${run.id}/paid`)).status).toBe(409);
    const slips = (await h.call('GET', '/v1/f/payslips', { token: teacher })).json;
    expect(slips).toEqual([expect.objectContaining({ month, net: mine.net })]);
    // Read in the reader's language, whoever made the month and in whatever language.
    expect(slips[0].lines.find((l: any) => l.key === 'epf').name).toBe('Provident fund (EPF)');
    const inGu = (await h.call('GET', '/v1/f/payslips', { token: teacher, headers: { 'accept-language': 'gu' } })).json;
    expect(inGu[0].lines.find((l: any) => l.key === 'epf').name).toBe('પ્રોવિડન્ટ ફંડ (EPF)');
    expect(inGu[0].lines.find((l: any) => l.key === 'basic').name).toBe('બેઝિક પે');
    const pdf = await h.call('GET', `/v1/f/payslips/${slips[0].id}.pdf`, { token: teacher });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
    // Worked out again, the month's payslips are new ones.
    const theirs = (await acc.get(`/v1/payroll/runs/${run.id}`)).json.slips.find((s: any) => s.userId === mid);
    expect((await h.call('GET', `/v1/f/payslips/${theirs.id}.pdf`, { token: teacher })).status).toBe(404);
    // Opened outside the app from a ten-minute link, as receipts are; only one's own.
    const link = (await h.call('POST', `/v1/f/payslips/${slips[0].id}/link`, { token: teacher })).json.url;
    const opened = await h.call('GET', new URL(link).pathname);
    expect(opened.status).toBe(200);
    expect(opened.headers['content-type']).toMatch(/pdf/);
    expect((await h.call('POST', `/v1/f/payslips/${theirs.id}/link`, { token: teacher })).status).toBe(404);
    expect((await acc.get(`/v1/payroll/slips/${theirs.id}.pdf`)).status).toBe(200);
    expect((await acc.get(`/v1/payroll/tax-form/${tid}.pdf`)).status).toBe(200);
    // A paid month cannot be taken back in Approvals.
    expect((await hd.send('POST', `/v1/approvals/${ask.id}/decision`, { decision: 'undo' })).status).toBe(409);

    // The console can keep payslips out of the app.
    await h.entitle({ features: { 'payroll.appSlips': false } });
    try {
      expect((await h.call('GET', '/v1/f/payslips', { token: teacher })).status).toBe(423);
    } finally { await h.entitle({ features: {} }); }
  });

  it('lets the one who runs it approve it where the school asks for no second person', async () => {
    await h.entitle({ modules: [...new Set([...mods, 'payroll'])] });
    await h.setSettings({ 'payroll.secondPerson': false });
    try {
      const accountant = await h.login(h.people.accountant.email);
      const [y] = schoolToday().split('-').map(Number) as [number];
      const month = `${y - 1}-06`;
      const run = (await h.call('POST', '/v1/payroll/runs', { token: accountant, body: { month } })).json;
      expect(run).toMatchObject({ status: 'draft', canDecide: true });
      expect((await h.call('POST', `/v1/payroll/runs/${run.id}/approve`, { token: accountant })).json.status).toBe('approved');
      expect((await h.call('GET', '/v1/approvals?view=waiting', { token: head })).json.some((a: any) => a.kind === 'payroll' && a.title.includes(String(y - 1))), 'nothing waits').toBe(false);
    } finally {
      await h.setSettings({ 'payroll.secondPerson': true });
    }
  });
});
