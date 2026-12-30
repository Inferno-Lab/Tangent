import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, codeForms, schoolInstant, schoolToday } from '@tangent/contracts';
import { startHarness, type Harness } from './harness.js';
import { birthdayIn } from '../src/school/birthdays.service.js';

let h: Harness;
let admin: string;
let parent: string;
let teacher: string;
beforeAll(async () => {
  h = await startHarness();
  admin = await h.login();
  parent = await h.login(h.people.parentOfTwo.phone);
  teacher = await h.login(h.people.classTeacher.email);
}, 240_000);
afterAll(async () => {
  await h?.close();
});

/** The school's date (the demo school is in India), whatever the machine's zone. */
const today = () => schoolToday(new Date(), 'Asia/Kolkata');
const call = (token: string, method: string, path: string, body?: unknown) => h.call(method, path, { token, body });
const f = (token: string, url: string) => call(token, 'GET', `/v1/f${url}`);
const post = (token: string, url: string, body?: unknown) => call(token, 'POST', `/v1/f${url}`, body ?? {});
/** The children of the parent with two at the school, with their year groups. */
const kids = () => h.schoolSql(
  `select s.id, c.grade, s.class_id from students s join classes c on c.id = s.class_id join student_guardians sg on sg.student_id = s.id
   join guardians g on g.id = sg.guardian_id join users u on u.id = g.user_id where u.phone = $1 and s.status = 'active' order by s.id`, [h.people.parentOfTwo.phone]);

describe('codeForms', () => {
  it('reads an ISBN in both its forms, and anything else as typed', () => {
    expect(codeForms('978-0-306-40615-7')).toEqual(['9780306406157', '0306406152']);
    expect(codeForms('0 306 40615 2')).toEqual(['0306406152', '9780306406157']);
    expect(codeForms('080442957x')).toEqual(['080442957X', '9780804429573']);
    expect(codeForms('lap-001')).toEqual(['LAP001']);
  });
});

describe('notice targets', () => {
  it('reaches only the year groups and houses chosen, and only someone who publishes may choose them', async () => {
    const mine = await kids();
    const grade = mine[0].grade;
    const other = (await h.schoolSql('select distinct grade from classes where grade <> all($1) order by grade limit 1', [mine.map((k: any) => k.grade)]))[0].grade;
    const make = (title: string, targets: unknown, audience = 'parents') => call(admin, 'POST', '/v1/notices', { title, body: 'A notice for some of the school.', audience, publish: true, targets });
    expect((await make('Targets: my year', { grades: [grade] })).status).toBeLessThan(300);
    expect((await make('Targets: another year', { grades: [other] })).status).toBeLessThan(300);
    expect((await make('Targets: no such year', { grades: [19] })).status).toBe(400);
    expect((await make('Targets: roles to families', { roles: ['principal'] })).status).toBe(400);
    await h.setSettings({ 'people.houses': [{ name: 'Red' }, { name: 'Blue' }] });
    await h.schoolSql("update students set house = 'Red' where id = any($1)", [mine.map((k: any) => k.id)]);
    expect((await make('Targets: red house', { houses: ['red'] })).status).toBeLessThan(300);
    expect((await make('Targets: blue house', { houses: ['Blue'] })).status).toBeLessThan(300);
    expect((await make('Targets: no such house', { houses: ['Green'] })).status).toBe(400);
    const titles = (await f(parent, '/notices')).json.map((n: any) => n.title);
    expect(titles).toEqual(expect.arrayContaining(['Targets: my year', 'Targets: red house']));
    expect(titles).not.toContain('Targets: another year');
    expect(titles).not.toContain('Targets: blue house');
    // Aimed at some students, it is not one staff read.
    expect((await f(teacher, '/notices')).json.map((n: any) => n.title)).not.toContain('Targets: my year');
    // A teacher writes to the classes they teach, without targets.
    const taught = await h.classId(h.people.classTeacher.class!);
    expect((await call(teacher, 'POST', '/v1/notices', { title: 'Targets: by a teacher', body: 'Only some of my class.', audience: 'class', classId: taught, publish: true, targets: { houses: ['Red'] } })).status).toBe(403);
  });

  it('lets a teacher write to their class, only its families or only its students, and nowhere else', async () => {
    const taught = await h.classId(h.people.classTeacher.class!);
    const teacherId = (await h.schoolSql('select id from users where lower(email) = lower($1)', [h.people.classTeacher.email]))[0].id;
    const other = (await h.schoolSql('select id from classes c where c.class_teacher_id is distinct from $1 and not exists (select 1 from live_slots s where s.class_id = c.id and s.teacher_id = $1) limit 1', [teacherId]))[0].id;
    const post = (title: string, b: Record<string, unknown>) => call(teacher, 'POST', '/v1/notices', { title, body: 'From the class teacher.', publish: true, ...b });
    const whole = await post('Teacher: whole class', { audience: 'class', classId: taught });
    expect(whole.status, whole.text).toBeLessThan(300);
    expect((await post('Teacher: my families', { audience: 'parents', targets: { classes: [taught] } })).status).toBeLessThan(300);
    expect((await post('Teacher: my students', { audience: 'students', targets: { classes: [taught] } })).status).toBeLessThan(300);
    expect((await post('Teacher: another class', { audience: 'class', classId: other })).status).toBe(403);
    expect((await post('Teacher: another class families', { audience: 'parents', targets: { classes: [taught, other] } })).status).toBe(403);
    expect((await post('Teacher: every family', { audience: 'parents' })).status).toBe(403);
    expect((await post('Teacher: everyone', { audience: 'everyone' })).status).toBe(403);
    expect((await post('Teacher: staff', { audience: 'staff' })).status).toBe(403);
    expect((await post('Teacher: my year', { audience: 'parents', targets: { classes: [taught], grades: [8] } })).status).toBe(403);
    // A file goes only on a notice the teacher wrote, or ahead of their own new one: never on the principal's.
    const office = await call(admin, 'POST', '/v1/notices', { title: 'Office notice', body: 'From the office to everyone.', audience: 'everyone', publish: true });
    const file = (kind: string, ownerId: string) => call(teacher, 'POST', '/v1/files', { kind, ownerId, name: 'board.png', mime: 'image/png', bytes: 1200 });
    expect((await file('notice_attachment', office.json.id)).status).toBe(403);
    expect((await file('notice_attachment', 'new:someone-else')).status).toBe(403);
    const ahead = await file('notice_attachment', `new:${teacherId}`);
    expect(ahead.status, ahead.text).toBeLessThan(300);
    // The principal's own file cannot be moved onto the teacher's notice by naming it.
    const theirs = await call(admin, 'POST', '/v1/files', { kind: 'notice_attachment', ownerId: office.json.id, name: 'office.png', mime: 'image/png', bytes: 1200 });
    const mine = await post('Teacher: with a photo', { audience: 'class', classId: taught, fileIds: [ahead.json.fileId, theirs.json.fileId] });
    expect(mine.status, mine.text).toBeLessThan(300);
    const owners = await h.schoolSql('select id, owner_id from files where id = any($1)', [[ahead.json.fileId, theirs.json.fileId]]);
    expect(owners.find((r: any) => r.id === ahead.json.fileId).owner_id).toBe(mine.json.id);
    expect(owners.find((r: any) => r.id === theirs.json.fileId).owner_id).toBe(office.json.id);
  });
});

describe('birthdays', () => {
  it('keeps a 29 February birthday on 28 February in other years', () => {
    expect(birthdayIn('2014-02-29', 2027)).toBe('2027-02-28');
    expect(birthdayIn('2014-02-29', 2028)).toBe('2028-02-29');
    expect(birthdayIn('2014-12-01', 2026)).toBe('2026-12-01');
  });

  it('shows a teacher their classes’ birthdays, a family only their own child, and wishes the family that morning', async () => {
    const [mine, other] = await kids();
    const taught = await h.classId(h.people.classTeacher.class!);
    const inTaught = (await h.schoolSql("select id from students where class_id = $1 and status = 'active' and id <> all($2) limit 1", [taught, [mine.id, other.id]]))[0].id;
    const elsewhere = (await h.schoolSql("select s.id from students s where s.status = 'active' and s.class_id not in (select c.id from classes c where c.class_teacher_id = (select id from users where lower(email) = lower($1))) and s.class_id not in (select class_id from live_slots where teacher_id = (select id from users where lower(email) = lower($1))) limit 1", [h.people.classTeacher.email]))[0].id;
    const day = today();
    const born = (iso: string) => `2014-${iso.slice(5)}`;
    // Nobody else has a birthday this week, so the lists hold only these.
    await h.schoolSql("update students set dob = '2014-06-15' where dob is not null");
    await h.schoolSql('update students set dob = $2 where id = $1', [inTaught, born(day)]);
    await h.schoolSql('update students set dob = $2 where id = $1', [elsewhere, born(day)]);
    await h.schoolSql('update students set dob = $2 where id = $1', [mine.id, born(addDays(day, 2))]);
    await h.schoolSql('update students set dob = $2 where id = $1', [other.id, born(addDays(day, 20))]);
    const teacherSees = (await f(teacher, '/birthdays')).json;
    expect(teacherSees.map((b: any) => b.studentId)).toContain(inTaught);
    expect(teacherSees.map((b: any) => b.studentId)).not.toContain(elsewhere);
    expect(teacherSees.find((b: any) => b.studentId === inTaught)).toMatchObject({ today: true, date: day });
    // Names and the day only: no birth date or age leaves the school.
    expect(JSON.stringify(teacherSees)).not.toContain('2014-');
    const familySees = (await f(parent, '/birthdays')).json;
    expect(familySees.map((b: any) => b.studentId)).toEqual([mine.id]);
    // The dashboard lists no birthdays (the owner's call, 4 December 2026): the people who teach a child see theirs in the app.
    expect((await call(admin, 'GET', '/v1/dashboard')).json).not.toHaveProperty('birthdays');
    // The morning's wish reaches the birthday child's family and no one else's.
    const before = Number((await h.registry.query("select count(*) n from sandbox_messages where school_slug = $1 and body like 'Happy birthday%'", [h.slug])).rows[0].n);
    const svc = h.app.get((await import('../src/school/birthdays.service.js')).BirthdaysService);
    await svc.wish(await h.app.get((await import('../src/tenancy/tenant.js')).TenantService).resolve(h.slug), day);
    const wished = (await h.registry.query("select to_addr from sandbox_messages where school_slug = $1 and body like 'Happy birthday%'", [h.slug])).rows.map((r: any) => r.to_addr);
    const families = (await h.schoolSql('select g.phone from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.gets_messages and sg.student_id = any($1) and g.phone is not null', [[inTaught, elsewhere]])).map((r: any) => r.phone);
    expect(wished.length - before).toBeGreaterThan(0);
    for (const to of wished.slice(before)) expect(families).toContain(to);
  });
});

describe('chat', () => {
  it('lets families write only to the teachers the school allows', async () => {
    const all = (await f(parent, '/contacts')).json;
    try {
      await h.setSettings({ 'chat.familiesWriteTo': ['classTeacher'] });
      const some = (await f(parent, '/contacts')).json;
      expect(some.every((c: any) => c.classTeacher)).toBe(true);
      expect(some.length).toBeLessThanOrEqual(all.length);
      const subjectOnly = all.find((c: any) => !c.classTeacher);
      if (subjectOnly) expect((await post(parent, '/threads', { teacherId: subjectOnly.id })).status).toBe(403);
    } finally {
      await h.setSettings({ 'chat.familiesWriteTo': ['classTeacher', 'subjectTeachers'] });
    }
  });
});

describe('event replies', () => {
  it('keeps to the closing day, the grown-ups per family and the places, and counts a family’s grown-ups once', async () => {
    const mine = await kids();
    const day = addDays(today(), 10);
    const event = (b: Record<string, unknown>) => ({ title: 'Rules check', startsAt: schoolInstant(day, '10:00').toISOString(), kind: 'event', audience: 'everyone', needsRsvp: true, ...b });
    expect((await call(admin, 'POST', '/v1/events', event({ rsvpBy: addDays(day, 1) }))).status).toBe(400);
    const e = (await call(admin, 'POST', '/v1/events', event({ rsvpBy: addDays(day, -1), maxAdults: 1, capacity: mine.length + 1 }))).json;
    // Someone else's child holds one place.
    const outsider = (await h.schoolSql("select id from students where status = 'active' and id <> all($1) limit 1", [mine.map((k: any) => k.id)]))[0].id;
    await h.schoolSql("insert into event_rsvps (event_id, student_id, status, adults) values ($1, $2, 'going', 0)", [e.id, outsider]);
    expect((await post(parent, `/events/${e.id}/rsvp`, { status: 'going', adults: 2 })).status).toBe(400);
    expect((await post(parent, `/events/${e.id}/rsvp`, { status: 'going', adults: 1 })).status).toBe(200);
    // Changing their own reply when the event is full is fine.
    expect((await post(parent, `/events/${e.id}/rsvp`, { status: 'going', adults: 1 })).status).toBe(200);
    const row = (await call(admin, 'GET', '/v1/events')).json.find((x: any) => x.id === e.id);
    expect(row).toMatchObject({ going: mine.length + 1, adults: 1, capacity: mine.length + 1, maxAdults: 1 });
    // A full event takes no one more, and its places cannot drop below those going.
    await h.schoolSql("update event_rsvps set status = 'going' where event_id = $1", [e.id]);
    expect((await call(admin, 'PUT', `/v1/events/${e.id}`, event({ capacity: 1 }))).status).toBe(400);
    await h.schoolSql("delete from event_rsvps where event_id = $1 and student_id = $2", [e.id, mine[0].id]);
    await h.schoolSql("insert into event_rsvps (event_id, student_id, status, adults) values ($1, $2, 'going', 0)", [e.id, (await h.schoolSql("select id from students where status = 'active' and id <> all($1) and id <> $2 limit 1", [mine.map((k: any) => k.id), outsider]))[0].id]);
    expect((await post(parent, `/events/${e.id}/rsvp`, { status: 'going', studentIds: [mine[0].id] })).status).toBe(409);
    // Saying they cannot come always works; after the closing day nothing does.
    expect((await post(parent, `/events/${e.id}/rsvp`, { status: 'cant', studentIds: [mine[0].id] })).status).toBe(200);
    await h.schoolSql('update events set rsvp_by = $2 where id = $1', [e.id, addDays(today(), -1)]);
    expect((await post(parent, `/events/${e.id}/rsvp`, { status: 'maybe' })).status).toBe(409);
    expect((await f(parent, '/events')).json.find((x: any) => x.id === e.id).rsvpBy).toBe(addDays(today(), -1));
  });
});

describe('library rules', () => {
  it('lends by member type and item type, finds titles by any form of their code, and fines with grace days and a cap', async () => {
    const mine = await kids();
    const kid = mine[0];
    await h.setSettings({
      'library.itemTypes': [{ key: 'book', name: 'Book' }, { key: 'laptop', name: 'Laptop' }],
      'library.typeRules': { laptop: { loanDays: 2, maxRenewals: 0, finePerDay: 10 } },
      'library.memberTypes': [{ key: 'seniors', name: 'Seniors', staff: false, grades: [kid.grade], loanDays: 21, maxLoans: 1 }],
      'library.fineGraceDays': 2, 'library.fineCap': 15,
    });
    try {
      const add = (b: Record<string, unknown>) => call(admin, 'POST', '/v1/library/books', { author: '', category: 'General', shelf: '', copies: 2, ...b });
      expect((await add({ title: 'Drone', itemType: 'drone' })).status).toBe(400);
      const laptop = (await add({ title: 'Laptop 1', itemType: 'Laptop', barcode: 'LAP-001' })).json;
      expect(laptop.itemType).toBe('laptop');
      expect((await add({ title: 'Laptop 2', itemType: 'laptop', barcode: 'lap-001' })).status).toBe(400);
      const book = (await add({ title: 'Code forms', isbn: '0-306-40615-2' })).json;
      expect((await call(admin, 'GET', '/v1/library/scan?code=9780306406157')).json.id).toBe(book.id);
      expect((await call(admin, 'GET', '/v1/library/scan?code=LAP001')).json.id).toBe(laptop.id);
      expect((await call(admin, 'GET', '/v1/library/scan?code=nothing-here')).status).toBe(404);
      await h.schoolSql('update library_loans set returned_on = $2 where student_id = $1 and returned_on is null', [kid.id, today()]);
      const loan = (await call(admin, 'POST', '/v1/library/loans', { bookId: laptop.id, studentId: kid.id })).json;
      expect(loan.dueOn).toBe(addDays(today(), 2));
      // A senior may have one item out.
      expect((await call(admin, 'POST', '/v1/library/loans', { bookId: book.id, studentId: kid.id })).status).toBe(409);
      // Five days late, two of grace, ten a day: thirty, capped at fifteen.
      await h.schoolSql('update library_loans set due_on = $2 where id = $1', [loan.id, addDays(today(), -5)]);
      expect((await call(admin, 'GET', '/v1/library')).json.loans.find((l: any) => l.id === loan.id)).toMatchObject({ fine: 15, overdueDays: 5, maxRenewals: 0 });
      expect((await post(parent, `/library/books/${laptop.id}/renew`)).status).toBe(409);
      expect((await call(admin, 'POST', `/v1/library/loans/${loan.id}/return`, { outcome: 'returned', fine: 'paid' })).json.fine).toBe(15);
      // The title keeps who had it after it came back, and the family sees it in the child's history.
      const had = (await call(admin, 'GET', `/v1/library/history?bookId=${laptop.id}`)).json;
      expect(had).toEqual([expect.objectContaining({ id: loan.id, studentId: kid.id, returnedOn: today(), fine: 15 })]);
      expect((await call(admin, 'GET', '/v1/library/history')).json.some((l: any) => l.id === loan.id)).toBe(true);
      expect((await f(parent, '/library/books')).json.history.find((x: any) => x.id === loan.id)).toMatchObject({ borrowedBy: kid.id });
      // A copy on the shelf is set aside at once for the child who reserves it, and the family is told; the next one queues.
      const held = (await post(parent, `/library/books/${book.id}/reserve`, { studentId: kid.id })).json;
      expect(held).toMatchObject({ studentId: kid.id, status: 'ready' });
      expect((await h.registry.query("select 1 from message_log where message_key = 'library.ready' and body like $1", ['%Code forms%'])).rowCount).toBeGreaterThan(0);
      expect((await post(parent, `/library/books/${book.id}/reserve`, { studentId: mine[1].id })).json.status).toBe('ready');
      await h.schoolSql("update library_reservations set status = 'cancelled' where book_id = $1", [book.id]);
      // An overdue loan reminds the family on its first late day, then weekly.
      const late = (await call(admin, 'POST', '/v1/library/loans', { bookId: book.id, studentId: kid.id })).json;
      await h.schoolSql('update library_loans set due_on = $2 where id = $1', [late.id, addDays(today(), -1)]);
      const lib = h.app.get((await import('../src/school/library.service.js')).LibraryService);
      const tenant = await h.app.get((await import('../src/tenancy/tenant.js')).TenantService).resolve(h.slug);
      const told = async () => Number((await h.registry.query("select count(*) n from message_log where message_key = 'library.overdue' and body like $1", ['%Code forms%'])).rows[0].n);
      await lib.remindOverdue(tenant);
      const first = await told();
      expect(first).toBeGreaterThan(0);
      await h.schoolSql('update library_loans set due_on = $2 where id = $1', [late.id, addDays(today(), -3)]);
      await lib.remindOverdue(tenant);
      expect(await told()).toBe(first);
      await call(admin, 'POST', `/v1/library/loans/${late.id}/return`, { outcome: 'returned', fine: 'waive', reason: 'test' });
    } finally {
      await h.setSettings({ 'library.itemTypes': [{ key: 'book', name: 'Book' }], 'library.typeRules': {}, 'library.memberTypes': [], 'library.fineGraceDays': 0, 'library.fineCap': 0 });
    }
  });
});

describe('library copies', () => {
  it('numbers each copy from the series, lends and loses a given copy, withdraws one, and keeps the title’s count with its copies', async () => {
    const [kid] = await kids();
    kid.name = (await h.schoolSql<{ name: string }>('select name from students where id = $1', [kid.id]))[0]!.name;
    await h.setSettings({ 'library.accessionPrefix': 'T/', 'library.classification': 'ddc', 'library.lostTimes': 1.5 });
    const add = (b: Record<string, unknown>) => call(admin, 'POST', '/v1/library/books', { author: 'R. K. Narayan', category: 'Fiction', shelf: '', copies: 3, ...b });
    expect((await add({ title: 'No Dewey', classNo: 'FIC NAR' })).json.fields?.classNo, 'a Dewey library checks the class number').toBeTruthy();
    const book = (await add({ title: `Swami ${Date.now()}`, classNo: '823.912 NAR', barcode: 'SW-1', price: 120, source: 'bought', billNo: 'B-77', publisher: 'Indian Thought', year: 1935 })).json;
    try {
      expect(book).toMatchObject({ copies: 3, classNo: '823.912 NAR', price: 120, publisher: 'Indian Thought', year: 1935 });
      const copies = async () => (await call(admin, 'GET', `/v1/library/books/${book.id}/copies`)).json as any[];
      const three = await copies();
      expect(three.map((c) => c.accession)).toEqual(expect.arrayContaining([expect.stringMatching(/^T\/\d+$/)]));
      const nums = three.map((c) => Number(c.accession.slice(2)));
      expect(nums[1]! - nums[0]!, 'numbered one after another').toBe(1);
      expect(three[0]).toMatchObject({ barcode: 'SW-1', price: 120, source: 'bought', billNo: 'B-77', status: 'shelf', loan: null });
      // The second copy's accession number, scanned, lends that copy.
      const scanned = (await call(admin, 'GET', `/v1/library/scan?code=${encodeURIComponent(three[1].accession)}`)).json;
      expect(scanned).toMatchObject({ id: book.id, copyId: three[1].id, accession: three[1].accession });
      await h.schoolSql('update library_loans set returned_on = $2 where student_id = $1 and returned_on is null', [kid.id, today()]);
      const loan = (await call(admin, 'POST', '/v1/library/loans', { bookId: book.id, studentId: kid.id, copyId: three[1].id })).json;
      expect(loan).toMatchObject({ copyId: three[1].id, accession: three[1].accession, price: 120 });
      const put = (id: string, b: Record<string, unknown>) => call(admin, 'PUT', `/v1/library/copies/${id}`, { barcode: '', condition: 'good', status: 'shelf', why: '', ...b });
      expect((await put(three[1].id, { status: 'withdrawn', why: 'Torn' })).status, 'a copy out on loan stays').toBe(409);
      expect((await put(three[2].id, { status: 'withdrawn', why: '' })).status, 'withdrawing says why').toBe(400);
      expect((await put(three[2].id, { barcode: 'SW-1' })).status, 'one code, one copy').toBe(400);
      expect((await put(three[2].id, { status: 'withdrawn', why: 'Torn', condition: 'damaged' })).json).toMatchObject({ status: 'withdrawn', withdrawnWhy: 'Torn', withdrawnOn: today() });
      const title = async () => (await call(admin, 'GET', '/v1/library')).json.books.find((b: any) => b.id === book.id);
      expect((await title()).copies, 'the title counts the copies in the library').toBe(2);
      expect((await call(admin, 'GET', `/v1/library/scan?code=${encodeURIComponent(three[2].accession)}`)).status, 'a withdrawn copy is not lent').toBe(409);
      // Lost: that copy is marked lost by its borrower, and one copy fewer is in the library.
      expect((await call(admin, 'POST', `/v1/library/loans/${loan.id}/return`, { outcome: 'lost', charge: 180, fine: 'paid' })).json.fine).toBe(180);
      expect((await copies()).find((c) => c.id === three[1].id)).toMatchObject({ status: 'lost', withdrawnWhy: `Lost by ${kid.name}` });
      expect((await title()).copies).toBe(1);
      expect((await put(three[1].id, { status: 'lost' })).status, 'a lost copy may stay lost').toBe(200);
      expect((await put(three[0].id, { status: 'lost' })).status, 'only a loan loses a copy').toBe(400);
      // Found again; then the form counts five: two new copies take the next numbers.
      await put(three[1].id, { status: 'shelf' });
      expect((await title()).copies).toBe(2);
      const saved = await call(admin, 'PUT', `/v1/library/books/${book.id}`, { ...book, copies: 5 });
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
      const after = await copies();
      expect(after.filter((c) => c.status === 'shelf')).toHaveLength(5);
      expect(Math.max(...after.map((c) => Number(c.accession.slice(2))))).toBeGreaterThan(Math.max(...nums));
      // Counted down to three: the newest unlent copies go, and the register still lists every copy the library had.
      await call(admin, 'PUT', `/v1/library/books/${book.id}`, { ...book, copies: 3 });
      expect((await copies()).filter((c) => c.status === 'shelf')).toHaveLength(3);
      const reg = (await call(admin, 'GET', '/v1/reports/accession-register')).json;
      const mine = reg.rows.filter((r: any) => r.title === book.title);
      expect(mine.map((r: any) => r.accession)).toEqual(expect.arrayContaining(three.map((c) => c.accession)));
      expect(mine.find((r: any) => r.accession === three[2].accession)).toMatchObject({ why: 'Torn' });
      const issued = (await call(admin, 'GET', '/v1/reports/issue-register')).json.rows.find((r: any) => r.accession === three[1].accession);
      expect(issued).toMatchObject({ title: book.title, borrower: kid.name, outcome: 'Lost' });
    } finally {
      await h.schoolSql('delete from library_loans where book_id = $1', [book.id]);
      await call(admin, 'DELETE', `/v1/library/books/${book.id}`);
      await h.setSettings({ 'library.accessionPrefix': '', 'library.classification': 'own', 'library.lostTimes': 1 });
    }
  });
});

describe('bus documents', () => {
  it('keeps each route’s papers by the kinds the school keeps, and reminds before one runs out', async () => {
    const types = (await call(admin, 'GET', '/v1/config')).json.settings['transport.documents'] as { key: string; name: string; remindDays: number }[];
    expect(types.map((x) => x.key), 'the India pack starts a school with the bus-safety papers').toEqual(expect.arrayContaining(['fitness', 'permit', 'puc', 'speed_governor', 'licence', 'police']));
    const route = (await call(admin, 'POST', '/v1/transport/routes', { name: `Papers ${Date.now()}`, vehicle: 'KA 01 AB 1234', stops: [] })).json;
    expect(route.documents).toEqual([]);
    const put = (docs: unknown[]) => call(admin, 'PUT', `/v1/transport/routes/${route.id}/documents`, { docs });
    try {
      expect((await put([{ type: 'nope', number: '1' }])).status, 'only the kinds the school keeps').toBe(400);
      const ins = types.find((x) => x.key === 'insurance')!;
      const saved = await put([{ type: 'insurance', number: 'POL-77', expiresOn: addDays(today(), ins.remindDays) }, { type: 'fitness', number: 'FC-1', expiresOn: addDays(today(), 10) }]);
      expect(saved.status).toBe(200);
      expect(saved.json.documents).toEqual(expect.arrayContaining([{ type: 'insurance', number: 'POL-77', expiresOn: addDays(today(), ins.remindDays) }]));
      // Insurance is due its first reminder today; fitness, ten days off, is between reminders.
      const svc = h.app.get((await import('../src/school/transport.service.js')).TransportService);
      const tenant = await h.app.get((await import('../src/tenancy/tenant.js')).TenantService).resolve(h.slug);
      const told = async (what: string) => Number((await h.registry.query("select count(*) n from message_log where message_key = 'transport.documentDue' and body like $1", [`%${what}%${route.name}%`])).rows[0].n);
      await svc.remindDocuments(tenant);
      expect(await told('Insurance')).toBeGreaterThan(0);
      expect(await told('Fitness certificate')).toBe(0);
      // Both left empty: the paper is taken away.
      expect((await put([{ type: 'fitness', number: '', expiresOn: null }])).json.documents.map((d: any) => d.type)).toEqual(['insurance']);
      await h.entitle({ features: { 'transport.routes': false } });
      try { expect((await put([])).status).toBe(423); } finally { await h.entitle({ features: {} }); }
    } finally {
      await call(admin, 'DELETE', `/v1/transport/routes/${route.id}`);
    }
  });
});

describe('rider directions', () => {
  it('carries a child only the ways they ride, and drops them at another route’s stop', async () => {
    const driver = await h.userId(h.people.driver.email);
    const mk = async (n: string) => (await call(admin, 'POST', '/v1/transport/routes', { name: `${n} ${Date.now()}`, vehicle: 'KA 01 X 1', driverUserId: driver,
      stops: [{ name: `${n} one`, pickup: '07:00', dropTime: '15:00' }, { name: `${n} two`, pickup: '07:10', dropTime: '15:10' }] })).json;
    const a = await mk('Ways A');
    const b = await mk('Ways B');
    const kid = (await call(admin, 'GET', '/v1/transport')).json.riders.find((r: any) => !r.routeId);
    const ride = (x: Record<string, unknown>) => call(admin, 'PUT', '/v1/transport/riders', { studentId: kid.studentId, routeId: a.id, stopId: a.stops[0].id, ...x });
    const svc = h.app.get((await import('../src/school/transport.service.js')).TransportService);
    const tenant = await h.app.get((await import('../src/tenancy/tenant.js')).TenantService).resolve(h.slug);
    const onBus = async (route: any) => (await svc.driverDay(tenant, { id: driver } as never)).routes.find((r: any) => r.id === route.id)!.stops.flatMap((s: any) => s.riders.filter((x: any) => x.id === kid.studentId).map((x: any) => `${s.name}:${x.way}`));
    try {
      expect((await ride({ ways: 'both' })).status).toBe(204);
      expect(await onBus(a)).toEqual([`${a.stops[0].name}:both`]);
      const bad = await ride({ ways: 'both', dropRouteId: b.id, dropStopId: a.stops[1].id });
      expect(bad.status, 'a drop stop must be on the route that drops them').toBe(400);
      expect(bad.json.fields?.dropStopId).toBeTruthy();
      expect((await ride({ ways: 'both', dropRouteId: b.id, dropStopId: b.stops[1].id })).status).toBe(204);
      expect(await onBus(a), 'picked up by A').toEqual([`${a.stops[0].name}:to`]);
      expect(await onBus(b), 'dropped by B').toEqual([`${b.stops[1].name}:from`]);
      expect((await svc.forStudent(tenant, kid.studentId))!.rides).toBe(`Home by ${b.name}, dropped at ${b.stops[1].name}`);
      // The family follows the bus the child is on: A in the morning, B on the way home, at its drop times and in that order.
      const seen = async () => { const x = (await svc.forStudent(tenant, kid.studentId))!; return [x.routeName, x.stops.map((s) => s.time).join(), x.stops.find((s) => s.isMine)?.name]; };
      expect(await seen()).toEqual([a.name, '07:00,07:10', a.stops[0].name]);
      await tenant.pool.query("insert into bus_trips (id, route_id, day, kind, driver_id) values ($1, $2, $3, 'afternoon', $4)", [`trp_${Date.now()}`, b.id, today(), driver]);
      expect(await seen()).toEqual([b.name, '15:00,15:10', b.stops[1].name]);
      const counts = (await call(admin, 'GET', '/v1/transport')).json.routes;
      expect(counts.find((r: any) => r.id === b.id).riders, 'a route counts whom it drops').toBe(1);
      // Only to school: no drop is kept, and the home trip does not carry them.
      expect((await ride({ ways: 'to', dropRouteId: b.id, dropStopId: b.stops[1].id })).status).toBe(204);
      expect(await onBus(b)).toEqual([]);
      expect(await onBus(a)).toEqual([`${a.stops[0].name}:to`]);
      expect((await svc.forStudent(tenant, kid.studentId))!.rides).toBe('Only to school');
      expect((await ride({ ways: 'from' })).status).toBe(204);
      expect(await onBus(a)).toEqual([`${a.stops[0].name}:from`]);
    } finally {
      await ride({ routeId: null, stopId: null });
      await call(admin, 'DELETE', `/v1/transport/routes/${a.id}`);
      await call(admin, 'DELETE', `/v1/transport/routes/${b.id}`);
    }
  });
});

describe('bus trips', () => {
  it('runs only the school’s trips the route runs, by its driver or attendant (a teaching attendant keeps the teachers’ app)', async () => {
    await h.setSettings({ 'transport.sessions': [{ key: 'morning', name: 'Morning', from: '00:00' }, { key: 'afternoon', name: 'Afternoon', from: '12:00' }, { key: 'late', name: 'Late bus', from: '16:30' }] });
    const route = (await call(admin, 'GET', '/v1/transport')).json.routes[0];
    const kavita = await h.userId(h.people.classTeacher.email);
    const body = (b: Record<string, unknown>) => ({ name: route.name, vehicle: route.vehicle, driverUserId: route.driverUserId, attendantName: '', attendantPhone: '', trackerId: route.trackerId, fee: route.fee,
      stops: route.stops.map((s: any) => ({ id: s.id, name: s.name, pickup: s.pickup, dropTime: s.dropTime, lat: s.lat, lng: s.lng })), ...b });
    expect((await call(admin, 'PUT', `/v1/transport/routes/${route.id}`, body({ sessions: ['night'] }))).status).toBe(400);
    if (route.driverUserId) expect((await call(admin, 'PUT', `/v1/transport/routes/${route.id}`, body({ attendantUserId: route.driverUserId }))).status).toBe(400);
    const saved = await call(admin, 'PUT', `/v1/transport/routes/${route.id}`, body({ sessions: ['late'], attendantUserId: kavita }));
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect(saved.json).toMatchObject({ sessions: ['late'], attendantUserId: kavita });
    // The attendant's gender comes from the school's list, and is kept on the route for the school's rule (transport.attendantGender).
    const odd = await call(admin, 'PUT', `/v1/transport/routes/${route.id}`, body({ sessions: ['late'], attendantUserId: kavita, attendantGender: 'nosuch' }));
    expect([odd.status, Object.keys(odd.json.fields ?? {})]).toEqual([400, ['attendantGender']]);
    const woman = await call(admin, 'PUT', `/v1/transport/routes/${route.id}`, body({ sessions: ['late'], attendantUserId: kavita, attendantGender: 'female' }));
    expect(woman.json.attendantGender).toBe('female');
    expect((await call(admin, 'GET', '/v1/transport')).json.routes.find((r: any) => r.id === route.id).attendantGender).toBe('female');
    const crew = teacher;
    expect((await f(crew, '/me')).json.role ?? 'teacher').not.toBe('driver');
    const day = (await f(crew, '/driver/day')).json.routes.find((r: any) => r.id === route.id);
    expect(day.sessions.map((s: any) => s.key)).toEqual(['late']);
    // The attendant sees the papers they carry that run out soon, not the bus's or the driver's (those reach the driver).
    const papers = (docs: unknown[]) => call(admin, 'PUT', `/v1/transport/routes/${route.id}/documents`, { docs });
    const kept = route.documents ?? [];
    try {
      expect((await papers([{ type: 'insurance', number: 'P', expiresOn: addDays(today(), 3) }, { type: 'attendant_police', number: 'AP', expiresOn: addDays(today(), 5) },
        { type: 'licence', number: 'L', expiresOn: addDays(today(), -2) }])).status).toBe(200);
      const due = (await f(crew, '/driver/day')).json.routes.find((r: any) => r.id === route.id).documentsDue;
      expect(due).toEqual([{ name: 'Attendant’s police verification', expiresOn: addDays(today(), 5), left: 5 }]);
    } finally {
      await papers(kept.length ? kept : [{ type: 'insurance', number: '', expiresOn: null }, { type: 'attendant_police', number: '', expiresOn: null }, { type: 'licence', number: '', expiresOn: null }]);
    }
    expect((await post(crew, '/driver/trips', { routeId: route.id, kind: 'morning' })).status).toBe(400);
    const trip = await post(crew, '/driver/trips', { routeId: route.id, kind: 'late' });
    expect(trip.status).toBe(200);
    expect((await call(admin, 'GET', '/v1/transport')).json.routes.find((r: any) => r.id === route.id).trips.find((x: any) => x.id === trip.json.id).name).toBe('Late bus');
    await call(admin, 'PUT', `/v1/transport/routes/${route.id}`, body({ sessions: [], attendantUserId: null }));
  });
});

describe('what families see of the bus', () => {
  it('follows the school’s choice: live, the route and its times, or nothing, while the office sees every bus', async () => {
    const route = (await call(admin, 'GET', '/v1/transport')).json.routes.find((r: any) => r.stops.length && r.riders);
    const child = (await h.schoolSql('select a.student_id id from transport_assignments a join student_guardians g on g.student_id = a.student_id and g.gets_messages where a.route_id = $1 limit 1', [route.id]))[0].id;
    const seen = async () => (await f(admin, `/students/${child}/transport`)).json;
    const trip = (await post(admin, '/driver/trips', { routeId: route.id, kind: route.sessions[0] ?? 'morning' })).json.id;
    const drive = async () => (await post(admin, `/driver/trips/${trip}/position`, { lat: 18.5204, lng: 73.8567 })).status;
    const late = async () => (await post(admin, `/driver/trips/${trip}/delay`, { minutes: 10, reason: 'Traffic' })).json.told;
    try {
      expect(await drive()).toBe(200);
      expect(await seen()).toMatchObject({ live: true, bus: { lat: 18.5204 } });
      expect(await late()).toBeGreaterThan(0);
      await h.setSettings({ 'transport.families': 'route' });
      expect(await drive()).toBe(200);
      expect(await seen()).toMatchObject({ routeName: route.name, live: false, bus: null, lastSeen: null, etaMinutes: 0 });
      expect((await seen()).stops.length).toBe(route.stops.length);
      expect(await late()).toBeGreaterThan(0);
      await h.setSettings({ 'transport.families': 'none' });
      expect(await drive()).toBe(200);
      expect(await seen()).toBeNull();
      expect(await late()).toBe(0);
      expect((await call(admin, 'GET', '/v1/transport')).json.routes.find((r: any) => r.id === route.id).bus).toMatchObject({ lat: 18.5204 });
    } finally {
      await h.setSettings({ 'transport.families': 'live' });
      await post(admin, `/driver/trips/${trip}/end`, {});
    }
  });
});

describe('children marked on and off the bus', () => {
  it('only where the school marks them: without it the crew has the list, a mark is refused and no family is told', async () => {
    const route = (await call(admin, 'GET', '/v1/transport')).json.routes.find((r: any) => r.stops.length && r.riders);
    const child = (await h.schoolSql('select student_id id from transport_assignments where route_id = $1 limit 1', [route.id]))[0].id;
    const trip = (await post(admin, '/driver/trips', { routeId: route.id, kind: route.sessions[0] ?? 'morning' })).json.id;
    const mark = async () => (await post(admin, `/driver/trips/${trip}/marks`, { studentId: child, event: 'boarded' })).status;
    const marked = async () => (await h.schoolSql('select count(*)::int n from bus_trip_marks where trip_id = $1 and student_id = $2', [trip, child]))[0].n;
    try {
      await h.setSettings({ 'transport.crewMarks': false });
      expect(await mark()).toBe(400);
      expect(await marked()).toBe(0);
      await h.setSettings({ 'transport.crewMarks': true });
      expect(await mark()).toBe(200);
      expect(await marked()).toBe(1);
    } finally {
      await h.setSettings({ 'transport.crewMarks': true });
      await post(admin, `/driver/trips/${trip}/end`, {});
    }
  });
});

describe('families’ numbers on the driver’s phone', () => {
  it('only where the school allows them, and only the parents who get messages', async () => {
    const svc = h.app.get((await import('../src/school/transport.service.js')).TransportService);
    const tenant = await h.app.get((await import('../src/tenancy/tenant.js')).TenantService).resolve(h.slug);
    const route = (await call(admin, 'GET', '/v1/transport')).json.routes.find((r: any) => r.stops.length && r.riders && r.driverUserId);
    const riders = async () => (await svc.driverDay(tenant, { id: route.driverUserId } as never)).routes.find((r) => r.id === route.id)!.stops.flatMap((s) => s.riders);
    try {
      expect((await riders()).flatMap((r) => r.calls), 'off as it comes').toEqual([]);
      await h.setSettings({ 'transport.crewCalls': true });
      const child = (await riders()).find((r) => r.calls.length)!;
      const told = (sql: string) => h.schoolSql(`select g.phone from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = $1 and g.phone <> '' ${sql}`, [child.id]);
      expect(child.calls.map((c) => c.phone).sort()).toEqual((await told('and sg.gets_messages')).map((x: any) => x.phone).sort());
      const phone = child.calls[0]!.phone;
      await h.schoolSql('update student_guardians set gets_messages = false where student_id = $1 and guardian_id in (select id from guardians where phone = $2)', [child.id, phone]);
      expect((await riders()).find((r) => r.id === child.id)!.calls.map((c) => c.phone)).not.toContain(phone);
      await h.schoolSql('update student_guardians set gets_messages = true where student_id = $1 and guardian_id in (select id from guardians where phone = $2)', [child.id, phone]);
    } finally {
      await h.setSettings({ 'transport.crewCalls': false });
    }
  });
});

describe('transport fees', () => {
  it('bills each rider by their stop’s band, for the months they rode, and the route’s fee where a stop has no band', async () => {
    const route = (await call(admin, 'GET', '/v1/transport')).json.routes.find((r: any) => r.stops.length >= 2 && r.riders >= 2);
    await h.setSettings({ 'transport.feeBy': 'stop', 'transport.feePer': 'month', 'transport.slabs': [{ key: 'near', name: '0 to 5 km', amount: 1000 }] });
    try {
      const [near, far] = route.stops;
      const saved = await call(admin, 'PUT', `/v1/transport/routes/${route.id}`, { name: route.name, vehicle: route.vehicle, driverUserId: route.driverUserId, attendantName: '', attendantPhone: '', trackerId: route.trackerId, fee: 1500,
        sessions: route.sessions, attendantUserId: route.attendantUserId, stops: route.stops.map((s: any) => ({ id: s.id, name: s.name, pickup: s.pickup, dropTime: s.dropTime, lat: s.lat, lng: s.lng, slab: s.id === near.id ? 'near' : '' })) });
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
      expect(saved.json.stops.find((s: any) => s.id === near.id).slab).toBe('near');
      // Two riders: one at the band's stop since before these months, one at the other stop who joined in the second month.
      const riders = (await h.schoolSql('select student_id from transport_assignments where route_id = $1 order by student_id limit 2', [route.id])).map((r: any) => r.student_id);
      const month = (n: number) => addDays(`${today().slice(0, 7)}-01`, n * 31).slice(0, 7);
      await h.schoolSql('update transport_assignments set stop_id = $2, since = null where student_id = $1', [riders[0], near.id]);
      await h.schoolSql('update transport_assignments set stop_id = $2, since = $3 where student_id = $1', [riders[1], far.id, `${month(1)}-10`]);
      const title = `Bus ${month(0)} to ${month(2)}`;
      // A bill by the month needs its months.
      expect((await call(admin, 'POST', `/v1/transport/routes/${route.id}/bill`, { title, dueOn: addDays(today(), 10) })).status).toBe(400);
      const r = await call(admin, 'POST', `/v1/transport/routes/${route.id}/bill`, { title, dueOn: addDays(today(), 10), from: month(0), to: month(2) });
      expect(r.status, JSON.stringify(r.json)).toBe(200);
      const owed = async (sid: string) => (await h.schoolSql('select amount::float8 amount from fee_invoices where student_id = $1 and title = $2', [sid, title]))[0]?.amount;
      expect(await owed(riders[0])).toBe(3000); // the band, three months
      expect(await owed(riders[1])).toBe(3000); // the route's fee, two months
    } finally {
      await h.setSettings({ 'transport.feeBy': 'route', 'transport.feePer': 'bill', 'transport.slabs': [] });
    }
  });
});

describe('reporting periods', () => {
  it('are kept apart from terms, offered to reports, and checked like terms', async () => {
    const year = (await h.schoolSql('select label from academic_years where current'))[0].label;
    const put = (row: Record<string, string>) => call(admin, 'PUT', '/v1/setup/reporting_periods', { row });
    // A form saved with nothing typed says what is missing, never a server error.
    for (const key of ['holidays', 'classes', 'subjects']) expect((await call(admin, 'PUT', `/v1/setup/${key}`, { row: {} })).status).toBe(400);
    expect((await put({ year, name: 'Quarter 1', starts_on: '2026-07-01', ends_on: '2026-04-01' })).status).toBe(400);
    expect((await put({ year: '1999-00', name: 'Quarter 1', starts_on: '2026-04-01', ends_on: '2026-06-30' })).status).toBe(400);
    const ok = await put({ year, name: 'Quarter 1', starts_on: '2026-04-01', ends_on: '2026-06-30' });
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    await call(admin, 'PUT', '/v1/setup/terms', { row: { year, name: 'Term check', starts_on: '2026-04-01', ends_on: '2026-09-30' } });
    const periods = (await call(admin, 'GET', '/v1/reports/periods')).json;
    expect(periods).toContainEqual({ name: 'Quarter 1', from: '2026-04-01', to: '2026-06-30', kind: 'period' });
    expect(periods.some((p: any) => p.kind === 'term')).toBe(true);
    expect((await call(parent, 'GET', '/v1/reports/periods')).status).toBe(403);
  });
});

describe('public holidays', () => {
  it('says plainly when the school has no holidays connection, and is only for those who set the year up', async () => {
    const r = await call(admin, 'GET', '/v1/setup/holidays/public');
    expect(r.status).toBe(503);
    expect(r.json.message).toMatch(/not connected/);
    expect((await call(teacher, 'GET', '/v1/setup/holidays/public')).status).toBe(403);
  });
});
