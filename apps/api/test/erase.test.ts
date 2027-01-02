import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId, pg } from '@tangent/db';
import { HubService } from '../src/school/hub.service.js';
import { ERASED_ROW, STUDENT_DATA } from '../src/school/erasure.js';
import { startHarness, type Harness } from './harness.js';

// Erasing cannot be undone, so it has a database of its own.
let h: Harness;
let token: string;
let classId: string;
let school: pg.Pool;
const sql = async <T = any>(text: string, values: unknown[] = []) => (await school.query(text, values)).rows as T[];
beforeAll(async () => {
  h = await startHarness();
  school = new pg.Pool({ connectionString: await h.schoolUrl(), max: 2 });
  token = await h.login();
  classId = await h.classId('8 A');
}, 240_000);
afterAll(async () => { await school?.end(); await h?.close(); });

const ANY = 'erasewala|9800012345';
/** Texts on the rows that stay, none of which says anything about the child. A new one is cleared (erasure.ts) or listed here. */
const SAYS_NOTHING: Record<string, string[]> = {
  attendance_marks: ['status', 'code'], period_marks: ['status'], class_moves: [], event_entries: ['item'],
  exam_marks: ['grade', 'criteria'], exam_results: ['exam', 'exam_name', 'grade'], year_results: ['outcome', 'by_name'],
  certificates: ['type', 'type_name', 'number', 'state', 'token'], enquiries: ['source', 'stage', 'fee_ref'], meeting_slots: ['link'], library_loans: ['title', 'outcome'], stock_moves: ['by_name'],
  fee_invoices: ['head', 'title', 'concession'], fee_credits: ['receipt_no', 'by_name'], daycare_bills: ['month', 'by_name'],
  payment_orders: ['provider', 'provider_order_id', 'checkout_url', 'status', 'provider_payment_id', 'method', 'lines', 'utr'],
};

/** What stays on the student's own row: the admission number, which the receipts and registers name, and the dates of their time here. */
const STAYS = ['id', 'admission_no', 'class_id', 'status', 'admitted_on', 'created_at', 'left_on', 'leaving_kind', 'erased_at'];

interface Col { c: string; type: string; req: boolean; def: string | null; ref: string | null; one: string | null }
const COLUMNS = `select a.attname c, format_type(a.atttypid, a.atttypmod) type, a.attnotnull req, pg_get_expr(d.adbin, d.adrelid) def,
    (select k.confrelid::regclass::text from pg_constraint k where k.conrelid = a.attrelid and k.contype = 'f' and k.conkey = array[a.attnum] limit 1) ref,
    (select (regexp_match(pg_get_constraintdef(k.oid), '''([^'']+)''::text'))[1] from pg_constraint k where k.conrelid = a.attrelid and k.contype = 'c' and k.conkey = array[a.attnum] limit 1) one
  from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum`;
/** Every table that points at a student. */
const tables = async () => (await sql<{ t: string }>("select distinct conrelid::regclass::text t from pg_constraint where contype = 'f' and confrelid = 'students'::regclass order by 1")).map((r) => r.t);

interface Child { id: string; name: string; parent: string; guardian: string; user: string; parentUser: string }
/** Tables these rows need one of, and what each asks of a row. */
const NEEDED: Record<string, Record<string, unknown>> = { meetings: { from_time: '10:00', to_time: '12:00' }, bus_trips: {}, forms: {}, stock_items: {}, files: {} };
/** A row about the child in a table, every text in it naming them, so whatever is left behind shows. */
async function fill(table: string, k: Child, over: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = {};
  for (const c of await sql<Col>(COLUMNS, [table])) {
    const plain = table in NEEDED || SAYS_NOTHING[table]?.includes(c.c);
    if (c.c in over) row[c.c] = over[c.c];
    else if (c.c in (NEEDED[table] ?? {})) row[c.c] = NEEDED[table]![c.c];
    else if (c.ref === 'students') row[c.c] = k.id;
    else if (c.ref === 'users') row[c.c] = k.parentUser;
    else if (c.ref) { if (c.req) row[c.c] = (await sql<{ id: string }>(`select id from ${c.ref} order by id limit 1`))[0]?.id ?? await fill(c.ref, k); }
    else if (c.one) row[c.c] = c.one;
    else if (c.type === 'text' && /^(id|token)$|_(id|by)$/.test(c.c)) row[c.c] = newId('tst');
    else if (c.type === 'jsonb') row[c.c] = JSON.stringify(plain ? {} : c.def?.startsWith("'[") ? [k.name] : { name: k.name, remark: k.name, waiver: k.name });
    else if (c.type === 'text') row[c.c] = plain ? 'x' : `About ${k.name}`;
    else if (c.type === 'date' || c.type.startsWith('timestamp')) row[c.c] = '2022-06-01';
    else if (c.type === 'boolean') row[c.c] = true;
    else if (c.type.endsWith('[]')) row[c.c] = [];
    else row[c.c] = 1;
  }
  const cols = Object.keys(row);
  await sql(`insert into ${table} (${cols.map((c) => `"${c}"`).join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
  return String(row.id ?? '');
}

/** A student the school admits, with a sign-in of their own; `who` keeps each one's names and phone apart. */
async function admit(who: string, o: { family?: string; phone?: string; email?: string } = {}): Promise<Child> {
  const family = o.family ?? 'Erasewala';
  const r = await h.call('POST', '/v1/students', { token, body: { name: `${who} ${family}`, classId, dob: '2012-04-05', gender: 'male', address: `${family} House, Pune`, guardianName: `Meher ${family}`,
    guardianPhone: o.phone ?? '+91 98000 12345', guardianEmail: o.email ?? 'meher.erasewala@example.com' } });
  expect(r.status, r.text).toBeLessThan(300);
  const id = r.json.id as string;
  const [g] = await sql<{ id: string; user_id: string }>('select g.id, g.user_id from guardians g join student_guardians sg on sg.guardian_id = g.id where sg.student_id = $1', [id]);
  const user = newId('usr');
  await sql("insert into users (id, kind, name, email) values ($1, 'student', $2, $3)", [user, `${who} ${family}`, `${who.toLowerCase()}.${family.toLowerCase()}@example.com`]);
  await sql('update students set user_id = $2, given_name = $3, family_name = $4, name_local = $5, custom = $6, address_parts = $7, leaving_reason = $8 where id = $1',
    [id, user, who, family, `${who} ${family}`, JSON.stringify({ aadhaar: family }), JSON.stringify({ line1: `${family} House` }), `${who} ${family} moved to Mumbai`]);
  return { id, name: `${who} ${family}`, parent: `Meher ${family}`, guardian: g!.id, user, parentUser: g!.user_id };
}
const leave = (k: Child, yearsAgo: number) => sql("update students set status = 'left', left_on = current_date - make_interval(years => $2) where id = $1", [k.id, yearsAgo]);
/** Every table of a database with a row that still says `what`. */
async function saying(what: string, run: <T>(text: string, values?: unknown[]) => Promise<T[]>): Promise<string[]> {
  const all = await run<{ t: string }>("select table_name t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1");
  const found: string[] = [];
  for (const { t } of all) if ((await run<{ n: number }>(`select count(*)::int n from "${t}" x where x::text ~* $1`, [what]))[0]!.n) found.push(t);
  return found;
}
const registry = async <T>(text: string, values: unknown[] = []) => (await h.registry.query(text, values)).rows as T[];
const storage = async () => { const r = await h.app.get(HubService).hub.resolve('storage', (await registry<{ id: string }>('select id from schools where slug = $1', [h.slug]))[0]!.id, h.slug); return { put: (key: string) => r.adapter.storage!.put(r.ctx, key, Buffer.from('x'), 'image/png'), has: (key: string) => r.adapter.storage!.get(r.ctx, key).then(() => true, () => false) }; };
/** A file as an upload leaves it: in storage and in the school's list. */
async function file(kind: string, owner: string, o: { deleted?: boolean; name?: string; id?: string } = {}): Promise<string> {
  const id = o.id ?? newId('fil');
  const key = `schools/${h.slug}/${kind}/${id}/photo.png`;
  await (await storage()).put(key);
  await sql("insert into files (id, kind, owner_id, name, mime, bytes, storage_key, status, deleted_at) values ($1,$2,$3,$4,'image/png',1,$5,'clean',$6)", [id, kind, owner, o.name ?? 'photo.png', key, o.deleted ? new Date() : null]);
  return key;
}

describe('erasing a past student', () => {
  it('leaves nothing that names, pictures or reaches the child or the family, and keeps the money and the registers', async () => {
    const k = await admit('Zubin');
    const other = (await sql<{ id: string }>("select id from students where status = 'active' and id <> $1 order by id limit 1", [k.id]))[0]!.id;
    // A row in every table that can hold one.
    const daily = newId('fil');
    const made: Record<string, string> = {};
    const invoice = await fill('fee_invoices', k);
    const over: Record<string, Record<string, unknown>> = {
      payment_orders: { invoice_id: invoice }, concerns: { status: 'closed' }, sibling_links: { other_id: other }, library_loans: { staff_user_id: null }, daily_reports: { file_ids: JSON.stringify([daily]) },
      meeting_slots: { teacher_id: await h.userId(h.people.classTeacher.email), starts_at: '2022-06-01T10:00:00Z', ends_at: '2022-06-01T10:10:00Z', booked_mode: 'inPerson' }, threads: { student_user_id: k.user },
      student_guardians: { guardian_id: k.guardian },
    };
    const all = await tables();
    for (const t of all.filter((x) => x !== 'fee_invoices' && x !== 'student_guardians')) made[t] = await fill(t, k, over[t]);
    await fill('thread_messages', k, { thread_id: made.threads });
    await fill('enquiry_followups', k, { enquiry_id: made.enquiries });

    // Requests about the child: one the money rests on, and two that were only about them.
    const ask = async (kind: string, subject: string, title: string, payload: object, by: [string, string | null] = [k.parent, k.parentUser]) => {
      const id = newId('apr');
      await sql("insert into approvals (id, kind, title, subtitle, requester_name, requested_by, subject_ref, payload, status, decision_note, steps_done) values ($1,$2,$3,$4,$5,$6,$7,$8,'approved',$9,$10)",
        [id, kind, title, `About ${k.parent}`, ...by, subject, JSON.stringify(payload), `Spoke to ${k.parent}`, JSON.stringify([{ name: 'Head', by: 'Asha Rao', note: `Spoke to ${k.parent}` }])]);
      return id;
    };
    const waiver = await ask('fee_waiver', k.id, `Waive ₹500 of Tuition for ${k.name}`, { invoiceId: invoice, amount: 500, reason: `${k.parent} lost a job` }, ['Office', null]);
    const left = await ask('leave', k.id, `Leave for ${k.name}`, { studentId: k.id, reason: `${k.name} is ill` });
    await ask('recheck', 'exm_any', `Recheck Maths for ${k.name}`, { studentId: k.id, examId: 'exm_any' });
    // The log: about the child, about what was theirs, naming them in passing, and what the parent did.
    const log = (entity: string, entityId: string | null, detail: object, actor: [string | null, string] = [null, 'Office']) => sql('insert into audit_log (id, actor_id, actor_name, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5,$6,$7)', [newId('aud'), ...actor, 'test.did', entity, entityId, JSON.stringify(detail)]);
    await log('student', k.id, { name: k.name });
    await log('certificate', made.certificates!, { student: k.name });
    await log('leave', left, { title: `Leave for ${k.name}` });
    await log('exam', 'exm_any', { student: k.name, subject: 'Maths' });
    await log('student', null, { people: 2, names: `Asha Rao, ${k.name}` });
    await log('student', k.id, {}, [k.parentUser, k.parent]);
    await log('student', other, { name: 'Somebody Else' });
    // Imports: one too old to undo, one that can still be, and the school's own files.
    const batch = (at: string, changes: object) => sql(`insert into import_batches (id, kind, source, file_name, created, updated, skipped, report, changes, by_name, at) values ($1,'students','generic','s.csv',0,1,0,'{}',$2,'Office',now() - interval '${at}')`, [newId('imp'), JSON.stringify(changes)]);
    const change = [{ pk: ['id'], table: 'students', created: [{ id: other }], updated: [{ id: k.id, name: k.name }, { id: other, name: 'Somebody Else' }] }, { pk: ['id'], table: 'guardians', created: [], updated: [{ id: k.guardian, name: k.parent }] }];
    await batch('2 years', change);
    await batch('2 days', change);
    const sheet = (status: string, at: string, content: string) => sql(`insert into import_uploads (id, file_name, content, rows, uploaded_by, status, at) values ($1,'s.csv',$2,1,'Office',$3,now() - interval '${at}')`, [newId('upl'), content, status]);
    await sheet('imported', '2 years', `Name,Phone\n${k.name},+919800012345`);
    await sheet('new', '2 years', 'Name\nSomebody Else');
    await sheet('imported', '2 days', 'Name\nSomebody Else');
    // Files: the child's under every kind of owner, one replaced long ago, small copies, the parent's, and a class's report cards.
    const photo = newId('fil');
    const keys = [await file('student_photo', k.id, { id: photo }), await file('student_photo', `thumb:${photo}`), await file('student_photo', k.id, { deleted: true }), await file('student_photo', `pending:${k.id}`),
      await file('student_document', k.id, { name: `${k.name} birth certificate.pdf` }), await file('homework_submission', `hw_any:${k.id}`), await file('leave_attachment', `leave:${k.id}`), await file('pickup_photo', `pickup:${k.id}`),
      await file('chat', made.threads!), await file('student_document', made.enquiries!), await file('guardian_photo', k.parentUser), await file('daily_photo', classId, { id: daily })];
    const cards = newId('fil');
    keys.push(await file('report_card', 'batch:old', { id: cards }));
    await sql("insert into card_batches (id, class_ids, lang, status, class_count, by_name, file_id, created_at) values ('crd_old', '{}', 'en', 'done', 1, 'Office', $1, now() - interval '5 years')", [cards]);
    const theirs = await file('student_photo', other);
    // What was sent: to the family, and to a teacher about the child long ago.
    const sent = (to: string, body: string, at: string) => h.registry.query(`insert into message_log (id, school_slug, channel, to_addr, body, vars, language, status, created_at) values ($1,$2,'sms',$3,$4,$5,'en','sent',now() - interval '${at}')`, [newId('msg'), h.slug, to, body, JSON.stringify({ student: body })]);
    await sent('+919800012345', 'Your dues are paid.', '1 day');
    await sent('+919812300000', `${k.name} is absent today.`, '4 years');
    await sent('+919812300000', 'Staff meeting at four.', '1 day');

    await leave(k, 4);
    const money = await sql("select (select count(*) from fee_invoices) i, (select sum(amount) from fee_invoices) a, (select count(*) from payments) p, (select count(*) from attendance_marks) m");
    expect(await h.job('retention.erase')).toBe('Erased 1 leavers past 36 months.');

    expect(await saying(ANY, sql), 'tables of the school that still name them').toEqual([]);
    expect(await saying(ANY, registry), 'tables of Tangent that still name them').toEqual([]);
    const store = await storage();
    expect((await Promise.all(keys.map(async (x) => (await store.has(x)) && x))).filter(Boolean), 'files still in storage').toEqual([]);
    expect(await sql('select 1 from users where id = any($1) union all select 1 from guardians where id = $2', [[k.user, k.parentUser], k.guardian])).toEqual([]);

    // What the school keeps, and what was never about them.
    expect(await sql("select (select count(*) from fee_invoices) i, (select sum(amount) from fee_invoices) a, (select count(*) from payments) p, (select count(*) from attendance_marks) m")).toEqual(money);
    expect((await sql('select name, dob::text, gender, status, erased_at is not null erased from students where id = $1', [k.id]))[0]).toEqual({ name: 'Erased student', dob: '2000-01-01', gender: null, status: 'left', erased: true });
    expect((await sql('select title, requester_name, payload, steps_done from approvals where id = $1', [waiver]))[0])
      .toEqual({ title: 'Erased student', requester_name: 'Office', payload: { invoiceId: invoice, amount: 500 }, steps_done: [{ name: 'Head', by: 'Asha Rao' }] });
    expect(await store.has(theirs)).toBe(true);
    expect(await sql("select 1 from audit_log where detail->>'name' = 'Somebody Else'")).toHaveLength(1);
    expect((await sql<{ changes: unknown }>("select changes from import_batches where at > now() - interval '3 days' and file_name = 's.csv'"))[0]!.changes)
      .toEqual([{ pk: ['id'], table: 'students', created: [{ id: other }], updated: [{ id: other, name: 'Somebody Else' }] }, { pk: ['id'], table: 'guardians', created: [], updated: [] }]);
    expect(await sql("select 1 from import_uploads where content like '%Somebody Else'"), 'a sheet still waiting, and one whose import can still be undone').toHaveLength(2);
    expect(await registry("select 1 from message_log where body = 'Staff meeting at four.' and to_addr = '+919812300000'")).toHaveLength(1);
    // An erased student's certificate is still genuine, and is not printed again; their application is off the board.
    expect((await h.call('GET', `/v1/certificates/${made.certificates}/certificate.pdf`, { token })).status).toBe(409);
    expect((await h.call('GET', '/v1/admissions', { token })).json.map((e: { id: string }) => e.id)).not.toContain(made.enquiries);
    // What a new import kept to be undone is cleared by a run queued for when it cannot be any more.
    expect(await registry("select kind from job_queue where kind = 'retention.again' and run_at > now() + interval '30 days'")).toHaveLength(1);
  }, 120_000);

  it('keeps a parent who has another child here, or who works here, with their sign-in', async () => {
    const [gone, brother] = [await admit('Kavi', { family: 'Staysput', phone: '+91 98000 22222', email: 'staysput@example.com' }), await admit('Nila', { family: 'Staysput', phone: '+91 98000 22222', email: 'staysput@example.com' })];
    const teacherChild = await admit('Ravi', { family: 'Worksalso', phone: '+91 98000 33333', email: 'worksalso@example.com' });
    await sql("update users set kind = 'staff' where id = $1", [teacherChild.parentUser]);
    await fill('threads', gone);
    await sql('insert into student_guardians (student_id, guardian_id) values ($1,$2) on conflict do nothing', [gone.id, brother.guardian]);
    for (const k of [gone, teacherChild]) await leave(k, 4);
    expect(await h.job('retention.erase')).toBe('Erased 2 leavers past 36 months.');
    expect(await sql('select 1 from users where id = any($1)', [[brother.parentUser, brother.user, teacherChild.parentUser]])).toHaveLength(3);
    expect(await sql('select 1 from guardians where id = $1', [brother.guardian])).toHaveLength(1);
    expect(await sql('select name from students where id = $1', [brother.id])).toEqual([{ name: 'Nila Staysput' }]);
    expect(await saying('Kavi', sql)).toEqual([]);
    expect(await saying('Ravi Worksalso', sql)).toEqual([]);
  }, 60_000);

  it('clears what an older erase left, and erases nobody new without the two people', async () => {
    const before = await admit('Tara', { family: 'Leftover', phone: '+91 98000 44444', email: 'leftover@example.com' });
    const due = await admit('Omi', { family: 'Duenow', phone: '+91 98000 55555', email: 'duenow@example.com' });
    for (const k of [before, due]) await leave(k, 4);
    await sql("update students set name = 'Erased student', erased_at = now() - interval '1 year' where id = $1", [before.id]);
    await sql("insert into audit_log (id, actor_name, action, entity, detail) values ($1, 'Office', 'test.did', 'exam', $2)", [newId('aud'), JSON.stringify({ student: before.name })]);
    expect(await h.job('retention.again')).toMatch(/^Nobody new\./);
    expect(await saying('leftover', sql)).toEqual([]);
    expect(await sql('select name from students where id = $1', [due.id])).toEqual([{ name: due.name }]);
  }, 60_000);

  it('has decided on every table that points at a student, and on every text in one that stays', async () => {
    expect(Object.keys(STUDENT_DATA).sort(), 'erasure.ts: say what erasing does to each of these tables').toEqual(await tables());
    const undecided: string[] = [];
    const texts = async (table: string) => (await sql<Col>(COLUMNS, [table])).filter((c) => !c.ref && (c.type === 'text' || c.type === 'jsonb') && !/^id$|_(id|by)$/.test(c.c)).map((c) => c.c);
    const sets = (clause: string) => new Set([...clause.matchAll(/(\w+) = /g)].map((m) => m[1]));
    for (const [table, fate] of Object.entries(STUDENT_DATA)) {
      if (fate === 'delete' || (typeof fate === 'object' && 'delete' in fate)) continue;
      const cleared = typeof fate === 'object' ? sets(fate.clear) : new Set<string>();
      undecided.push(...(await texts(table)).filter((c) => !cleared.has(c) && !SAYS_NOTHING[table]?.includes(c)).map((c) => `${table}.${c}`));
    }
    const row = sets(ERASED_ROW);
    undecided.push(...(await sql<Col>(COLUMNS, ['students'])).filter((c) => !row.has(c.c) && !STAYS.includes(c.c)).map((c) => `students.${c.c}`));
    expect(undecided, 'clear it in erasure.ts, or list it here as saying nothing about the child').toEqual([]);
  });
});
