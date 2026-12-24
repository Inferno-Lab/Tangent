import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STARTER_FEE_HEADS, addDays, feeHeadStem, schoolToday } from '@tangent/contracts';
import { startHarness, type Harness } from './harness.js';

let h: Harness;
let token: string;
beforeAll(async () => {
  h = await startHarness();
  token = await h.login();
}, 240_000);
afterAll(async () => {
  await h?.close();
});

const call = (method: string, path: string, body?: unknown) => h.call(method, path, { token, body });
const pool = async () => (await h.app.get((await import('../src/tenancy/tenant.js')).TenantService).resolve(h.slug));

describe('fee categories', () => {
  it('bills a category its own fee in place of the everyone fee of that head, and refuses a category the school does not have', async () => {
    await h.setSettings({ 'fees.categories': [{ key: 'staff', name: 'Staff child' }] });
    try {
      const stu = (await call('GET', `/v1/students?classId=${await h.classId('3 A')}`)).json.items.slice(0, 2).map((s: any) => s.id);
      expect((await call('PATCH', `/v1/students/${stu[0]}`, { feeCategory: 'royalty' })).status).toBe(400);
      expect((await call('PATCH', `/v1/students/${stu[0]}`, { feeCategory: 'Staff child' })).json.feeCategory).toBe('staff');
      const due = addDays(schoolToday(), 40);
      const put = (row: Record<string, string>) => call('PUT', '/v1/setup/fee_structures', { row });
      const first = await put({ grade: '3', head: 'tuition', title: 'Cat check', amount: '1000', due_on: due });
      expect(first.status, JSON.stringify(first.json)).toBe(200);
      const second = await put({ grade: '3', head: 'tuition', title: 'Cat check staff', amount: '200', due_on: due, fee_category: 'staff' });
      expect(second.status, JSON.stringify(second.json)).toBe(200);
      const rows = (await call('GET', '/v1/setup')).json.find((s: any) => s.kind === 'fee_structures').rows;
      const all = rows.find((r: any) => r.title === 'Cat check'), staff = rows.find((r: any) => r.title === 'Cat check staff');
      await call('POST', `/v1/setup/fee_structures/${all.id}/apply`);
      await call('POST', `/v1/setup/fee_structures/${staff.id}/apply`);
      const titles = async (id: string) => (await call('GET', `/v1/fees/invoices?studentId=${id}`)).json.map((i: any) => i.title);
      expect(await titles(stu[0])).toContain('Cat check staff');
      expect(await titles(stu[0])).not.toContain('Cat check');
      expect(await titles(stu[1])).toContain('Cat check');
      expect(await titles(stu[1])).not.toContain('Cat check staff');
      // A child who joins Grade 3 now is billed the everyone fee still to come, as the class was; a fee already due is not.
      await put({ grade: '3', head: 'tuition', title: 'Cat check past', amount: '500', due_on: addDays(schoolToday(), -5) });
      const past = (await call('GET', '/v1/setup')).json.find((s: any) => s.kind === 'fee_structures').rows.find((r: any) => r.title === 'Cat check past');
      await call('POST', `/v1/setup/fee_structures/${past.id}/apply`);
      const joiner = (await call('POST', '/v1/students', { name: 'Joiner Child', classId: await h.classId('3 A'), dob: '2018-03-04', guardianName: 'Joiner Parent', guardianPhone: '+919811100221' })).json;
      expect(await titles(joiner.id)).toContain('Cat check');
      expect(await titles(joiner.id)).not.toContain('Cat check staff');
      expect(await titles(joiner.id)).not.toContain('Cat check past');
    } finally {
      await h.setSettings({ 'fees.categories': [] });
    }
  });
});

describe('fees in parts, concessions and years', () => {
  const fees = async () => (await call('GET', '/v1/setup')).json.find((s: any) => s.kind === 'fee_structures').rows;
  const bills = async (id: string) => (await call('GET', `/v1/fees/invoices?studentId=${id}`)).json;

  it('bills a fee by its plan, takes a concession off, and works bills to come out again when one is given', async () => {
    const today = schoolToday(), soon = addDays(today, 45);
    await h.setSettings({
      'fees.plans': [{ key: 'two', name: 'In two', parts: [{ key: 'a', name: 'First', month: 1, day: 1, share: 40 }, { key: 'b', name: 'Second', month: Number(soon.slice(5, 7)), day: Number(soon.slice(8)), share: 60 }] }],
      'fees.concessions': [{ key: 'staff', name: 'Staff child', who: 'category', categories: ['staff'], amount: 25 }, { key: 'award', name: 'Award', who: 'chosen', amount: 50 }],
      'fees.categories': [{ key: 'staff', name: 'Staff child' }],
    });
    try {
      const [a, b] = (await call('GET', `/v1/students?classId=${await h.classId('4 A')}`)).json.items.map((s: any) => s.id);
      await call('PATCH', `/v1/students/${a}`, { feeCategory: 'staff' });
      const put = await call('PUT', '/v1/setup/fee_structures', { row: { grade: '4', head: 'tuition', title: 'Plan check', amount: '1000', due_on: soon, plan: 'In two' } });
      expect(put.status, JSON.stringify(put.json)).toBe(200);
      const fee = (await fees()).find((r: any) => r.title === 'Plan check');
      expect(fee.plan).toBe('two');
      expect((await call('POST', `/v1/setup/fee_structures/${fee.id}/apply`)).json.created).toBeGreaterThan(2);
      expect((await call('POST', `/v1/setup/fee_structures/${fee.id}/apply`)).json.created).toBe(0);
      const of = async (id: string, part: string) => (await bills(id)).find((i: any) => i.title === `Plan check · ${part}`);
      expect(await of(a, 'Second')).toMatchObject({ amount: 450, full: 600, concession: 'Staff child', dueOn: soon });
      expect(await of(b, 'First')).toMatchObject({ amount: 400, full: null, concession: '' });
      // Given by hand: only what is still to come changes, and taking it back puts the bill right again.
      expect((await call('PUT', '/v1/fees/concessions', { studentId: b, concession: 'award', given: true })).status).toBe(400);
      expect((await call('PUT', '/v1/fees/concessions', { studentId: b, concession: 'award', given: true, reason: 'Chess team' })).json).toMatchObject([{ key: 'award', given: true }]);
      expect(await of(b, 'Second')).toMatchObject({ amount: 300, full: 600, concession: 'Award' });
      const detail = (await call('GET', `/v1/fees/invoice/${(await of(b, 'Second')).id}`)).json;
      expect(detail).toMatchObject({ amount: 300, full: 600, outstanding: 300 });
      await call('PUT', '/v1/fees/concessions', { studentId: b, concession: 'award', given: false });
      expect(await of(b, 'Second')).toMatchObject({ amount: 600, full: null });
      await call('PATCH', `/v1/students/${a}`, { feeCategory: '' });
      expect(await of(a, 'Second')).toMatchObject({ amount: 600, full: null });
      // A plan a fee uses cannot be dropped; one dropped before that rule stops the bill instead of charging the whole fee at
      // once, and never stops a child being admitted.
      const { version } = (await call('GET', '/v1/settings')).json;
      const drop = await call('PATCH', '/v1/settings', { expectedVersion: version, changes: { 'fees.plans': [] } });
      expect(drop.status, JSON.stringify(drop.json)).toBe(400);
      expect(drop.json.fields['fees.plans']).toMatch(/In two is still used by 1 record/);
      await h.setSettings({ 'fees.plans': [] });
      expect((await call('POST', `/v1/setup/fee_structures/${fee.id}/apply`)).status).toBe(409);
      const joiner = await call('POST', '/v1/students', { name: 'Plan Joiner', classId: await h.classId('4 A'), dob: '2016-04-02', guardianName: 'Pat Joiner', guardianPhone: '+91 90000 44999' });
      expect(joiner.status, JSON.stringify(joiner.json)).toBe(201);
    } finally {
      await (await pool()).pool.query("update fee_structures set plan = null where title = 'Plan check'");
      await h.setSettings({ 'fees.plans': [], 'fees.concessions': [], 'fees.categories': [] });
    }
  });

  it('counts a brother or sister the school linked by hand, as one sharing a guardian, and stops when the link goes', async () => {
    await h.setSettings({ 'fees.concessions': [{ key: 'sib', name: 'Second child', who: 'sibling', fromChild: 2, amount: 50 }] });
    try {
      const kids = (await call('GET', `/v1/students?classId=${await h.classId('5 A')}`)).json.items.map((s: any) => s.id) as string[];
      // Two children of the class with no brother or sister at the school.
      const alone: string[] = [];
      for (const x of kids) if (alone.length < 2 && !(await call('GET', `/v1/students/${x}`)).json.siblings.length) alone.push(x);
      const [a, b] = alone;
      expect(b).toBeDefined();
      expect((await call('PUT', '/v1/setup/fee_structures', { row: { grade: '5', head: 'tuition', title: 'Sibling check', amount: '1000', due_on: addDays(schoolToday(), 40) } })).status).toBe(200);
      const fee = (await fees()).find((r: any) => r.title === 'Sibling check');
      await call('POST', `/v1/setup/fee_structures/${fee.id}/apply`);
      const off = async () => (await Promise.all([a!, b!].map(async (id) => (await bills(id)).find((i: any) => i.title === 'Sibling check')))).filter((i) => i.concession === 'Second child').length;
      const before = await off();
      const linked = await call('POST', `/v1/students/${a}/siblings`, { otherId: b });
      expect(linked.status, JSON.stringify(linked.json)).toBe(200);
      expect(linked.json).toContainEqual(expect.objectContaining({ id: b, linked: true }));
      expect((await call('GET', `/v1/students/${b}`)).json.siblings).toContainEqual(expect.objectContaining({ id: a, linked: true }));
      expect(before).toBe(0);
      expect(await off()).toBe(1);
      // The desk takes one payment for the family, the linked child's bills with it.
      expect((await call('GET', `/v1/fees/family?studentId=${a}`)).json.map((k: any) => k.studentId)).toContain(b);
      expect((await call('POST', `/v1/students/${a}/siblings`, { otherId: a })).status).toBe(400);
      expect((await call('DELETE', `/v1/students/${a}/siblings/${b}`)).json).not.toContainEqual(expect.objectContaining({ id: b }));
      expect(await off()).toBe(0);
    } finally {
      await h.setSettings({ 'fees.concessions': [] });
    }
  });

  it('keeps each year its own fees: the draft copies them raised, and removing it takes only its own', async () => {
    const year = (await call('GET', '/v1/year')).json.years.find((y: any) => y.status === 'current');
    const was = await fees();
    const n = Number(year.startsOn.slice(0, 4)) + 1;
    const label = `${n}-${String(n + 1).slice(2)}`;
    const made = await call('POST', '/v1/year', { label, startsOn: addDays(year.endsOn, 1), endsOn: addDays(year.endsOn, 360), raisePct: 10 });
    expect(made.status, JSON.stringify(made.json)).toBeLessThan(300);
    const draft = (await call('GET', '/v1/year')).json.years.find((y: any) => y.status === 'draft');
    const rows = await fees();
    const next = rows.filter((r: any) => r.year === label);
    expect(next).toHaveLength(was.length);
    expect(rows.filter((r: any) => r.year === year.label)).toEqual(was);
    const one = was.find((r: any) => Number(r.amount) === 1000) ?? was[0];
    expect(next.some((r: any) => r.grade === one.grade && Number(r.amount) === Math.round(Number(one.amount) * 110) / 100)).toBe(true);
    // Nobody is in their new grade yet, so next year's fee cannot be billed.
    expect((await call('POST', `/v1/setup/fee_structures/${next[0].id}/apply`)).status).toBe(409);
    expect((await call('DELETE', `/v1/year/${draft.id}`)).status).toBeLessThan(300);
    expect(await fees()).toEqual(was);
  });
});

describe('one receipt for many dues, cheques and credit', () => {
  it('pays several bills on one number, keeps the rest as credit, and uses it later', async () => {
    const stu = (await call('GET', `/v1/students?classId=${await h.classId('6 B')}`)).json.items[0].id;
    const due = addDays(schoolToday(), 20);
    await call('POST', '/v1/students/assign-fee', { ids: [stu], head: 'tuition', title: 'Lines A', amount: 300, dueOn: due });
    await call('POST', '/v1/students/assign-fee', { ids: [stu], head: 'tuition', title: 'Lines B', amount: 200, dueOn: due });
    await call('POST', '/v1/students/assign-fee', { ids: [stu], head: 'tuition', title: 'Lines C', amount: 150, dueOn: due });
    const bills = (await call('GET', `/v1/fees/invoices?studentId=${stu}`)).json;
    const id = (title: string) => bills.find((i: any) => i.title === title).id;
    // Too much on a bill is said under that line.
    const over = await call('POST', '/v1/fees/receipts', { studentId: stu, method: 'cash', lines: [{ invoiceId: id('Lines A'), amount: 301 }] });
    expect(over.status).toBe(400);
    expect(Object.keys(over.json.fields ?? {})).toContain('lines.0.amount');
    const r = await call('POST', '/v1/fees/receipts', { studentId: stu, method: 'cash', lines: [{ invoiceId: id('Lines A'), amount: 300 }, { invoiceId: id('Lines B'), amount: 200 }], toCredit: 100 });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json).toMatchObject({ total: 600, credit: 100, pending: false });
    expect((await call('GET', `/v1/fees/credit?studentId=${stu}`)).json.balance).toBe(100);
    // Credit pays the next bill, no more than there is.
    expect((await call('POST', '/v1/fees/receipts', { studentId: stu, method: 'credit', lines: [{ invoiceId: id('Lines C'), amount: 150 }] })).status).toBe(400);
    expect((await call('POST', '/v1/fees/receipts', { studentId: stu, method: 'credit', lines: [{ invoiceId: id('Lines C'), amount: 100 }] })).status).toBe(200);
    expect((await call('GET', `/v1/fees/credit?studentId=${stu}`)).json.balance).toBe(0);
    await h.setSettings({ 'fees.advances': false });
    try {
      expect((await call('POST', '/v1/fees/receipts', { studentId: stu, method: 'cash', lines: [], toCredit: 50 })).status).toBe(400);
    } finally {
      await h.setSettings({ 'fees.advances': true });
    }
    // The receipt is cancelled whole: both lines and its credit.
    const pay = (await call('GET', `/v1/fees/invoice/${id('Lines A')}`)).json.payments[0];
    // Someone else asks for it, the head decides.
    const accountant = await h.login(h.people.accountant.email);
    const ask = await h.call('POST', `/v1/fees/receipts/${pay.id}/cancel`, { token: accountant, body: { reason: 'Entered twice' } });
    expect(ask.status, ask.text).toBe(200);
    const t = await pool();
    const [apr] = (await t.pool.query("select id from approvals where kind = 'receipt_cancel' and status = 'pending' and payload->>'paymentId' = $1", [pay.id])).rows;
    const ok = await call('POST', `/v1/approvals/${apr.id}/decision`, { decision: 'approve' });
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    const lines = (await t.pool.query('select cancelled_at is not null c from payments where receipt_no = $1', [r.json.receiptNo])).rows;
    expect(lines).toEqual([{ c: true }, { c: true }]);
    // The credit it left goes with it, and the receipt that spent it is taken back: that bill is owed again, never a balance below nothing.
    const owed = async () => (await call('GET', `/v1/fees/invoices?studentId=${stu}`)).json;
    expect((await call('GET', `/v1/fees/credit?studentId=${stu}`)).json.balance).toBe(0);
    expect((await owed()).find((i: any) => i.title === 'Lines A').paid).toBe(0);
    expect((await owed()).find((i: any) => i.title === 'Lines C').paid).toBe(0);
    // Undone, everything counts again.
    expect((await call('POST', `/v1/approvals/${apr.id}/decision`, { decision: 'undo' })).status).toBe(200);
    expect((await owed()).find((i: any) => i.title === 'Lines C').paid).toBe(100);
    expect((await call('GET', `/v1/fees/credit?studentId=${stu}`)).json.balance).toBe(0);
  });

  it('holds a cheque until it clears, and a bounce owes the bill again with the school’s charge', async () => {
    const stu = (await call('GET', `/v1/students?classId=${await h.classId('6 B')}`)).json.items[1].id;
    await call('POST', '/v1/students/assign-fee', { ids: [stu], head: 'tuition', title: 'Cheque check', amount: 400, dueOn: addDays(schoolToday(), 20) });
    const inv = (await call('GET', `/v1/fees/invoices?studentId=${stu}`)).json.find((i: any) => i.title === 'Cheque check');
    await h.setSettings({ 'fees.bounceCharge': 250 });
    try {
      const r = (await call('POST', '/v1/fees/receipts', { studentId: stu, method: 'cheque', reference: '004512', bank: 'City Bank', lines: [{ invoiceId: inv.id, amount: 400 }] })).json;
      expect(r.pending).toBe(true);
      const row = (await call('GET', `/v1/fees/receipts?query=${encodeURIComponent(r.receiptNo)}`)).json.items[0];
      expect(row).toMatchObject({ status: 'pending', bank: 'City Bank' });
      expect((await call('POST', `/v1/fees/receipts/${encodeURIComponent(r.receiptNo)}/cheque`, { cleared: false })).status).toBe(400);
      expect((await call('POST', `/v1/fees/receipts/${encodeURIComponent(r.receiptNo)}/cheque`, { cleared: false, reason: 'Funds not sufficient' })).status).toBe(204);
      const after = (await call('GET', `/v1/fees/invoices?studentId=${stu}`)).json;
      expect(after.find((i: any) => i.id === inv.id)).toMatchObject({ paid: 0 });
      expect(after.find((i: any) => i.title === `Cheque returned: ${r.receiptNo}`)).toMatchObject({ amount: 250 });
      expect((await call('POST', `/v1/fees/receipts/${encodeURIComponent(r.receiptNo)}/cheque`, { cleared: true })).status).toBe(409);
      const again = (await call('POST', '/v1/fees/receipts', { studentId: stu, method: 'cheque', lines: [{ invoiceId: inv.id, amount: 400 }] })).json;
      expect((await call('POST', `/v1/fees/receipts/${encodeURIComponent(again.receiptNo)}/cheque`, { cleared: true })).status).toBe(204);
      expect((await call('GET', `/v1/fees/receipts?query=${encodeURIComponent(again.receiptNo)}`)).json.items[0].status).toBe('cleared');
    } finally {
      await h.setSettings({ 'fees.bounceCharge': 0 });
    }
  });
});

describe('late fees and reminders', () => {
  it('charges a fee by the day after the grace days up to the cap, once per run, and catches up a missed run', async () => {
    const t = await pool();
    const stu = (await call('GET', `/v1/students?classId=${await h.classId('2 B')}`)).json.items[0].id;
    const today = schoolToday();
    await t.pool.query("insert into fee_invoices (id, student_id, head, title, amount, due_on) values ('inv_late_test', $1, 'tuition', 'Late check', 1000, $2)", [stu, addDays(today, -10)]);
    await h.setSettings({ 'fees.lateRule': { kind: 'fixed', amount: 5, every: 'day', graceDays: 3, cap: 25, heads: ['tuition'] } });
    const { FeesService } = await import('../src/school/fees.service.js');
    const fees = h.app.get(FeesService);
    try {
      await fees.lateFines(t, today);
      const fines = async () => (await t.pool.query("select f.month, f.amount::float a from fee_fines f where f.invoice_id = 'inv_late_test' order by month")).rows;
      const total = async () => (await fines()).reduce((a: number, r: any) => a + r.a, 0);
      // Ten days late, three of grace: six late days (from the fourth after the due date to today) at 5, capped at 25.
      expect(await total()).toBe(25);
      await fees.lateFines(t, today);
      expect(await total()).toBe(25);
      // A once-only rule is one fine whatever the days.
      await t.pool.query("delete from fee_invoices where id in (select fine_invoice_id from fee_fines where invoice_id = 'inv_late_test')");
      await h.setSettings({ 'fees.lateRule': { kind: 'percent', amount: 10, every: 'once', graceDays: 0, cap: 0, heads: [] } });
      await fees.lateFines(t, today);
      expect(await fines()).toEqual([{ month: 'once', a: 100 }]);
    } finally {
      await h.setSettings({ 'fees.lateRule': null });
      await t.pool.query("delete from fee_invoices where id in (select fine_invoice_id from fee_fines where invoice_id = 'inv_late_test')");
      await t.pool.query("delete from fee_invoices where id = 'inv_late_test'");
    }
  });

  it('neither reminds nor fines a family whose UPI payment the office has not looked for yet', async () => {
    const t = await pool();
    const stu = (await call('GET', `/v1/students?classId=${await h.classId('2 B')}`)).json.items[2].id;
    const today = schoolToday();
    await t.pool.query("insert into fee_invoices (id, student_id, head, title, amount, due_on) values ('inv_upi_wait', $1, 'tuition', 'Upi wait', 1000, $2)", [stu, addDays(today, -7)]);
    await t.pool.query(`insert into payment_orders (id, invoice_id, student_id, amount, provider, status, utr, claimed_at, lines) values ('ord_upi_wait', 'inv_upi_wait', $1, 1000, 'upi', 'checking', '500000000001', now(), '[{"invoiceId":"inv_upi_wait","amount":1000}]')`, [stu]);
    await h.setSettings({ 'fees.reminderDays': [7], 'fees.lateRule': { kind: 'percent', amount: 10, every: 'once', graceDays: 0, cap: 0, heads: [] } });
    const { FeesService } = await import('../src/school/fees.service.js');
    const fees = h.app.get(FeesService);
    const told = async () => { await fees.dailyReminders(t, today); await fees.lateFines(t, today);
      return (await t.pool.query("select (select count(*)::int from fee_reminders where invoice_id = 'inv_upi_wait') reminders, (select count(*)::int from fee_fines where invoice_id = 'inv_upi_wait') fines")).rows[0]; };
    try {
      expect(await told()).toEqual({ reminders: 0, fines: 0 });
      await t.pool.query("update payment_orders set status = 'failed' where id = 'ord_upi_wait'");
      expect(await told()).toEqual({ reminders: 1, fines: 1 });
    } finally {
      await h.setSettings({ 'fees.reminderDays': [], 'fees.lateRule': null });
      await t.pool.query("delete from fee_invoices where id in (select fine_invoice_id from fee_fines where invoice_id = 'inv_upi_wait')");
      await t.pool.query("delete from payment_orders where id = 'ord_upi_wait'");
      await t.pool.query("delete from fee_invoices where id = 'inv_upi_wait'");
    }
  });

  it('reminds on each of the school’s days, saying overdue after the due date, once a day', async () => {
    const t = await pool();
    const stu = (await call('GET', `/v1/students?classId=${await h.classId('2 B')}`)).json.items[1].id;
    const today = schoolToday();
    await t.pool.query("insert into fee_invoices (id, student_id, head, title, amount, due_on) values ('inv_rem_a', $1, 'tuition', 'Rem before', 100, $2), ('inv_rem_b', $1, 'tuition', 'Rem after', 100, $3)", [stu, addDays(today, 5), addDays(today, -7)]);
    await h.setSettings({ 'fees.reminderDays': [-5, 7] });
    const { FeesService } = await import('../src/school/fees.service.js');
    try {
      const before = Number((await h.registry.query("select count(*) n from sandbox_messages where school_slug = $1", [h.slug])).rows[0].n);
      await h.app.get(FeesService).dailyReminders(t, today);
      const reminded = (await t.pool.query("select invoice_id from fee_reminders where invoice_id in ('inv_rem_a','inv_rem_b') and day = $1 order by 1", [today])).rows.map((r: any) => r.invoice_id);
      expect(reminded).toEqual(['inv_rem_a', 'inv_rem_b']);
      const after = Number((await h.registry.query("select count(*) n from sandbox_messages where school_slug = $1", [h.slug])).rows[0].n);
      expect(after).toBeGreaterThan(before);
      await h.app.get(FeesService).dailyReminders(t, today);
      expect(Number((await h.registry.query("select count(*) n from sandbox_messages where school_slug = $1", [h.slug])).rows[0].n)).toBe(after);
    } finally {
      await h.setSettings({ 'fees.reminderDays': [] });
      await t.pool.query("delete from fee_invoices where id in ('inv_rem_a','inv_rem_b')");
    }
  });
});

describe('admission fees and deposits', () => {
  it('bills an admission fee and a deposit to a new student only, gives the deposit back as credit when they leave, and pays it back', async () => {
    const heads = (await call('GET', '/v1/fees/heads')).json;
    const put = await call('PUT', '/v1/fees/heads', { heads: [...heads.map((x: any) => ({ key: x.key, name: x.name, concession: x.concession })), { name: 'Caution deposit', concession: false, refundable: true }] });
    expect(put.status, JSON.stringify(put.json)).toBe(200);
    expect(put.json.find((x: any) => x.name === 'Caution deposit').refundable).toBe(true);
    const due = addDays(schoolToday(), -5);
    for (const row of [{ grade: '4', head: 'caution_deposit', title: 'Deposit check', amount: '5000', due_on: due, at_admission: 'yes' }, { grade: '4', head: 'tuition', title: 'Admission check', amount: '2500', due_on: due, at_admission: 'yes' }]) {
      const r = await call('PUT', '/v1/setup/fee_structures', { row });
      expect(r.status, JSON.stringify(r.json)).toBe(200);
    }
    const rows = (await call('GET', '/v1/setup')).json.find((s: any) => s.kind === 'fee_structures').rows;
    const fee = rows.find((r: any) => r.title === 'Admission check');
    expect(fee.at_admission).toBe('yes');
    // Billing it to the grade reaches nobody who was there before the year began.
    const old = (await call('GET', `/v1/students?classId=${await h.classId('4 A')}`)).json.items[0].id;
    await call('POST', `/v1/setup/fee_structures/${fee.id}/apply`);
    const titles = async (id: string) => (await call('GET', `/v1/fees/invoices?studentId=${id}`)).json.map((i: any) => i.title);
    expect(await titles(old)).not.toContain('Admission check');
    // A child admitted now is billed both, due today though the fee's date has passed.
    const made = await call('POST', '/v1/students', { name: 'Deposit Child', classId: await h.classId('4 A'), dob: '2016-03-02', guardianName: 'Dee Parent', guardianPhone: '+91 90000 44321' });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const id = made.json.id;
    const bills = (await call('GET', `/v1/fees/invoices?studentId=${id}`)).json;
    const dep = bills.find((b: any) => b.title === 'Deposit check'), adm = bills.find((b: any) => b.title === 'Admission check');
    expect(dep?.amount).toBe(5000);
    expect(adm?.dueOn).toBe(schoolToday());
    const paid = await call('POST', '/v1/fees/receipts', { studentId: id, method: 'cash', lines: [{ invoiceId: dep.id, amount: 5000 }, { invoiceId: adm.id, amount: 2500 }] });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    // Leaving: the deposit (not the admission fee) becomes credit; coming back takes it back; leaving again gives it again.
    const credit = async () => (await call('GET', `/v1/fees/credit?studentId=${id}`)).json.balance;
    const leave = () => call('POST', '/v1/year/leavers', { studentId: id, leftOn: schoolToday(), reason: 'Moved city', kind: 'withdrawn' });
    expect((await leave()).status).toBe(204);
    expect(await credit()).toBe(5000);
    expect((await call('POST', `/v1/year/leavers/${id}/rejoin`)).status).toBe(204);
    expect(await credit()).toBe(0);
    await leave();
    expect(await credit()).toBe(5000);
    // Paid back at the desk, never more than the credit.
    expect((await call('POST', `/v1/fees/credit/${id}/pay-back`, { amount: 6000, method: 'cash' })).status).toBe(400);
    expect((await call('POST', `/v1/fees/credit/${id}/pay-back`, { amount: 5000, method: 'barter' })).status).toBe(400);
    const back = await call('POST', `/v1/fees/credit/${id}/pay-back`, { amount: 5000, method: 'cash' });
    expect(back.status, JSON.stringify(back.json)).toBe(200);
    expect(back.json.balance).toBe(0);
  });

  it('keeps every head the school is billed to on its list, so the list can always be edited', async () => {
    // Every test above has billed something (late fines and bounced cheques among them).
    const db = await pool();
    expect((await db.pool.query('select distinct head from fee_invoices i where not exists (select 1 from fee_heads h where h.key = i.head)')).rows).toEqual([]);
    const heads = (await call('GET', '/v1/fees/heads')).json;
    expect((await call('PUT', '/v1/fees/heads', { heads: heads.map((x: any) => ({ key: x.key, name: x.name, concession: x.concession })) })).status).toBe(200);
  });

  it('saves the country pack’s starter heads with their keys, a deposit marked to be paid back', async () => {
    const heads = (await call('GET', '/v1/fees/heads')).json as { key: string; name: string; concession: boolean; refundable: boolean }[];
    const add = STARTER_FEE_HEADS.IN!.filter((s) => !heads.some((h) => h.key === s.key || feeHeadStem(h.name) === feeHeadStem(s.name)));
    const put = await call('PUT', '/v1/fees/heads', { heads: [...heads, ...add].map(({ key, name, concession, refundable }) => ({ key, name, concession, refundable })) });
    expect(put.status, JSON.stringify(put.json)).toBe(200);
    const saved = put.json as typeof heads;
    for (const s of add) expect(saved.find((h) => h.key === s.key), s.key).toMatchObject({ name: s.name, refundable: s.refundable });
    // Saving the list again without the deposit mark keeps it.
    expect((await call('PUT', '/v1/fees/heads', { heads: saved.map(({ key, name, concession }) => ({ key, name, concession })) })).json.find((h: { key: string }) => h.key === 'caution_deposit')?.refundable).toBe(true);
  });
});
