import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fmtDate } from '@tangent/contracts';
import { schoolContext } from '@tangent/tenancy';
import { inEnglish, said, feeTitle } from '../src/school/approval-text.js';
import { startHarness, type Harness } from './harness.js';

// What Tangent writes into the database (a fine's title, a note) was kept in the language of whoever made it, so a family
// reading the app in English met Gujarati bills. It is kept in English, and read in each reader's own language.
let h: Harness;
let token: string;
beforeAll(async () => { h = await startHarness(); token = await h.login(); }, 240_000);
afterAll(async () => { await h?.close(); });

const as = <T>(lang: string, fn: () => T): T => schoolContext.run({ lang, locale: 'en-IN', country: 'IN' }, fn);
const INDIC = /[\u0900-\u0AFF]/;

describe('text the server keeps', () => {
  it('reads in the reader’s language whoever wrote it, also what an older version kept in the writer’s', () => {
    expect(as('gu', () => feeTitle('Lost book: Gitanjali'))).toBe('ખોવાયેલું પુસ્તક: Gitanjali');
    expect(as('en', () => feeTitle('ખોવાયેલું પુસ્તક: Gitanjali'))).toBe('Lost book: Gitanjali');
    expect(as('hi', () => feeTitle('ખોવાયેલું પુસ્તક: Gitanjali'))).toBe('खोई हुई किताब: Gitanjali');
    // A month, and a fee named inside a late fee, are read too.
    expect(as('en', () => feeTitle('ડેકેર, નવેમ્બર 2026'))).toBe('Daycare, November 2026');
    expect(as('hi', () => feeTitle('Daycare, November 2026'))).toBe('डेकेयर, नवंबर 2026');
    expect(as('en', () => feeTitle('લેટ ફી: ડેકેર, નવેમ્બર 2026'))).toBe('Late fee: Daycare, November 2026');
    expect(as('gu', () => said('Approved after 3 days without an answer.'))).toMatch(/3/);
    expect(as('gu', () => said('Approved after 3 days without an answer.'))).toMatch(INDIC);
    expect(as('gu', () => inEnglish('ચેક પાછો આવ્યો: R-1'))).toBe('Cheque returned: R-1');
  });

  it('never changes what the school typed itself', () => {
    for (const lang of ['en', 'hi', 'gu']) for (const typed of ['શાળા પ્રવાસ ફી', 'परीक्षा', 'Trip to Agra (bus)']) expect(as(lang, () => said(typed))).toBe(typed);
  });

  it('puts a fine made in Gujarati on the family’s bills in English, and in Hindi for who reads Hindi', async () => {
    const gu = { 'accept-language': 'gu' };
    const parent = await h.login(h.people.parentOfOne.phone!);
    const child = (await h.schoolSql<{ id: string }>('select id from students where admission_no = $1', [h.people.parentOfOne.children![0]!.admissionNo]))[0]!.id;
    const book = (await h.schoolSql<{ id: string }>(`select b.id from library_books b join library_copies c on c.book_id = b.id and c.status = 'shelf'
      where b.id not in (select book_id from library_loans where returned_on is null and book_id is not null) and b.id not in (select book_id from library_reservations) limit 1`))[0]!.id;
    const loan = await h.call('POST', '/v1/library/loans', { token, headers: gu, body: { bookId: book, studentId: child } });
    expect(loan.status, loan.text).toBeLessThan(300);
    const back = await h.call('POST', `/v1/library/loans/${loan.json.id}/return`, { token, headers: gu, body: { outcome: 'lost', charge: 300, fine: 'bill' } });
    expect(back.status, back.text).toBeLessThan(300);

    // Nothing Tangent wrote is kept in Gujarati.
    const kept = await h.schoolSql<{ v: string }>("select title v from fee_invoices where head = 'library' union all select fine_note from library_loans where fine_note <> '' union all select detail::text from audit_log where action = 'library.lost'");
    expect(kept.filter((k) => INDIC.test(k.v))).toEqual([]);

    const fees = async (lang: string) => (await h.call('GET', `/v1/f/students/${child}/fees`, { token: parent, headers: { 'accept-language': lang } })).json;
    expect((await fees('en')).installments.map((i: { title: string }) => i.title).join()).toMatch(/Lost book: /);
    expect((await fees('hi')).installments.map((i: { title: string }) => i.title).join()).toMatch(/खोई हुई किताब: /);

    // A bill an older version kept in Gujarati reads right everywhere it is shown.
    await h.schoolSql("update fee_invoices set title = replace(title, 'Lost book', 'ખોવાયેલું પુસ્તક') where head = 'library'");
    expect(JSON.stringify((await fees('en')).installments)).not.toMatch(INDIC);
    for (const url of [`/v1/fees/invoices?studentId=${child}`, '/v1/fees/invoice-list?limit=100&query=' + encodeURIComponent('પુસ્તક')]) {
      const r = await h.call('GET', url, { token, headers: { 'accept-language': 'en' } });
      expect(r.status, url).toBe(200);
      expect(r.text, url).toMatch(/Lost book: /);
      expect(r.text, url).not.toMatch(INDIC);
    }
  });
});

describe('a fee billed by the month', () => {
  it('is billed once, whichever language the office reads in when it bills again', async () => {
    const due = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
    const put = await h.call('PUT', '/v1/setup/fee_structures', { token, body: { row: { grade: '4', head: 'tuition', title: 'Van {month}', amount: '500', due_on: due } } });
    expect(put.status, put.text).toBe(200);
    const fee = (await h.schoolSql<{ id: string }>("select id from fee_structures where title = 'Van {month}'"))[0]!.id;
    const apply = async (lang: string) => (await h.call('POST', `/v1/setup/fee_structures/${fee}/apply`, { token, headers: { 'accept-language': lang } })).json.created;
    expect(await apply('gu')).toBeGreaterThan(2);
    // The month is in the school's own language, whoever pressed the button.
    expect((await h.schoolSql<{ title: string }>('select distinct title from fee_invoices where structure_id = $1', [fee])).map((r) => r.title).join()).not.toMatch(INDIC);
    expect(await apply('en')).toBe(0);
    // Bills an older version named in Gujarati count as billed too.
    await h.schoolSql("update fee_invoices set title = 'Van ' || $2 where structure_id = $1", [fee, as('gu', () => fmtDate(due, 'month'))]);
    expect(await apply('en')).toBe(0);
  });
});

describe('a certificate approved by someone reading Gujarati', () => {
  it('is written in the school’s language', async () => {
    const gu = { 'accept-language': 'gu' };
    const parent = await h.login(h.people.parentOfOne.phone!);
    const child = (await h.schoolSql<{ id: string }>('select id from students where admission_no = $1', [h.people.parentOfOne.children![0]!.admissionNo]))[0]!.id;
    await h.setSettings({ 'app.languages': ['en', 'hi', 'gu'] });
    expect((await h.call('PUT', '/v1/me/prefs', { token: parent, body: { key: 'language', value: 'gu' } })).status).toBeLessThan(300);
    const asked = await h.call('POST', '/v1/f/certificates', { token: parent, headers: gu, body: { type: 'bonafide', studentId: child, purpose: 'a bank account' } });
    expect(asked.status, asked.text).toBeLessThan(300);
    const waiting = (await h.schoolSql<{ id: string }>("select id from approvals where kind = 'certificate' and payload->>'certificateId' = $1", [asked.json.id]))[0]!.id;
    // The office prepares it, then the head signs it (the starting steps).
    for (const by of [await h.login(h.people.office.email), token]) {
      const done = await h.call('POST', `/v1/approvals/${waiting}/decision`, { token: by, headers: gu, body: { decision: 'approve', note: '' } });
      expect(done.status, done.text).toBe(200);
    }
    const { body } = (await h.schoolSql<{ body: string }>('select body from certificates where id = $1', [asked.json.id]))[0]!;
    expect(body).toMatch(/born on/);
    expect(body).not.toMatch(INDIC);

    // The family was told in Gujarati; the app's list reads the same message in the language picked since.
    const told = async (lang: string) => (await h.call('GET', '/v1/f/users/me/notifications', { token: parent, headers: { 'accept-language': lang } })).json.find((n: { type: string }) => n.type === 'certificate.ready')?.body as string;
    expect(await told('gu')).toMatch(/[\u0A80-\u0AFF]/);
    expect(await told('hi')).toMatch(/[\u0900-\u097F]/);
    expect(await told('en')).toMatch(/certificate for Manoj/);
    expect(await told('en')).not.toMatch(INDIC);
  });
});
