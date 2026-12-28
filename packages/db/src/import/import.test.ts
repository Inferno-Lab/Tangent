import { mkdtempSync } from 'node:fs';
import { crc32, deflateRawSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureDatabase, startDevPostgres, type DevPostgres } from '../dev.js';
import { migrate } from '../migrate.js';
import { seedSchool } from '../seed/school.js';
import { classKey, gradeOfName, IMPORT_KINDS, setLocaleSource } from '@tangent/contracts';
import { commitImport, exportAll, exportRows, listBatches, previewImport, templateXlsx, undoBatch } from './engine.js';
import { parseCsv, readTable, readXlsx, unzip, xlsx } from './files.js';
import { isoDay } from './kinds.js';
import { sampleSchool } from './sample.js';

let server: DevPostgres;
let pool: pg.Pool;
const school = sampleSchool(300);
const n = async (sql: string) => Number((await pool.query<{ n: string }>(sql)).rows[0]!.n);
/** How many rows each table has, to compare the school before its imports and after undoing them. */
async function census(): Promise<Record<string, number>> {
  const tables = (await pool.query<{ t: string }>("select tablename t from pg_tables where schemaname = 'public' and tablename not like 'import%' and tablename not in ('schema_migrations', 'audit_log') order by 1")).rows;
  return Object.fromEntries(await Promise.all(tables.map(async ({ t }) => [t, await n(`select count(*) n from "${t}"`)] as const)));
}
let empty: Record<string, number>;

beforeAll(async () => {
  // The school's own country, as the API and console give it: local phone numbers are read as Indian ones.
  setLocaleSource(() => ({ country: 'IN', locale: 'en-IN', currency: 'INR' }));
  server = await startDevPostgres({ dataDir: path.join(mkdtempSync(path.join(tmpdir(), 'tangent-import-')), 'data'), fresh: true, throwaway: true });
  pool = new pg.Pool({ connectionString: await ensureDatabase(server.url, 'school_import'), max: 4 });
  await migrate(pool, 'school');
  // An empty school: settings, roles and the first admin, nothing else, the way a school starts before it moves in.
  await seedSchool(pool, {
    school: { name: 'Riverside School', shortName: 'Riverside', tagline: '', phone: '', email: '', address: '', color: '#2F5BD3', logoText: 'R', language: 'en', country: 'IN' },
    admin: { name: 'Office Admin', email: 'office@riverside.test', phone: '+91 90000 00001', passwordHash: 'x' }, modules: ['people'], data: 'empty',
  });
  empty = await census();
}, 180_000);
afterAll(async () => { await pool?.end(); await server?.stop(); });

describe('reading what people type', () => {
  it('reads Indian dates and class names the ways schools write them', () => {
    expect(['2012-04-18', '18/04/2012', '18-04-2012', '18.04.2012', '18 Apr 2012'].map(isoDay)).toEqual(Array(5).fill('2012-04-18'));
    expect(isoDay('31/02/2012')).toBeNull();
    expect(['8 A', '8A', 'VIII-A', 'Class 8 - A', 'Std. 8 A'].map(classKey)).toEqual(Array(5).fill('8a'));
  });
  it('reads quoted CSV with commas, line breaks and a semicolon separator', () => {
    expect(parseCsv('﻿name,address\r\n"Rao, Ira","1 Main Rd\nPune"\r\n')).toEqual([['name', 'address'], ['Rao, Ira', '1 Main Rd\nPune']]);
    expect(parseCsv('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('reads an .xlsx as Excel saves it: shared strings, dates and times by their format, the first sheet, gaps kept', () => {
    const xlsx = deflatedZip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="Kids" sheetId="2" r:id="rId7"/><sheet name="Old" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId7" Type="x" Target="worksheets/sheet3.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>name</t></si><si><t>dob</t></si><si><r><t>Rao, </t></r><r><t xml:space="preserve">Ira &amp; co</t></r></si></sst>',
      'xl/styles.xml': '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="20"/></cellXfs></styleSheet>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>wrong sheet</t></is></c></row></sheetData></worksheet>',
      'xl/worksheets/sheet3.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>start</t></is></c></row><row r="2" spans="1:4"/>'
        + '<row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3" s="1"><v>41017</v></c><c r="C3"><v>9822011002</v></c><c r="D3" s="2"><v>0.33333333333</v></c></row></sheetData></worksheet>',
    });
    expect(readTable(`data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${xlsx.toString('base64')}`))
      .toEqual([['name', 'dob', '', 'start'], ['Rao, Ira & co', '2012-04-18', '9822011002', '08:00']]);
    expect(readTable(`data:text/csv;base64,${Buffer.from('a,b\n1,2').toString('base64')}`)).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('moving a school in', () => {
  it('imports every kind in order, and the school adds up to the rupee', async () => {
    for (const f of school.files) {
      const preview = await previewImport(pool, { kind: f.kind, csv: f.csv, fileName: f.name });
      expect(preview.missing, f.name).toEqual([]);
      expect(preview.rows.filter((r) => r.errors.length).map((r) => `${f.name}:${r.line} ${r.errors.join(' ')}`)).toEqual([]);
      const batch = await commitImport(pool, { kind: f.kind, csv: f.csv, fileName: f.name }, 'Migration team');
      expect(batch.created, f.name).toBe(preview.counts.create);
    }
    const e = school.expect;
    expect(await n('select count(*) n from students')).toBe(e.students);
    expect(await n('select count(*) n from classes')).toBe(e.classes);
    expect(await n("select count(*) n from users where kind = 'staff'")).toBe(e.staff + 1);
    expect(await n('select count(*) n from guardians')).toBe(e.families);
    expect(await n("select count(*) n from users where kind = 'guardian'")).toBe(e.families);
    expect(await n('select sum(amount) n from fee_invoices')).toBe(e.due);
    expect(await n('select sum(amount) n from payments')).toBe(e.paid);
    expect(await n('select count(*) n from attendance_marks')).toBe(e.attendanceMarks);
    // Every family can sign in: a guardian login with the phone, and the students joined to it.
    expect(await n('select count(*) n from guardians where user_id is null')).toBe(0);
    expect(await n('select count(*) n from students s where not exists (select 1 from student_guardians sg where sg.student_id = s.id)')).toBe(0);
    // Staff are not invited at import time.
    expect(await n("select count(*) n from users where kind = 'staff' and invited_at is not null")).toBe(0);
    // The file's year takes over the starter year the school was set up with: one year, and it is current.
    expect(await n('select count(*) n from academic_years where current')).toBe(1);
    // Year-end reads the status: only the current year says current.
    expect(await n("select count(*) n from academic_years where status = 'current'")).toBe(1);
    expect(await n('select count(*) n from academic_years where ends_on >= current_date and starts_on <= current_date')).toBe(1);
  }, 240_000);

  it('finds a student by a number of their own, as a board’s results file names them, never by one two students share', async () => {
    const before = (await pool.query<{ value: unknown }>(`select value from settings where key = 'fields.custom'`)).rows[0]?.value;
    await pool.query(`insert into settings (key, value) values ('fields.custom', $1) on conflict (key) do update set value = excluded.value`,
      [JSON.stringify({ student: [{ key: 'board_roll', label: 'Board roll number', kind: 'text', finds: true }, { key: 'house_no', label: 'House number', kind: 'text' }] })]);
    const [a, b, c] = (await pool.query<{ id: string }>('select id from students order by admission_no limit 3')).rows;
    await pool.query(`update students set custom = custom || jsonb_build_object('board_roll', '7710 001', 'house_no', '4401', 'aadhaar', '1234 5678 9012') where id = $1`, [a!.id]);
    await pool.query(`update students set custom = custom || jsonb_build_object('board_roll', '7710002') where id = any($1)`, [[b!.id, c!.id]]);
    const [cls, sub] = [(await pool.query<{ name: string }>('select c.name from classes c join students s on s.class_id = c.id where s.id = $1', [a!.id])).rows[0]!.name,
      (await pool.query<{ name: string }>('select name from subjects limit 1')).rows[0]!.name];
    const csv = `exam,class,subject,admission_no,score\nBoard exam,${cls},${sub},7710001,81\nBoard exam,${cls},${sub},7710002,70\nBoard exam,${cls},${sub},4401,60\nBoard exam 2,${cls},${sub},123456789012,55\n`;
    const p = await previewImport(pool, { kind: 'marks', csv, fileName: 'board-results.csv' });
    // The school's saved fields leave the pack's Aadhaar out: the pack still makes it one of the student's own numbers.
    expect(p.rows.map((r) => r.errors.length > 0)).toEqual([false, true, true, false]);
    await pool.query(`update students set custom = custom - 'board_roll' - 'house_no' - 'aadhaar'`);
    if (before === undefined) await pool.query(`delete from settings where key = 'fields.custom'`);
    else await pool.query(`update settings set value = $1 where key = 'fields.custom'`, [JSON.stringify(before)]);
  });

  it('takes an ID document’s issuer and expiry beside its number, checks the date, and exports them back', async () => {
    const before = (await pool.query<{ value: unknown }>(`select value from settings where key = 'fields.custom'`)).rows[0]?.value;
    await pool.query(`insert into settings (key, value) values ('fields.custom', $1) on conflict (key) do update set value = excluded.value`,
      [JSON.stringify({ student: [{ key: 'passport', label: 'Passport', kind: 'text', document: true }] })]);
    try {
      const adm = (await pool.query<{ admission_no: string; class: string; name: string; guardian: string; dob: string }>(`select s.admission_no, c.name class, s.name, coalesce(g.name, 'Guardian') guardian, s.dob::text dob from students s
        join classes c on c.id = s.class_id left join student_guardians sg on sg.student_id = s.id left join guardians g on g.id = sg.guardian_id order by s.admission_no limit 1`)).rows[0]!;
      const row = (until: string) => `admission_no,name,class,dob,guardian_name,custom.passport,custom.passport__by,custom.passport__until\n${adm.admission_no},${adm.name},${adm.class},${adm.dob},${adm.guardian},Z1234567,Passport Office Pune,${until}\n`;
      expect((await previewImport(pool, { kind: 'students', csv: row('someday'), fileName: 'p.csv' })).rows[0]!.errors.join()).toContain('Passport: valid until');
      await commitImport(pool, { kind: 'students', csv: row('2031-05-01'), fileName: 'p.csv' }, 'Migration team');
      const custom = (await pool.query<{ custom: Record<string, string> }>('select custom from students where admission_no = $1', [adm.admission_no])).rows[0]!.custom;
      expect(custom).toMatchObject({ passport: 'Z1234567', passport__by: 'Passport Office Pune', passport__until: '2031-05-01' });
      const zip = unzip(await exportAll(pool, ['students']));
      const sheet = readXlsx([...zip.entries()].find(([name]) => name.includes('students'))![1]);
      const head = sheet.findIndex((r) => r.includes('Passport: valid until'));
      const mine = sheet.find((r) => r.includes(adm.admission_no))!;
      expect([mine[sheet[head]!.indexOf('Passport: issued by')], mine[sheet[head]!.indexOf('Passport: valid until')]]).toEqual(['Passport Office Pune', '2031-05-01']);
    } finally {
      await pool.query(`update students set custom = custom - 'passport' - 'passport__by' - 'passport__until'`);
      if (before === undefined) await pool.query(`delete from settings where key = 'fields.custom'`);
      else await pool.query(`update settings set value = $1 where key = 'fields.custom'`, [JSON.stringify(before)]);
    }
  }, 60_000);

  it('a second import of the same file updates instead of adding again', async () => {
    const f = school.files.find((x) => x.kind === 'students')!;
    const again = await commitImport(pool, { kind: 'students', csv: f.csv, fileName: f.name }, 'Migration team');
    expect(again.created).toBe(0);
    expect(again.updated).toBe(school.expect.students);
    expect(await n('select count(*) n from students')).toBe(school.expect.students);
  }, 60_000);

  it('refuses a fee head that is another spelling of one the school has', async () => {
    const p = await previewImport(pool, { kind: 'fee_heads', csv: 'name,order,concession\nActivity,9,no\nActivities,3,no\n', fileName: 'heads.csv' });
    expect(p.rows[0]!.errors).toEqual(['“Activity” is the same kind of fee as the school’s “Activities”. Use that name.']);
    expect(p.rows[1]!.errors).toEqual([]);
  });

  it('reads another system’s export: its columns, its dates, first and last names apart', async () => {
    const p = await previewImport(pool, { kind: 'students', csv: school.fedenaStudents, fileName: 'fedena.csv' });
    expect(p.source).toBe('fedena');
    expect(p.mapping['First name']).toBe('name');
    expect(p.mapping['Last name']).toBe('name');
    expect(p.missing).toEqual([]);
    expect(p.rows.filter((r) => r.errors.length)).toEqual([]);
    expect(p.counts.update).toBe(school.expect.students);
    expect(p.rows[0]!.values.name.split(' ').length).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it('recognises an Entab CampusCare export by its columns', async () => {
    const csv = ['AdmNo,StudentName,ClassSec,DOB,FName,FMobile,House', 'E/2020/77,Meher Kapoor,8 A,14/03/2013,Rohit Kapoor,9822077001,Ruby'].join('\r\n');
    const p = await previewImport(pool, { kind: 'students', csv, fileName: 'entab.csv' });
    expect(p.source).toBe('entab');
    expect(p.missing).toEqual([]);
    expect(p.rows[0]!.errors).toEqual([]);
    expect(p.rows[0]!.values).toMatchObject({ admission_no: 'E/2020/77', name: 'Meher Kapoor', guardian_phone: '9822077001', house: 'Ruby' });
  }, 60_000);

  it('rows typed into the quick-entry grid go through the same checks', async () => {
    const p = await previewImport(pool, { kind: 'admissions', rows: [{ child_name: 'Tara Joshi', grade_sought: 'LKG', guardian_name: 'Vir Joshi', phone: '9811100099' }, { child_name: 'No Grade', grade_sought: 'abc', guardian_name: 'A' }], fileName: '' });
    expect(p.source).toBe('typed');
    expect(p.counts).toMatchObject({ create: 1, skip: 1 });
    expect(p.rows[1]!.errors[0]).toMatch(/“abc” is not a grade/);
    const bad = await previewImport(pool, { kind: 'students', csv: 'admission_no,name,class,dob,guardian_name,guardian_phone\n9/1,Ana,13 Z,2012-01-01,Ma,9800000000\n', fileName: '' });
    expect(bad.rows[0]!.errors).toEqual(['Class “13 Z” is not set up: import classes first.']);
  }, 60_000);

  it('undoes only the newest import, putting back what it changed', async () => {
    const before = await n("select count(*) n from transport_assignments");
    const batches = await listBatches(pool);
    expect(batches.filter((b) => b.canUndo)).toHaveLength(1);
    await expect(undoBatch(pool, batches[batches.length - 1]!.id)).rejects.toThrow(/Only the newest/);
    const f = school.files.find((x) => x.kind === 'transport')!;
    // To a route with no stops brought in yet, so the riders move without a stop.
    const moved = f.csv.replace(/Route 1 · Baner,Stop \d/g, 'Route 9 · Aundh,');
    const b = await commitImport(pool, { kind: 'transport', csv: moved, fileName: 'routes.csv' }, 'Migration team');
    expect(await n("select count(*) n from transport_assignments where route = 'Route 9 · Aundh'")).toBeGreaterThan(0);
    await undoBatch(pool, b.id);
    expect(await n("select count(*) n from transport_assignments where route = 'Route 9 · Aundh'")).toBe(0);
    expect(await n('select count(*) n from transport_assignments')).toBe(before);
  }, 60_000);

  it('a title lent out more often than the catalogue lists has at least the copies that are out, until the loans are undone', async () => {
    const kids = (await pool.query<{ admission_no: string }>('select admission_no from students order by admission_no limit 3')).rows.map((r) => r.admission_no);
    const books = await commitImport(pool, { kind: 'library_books', csv: 'title,author,copies\nOne Copy Only,A. Writer,1\n', fileName: 'books.csv' }, 'Migration team');
    const copies = async () => n("select copies n from library_books where title = 'One Copy Only'");
    expect(await copies()).toBe(1);
    const loans = await commitImport(pool, { kind: 'library_loans', csv: `admission_no,title,due_on\n${kids.map((k) => `${k},One Copy Only,2026-11-20`).join('\n')}\n`, fileName: 'loans.csv' }, 'Migration team');
    expect(await copies()).toBe(3);
    await undoBatch(pool, loans.id);
    expect(await copies()).toBe(1);
    await undoBatch(pool, books.id);
  }, 60_000);

  it('exports everything in the same templates, and the export imports back cleanly', async () => {
    const zip = await exportAll(pool);
    expect(zip.subarray(0, 2).toString()).toBe('PK');
    const sheet = [...unzip(zip)].find(([name]) => name.endsWith('-students.xlsx'))![1];
    const p = await previewImport(pool, { kind: 'students', csv: `data:;base64,${sheet.toString('base64')}`, fileName: 'export.xlsx' });
    expect(p.rows.filter((r) => r.errors.length)).toEqual([]);
    expect(p.counts).toMatchObject({ create: 0, update: school.expect.students });
  }, 60_000);

  it('writes a titled sheet whose numbers, dates and shares are real ones, in any script', () => {
    const file = xlsx([{ name: 'હાજરી', title: 'હાજરી', notes: ['8 A'], money: [1], rows: [['નામ', 'રકમ', 'તારીખ', 'હિસ્સો'], ['આશા', 1200.5, '2026-11-20', '93%'], ['=1+1', 0, '', '']] }], { school: 'Sunrise & Co', color: '#1F6FB2' });
    expect(readXlsx(file).slice(-3)).toEqual([['નામ', 'રકમ', 'તારીખ', 'હિસ્સો'], ['આશા', '1200.5', '2026-11-20', '93%'], expect.arrayContaining(['=1+1', '0'])]);
    const xml = unzip(file).get('xl/worksheets/sheet1.xml')!.toString('utf8');
    expect(xml).toContain('<v>1200.5</v>');
    // A typed formula stays text: nothing in an export runs when it is opened.
    expect(xml).not.toContain('<f>');
  });

  it('numbers new children from a sheet without admission numbers, and knows them again by name and birthday', async () => {
    const csv = 'name,class,dob,guardian,phone\nNew Child,4 A,18/04/2017,Asha Kale,+91 98111 22233\n';
    const first = await commitImport(pool, { kind: 'students', csv, fileName: 'new.csv' }, 'Office');
    expect(first.created).toBe(1);
    const no = (await pool.query<{ admission_no: string }>("select admission_no from students where name = 'New Child'")).rows[0]!.admission_no;
    expect(no).toMatch(/^\d{4}\/0001$/);
    const again = await previewImport(pool, { kind: 'students', csv, fileName: 'new.csv' });
    expect(again.counts).toMatchObject({ create: 0, update: 1 });
    // The school's own series, as the office set it.
    await pool.query(`insert into settings (key, value) values ('people.admissionNumber', '"ADM-{yy}-{seq:3}"'), ('people.admissionStart', '40')`);
    try {
      await commitImport(pool, { kind: 'students', csv: 'name,class,dob,guardian\nOther Child,4 A,19/04/2017,Ravi Other\n', fileName: 'other.csv' }, 'Office');
      expect((await pool.query<{ admission_no: string }>("select admission_no from students where name = 'Other Child'")).rows[0]!.admission_no).toMatch(/^ADM-\d{2}-040$/);
    } finally { await pool.query("delete from settings where key in ('people.admissionNumber', 'people.admissionStart')"); }
  }, 60_000);

  it('gives every kind an Excel template that reads back as itself, with a dropdown wherever the values are fixed', async () => {
    for (const kind of IMPORT_KINDS) {
      const book = templateXlsx(kind.key);
      const rows = readXlsx(book);
      expect(rows[0], kind.key).toEqual(kind.columns.map((c) => c.label));
      expect(kind.columns.map((_, i) => rows[1]![i] ?? ''), kind.key).toEqual(kind.columns.map((c) => c.example));
      const p = await previewImport(pool, { kind: kind.key, csv: `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${book.toString('base64')}`, fileName: `${kind.key}.xlsx` });
      expect(p.missing, kind.key).toEqual([]);
      expect(Object.values(p.mapping).filter((v) => !v), kind.key).toEqual([]);
      const lists = (unzip(book).get('xl/worksheets/sheet1.xml')!.toString('utf8').match(/<dataValidation /g) ?? []).length;
      expect(lists, kind.key).toBe(kind.columns.filter((c) => c.options).length);
    }
    expect(unzip(templateXlsx('periods')).get('xl/worksheets/sheet1.xml')!.toString('utf8')).toContain('&quot;period,break,lunch,recess,assembly&quot;');
  }, 120_000);

  it('reads how a payment was made in the words schools use, and asks about anything else', async () => {
    const f = school.files.find((x) => x.kind === 'payments')!;
    const [head, a, b] = parseCsv(f.csv);
    const at = head!.indexOf('method');
    const row = (r: string[], m: string) => r.map((v, i) => (i === at ? m : v));
    const csv = [head!, row(a!, 'GPay'), row(b!, 'Cheque No 5')].map((r) => r.join(',')).join('\n');
    const p = await previewImport(pool, { kind: 'payments', csv, fileName: 'pay.csv' });
    expect(p.rows[0]!.errors).toEqual([]);
    expect(p.rows[1]!.errors[0]).toMatch(/^Method is one of cash, upi, card, netbanking, cheque/);
  }, 60_000);

  it('takes children without a family phone, and a contact list gives their families one', async () => {
    const kids = ['name,class,dob,guardian', 'Devansh Zed,4 A,02/03/2017,Kiran Zed', 'Isha Zed,4 A,05/06/2017,Kiran Zed', 'Mira Qadri,4 A,07/08/2017,Lata Qadri'].join('\n');
    const k = await commitImport(pool, { kind: 'students', csv: kids, fileName: 'register.csv' }, 'Office');
    expect(k.created).toBe(3);
    expect(k.notes.join(' ')).toMatch(/still have no family phone|no family phone/i);
    const list = ['name,phone,child', 'Lata Qadri,+91 98111 77001,', 'Kiran Zed,98111 77002,', 'Kiran Zed,98111 77003,Devansh Zed', 'Asha Kale,+91 98111 22233,'].join('\n');
    const p = await previewImport(pool, { kind: 'contacts', csv: list, fileName: 'whatsapp.csv' });
    expect(p.rows.map((r) => r.errors.length)).toEqual([0, 1, 0, 0]);
    expect(p.rows[1]!.errors[0]).toMatch(/2 families without a phone are called “Kiran Zed”/);
    expect(p.counts).toMatchObject({ create: 2, update: 1, skip: 1 });
    const b = await commitImport(pool, { kind: 'contacts', csv: list, fileName: 'whatsapp.csv' }, 'Migration team');
    const phone = async (child: string) => (await pool.query<{ phone: string | null }>('select g.phone from guardians g join student_guardians sg on sg.guardian_id = g.id join students s on s.id = sg.student_id where s.name = $1', [child])).rows[0]!.phone;
    expect(await phone('Mira Qadri')).toBe('+919811177001');
    expect(await phone('Devansh Zed')).toBe('+919811177003');
    expect(await phone('Isha Zed')).toBeNull();
    await undoBatch(pool, b.id);
    expect(await phone('Mira Qadri')).toBeNull();
  }, 60_000);

  it('undoing every import, newest first, leaves the school exactly as it started', async () => {
    for (let b = (await listBatches(pool)).find((x) => x.canUndo); b; b = (await listBatches(pool)).find((x) => x.canUndo)) await undoBatch(pool, b.id);
    expect(await census()).toEqual(empty);
  }, 120_000);
});

/** A ZIP with deflated entries, the way Excel writes an .xlsx (the export's own ZIP is stored, so this covers the other path). */
function deflatedZip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [], dir: Buffer[] = [];
  let offset = 0;
  for (const [n, text] of Object.entries(files)) {
    const name = Buffer.from(n), raw = Buffer.from(text), data = deflateRawSync(raw);
    const local = Buffer.alloc(30), head = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(crc32(raw), 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(8, 10); head.writeUInt32LE(crc32(raw), 16); head.writeUInt32LE(data.length, 20); head.writeUInt32LE(raw.length, 24); head.writeUInt16LE(name.length, 28); head.writeUInt32LE(offset, 42);
    parts.push(local, name, data);
    dir.push(head, name);
    offset += 30 + name.length + data.length;
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(dir.length / 2, 8); end.writeUInt16LE(dir.length / 2, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, d, end]);
}

describe('value mapping', () => {
  it('reads a file’s values through the mapping, reports values no choice matches, and remembers the mapping', async () => {
    const csv = 'Subject,Periods\nValue map check,six\nValue map extra,7\n';
    const first = await previewImport(pool, { kind: 'subjects', csv, fileName: 'subjects.csv' });
    expect(first.values).toEqual({});
    const values = { per_week: { ' SIX ': '6' } };
    const mapped = await previewImport(pool, { kind: 'subjects', csv, fileName: 'subjects.csv', values });
    expect(mapped.rows[0]!.values.per_week).toBe('6');
    await commitImport(pool, { kind: 'subjects', csv, fileName: 'subjects.csv', values }, 'Migration team');
    // The same file's columns next term: the values are read the same way without asking.
    expect((await previewImport(pool, { kind: 'subjects', csv, fileName: 'subjects.csv' })).rows[0]!.values.per_week).toBe('6');
    // A value that is none of a column's choices is listed to map; mapped, it is not.
    const students = 'Admission number,Name,Class,Status\nVM/1,Val Map,5 A,Current\n';
    expect((await previewImport(pool, { kind: 'students', csv: students, fileName: 's.csv' })).unmatched).toEqual({ status: ['Current'] });
    const fixed = await previewImport(pool, { kind: 'students', csv: students, fileName: 's.csv', values: { status: { current: 'active' } } });
    expect(fixed.unmatched).toEqual({});
    expect(fixed.rows[0]!.values.status).toBe('active');
  });
});

describe('files as other systems and offices write them', () => {
  it('finds the header row under a title and a date, as a school’s own spreadsheet has them', async () => {
    const csv = 'Riverside School · Holiday list\nAs approved by the committee\n\nOccasion,From Date,To Date\nTitle row check,15/08/2026,\n';
    const p = await previewImport(pool, { kind: 'holidays', csv, fileName: 'holidays.csv' });
    expect(p.missing).toEqual([]);
    expect(p.rows).toHaveLength(1);
    expect(p.rows[0]!.values).toMatchObject({ name: 'Title row check', starts_on: '15/08/2026' });
  });

  it('makes a Fedena export’s father and mother two guardians, not one', async () => {
    const csv = 'Admission no,First name,Last name,Batch name,Date of birth,Father name,Father mobile phone,Mother name,Mother mobile phone\nFD/1,Ira,Rao,5-A,02/03/2016,Anil Rao,98450 11111,Meera Rao,98450 22222\n';
    const p = await previewImport(pool, { kind: 'students', csv, fileName: 'fedena.csv' });
    expect(p.mapping).toMatchObject({ 'Father name': 'guardian_name', 'Mother name': 'guardian2_name', 'Mother mobile phone': 'guardian2_phone' });
    expect(p.rows[0]!.values).toMatchObject({ guardian_name: 'Anil Rao', guardian2_name: 'Meera Rao' });
  });

  it('reads an aSc Timetables XML export as lessons, each period by its start time', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><timetable importtype="database"><periods><period name="1" period="1" starttime="8:30" endtime="9:10"/><period name="2" period="2" starttime="9:10" endtime="9:50"/></periods>
      <subjects><subject id="S1" name="Mathematics" short="Ma"/></subjects><teachers><teacher id="T1" name="Asha Rao" email="asha@riverside.test"/></teachers>
      <classrooms><classroom id="R1" name="Room 5A"/></classrooms><classes><class id="C1" name="5 A"/><class id="C2" name="5 B"/></classes>
      <lessons><lesson id="L1" classids="C1,C2" subjectid="S1" teacherids="T1" classroomids="R1"/></lessons><cards><card lessonid="L1" period="2" days="101000"/></cards></timetable>`;
    expect(readTable(xml)).toEqual([['class', 'day', 'period', 'subject', 'teacher', 'room'], ['5 A', 'Monday', '9:10', 'Mathematics', 'asha@riverside.test', 'Room 5A'], ['5 A', 'Wednesday', '9:10', 'Mathematics', 'asha@riverside.test', 'Room 5A'],
      ['5 B', 'Monday', '9:10', 'Mathematics', 'asha@riverside.test', 'Room 5A'], ['5 B', 'Wednesday', '9:10', 'Mathematics', 'asha@riverside.test', 'Room 5A']]);
    expect(() => readTable('<timetable><lessons/></timetable>')).toThrow(/no lessons/);
  });

  it('reads a Koha MARC export as the catalogue: title, author, ISBN, subject, the book’s details and a copy per holding with its code', () => {
    const record = marcRecord([['020', '  \x1fa9789351234567'], ['100', '1 \x1faNarayan, R. K.,'], ['245', '10\x1faMalgudi days /'], ['650', ' 0\x1faFiction'],
      ['082', '04\x1fa823.912'], ['250', '  \x1fa2nd ed.'], ['260', '  \x1faChennai :\x1fbIndian Thought Publications,\x1fc1982.'],
      ['952', '  \x1foFIC-3\x1fpRV00001\x1fyBK\x1fg195'], ['952', '  \x1foFIC-3\x1fpRV00002\x1fyBK\x1fg195']]);
    const rows = readTable(`data:application/marc;base64,${Buffer.concat([record, record]).toString('base64')}`);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toEqual(['Malgudi days', 'Narayan, R. K', '9789351234567', 'Fiction', 'FIC-3', '2', 'Book', 'RV00001, RV00002', 'Indian Thought Publications', '2nd ed', '1982', '823.912', '195']);
  });

  it('places a timetable row by its period’s start time as well as its number', async () => {
    await commitImport(pool, { kind: 'periods', csv: 'number,label,starts_at,ends_at,kind\n1,Period 1,08:00,08:40,\n2,Break,08:40,09:00,break\n3,Period 2,09:00,09:40,\n', fileName: 'bell.csv' }, 'Migration team');
    const p = await previewImport(pool, { kind: 'timetable', csv: 'class,day,period,subject,teacher,room\nNoClass,Monday,9:00,Mathematics,nobody@riverside.test,\n', fileName: 'tt.csv' });
    expect(p.rows[0]!.errors.join(' ')).not.toMatch(/Period .* is not set up/);
    const q = await previewImport(pool, { kind: 'timetable', csv: 'class,day,period,subject,teacher,room\nNoClass,Monday,9:20,Mathematics,nobody@riverside.test,\n', fileName: 'tt.csv' });
    expect(q.rows[0]!.errors.join(' ')).toMatch(/Period 9:20 is not set up/);
  });
});

/** One MARC 21 record (ISO 2709) from its fields: the leader, the directory, then each field ended by 0x1e. */
function marcRecord(fields: [string, string][]): Buffer {
  const bodies = fields.map(([tag, v]) => [tag, Buffer.from(`${v}\x1e`, 'utf8')] as const);
  let at = 0;
  const dir = bodies.map(([tag, b]) => { const e = `${tag}${String(b.length).padStart(4, '0')}${String(at).padStart(5, '0')}`; at += b.length; return e; }).join('');
  const base = 24 + dir.length + 1;
  const leader = `${String(base + at + 1).padStart(5, '0')}nam a22${String(base).padStart(5, '0')} a 4500`;
  return Buffer.concat([Buffer.from(leader + dir, 'latin1'), Buffer.from([0x1e]), ...bodies.map(([, b]) => b), Buffer.from([0x1d])]);
}

describe('a school of early classes', () => {
  it('knows the early years by every name schools write them', () => {
    expect(['Playgroup', 'Nursery', 'LKG', 'UKG', 'Jr. KG', 'Sr KG', 'KG-1', 'KG 2', 'Balvatika 1', 'Pre-KG', 'Toddler', 'VIII', 'Class 3'].map(gradeOfName)).toEqual([-3, -2, -1, 0, -1, 0, -1, 0, -2, -2, -4, 8, 3]);
    expect(['Sunflower', 'KG 1 A', '8 A'].map(gradeOfName)).toEqual([null, null, null]);
    expect(classKey('नर्सरी')).not.toBe(classKey('एलकेजी'));
  });

  it('takes its classes by name, keeps the names it uses, and gives each class its own fee', async () => {
    const csv = (rows: string[]) => rows.join('\n');
    const classes = csv(['class,grade,section', 'Playgroup,,', 'Nursery Rose,Nursery,Rose', 'Jr KG,,', 'UKG B,,', 'Sunflower,Toddler,']);
    const p = await previewImport(pool, { kind: 'classes', csv: classes, fileName: 'classes.csv' });
    expect(p.rows.flatMap((r) => r.errors)).toEqual([]);
    const b = await commitImport(pool, { kind: 'classes', csv: classes, fileName: 'classes.csv' }, 'Office');
    try {
      expect((await pool.query("select name, grade from classes where grade < 1 and name in ('Playgroup','Nursery Rose','Jr KG','UKG B','Sunflower') order by grade")).rows).toEqual([
        { name: 'Sunflower', grade: -4 }, { name: 'Playgroup', grade: -3 }, { name: 'Nursery Rose', grade: -2 }, { name: 'Jr KG', grade: -1 }, { name: 'UKG B', grade: 0 }]);
      // The same file again changes nothing, and a class of the only section is that class either way.
      expect((await previewImport(pool, { kind: 'classes', csv: classes, fileName: 'classes.csv' })).counts.create).toBe(0);
      expect((await previewImport(pool, { kind: 'classes', csv: 'class\nPlaygroup A\n', fileName: 'c.csv' })).counts.create).toBe(0);
      expect((await previewImport(pool, { kind: 'classes', csv: 'class\nSunrise\n', fileName: 'c.csv' })).rows[0]!.errors[0]).toMatch(/does not say its grade/);
      const kids = await previewImport(pool, { kind: 'students', csv: 'admission_no,name,class,dob,guardian_name,guardian_phone\nP/1,Ana,playgroup,2023-01-01,Ma,9811122233\nP/2,Bo,Playgroup - A,2023-01-01,Pa,9811122234\n', fileName: 'kids.csv' });
      expect(kids.rows.flatMap((r) => r.errors)).toEqual([]);
      // UKG is not "every grade": its fee stands beside the one everybody pays.
      const fees = csv(['grade,head,title,amount,due_on', ',tuition,Yearly fee,1000,2026-07-10', 'UKG,tuition,Yearly fee,2000,2026-07-10', 'Sunflower,tuition,Yearly fee,3000,2026-07-10']);
      const f = await commitImport(pool, { kind: 'fee_structures', csv: fees, fileName: 'fees.csv' }, 'Office');
      try {
        expect((await pool.query("select grade, amount::int from fee_structures where title = 'Yearly fee' order by amount")).rows).toEqual([{ grade: null, amount: 1000 }, { grade: 0, amount: 2000 }, { grade: -4, amount: 3000 }]);
        expect((await exportRows(pool, 'fee_structures')).filter((r) => r.title === 'Yearly fee').map((r) => r.grade).sort()).toEqual(['', 'Sunflower', 'UKG']);
      } finally { await undoBatch(pool, f.id); }
    } finally { await undoBatch(pool, b.id); }
  }, 60_000);
});

describe('a school with its own attendance marks', () => {
  it('reads past attendance by their names, letters and meanings, and names the marks when one is not the school’s', async () => {
    await pool.query("insert into settings (key, value) values ('attendance.statuses', $1) on conflict (key) do update set value = excluded.value", [JSON.stringify([
      { key: 'here', name: 'Here', code: 'H', meaning: 'present' }, { key: 'absent', name: 'Away', code: 'A', meaning: 'absent' }])]);
    try {
      const cls = await commitImport(pool, { kind: 'classes', csv: 'class,grade,section\nMarks 9,Class 9,', fileName: 'classes.csv' }, 'Office');
      const kid = await commitImport(pool, { kind: 'students', csv: 'admission_no,name,class,dob,guardian_name,guardian_phone\nMK/1,Ana Rao,Marks 9,2012-01-01,Ma Rao,9811122239', fileName: 'students.csv' }, 'Office');
      const { rows: [s] } = await pool.query<{ id: string; admission_no: string }>("select id, admission_no from students where admission_no = 'MK/1'");
      const file = { kind: 'attendance', fileName: 'attendance.csv', csv: ['date,admission_no,status', ...['Here', 'h', 'present', 'Away', 'late'].map((m, i) => `2001-02-0${i + 1},${s!.admission_no},${m}`)].join('\n') };
      const p = await previewImport(pool, file);
      expect(p.rows.map((r) => r.errors.length)).toEqual([0, 0, 0, 0, 1]);
      expect(p.rows[4]!.errors[0]).toContain('Here, Away');
      expect(p.unmatched).toEqual({ status: ['present', 'late'] });
      const b = await commitImport(pool, file, 'Office');
      try {
        expect((await pool.query("select m.status, m.code from attendance_marks m join attendance_sessions x on x.id = m.session_id where m.student_id = $1 and x.date < '2002-01-01' order by x.date", [s!.id])).rows).toEqual([
          { status: 'present', code: 'here' }, { status: 'present', code: 'here' }, { status: 'present', code: 'here' }, { status: 'absent', code: null }]);
      } finally { for (const x of [b, kid, cls]) await undoBatch(pool, x.id); }
    } finally { await pool.query("delete from settings where key = 'attendance.statuses'"); }
  }, 60_000);
});
