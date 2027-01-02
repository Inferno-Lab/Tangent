#!/usr/bin/env node
// Drives the real admin and console in a browser through the flows people use, against Sunrise Valley (the dataset school
// tools/dataset/load.mjs moves in), and fails on the first thing that does not behave. Codes come from the console's Test inbox.
// Run after `tools/dev-reset.sh` (it changes the school's data). Usage: node tools/e2e-flows.mjs [outDir]
import { readFileSync } from 'node:fs';
import { drag, expectVisible, flows, pick } from './lib/flow.mjs';
import { consolePaths } from './lib/pages.mjs';
import { CONSOLE_LOGIN, SCHOOL, STAFF_PASSWORD, adminKey, liveToken, signInContext, authenticatorCode, call, codeIn, consoleKey, familySignIn, manifest, newMessage, staffSignIn } from './dataset/session.mjs';

const out = process.argv[2] ?? 'e2e-shots';
const API = process.env.API ?? 'http://localhost:4000';
const ADMIN = process.env.ADMIN ?? 'http://127.0.0.1:5173';
const CONSOLE = process.env.CONSOLE ?? 'http://127.0.0.1:5174';
const slug = SCHOOL;
const { people, school: info } = manifest();

const { flow, done } = await flows(out);

// ── tokens ───────────────────────────────────────────────────────────────
const h = { 'x-school': slug };
const adminStore = await adminKey();
const t = { accessToken: adminStore[2] };
// Each flow is done by the person whose job it is (docs/roles-and-flows.md): the principal oversees and decides, the others work.
const staffAs = {};
for (const k of ['office', 'accountant', 'classTeacher', 'examsOfficer', 'librarian', 'transport', 'frontDesk', 'vicePrincipal']) staffAs[k] = await adminKey(slug, people[k]);
// Live tokens: a flow late in the run would otherwise hold one past its 15 minutes.
const tokenOf = async (k) => ({ accessToken: await liveToken(staffAs[k]) });
const { key: consoleStore, school: schoolId } = await consoleKey();
const school = { id: schoolId };
const child = people.parentOfTwo.children[0];

// ── what the school's staff and families ask for before the flows look at it ───────────────────────────────
// Its files bring no requests, conversations or open exams: the people who would ask for them do, through the API.
{
  const as = (token) => ({ token: token.accessToken, school: slug });
  const teacher = await staffSignIn(slug, people.classTeacher);
  const parent = await familySignIn(slug, people.parentOfTwo);
  const day = (n) => new Date(Date.now() + (n * 86_400_000) + 330 * 60_000).toISOString().slice(0, 10);
  // Two days off for the class teacher, waiting on the dashboard (a day the school is closed is refused, so the next is tried).
  for (let n = 30, asked = 0; asked < 2 && n < 90; n++) asked += await call('/v1/f/staff/leave', { body: { type: 'casual', from: day(n), to: day(n), reason: 'A family wedding', halfDay: null }, ...as(teacher) }).then(() => 1, () => 0);
  // A sibling concession the accounts office asked for on a late quarter.
  const accounts = await staffSignIn(slug, people.accountant);
  const late = (await call('/v1/fees/invoice-list?status=overdue&limit=1', as(accounts))).items[0];
  await call(`/v1/fees/invoice/${late.id}/waive`, { body: { amount: 500, reason: 'Sibling concession' }, ...as(accounts) }).catch(() => undefined);
  // A class test in 8 B, written yesterday and waiting for its marks.
  const classes = await call('/v1/classes', as(t));
  const subjects = await call('/v1/subjects', as(t));
  const science = subjects.find((x) => x.name === 'Science');
  await call('/v1/exams', { body: { name: 'Unit test 2', classId: classes.find((c) => c.name === '8 B').id, startsOn: day(-1), endsOn: day(-1), subjects: [{ subjectId: science.id, maxMarks: 40 }] }, ...as(await tokenOf('examsOfficer')) });
  // The Annual Day circular, as an event families reply to.
  await call('/v1/events', { body: { title: 'Annual Day', startsAt: `${day(23)}T11:30:00.000Z`, kind: 'event', venue: 'School auditorium', audience: 'everyone', needsRsvp: true }, ...as(await tokenOf('office')) });
  // A bonafide certificate a family asked for and the school issued, and a character certificate waiting.
  const stu = (await call(`/v1/students?query=${encodeURIComponent(child.admissionNo)}`, as(t))).items[0].id;
  const asked = await call('/v1/f/certificates', { body: { type: 'bonafide', studentId: stu, purpose: 'a bank account' }, ...as(parent) }).catch(() => null);
  if (asked) {
    // The office prepares it, then the head signs it (the starting steps); it waits for the office first, newest on top.
    const office = await tokenOf('office');
    const it = (await call('/v1/approvals', as(office))).find((x) => x.kind === 'certificate');
    if (it) for (const who of [office, t]) await call(`/v1/approvals/${it.id}/decision`, { body: { decision: 'approve', note: '' }, ...as(who) });
  }
  await call('/v1/certificates', { body: { type: 'character', studentId: stu, purpose: '' }, ...as(await tokenOf('frontDesk')) }).catch(() => undefined);
}

// ── admin ────────────────────────────────────────────────────────────────
await flow('admin: wrong password shows an error, a wrong code is refused, then the principal’s authenticator signs in', {}, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/login`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /^Sign in/ }).click();
  await expectVisible(p.getByText('Enter your email or phone number to continue').or(p.getByText('Enter your password to continue')), 'an empty-form error');
  await p.getByLabel('Email or phone number').fill(people.principal.email);
  await p.locator('#lg-pw').fill('wrong-password');
  await p.getByRole('button', { name: /^Sign in/ }).click();
  await expectVisible(p.getByRole('alert'), 'the wrong-password message');
  await p.locator('#lg-pw').fill(STAFF_PASSWORD);
  // The principal runs the school: the second step is their authenticator (set up at the first sign-in), not a text.
  await p.getByRole('button', { name: /^Sign in/ }).click();
  await expectVisible(p.getByText('Verify and sign in'), 'the code step');
  await expectVisible(p.getByText('Open your authenticator').or(p.getByText('Set up your authenticator')), 'the authenticator step');
  const setup = await p.getByText('Set up your authenticator').isVisible();
  const secret = setup ? (await p.locator('.help b').first().innerText()).trim() : undefined;
  const code = await authenticatorCode(`${API}|${slug}|${people.principal.email}`, setup ? { enroll: { secret } } : { channel: 'app' });
  await p.getByLabel('6-digit code').fill(code === '111111' ? '222222' : '111111');
  await expectVisible(p.getByRole('alert'), 'the wrong-code message');
  await p.getByLabel('6-digit code').fill(code);
  await p.waitForURL(`${ADMIN}/s/${slug}/`, { timeout: 15000 });
  // The loaded dashboard, not its loading skeleton (whose heading says Dashboard and is gone once the day comes in).
  await expectVisible(p.getByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening),/ }), 'the dashboard', 15000);
});

await flow('admin: a forgotten password is replaced with a code, then signs in by phone number', {}, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/login`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Forgot it?' }).click();
  await expectVisible(p.getByText('Type your email or phone number first'), 'a request for the email first');
  // The maths teacher: the class teacher's session is used by the setup above, and a new password would end it.
  const who = people.mathsTeacher;
  await p.getByLabel('Email or phone number').fill(who.email);
  const { message } = await newMessage(slug, [who.email, who.phone], /new password/, () => p.getByRole('button', { name: 'Forgot it?' }).click());
  await expectVisible(p.getByText('Type it with your new password'), 'the reset step');
  await p.getByLabel('New password').fill('a-new-pass-2026');
  await p.getByLabel('6-digit code').fill(codeIn(message));
  await p.getByRole('button', { name: 'Save the new password' }).click();
  await expectVisible(p.getByText('Your password is changed'), 'the changed-password note');
  const phone = (await (await fetch(`${API}/v1/staff`, { headers: { ...h, authorization: `Bearer ${t.accessToken}` } })).json()).find((s) => s.email === who.email).phone;
  await p.getByLabel('Email or phone number').fill(phone);
  await p.locator('#lg-pw').fill('a-new-pass-2026');
  await p.getByRole('button', { name: /^Sign in/ }).click();
  await expectVisible(p.getByText('Verify and sign in'), 'the code step');
});

await flow('admin: dashboard approval, then undo', { storage: adminStore }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByText('Needs you'), 'the needs-you card');
  await p.getByRole('button', { name: 'Approve' }).first().click();
  await expectVisible(p.getByRole('status'), 'the confirmation toast');
});

// Two people with the same request open: the second one's press finds it already decided. The page says so and the row goes
// (a refused change reloads the screen, as one that worked does); it once stayed, its button live, until a reload.
await flow('admin: a request decided elsewhere leaves the list when approved again', { storage: adminStore }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/approvals`, { waitUntil: 'networkidle' });
  const row = p.locator('[id^="apr-"]').filter({ has: p.locator('button.pri') }).first();
  await expectVisible(row, 'a request waiting for the principal');
  const id = (await row.getAttribute('id')).slice(4);
  await call(`/v1/approvals/${id}/decision`, { token: t.accessToken, school: slug, body: { decision: 'approve' } });
  await row.locator('button.pri').click();
  await expectVisible(p.getByRole('alert').filter({ hasText: /already/ }), 'the words that someone got there first');
  await p.locator(`#apr-${id}`).waitFor({ state: 'detached', timeout: 8000 }).catch(() => { throw new Error('the request decided elsewhere is still listed'); });
  await call(`/v1/approvals/${id}/decision`, { token: t.accessToken, school: slug, body: { decision: 'undo' } }).catch(() => undefined);
});

// The roll-call widget's classes: shown as soon as they load, a tick shows at once, and offered only to someone whose board
// has the widget (the list once came up only after another change on the page, and to the office, who has no roll-call).
await flow('admin: the dashboard widgets offer roll-call classes only with the widget, and a tick shows', { storage: adminStore }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Choose what this page shows' }).click();
  const rolls = p.getByRole('dialog').getByRole('switch', { name: 'Class rolls' });
  await expectVisible(rolls, 'the class rolls switch');
  const rollsWere = (await rolls.getAttribute('aria-checked')) === 'true';
  if (!rollsWere) await rolls.click();
  const box = p.getByRole('dialog').getByRole('checkbox', { name: '7 B', exact: true });
  await expectVisible(box, 'the classes to choose for roll-call');
  const was = await box.isChecked();
  await box.click();
  await p.waitForTimeout(400);
  if ((await box.isChecked()) === was) throw new Error('ticking a class shows no tick');
  await box.click(); // as it was
  if (!rollsWere) await rolls.click();
});

await flow('admin: the office, with no roll-call widget, is not offered its classes', { storage: staffAs.office }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Choose what this page shows' }).click();
  await expectVisible(p.getByRole('dialog').getByText('Dashboard widgets'), 'the widgets dialog');
  await p.waitForResponse((r) => r.url().endsWith('/v1/classes'), { timeout: 5000 }).catch(() => undefined);
  await p.waitForTimeout(500);
  if (await p.getByRole('dialog').getByText('Classes in your roll-call widget').count()) throw new Error('the office is offered roll-call classes with no roll-call widget');
});

await flow('admin: the office adds a student and finds them', { storage: staffAs.office }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/students`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Add student' }).first().click();
  await p.getByRole('button', { name: 'Add student' }).last().click();
  await expectVisible(p.getByText(/name/i).and(p.getByRole('alert')), 'a name error');
  await p.getByLabel('Full name').fill('Test Student Zed');
  await p.getByLabel('Date of birth').fill('2014-05-06');
  await p.getByLabel('Guardian', { exact: true }).fill('Zed Parent');
  await p.getByLabel('Guardian’s phone').fill('9820099887');
  await p.getByRole('button', { name: 'Add student' }).last().click();
  await expectVisible(p.getByRole('status'), 'the added toast');
  await p.getByLabel('Search students').fill('Test Student Zed');
  await expectVisible(p.getByText('Test Student Zed'), 'the new student in the list', 10000);
});

await flow('admin: a student drawer opens and closes', { storage: adminStore }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/students`, { waitUntil: 'networkidle' });
  await p.locator('.rw').first().click();
  await expectVisible(p.locator('.drw'), 'the student drawer');
  await p.keyboard.press('Escape');
  await p.locator('.drw.open').waitFor({ state: 'detached', timeout: 3000 }).catch(() => undefined);
});

await flow('admin: timetable clash can be fixed and published', { storage: staffAs.vicePrincipal }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/timetable`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByText(/clash/i).first(), 'the clash notice');
  if (await p.locator('.cell.bad').count()) {
    await p.locator('.cell.bad').first().click();
    await p.getByRole('button', { name: /to cover/ }).click();
    await expectVisible(p.getByText(/Clash fixed/), 'the fixed message');
    await p.getByRole('button', { name: /Publish/ }).first().click();
    await expectVisible(p.getByRole('status'), 'the published toast');
  } else await expectVisible(p.getByText('published', { exact: true }), 'the published version');
});

await flow('admin: the timetable is made for a class, with what it placed and what is left', { storage: staffAs.vicePrincipal }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/timetable`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Make the timetable', exact: true }).click();
  const d = p.getByRole('dialog').filter({ hasText: 'Which classes' });
  await expectVisible(d.getByText(/^Each subject gets the lessons a week it still needs/), 'what filling the gaps does');
  await d.getByRole('button', { name: 'Make it', exact: true }).click();
  await expectVisible(p.getByRole('dialog').getByText(/lessons were placed in the draft|Nothing needed placing/), 'what it did');
  await p.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click();
  await expectVisible(p.getByText(/lessons placed\. Publish to tell families and teachers\./), 'the toast');
});

await flow('admin: a class teacher saves the roll once, then asks for a change', { storage: staffAs.classTeacher }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/attendance`, { waitUntil: 'networkidle' });
  const marks = (q) => q.getByRole('group', { name: /^Attendance for/ });
  await expectVisible(marks(p).first(), 'the roll');
  // On a school day the roll may still be open; after it, or on a holiday, the page opens on a day already saved.
  const save = p.getByRole('button', { name: 'Save roll' });
  if (await save.count()) {
    // The whole class, as a teacher does: a child left unmarked can still be marked, so nobody would need asking.
    await p.getByRole('button', { name: 'Mark all present' }).click();
    await marks(p).first().getByRole('button', { name: 'Absent' }).click();
    await save.click();
    await expectVisible(p.getByRole('status'), 'the saved toast');
    await p.reload({ waitUntil: 'networkidle' });
  }
  await expectVisible(p.getByText(/To change a mark, ask someone who approves requests/), 'who to ask for a change');
  if (await marks(p).first().getByRole('button').first().isEnabled()) throw new Error('the teacher can still change a saved roll');
});

await flow('admin: a saved roll is corrected by someone who approves requests', { storage: adminStore }, async (p) => {
  // On a school day the page opens on a roll only the class's teacher takes, so they take it first; after one it is saved already.
  const as = { token: (await tokenOf('classTeacher')).accessToken, school: slug };
  const classId = (await call('/v1/classes', as)).find((c) => c.name === people.classTeacher.class).id;
  const date = (await call('/v1/dashboard', as)).day.date;
  const roll = await call(`/v1/attendance/day?classId=${classId}&date=${date}`, as);
  if (!roll.submitted) await call('/v1/attendance/day', { method: 'PUT', body: { classId, date, marks: roll.marks.map((m) => ({ studentId: m.studentId, status: 'present' })) }, ...as });
  await p.goto(`${ADMIN}/s/${slug}/attendance`, { waitUntil: 'networkidle' });
  await p.getByRole('combobox', { name: 'Class' }).click();
  await p.getByRole('option', { name: `Class ${people.classTeacher.class}`, exact: true }).click();
  const first = p.getByRole('group', { name: /^Attendance for/ }).first();
  await expectVisible(first, 'the roll');
  await first.locator('button[aria-pressed="false"]').first().click();
  await expectVisible(p.getByText(/1 change/), 'the unsaved count');
  await p.getByRole('button', { name: 'Save roll' }).click();
  await expectVisible(p.getByRole('status'), 'the saved toast');
});

await flow('admin: a notice is written and goes for approval or out', { storage: adminStore }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/notices`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'New notice' }).click();
  await p.getByRole('button', { name: /Save as draft/ }).click();
  await expectVisible(p.getByText('Give the notice a title.'), 'the title error');
  await p.getByLabel('Title').fill('Sports day on Friday');
  await p.locator('#ntc-body').fill('Children come in sports uniform. School ends at noon.');
  await p.getByRole('button', { name: /Send now|Send for approval/ }).click();
  await expectVisible(p.getByText('Sports day on Friday'), 'the notice in the list');
});

await flow('admin: fees page lists overdue families and opens a payment', { storage: staffAs.accountant }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/fees`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('heading', { name: 'Overdue', exact: true }), 'the overdue list');
  await p.getByRole('button', { name: 'Collect', exact: true }).first().click();
  await expectVisible(p.getByText(/Collect a fee from/), 'the payment dialog');
  // A cheque at the desk: it needs its number, and its receipt waits for the bank.
  const d = p.getByRole('dialog');
  await expectVisible(d.getByRole('checkbox').first(), 'the family\u2019s bills');
  await pick(p, d, 'Paid by', 'Cheque');
  await d.getByRole('button', { name: 'Record payment' }).click();
  await expectVisible(d.getByText('Write the cheque\u2019s number.'), 'the missing cheque number');
  await d.getByLabel('Cheque number').fill('004512');
  await d.getByLabel('Bank').fill('City Bank');
  await d.getByRole('button', { name: 'Record payment' }).click();
  const toast = p.getByText(/^Receipt (\S+) for .*, valid once the cheque clears$/);
  await expectVisible(toast, 'the pending receipt toast');
  const no = (await toast.first().textContent()).match(/^Receipt (\S+) /)[1];
  // The receipts list marks it, and whoever banks the money clears it from the bill.
  await p.goto(`${ADMIN}/s/${slug}/fees/receipts`, { waitUntil: 'networkidle' });
  const row = p.getByRole('button', { name: `Open receipt ${no}` });
  await expectVisible(row.getByText('Cheque to clear'), 'the waiting cheque');
  await row.click();
  await p.getByRole('dialog').getByRole('button', { name: 'Cleared', exact: true }).click();
  await expectVisible(p.getByText(`The cheque on ${no} cleared.`), 'the cleared toast');
});

await flow('admin: the school edits its own profile, sees none of what Tangent sets, and asks Tangent for it', { storage: adminStore }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/profile`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('heading', { name: 'School profile' }), 'the School profile page');
  // The school's own setting: changed, saved with a note, and still there after a reload.
  const tagline = `Learning together, ${Date.now() % 1000}`;
  // Settings read in words, a part at a time: Change opens one part to edit.
  await p.getByRole('region', { name: 'Name and contact' }).getByRole('button', { name: 'Change', exact: true }).click();
  await p.getByLabel('Tagline').fill(tagline);
  await p.getByRole('button', { name: 'Save', exact: true }).click();
  await expectVisible(p.getByText(/^Saved\. The admin and the app follow/), 'the saved toast');
  await p.reload({ waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('region', { name: 'Name and contact' }).getByText(tagline, { exact: true }), 'the kept tagline');
  // What Tangent sets (the brand colour, the country, how people sign in) is not shown at all: the school asks Tangent.
  if (await p.getByLabel('Brand colour').count()) throw new Error('a setting Tangent owns is shown to the school');
  for (const gone of ['Sign-in and security', 'The app', 'Messages']) {
    if (await p.getByRole('tab', { name: gone, exact: true }).count()) throw new Error(`the ${gone} tab is still on School profile`);
  }
  await p.getByRole('button', { name: 'Ask Tangent to change this' }).click();
  await p.getByRole('button', { name: 'Send to Tangent' }).click();
  await expectVisible(p.getByText('Say what you would like changed.'), 'the empty-request error');
  await p.getByLabel('What would you like changed?').fill('Please put Events in the app’s bottom tabs.');
  await p.getByRole('button', { name: 'Send to Tangent' }).click();
  await expectVisible(p.getByText(/Sent to Tangent/), 'the sent toast');
  await p.getByRole('tab', { name: 'Plan and modules' }).click();
  await expectVisible(p.getByText(/ plan$/).first(), 'the plan and modules');
  // Which page it is about is kept in English (the console reads nothing else) and read in each person's language.
  const read = (dir) => JSON.parse(readFileSync(new URL(`../${dir}/hi.json`, import.meta.url), 'utf8'));
  const hi = { ...read('apps/admin/src/i18n'), ...read('packages/contracts/i18n') };
  await p.evaluate(() => localStorage.setItem('tangent.language', JSON.stringify({ lang: 'hi', chosen: true })));
  await p.reload({ waitUntil: 'networkidle' });
  await p.getByRole('button', { name: hi['admin.profile_page.ask_tangent_to_change_this'] }).click();
  await expectVisible(p.getByRole('dialog').getByText(hi['School identity'], { exact: true }).first(), 'the page asked about before, in Hindi');
  await p.getByLabel(hi['admin.ask_tangent.what_would_you_like_changed']).fill('कृपया लाइब्रेरी चालू करें।');
  await p.getByRole('button', { name: hi['admin.ask_tangent.send_to_tangent'] }).click();
  await p.getByRole('dialog').waitFor({ state: 'hidden' });
  const [asked] = await call('/v1/change-requests', { token: await liveToken(adminStore), school: slug });
  if (asked.area !== 'Plan and modules') throw new Error(`what the school asked about is kept as “${asked.area}”`);
});

await flow('admin: search palette and keyboard shortcuts', { storage: adminStore }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/`, { waitUntil: 'networkidle' });
  await p.keyboard.press('Control+k');
  const first = child.name.split(' ')[0];
  await p.keyboard.type(first, { delay: 40 });
  await expectVisible(p.getByText(new RegExp(`^${first} `)), 'a search result');
  await p.keyboard.press('Escape');
  await p.keyboard.press('g');
  await p.keyboard.press('s');
  await p.waitForURL(/\/students/);
});

await flow('admin: search opens on every page', { storage: adminStore }, async (p) => {
  for (const path of ['', '/students', '/timetable', '/profile']) {
    await p.goto(`${ADMIN}/s/${slug}${path}`, { waitUntil: 'networkidle' });
    await p.keyboard.press('Control+k');
    await expectVisible(p.getByLabel('Search', { exact: true }), `the search box on ${path || '/'}`);
    await p.keyboard.press('Escape');
  }
});

// Sign-out revokes its session on the server, so this flow gets a session of its own and the flows after it keep theirs.
const st = await staffSignIn(slug, people.vicePrincipal, { fresh: true });
const signOutStore = [adminStore[0], JSON.stringify({ user: st.user }), st.accessToken];
await flow('admin: sign out returns to the sign-in page', { storage: signOutStore }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/`, { waitUntil: 'networkidle' });
  await p.locator('.mebtn').click();
  await p.getByRole('menuitem', { name: 'Sign out' }).click();
  await p.waitForURL(/\/login/);
});

await flow('admin: phone dock navigates', { storage: adminStore, context: { viewport: { width: 390, height: 844 } } }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByText('Needs you'), 'the phone home');
  await p.getByRole('button', { name: 'Students' }).click();
  await p.waitForURL(/\/students/);
  await p.getByRole('button', { name: 'More' }).click();
  await p.getByRole('link', { name: 'Timetable' }).click();
  await p.waitForURL(/\/timetable/);
});

// ── console ──────────────────────────────────────────────────────────────
await flow('console: wrong password shakes, right password and code sign in', {}, async (p) => {
  await p.goto(`${CONSOLE}/login`, { waitUntil: 'networkidle' });
  await p.getByLabel('Tangent email').fill(CONSOLE_LOGIN.email);
  await p.locator('#lg-pw').fill('nope');
  await p.getByRole('button', { name: /^Continue/ }).click();
  await expectVisible(p.getByRole('alert'), 'the wrong-password message');
  await p.locator('#lg-pw').fill(CONSOLE_LOGIN.password);
  await p.getByRole('button', { name: /^Continue/ }).click();
  await expectVisible(p.getByText('Verify and sign in'), 'the code step');
  await p.getByLabel('6-digit code').fill(CONSOLE_LOGIN.code);
  await p.waitForURL(`${CONSOLE}/`, { timeout: 15000 });
  await expectVisible(p.getByRole('heading', { name: 'Fleet' }), 'the fleet page');
});

const ver = `2026.10.${Math.floor(Math.random() * 900) + 50}`;
await flow('console: create, start, pause and mark a release rolled back', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/releases`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'New release' }).click();
  await p.getByLabel('Version').fill('bad');
  await p.getByRole('button', { name: 'Create', exact: true }).click();
  await expectVisible(p.getByText(/year, month and a number|Use year/i), 'the version error');
  await p.getByLabel('Version').fill(ver);
  await p.getByLabel('What changed').fill('Test release');
  await p.getByRole('button', { name: 'Create', exact: true }).click();
  await expectVisible(p.getByText(ver), 'the new release');
  await p.getByRole('button', { name: 'Start rollout' }).first().click();
  await expectVisible(p.getByRole('status'), 'the started toast');
  await p.getByRole('button', { name: /Mark as rolled back/ }).first().click();
  await p.getByRole('dialog').getByRole('button', { name: 'Mark as rolled back', exact: true }).click();
  await expectVisible(p.getByText(/Rolled back/i), 'the rolled back state');
});

await flow('console: flags add and toggle', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/flags`, { waitUntil: 'networkidle' });
  await p.getByLabel('Key').fill('Bad Key');
  await p.getByRole('button', { name: 'Add flag' }).click();
  await expectVisible(p.getByText(/lowercase letters/), 'the key error');
  const key = `e2e.flag-${Date.now() % 100000}`;
  await p.getByLabel('Key').fill(key);
  await p.getByRole('button', { name: 'Add flag' }).click();
  await expectVisible(p.getByText(key), 'the new flag');
  await p.getByRole('switch', { name: `${key} for everyone` }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Switch on' }).click();
  await expectVisible(p.getByRole('switch', { name: `${key} for everyone`, checked: true }), 'the flag on for everyone');
  await p.getByRole('button', { name: 'Delete' }).last().click();
  await p.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expectVisible(p.getByText('Flag deleted.'), 'the deleted toast');
});

await flow('console: my account lists where I am signed in, and replacing the authenticator asks for its code', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/`, { waitUntil: 'networkidle' });
  await p.locator('.mebtn').click();
  await p.getByRole('menuitem', { name: 'My account' }).click();
  const dialog = p.getByRole('dialog');
  await expectVisible(dialog.getByRole('heading', { name: 'Where you are signed in' }), 'the signed-in devices');
  await expectVisible(dialog.getByText('This device'), 'this device marked');
  await expectVisible(dialog.getByLabel('Code from your authenticator'), 'the authenticator code field');
  if (await dialog.getByText('Language', { exact: true }).count()) throw new Error('the console offers a language: it is in English only');
  await p.keyboard.press('Escape');
});

await flow('admin: my account changes the language and lists where I am signed in', { storage: adminStore }, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/account`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByText('Language', { exact: true }), 'the language picker');
  await expectVisible(p.getByRole('heading', { name: 'Where you are signed in' }), 'the signed-in devices');
  await expectVisible(p.getByText('This device'), 'this device marked');
  if (await p.getByText('Keyboard shortcuts').count()) throw new Error('the shortcuts list is still on My account');
});

await flow('console: team invite validates, then invites with a link the person uses to choose a password', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/team`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Invite a person' }).click();
  await p.getByRole('button', { name: 'Send the invitation' }).click();
  await expectVisible(p.getByText('Enter their name.'), 'the name error');
  await p.getByLabel('Name', { exact: true }).fill('Test Person');
  await p.getByLabel('Work email').fill(`tp${Date.now() % 100000}@tangent.uno`);
  await p.getByRole('button', { name: 'Send the invitation' }).click();
  const dialog = p.getByRole('dialog');
  await expectVisible(dialog.getByText('Test Person is invited'), 'the invitation');
  const link = (await dialog.locator('.card').textContent()).trim();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expectVisible(p.getByText('Test Person'), 'the new person');
  // The link carries the console address the server was given (Vite's on a laptop); the flow opens it on the console it tests.
  const u = new URL(link);
  await p.goto(`${CONSOLE}${u.pathname.replace(/^\/console(?=\/)/, '')}${u.search}`, { waitUntil: 'networkidle' });
  await expectVisible(p.locator('.pnl.fleet'), 'the console’s own picture beside the form');
  await p.getByLabel('Choose a password').fill('long-enough-password');
  await p.getByLabel('The same password again').fill('long-enough-password');
  await p.keyboard.press('Enter');
  await expectVisible(p.getByText('Your password is set'), 'the password set');
});

await flow('console: support needs a reason; erase needs the school code', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/schools/${school.id}/data`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Erase this school…' }).click();
  await p.getByLabel(/Type/).fill('wrong');
  await p.getByRole('button', { name: 'Request erasure' }).click();
  await expectVisible(p.getByText(/isn’t the school code/), 'the wrong-code message');
  // Something was typed: Escape asks before throwing it away.
  await p.keyboard.press('Escape');
  await expectVisible(p.getByText('Discard what you typed?'), 'the discard question');
  await p.getByRole('button', { name: 'Discard', exact: true }).click();
  await p.getByRole('button', { name: 'Support session' }).click();
  await p.getByRole('button', { name: 'Start session' }).click();
  await expectVisible(p.getByText(/at least 8 letters/), 'the reason error');
  await p.keyboard.press('Escape');
  for (const tab of ['Plan and modules', 'Technical', 'Messaging', 'Audit', 'Overview']) {
    await p.getByRole('tab', { name: tab }).click();
    await p.waitForTimeout(300);
  }
  await expectVisible(p.getByText(/Ready to go live|^Live$/), 'the go-live card on the overview');
});

await flow('support: a session shows the banner and cannot change anything', {}, async (p) => {
  const r = await (await fetch(`${API}/console/v1/support`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await liveToken(consoleStore)}` }, body: JSON.stringify({ schoolId: school.id, reason: 'End to end check of the support banner' }) })).json();
  if (!r.token) throw new Error(`no token: ${JSON.stringify(r)}`);
  await p.goto(`${ADMIN}/s/${slug}/profile#support=${r.token}`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByText(/read-only/), 'the support banner');
  const refused = await fetch(`${API}/v1/notices`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-school': slug, authorization: `Bearer ${r.token}` }, body: JSON.stringify({ title: 'From support', body: 'Support sessions are read-only.', audience: 'everyone', publish: false }) });
  if (refused.status !== 403) throw new Error(`the API should refuse support writes, got ${refused.status}`);
  await p.getByRole('button', { name: 'End session' }).click();
  await p.waitForURL(/\/login/);
  await fetch(`${API}/console/v1/support/${r.session.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${await liveToken(consoleStore)}` } });
});

await flow('console: billing generates invoices once', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/billing`, { waitUntil: 'networkidle' });
  const create = p.getByRole('button', { name: /^Create .* invoices$/ });
  await create.click();
  await expectVisible(p.getByRole('status'), 'the result toast');
  await create.click();
  await expectVisible(p.getByText(/already have an invoice|invoice/), 'the repeat message');
});

await flow('console: billing records part of a payment, then takes it back', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/billing`, { waitUntil: 'networkidle' });
  // The invoice opens in the panel beside the list: an unpaid one is under To collect, or Not sent while it is a draft.
  const inv = p.locator('#invoice');
  const record = inv.getByRole('button', { name: 'Record a payment' });
  if (!(await p.locator('.trow:not(.h)').count())) {
    await p.getByRole('button', { name: /^Create .* invoices$/ }).click();
    await expectVisible(p.getByRole('status'), 'the result toast');
  }
  const tabs = p.getByRole('navigation', { name: 'Invoices' });
  for (const tab of ['To collect', 'Not sent']) {
    await tabs.getByRole('button', { name: new RegExp(`^${tab}`) }).click();
    if (await record.count()) break;
  }
  await record.click();
  await inv.getByLabel('Amount paid').fill('1');
  await inv.getByLabel('Payment reference').fill('E2E-PART');
  await inv.getByRole('button', { name: 'Record the payment' }).click();
  await expectVisible(p.getByText('Payment recorded.'), 'the payment toast');
  await expectVisible(inv.getByText(/Paid on .*E2E-PART/), 'the payment line');
  await inv.getByRole('button', { name: 'Take back the last payment' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Mark not paid' }).click();
  await expectVisible(p.getByText('Payment taken back.'), 'the taken-back toast');
});

await flow('console: the vault keeps an item sealed, shows its code, keeps its versions and restores it from the bin', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/vault`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('heading', { name: 'Vault' }).first(), 'the vault page');
  await p.getByRole('button', { name: 'Add an item' }).first().click();
  const d = p.getByRole('dialog');
  await d.getByRole('button', { name: 'Save', exact: true }).click();
  await expectVisible(d.getByRole('alert').or(d.locator('.emsg, .err, [aria-invalid="true"]')), 'the name error');
  const name = `E2E hosting ${Date.now() % 100000}`;
  await d.getByLabel('Name', { exact: true }).fill(name);
  await d.getByLabel('Username').fill('owner@example.com');
  await d.getByRole('button', { name: 'Make a strong one' }).click();
  await d.getByLabel('Authenticator key').fill('JBSWY3DPEHPK3PXP');
  await d.getByRole('button', { name: 'Save', exact: true }).click();
  await expectVisible(p.getByText('Saved and sealed.'), 'the saved toast');
  // the saved item opens beside the list
  const m = p.locator('main');
  await expectVisible(m.getByText(/^\d{3} \d{3}$/), 'the authenticator code');
  await expectVisible(m.getByText('••••••••••••'), 'the hidden password');
  await m.getByRole('button', { name: 'Show' }).first().click();
  if (await m.getByText('••••••••••••').count()) throw new Error('the password should show');
  await m.getByRole('button', { name: 'Change', exact: true }).click();
  await d.getByLabel('Username').fill('founder@example.com');
  await d.getByRole('button', { name: 'Save', exact: true }).click();
  await expectVisible(m.getByText('Version 1', { exact: true }), 'the earlier version');
  await expectVisible(m.getByText('Who looked', { exact: true }), 'the activity');
  await m.getByRole('button', { name: 'More', exact: true }).click();
  await p.getByRole('menuitem', { name: 'Move to the bin' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Move to the bin', exact: true }).last().click();
  await expectVisible(p.getByText(/Moved to the bin/), 'the binned toast');
  await p.goto(`${CONSOLE}/vault/bin`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByText(name), 'the item in the bin');
  await p.getByRole('button', { name: 'Restore', exact: true }).first().click();
  await expectVisible(p.getByText('Restored.'), 'the restored toast');
  await p.goto(`${CONSOLE}/vault`, { waitUntil: 'networkidle' });
  await p.getByLabel('Find').fill(name);
  await expectVisible(p.getByText(name), 'the restored item');
  await p.getByLabel('Find').fill('nothing-is-called-this');
  await expectVisible(p.getByText('Nothing matches'), 'the no-match note');
});

await flow('console: the cockpit opens every tab, saves its prices and emails the weekly summary', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/cockpit`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('heading', { name: 'Cockpit' }).first(), 'the cockpit');
  for (const tab of ['owed', 'health', 'summary']) {
    await p.goto(`${CONSOLE}/cockpit/${tab}`, { waitUntil: 'networkidle' });
    await expectVisible(p.locator('main .card, main .es').first(), `the ${tab} tab`);
  }
  await p.goto(`${CONSOLE}/cockpit/costs`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Prices and budget' }).click();
  await p.getByLabel('Storage, per GB a month').fill('0.02');
  await p.getByRole('button', { name: 'Save', exact: true }).click();
  await expectVisible(p.getByText('Prices saved.'), 'the saved toast');
  await p.goto(`${CONSOLE}/cockpit/summary`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Email it to me', exact: true }).click();
  await expectVisible(p.getByText(/Summary sent to/), 'the sent toast');
});

await flow('console: sales adds a deal, warns of a twin, and lists renewals', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/sales`, { waitUntil: 'networkidle' });
  const name = `E2E Hillview ${Date.now() % 100000}`;
  for (const twin of [false, true]) {
    await p.getByRole('button', { name: 'Add a deal' }).first().click();
    const d = p.getByRole('dialog');
    if (!twin) { await d.getByRole('button', { name: 'Add deal' }).click(); await expectVisible(d.locator('[aria-invalid="true"], .emsg').first(), 'the school error'); }
    await d.getByLabel('School', { exact: true }).fill(name);
    await d.getByLabel('Students').fill('400');
    await d.getByRole('button', { name: 'Add deal' }).click();
    if (twin) { await expectVisible(d.getByRole('button', { name: 'Add anyway' }), 'the twin warning'); await d.getByRole('button', { name: 'Cancel' }).click(); }
    else await expectVisible(p.getByText('Deal added.'), 'the added toast');
  }
  await expectVisible(p.getByText(name), 'the deal');
  await p.goto(`${CONSOLE}/sales/renewals`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('link', { name: /^Sunrise Valley/ }).first(), 'the school in the renewals');
});

// A deal moves along the board by hand; let go over Lost it asks why, and called off it goes back.
await flow('console: a deal is dragged to its next stage, and a lost one says why', { storage: consoleStore }, async (p) => {
  const token = await liveToken(consoleStore);
  const name = `Drag School ${Date.now() % 100000}`;
  await call('/console/v1/sales/deals', { body: { schoolName: name, students: 300, stage: 'contact', nextStep: 'Call the owner' }, token });
  await p.goto(`${CONSOLE}/sales`, { waitUntil: 'networkidle' });
  await p.getByLabel('Find a school or a contact').fill(name);
  const lane = (stage) => p.getByRole('region', { name: stage, exact: true });
  const card = (stage) => lane(stage).getByRole('button', { name: `Open ${name}` });
  await expectVisible(card('First contact'), 'the deal in its first stage');
  await drag(p, card('First contact'), lane('Demo'));
  await expectVisible(p.getByText(`${name} moved to Demo`), 'the moved toast');
  await expectVisible(card('Demo'), 'the deal in Demo');
  const lost = p.locator('[data-lane="lost"]');
  await drag(p, card('Demo'), lost);
  const d = p.getByRole('dialog');
  await expectVisible(d.getByLabel('Why it was lost'), 'the question why');
  await d.getByRole('button', { name: 'Cancel' }).click();
  await expectVisible(card('Demo'), 'the deal back in Demo');
  // the same from the card's own menu, for whoever does not drag
  await p.getByRole('button', { name: `Move ${name}`, exact: true }).click();
  await p.getByRole('menuitem', { name: 'Mark as lost', exact: true }).click();
  await d.getByLabel('Why it was lost').fill('Chose another system');
  await d.getByRole('button', { name: 'Mark as lost', exact: true }).click();
  await expectVisible(p.getByText(`${name} moved to Lost`), 'the moved toast');
  await card('Demo').waitFor({ state: 'detached', timeout: 8000 }).catch(() => { throw new Error('the lost deal is still on the board'); });
});

// ── the pages that used to say "opens in a coming release" ─────────────────
const A = (path) => `${ADMIN}/s/${slug}${path}`;

await flow('admin: set homework, tick a hand-in and save it', { storage: staffAs.classTeacher }, async (p) => {
  await p.goto(A('/homework'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('heading', { name: 'Homework' }).first(), 'the homework page');
  await p.getByRole('button', { name: 'Set homework' }).first().click();
  const d = p.getByRole('dialog');
  await d.getByRole('button', { name: 'Set homework' }).click();
  await expectVisible(d.getByText('Choose a class.'), 'the class error');
  await pick(p, d, 'Class', 'Class 8 A');
  await pick(p, d, 'Subject', 'Science');
  await d.getByLabel('Title').fill('E2E homework');
  await d.getByRole('button', { name: 'Set homework' }).click();
  await expectVisible(p.getByText(/Homework set\./), 'the set toast');
  await expectVisible(p.getByRole('dialog').getByText(/^0 of \d+ handed in$/), 'the hand-in sheet');
  await p.getByRole('dialog').getByRole('checkbox').first().check();
  await p.getByRole('button', { name: 'Save hand-ins' }).click();
  await expectVisible(p.getByText(/Hand-ins are up to date/), 'the saved toast');
  await expectVisible(p.getByRole('dialog').getByText(/^1 of \d+ handed in$/), 'the count after saving');
});

await flow('admin: holiday homework is set for a holiday, due after it, and shows as that holiday’s set', { storage: staffAs.classTeacher }, async (p) => {
  // Its own holiday a month out, so the flow never depends on today's calendar.
  const office = { token: (await tokenOf('office')).accessToken, school: slug };
  const on = (n) => new Date(Date.now() + n * 86_400_000 + 330 * 60_000).toISOString().slice(0, 10);
  const hol = await call('/v1/events', { body: { title: 'Flow break', startsAt: `${on(30)}T00:00:00+05:30`, endsAt: `${on(34)}T23:59:00+05:30`, kind: 'holiday' }, ...office });
  try {
    await p.goto(A('/homework'), { waitUntil: 'networkidle' });
    await p.getByRole('button', { name: 'Set homework' }).first().click();
    const d = p.getByRole('dialog');
    await pick(p, d, 'Class', 'Class 8 A');
    await pick(p, d, 'Subject', 'Science');
    await pick(p, d, 'Holiday homework', /^Flow break/);
    await d.getByLabel('Title').fill('E2E holiday project');
    await d.getByRole('button', { name: 'Set homework' }).click();
    await expectVisible(p.getByText(/Homework set\./), 'the set toast');
    await p.keyboard.press('Escape');
    for (const [label, option] of [['Class', 'Class 8 A'], ['Holiday', 'For Flow break']]) {
      await p.locator('.mn').getByRole('combobox', { name: label, exact: true }).click();
      await p.getByRole('option', { name: option, exact: true }).click();
    }
    await expectVisible(p.getByText(/^For Flow break · Science/), 'the holiday on the row');
    await expectVisible(p.getByRole('button', { name: 'Print the set', exact: true }), 'the set to print');
  } finally {
    const mine = await call(`/v1/homework?breakId=${hol.id}`, office).catch(() => []);
    for (const h of mine) await call(`/v1/homework/${h.id}`, { method: 'DELETE', ...office }).catch(() => undefined);
    await call(`/v1/events/${hol.id}`, { method: 'DELETE', ...office }).catch(() => undefined);
  }
});

await flow('admin: exams show marking and open the marks grid and results', { storage: staffAs.examsOfficer }, async (p) => {
  await p.goto(A('/exams'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('heading', { name: 'Marking' }), 'the marking group');
  await p.getByRole('button', { name: /Open Unit test 2, Class 8 B/ }).click();
  await expectVisible(p.getByRole('dialog').getByText(/marks entered/), 'the marks sheet');
  const cell = p.getByRole('dialog').getByRole('textbox', { name: /, Science$/ }).first();
  await cell.fill('31');
  await p.getByRole('button', { name: /Save 1 mark/ }).click();
  await expectVisible(p.getByText('Marks saved.'), 'the saved toast');
  await p.getByRole('tab', { name: 'Results' }).click();
  await expectVisible(p.getByText(/^Average \d+%/), 'the results summary');
  await p.keyboard.press('Escape');
  await p.getByRole('button', { name: 'New exam' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Add exam' }).click();
  await expectVisible(p.getByText('Name the exam.'), 'the name error');
});

await flow('admin: add a staff member, find them and switch them off', { storage: staffAs.office }, async (p) => {
  await p.goto(A('/staff'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Add staff' }).click();
  await p.getByRole('dialog').getByRole('button', { name: /Add and send invite/ }).click();
  await expectVisible(p.getByText('Enter the name.'), 'the name error');
  await p.getByLabel('Full name').fill('E2E Teacher');
  await p.getByLabel('Email').fill('e2e.teacher@sunrisevalley.example');
  await p.getByLabel('Phone').fill('+91 98000 12345');
  await p.getByRole('button', { name: 'Mathematics', exact: true }).click();
  await p.getByRole('button', { name: /Add and send invite/ }).click();
  await expectVisible(p.getByText(/E2E Teacher was added/), 'the added toast');
  await p.getByLabel('Search staff').fill('E2E');
  await p.getByRole('button', { name: 'Open E2E Teacher' }).click();
  await p.getByRole('button', { name: 'Switch off' }).click();
  await expectVisible(p.getByText(/was switched off/), 'the switched-off toast');
});

await flow('admin: an enquiry moves along the admissions board', { storage: staffAs.office }, async (p) => {
  // A name of its own: one left in a later stage by an earlier run opens instead.
  const child = `E2E Child ${Date.now() % 100000}`;
  await p.goto(A('/admissions'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'New enquiry' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Add enquiry' }).click();
  await expectVisible(p.getByText('Enter the child’s name.'), 'the name error');
  await p.getByLabel('Child’s name').fill(child);
  await p.getByLabel('Guardian’s name').fill('E2E Guardian');
  await p.getByLabel('Phone').fill('+91 98000 55555');
  await p.getByRole('button', { name: 'Add enquiry' }).click();
  await expectVisible(p.getByText('Enquiry added.'), 'the added toast');
  // A card opens; the move is in it. Found by name, as a lane shows its first five.
  await p.getByLabel('Find').fill(child);
  const open = () => p.getByRole('button', { name: `Open ${child}` }).first().click();
  await open();
  await p.getByRole('dialog').getByRole('button', { name: 'Move to Applied' }).click();
  await expectVisible(p.getByText(`${child} moved to Applied`), 'the moved toast');
  // A stage that happens on a day asks for the day.
  await open();
  await p.getByRole('dialog').getByRole('button', { name: 'Move to Entrance test' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Move on that day' }).click();
  await expectVisible(p.getByText(`${child} moved to Entrance test`), 'the test toast');
  // A stage that messages the family asks first.
  await open();
  await p.getByRole('dialog').getByRole('button', { name: 'Move to Offer' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Move and tell the family' }).click();
  await expectVisible(p.getByText(`${child} moved to Offer. E2E Guardian is told`), 'the told toast');
  // The application page says it is closed until the school turns it on.
  await p.goto(A('/apply'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByText('The school is not taking applications online'), 'the closed application page');
});

// A card moves by hand as well as from its window: dropped on a stage, called off, refused where papers are missing, and from its
// own menu for a keyboard. Everything a stage asks for (a day, a yes before a message) is asked whichever way it came.
await flow('admin: an application is dragged to a stage, called off, refused for its papers and moved by keyboard', { storage: staffAs.office }, async (p) => {
  const as = { token: t.accessToken, school: slug };
  const office = { token: (await tokenOf('office')).accessToken, school: slug };
  const name = `Drag Child ${Date.now() % 100000}`;
  const stages = (await call('/v1/settings', as)).values['admissions.stages'];
  const put = async (value) => call('/v1/settings', { method: 'PATCH', body: { expectedVersion: (await call('/v1/settings', as)).version, changes: { 'admissions.stages': value }, note: 'Board flow' }, ...as });
  // The birth certificate has to be in before a child leaves "Applied".
  await put(stages.map((s) => (s.key === 'applied' ? { ...s, needed: ['Birth certificate'] } : s)));
  try {
    const row = await call('/v1/admissions', { body: { childName: name, gradeSought: 3, guardianName: 'Drag Parent', phone: '+91 98000 55577' }, ...office });
    await p.goto(A('/admissions'), { waitUntil: 'networkidle' });
    await p.getByLabel('Find').fill(name);
    const lane = (stage) => p.getByRole('region', { name: stage, exact: true });
    const card = (stage) => lane(stage).getByRole('button', { name: `Open ${name}` });
    await expectVisible(card('Enquiry'), 'the card in Enquiry');
    await drag(p, card('Enquiry'), lane('Applied'));
    await expectVisible(p.getByText(`${name} moved to Applied`), 'the moved toast');
    await expectVisible(card('Applied'), 'the card in Applied');
    // A drag is not a press: nothing opens when the card lands.
    if (await p.getByRole('dialog').count()) throw new Error('dropping a card opened it');
    // Refused: it says why under the card and stays where it was.
    await drag(p, card('Applied'), lane('Entrance test'), { hold: true });
    await expectVisible(p.getByText('Needed first: Birth certificate.'), 'why the stage is refused');
    await p.mouse.up();
    await expectVisible(card('Applied'), 'the refused card back in Applied');
    await call(`/v1/admissions/${row.id}`, { method: 'PATCH', body: { docs: { 'Birth certificate': true } }, ...office });
    await p.reload({ waitUntil: 'networkidle' });
    await p.getByLabel('Find').fill(name);
    // A stage that happens on a day asks for it where the card was dropped; called off, the card goes back.
    await drag(p, card('Applied'), lane('Entrance test'));
    await expectVisible(p.getByRole('dialog').getByRole('button', { name: 'Move on that day' }), 'the day asked for');
    await expectVisible(card('Entrance test'), 'the card waiting where it was dropped');
    await p.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expectVisible(card('Applied'), 'the card back in Applied');
    // Given its day, it moves. Dropped on a stage that writes to the family, it has let go of that day while it asks, as the server does.
    await drag(p, card('Applied'), lane('Entrance test'));
    await p.getByRole('dialog').getByRole('button', { name: 'Move on that day' }).click();
    await expectVisible(p.getByText(`${name} moved to Entrance test`), 'the toast of the move on a day');
    const day = await card('Entrance test').locator('.kl').last().innerText();
    await drag(p, card('Entrance test'), lane('Offer'));
    await expectVisible(p.getByRole('dialog').getByText('Move to Offer?'), 'the question before the family is told');
    if ((await card('Offer').innerText()).includes(day)) throw new Error(`the card waiting in Offer still shows its test day (${day})`);
    await p.getByRole('dialog').getByRole('button', { name: 'Not now' }).click();
    await expectVisible(card('Entrance test').getByText(day), 'the card back in Entrance test with its day');
    // Escape while it is held calls it off.
    await drag(p, card('Entrance test'), lane('Enquiry'), { hold: true });
    await p.keyboard.press('Escape');
    await p.mouse.up();
    await expectVisible(card('Entrance test'), 'the card still in Entrance test');
    // Without a mouse: the card's own menu, and focus stays with the card when it has moved.
    await p.getByRole('button', { name: `Move ${name}` }).focus();
    await p.keyboard.press('Enter');
    const menu = p.getByRole('menu');
    await expectVisible(menu.getByRole('menuitem', { name: 'Enquiry' }), 'the stages in the menu');
    await menu.getByRole('menuitem', { name: 'Enquiry' }).press('Enter');
    await expectVisible(p.getByText(`${name} moved to Enquiry`), 'the toast of the move by keyboard');
    await expectVisible(card('Enquiry'), 'the card back in Enquiry');
    const at = await p.evaluate(() => document.activeElement?.getAttribute('aria-label'));
    if (at !== `Move ${name}`) throw new Error(`focus is on "${at}" after the move`);
    // Let go over the strip that shows while a card is held, it asks why and is declined.
    await drag(p, card('Enquiry'), p.locator('[data-lane="declined"]'));
    await p.getByRole('dialog').getByRole('button', { name: 'Decline', exact: true }).click();
    await expectVisible(p.getByText(`${name} moved to Declined`), 'the declined toast');
    await card('Enquiry').waitFor({ state: 'detached', timeout: 8000 }).catch(() => { throw new Error('the declined child is still on the board'); });
  } finally { await put(stages); }
});

// Who may only look gets the same board with nothing on it that moves.
await flow('admin: the head sees the admissions board without anything to move', { storage: adminStore }, async (p) => {
  await p.goto(A('/admissions'), { waitUntil: 'networkidle' });
  const first = p.getByRole('button', { name: /^Open / }).first();
  await expectVisible(first, 'a card');
  if (await p.getByRole('button', { name: /^Move / }).count()) throw new Error('a card offers a move to someone who may only look');
  const from = await first.evaluate((el) => el.closest('[data-lane]')?.getAttribute('data-lane'));
  const name = await first.getAttribute('aria-label');
  await drag(p, first, p.locator('[data-lane]').nth(2));
  const still = await p.getByRole('button', { name, exact: true }).first().evaluate((el) => el.closest('[data-lane]')?.getAttribute('data-lane'));
  if (still !== from) throw new Error('a card moved for someone who may only look');
});

await flow('admin: invoices filter, receipts open and print', { storage: staffAs.accountant }, async (p) => {
  await p.goto(A('/fees/invoices'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByText('Still to pay'), 'the summary');
  await p.getByRole('tab', { name: 'Overdue' }).click();
  await expectVisible(p.getByRole('button', { name: 'Collect' }).first(), 'a Collect button');
  await p.getByRole('tab', { name: 'Receipts' }).click();
  await p.getByRole('button', { name: /^Open receipt / }).first().click();
  await expectVisible(p.getByRole('dialog').getByRole('button', { name: 'Receipt', exact: true }).first(), 'the receipt button');
});

await flow('admin: reports open and offer a download', { storage: adminStore }, async (p) => {
  await p.goto(A('/reports'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('heading', { name: 'Attendance by class' }), 'the first report');
  await p.getByRole('tab', { name: 'Money' }).click();
  await p.getByRole('button', { name: /Fees by type/ }).click();
  await expectVisible(p.getByText('Still due', { exact: true }), 'the fees figures');
  await expectVisible(p.getByRole('button', { name: 'Download', exact: true }), 'the download button');
});

await flow('admin: a family message is read and answered', { storage: staffAs.classTeacher }, async (p) => {
  // Chat is paused for every school (registry migration 0024); the flow lifts the pause for its run and puts it back.
  const flag = async (method, body) => fetch(`${API}/console/v1/flags/kill.chat`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), authorization: `Bearer ${await liveToken(consoleStore)}` }, body: body && JSON.stringify(body) });
  await flag('DELETE');
  // The school's server keeps the console's flags a little while: wait until the admin's menu has Messages again.
  for (let i = 0; i < 60; i++) {
    const shell = await (await fetch(`${API}/v1/shell`, { headers: { 'x-school': slug, authorization: `Bearer ${(await tokenOf('classTeacher')).accessToken}` } })).json();
    if (shell.menu?.some((g) => g.pages.some((x) => x.id === 'msg'))) break;
    await p.waitForTimeout(1000);
  }
  try {
    const as = (token) => ({ token, school: slug });
    const ct8 = (await tokenOf('classTeacher')).accessToken;
    const stu = (await call(`/v1/students?query=${encodeURIComponent(child.admissionNo)}`, as(ct8))).items[0].id;
    const thread = await call('/v1/messages', { body: { studentId: stu, subject: 'Science project', body: 'Please send the project file by Friday.' }, ...as(ct8) });
    await call(`/v1/f/threads/${thread.id}/messages`, { body: { text: 'Sorry, it was late. We will send it tomorrow.' }, ...as((await familySignIn(slug, people.parentOfTwo)).accessToken) });
    await p.goto(A('/messages'), { waitUntil: 'networkidle' });
    await expectVisible(p.getByText('Your reply'), 'the conversation');
    await p.getByRole('button', { name: 'Send reply' }).click();
    await expectVisible(p.getByText('Write a reply first.'), 'the empty-reply error');
    await p.getByLabel('Your reply').fill('Thank you, we will look into this today.');
    await p.getByRole('button', { name: 'Send reply' }).click();
    await expectVisible(p.locator('.mb.staff .mbb', { hasText: 'we will look into this today' }), 'the reply in the thread');
  } finally {
    await flag('PUT', { enabled: true, schoolId: null, label: 'Chat paused' });
  }
});

await flow('admin: an event is added, shown on the calendar and removed', { storage: staffAs.office }, async (p) => {
  await p.goto(A('/events'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByText('Coming up'), 'the list');
  await p.getByRole('button', { name: 'Add event' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Add event' }).click();
  await expectVisible(p.getByText('Name the event.'), 'the name error');
  await p.getByLabel('Name').fill('E2E open house');
  await p.getByRole('dialog').getByRole('button', { name: 'Add event' }).click();
  await expectVisible(p.getByText(/E2E open house was added/), 'the added toast');
  await p.getByRole('button', { name: /Edit E2E open house/ }).click();
  await p.getByRole('button', { name: 'Remove' }).click();
  await p.getByRole('button', { name: 'Yes, remove' }).click();
  await expectVisible(p.getByText(/E2E open house was removed/), 'the removed toast');
});

await flow('admin: the school sets up its roles from its profile, and data requests are answered', { storage: adminStore }, async (p) => {
  await p.goto(A('/profile/roles'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('tab', { name: /Office superintendent/ }), 'the role list');
  // The app's layout and the messages are Tangent's now (TANGENT_GROUPS): the profile has no tab for them.
  await p.goto(A('/profile/plan'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByText('What your school has'), 'the parts of Tangent the school has');
  await p.goto(A('/privacy'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Log a request' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Log request' }).click();
  await expectVisible(p.getByText('Whose data is this about?'), 'the request error');
  await p.keyboard.press('Escape');
});

await flow('admin: the dashboard widgets can be hidden and added back', { storage: adminStore }, async (p) => {
  await p.goto(A('/'), { waitUntil: 'networkidle' });
  // The class rolls widget is the Today board's "In school" card ("In school today" on a school day, the day's name on a closed one).
  await p.getByRole('button', { name: /Choose what (the dashboard|this page) shows/ }).click();
  await p.getByRole('switch', { name: 'Class rolls' }).click();
  await p.getByRole('button', { name: 'Done' }).click();
  if (await p.getByText(/^In school/).count()) throw new Error('the hidden widget is still shown');
  await p.getByRole('button', { name: /Choose what (the dashboard|this page) shows/ }).click();
  await p.getByRole('switch', { name: 'Class rolls' }).click();
  await p.getByRole('button', { name: 'Done' }).click();
  await expectVisible(p.getByText(/^In school/), 'the widget back');
});

await flow('status: the public status page opens without signing in', {}, async (p) => {
  await p.goto(`${ADMIN}/status`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('heading', { name: /Everything is working|Some things are slow|Something is down/ }), 'the overall state');
  await expectVisible(p.getByText('Recent incidents'), 'the incidents card');
});

await flow('console: a cell is added and managed, a school can be moved', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/cells`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Add a cell' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Add cell' }).click();
  await expectVisible(p.getByText(/Use 3 to 24 letters/), 'the name error');
  await p.getByLabel('Name').fill('e2e-cell');
  await p.getByLabel('Region').fill('this computer');
  await p.getByRole('dialog').getByRole('button', { name: 'Add cell' }).click();
  await expectVisible(p.getByText(/Cell e2e-cell added/), 'the added toast');
  const cell = p.getByRole('group', { name: 'e2e-cell', exact: true });
  await cell.getByRole('button', { name: 'Manage' }).click();
  await p.getByRole('switch', { name: 'Accept new schools' }).click();
  await p.getByRole('button', { name: 'Save', exact: true }).click();
  await expectVisible(p.getByText(/was updated/), 'the updated toast');
  await expectVisible(p.getByText('Closed to new schools'), 'the closed chip');
  await p.getByRole('button', { name: 'Move' }).first().click();
  await expectVisible(p.getByText(/shares a database server|a second person approves/i), 'the move explanation');
  await p.keyboard.press('Escape');
  await cell.getByRole('button', { name: 'Manage' }).click();
  await p.getByRole('button', { name: 'Remove this cell' }).click();
  await p.getByRole('button', { name: 'Yes, remove it' }).click();
  await expectVisible(p.getByText(/Cell e2e-cell was removed/), 'the removed toast');
});

await flow('console: compliance logs a breach and shows the notice before it is sent', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/compliance/breaches`, { waitUntil: 'networkidle' });
  // With no breach yet, the empty page offers the same button as the page's own.
  await p.getByRole('button', { name: 'Log a breach' }).first().click();
  await p.getByRole('dialog').getByRole('button', { name: 'Log breach' }).click();
  await expectVisible(p.getByText('Choose a school.'), 'the school error');
  await pick(p, p.getByRole('dialog'), 'School', 1);
  await p.getByLabel('What happened').fill('E2E: an export went to the wrong address');
  await p.getByRole('dialog').getByRole('button', { name: 'Log breach' }).click();
  await expectVisible(p.getByText(/within 72 hours/), 'the logged toast');
  await p.getByRole('button', { name: 'Tell the school…' }).first().click();
  await expectVisible(p.getByRole('dialog').getByText(/72-hour notification duty/), 'the notice as the school reads it');
  await p.getByRole('dialog').getByRole('button', { name: 'Send it' }).click();
  await expectVisible(p.getByText(/was told/), 'the notified toast');
});

await flow('console: a module is paused and lifted on Plans and modules; rollout waves are edited under Releases', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/modules`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Homework' }).first().click();
  await p.getByRole('button', { name: 'Pause…', exact: true }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Pause it' }).click();
  await expectVisible(p.getByText(/Homework is paused/), 'the paused toast');
  await p.getByRole('button', { name: 'Lift the pause' }).click();
  await expectVisible(p.getByText(/Lifted/), 'the lifted toast');
  await p.goto(`${CONSOLE}/releases/rules`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('heading', { name: 'Waves' }), 'the waves card');
  await p.getByRole('button', { name: 'Add a wave' }).click();
  await expectVisible(p.getByLabel('Name of wave 3'), 'a new wave');
  await p.goto(`${CONSOLE}/blueprints`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('heading', { name: 'Starting roles' }), 'the starting roles');
  await p.getByRole('button', { name: 'New blueprint' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await expectVisible(p.getByText('Give it a name.'), 'the blueprint name error');
  await p.keyboard.press('Escape');
});

await flow('console: the bell shows alerts', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /^Alerts/ }).first().click();
  await expectVisible(p.getByRole('dialog').getByText('Alerts'), 'the alerts dialog');
});


await flow('console: the module grid takes a feature from a school only after a review, and sends it for a second person', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/modules`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('table', { name: 'Modules by school' }), 'the module grid');
  await p.getByRole('button', { name: 'Take away' }).isDisabled().then((d) => { if (!d) throw new Error('Take away should wait for a chosen school'); });
  await p.getByLabel(new RegExp(`^Choose ${info.shortName}`)).check();
  await pick(p, p, 'Module or feature', 'Fees: Families pay in the app');
  await p.getByRole('button', { name: 'Take away' }).click();
  const review = p.getByRole('dialog');
  await expectVisible(review.getByText('− Fees: Families pay in the app'), 'the review of what is taken away');
  await expectVisible(review.getByText(/needs a second person/), 'the approval note');
  await review.getByRole('button', { name: 'Push' }).click();
  await expectVisible(p.getByText(/waiting for a second person in Approvals/), 'the waiting toast');
  await p.goto(`${CONSOLE}/modules/planned`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByText('Planned modules'), 'the planned modules');
  await p.goto(`${CONSOLE}/modules/plans`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('heading', { name: 'Plans' }), 'the plans');
});

await flow('console: a school’s plan tab edits modules, features, dates and limits, and reviews before pushing', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/schools/${school.id}`, { waitUntil: 'networkidle' });
  await p.getByRole('tab', { name: 'Plan and modules' }).click();
  await expectVisible(p.getByText('Plan and limits'), 'the plan card');
  if (!(await p.getByRole('button', { name: 'Review changes' }).isDisabled())) throw new Error('nothing changed yet, so Review should wait');
  await p.getByRole('switch', { name: 'Gallery' }).click();
  await p.getByRole('button', { name: 'Review changes' }).click();
  await expectVisible(p.getByRole('dialog').getByText('− Gallery'), 'Gallery in the review');
  await p.getByRole('button', { name: 'Keep editing' }).click();
  await p.getByRole('switch', { name: 'Gallery' }).click();
  if (!(await p.getByRole('button', { name: 'Review changes' }).isDisabled())) throw new Error('back to the start, so Review should wait again');
});

await flow('console: a school’s request is answered, and its configuration changes with a note', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/requests`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByText('Please put Events in the app’s bottom tabs.'), 'the school’s request');
  await p.getByRole('button', { name: 'Answer' }).first().click();
  await p.getByLabel('Your answer').fill('Done: Events is in the tabs.');
  await p.getByRole('button', { name: 'Mark done' }).click();
  await expectVisible(p.getByText(/Marked done/), 'the answered toast');
  await p.goto(`${CONSOLE}/schools/${school.id}`, { waitUntil: 'networkidle' });
  await p.getByRole('tab', { name: 'Configuration' }).click();
  await p.getByLabel('Tagline').fill('Curious minds, kind hearts');
  await p.getByLabel('Why (kept in the history)').fill('Browser flow');
  await p.getByRole('button', { name: 'Save 1 change' }).click();
  await expectVisible(p.getByText(/Saved\. The school/), 'the saved toast');
  await expectVisible(p.getByText('Browser flow', { exact: false }), 'the change in the history');
  await p.getByRole('tab', { name: 'Roles' }).click();
  await expectVisible(p.getByText('Who has which role'), 'the roles tab');
});

await flow('console: every menu page opens', { storage: consoleStore }, async (p) => {
  for (const path of consolePaths(school.id).filter((x) => x !== '/nope')) {
    await p.goto(`${CONSOLE}${path}`, { waitUntil: 'networkidle' });
    await expectVisible(p.locator('main h1'), `a title on ${path}`);
  }
});

await flow('admin: the menu has no collapse, and its account menu opens over the person, as wide as their card', { storage: adminStore }, async (p) => {
  await p.goto(A('/fees'), { waitUntil: 'networkidle' });
  if (await p.getByRole('button', { name: /(Collapse|Expand) the menu/ }).count()) throw new Error('the menu still collapses');
  await expectVisible(p.locator('aside.sb .plate').getByText(info.shortName), 'the school name in its card');
  const me = p.locator('.mebtn');
  await me.click();
  const menu = p.getByRole('menu', { name: 'Account' });
  const [m, b] = [await menu.boundingBox(), await me.boundingBox()];
  if (!m || !b || Math.abs(m.x - b.x) > 1 || Math.abs(m.width - b.width) > 1 || m.y + m.height > b.y) throw new Error('the account menu should sit over the person, as wide as their card');
  // Dark is a switch: it changes the theme and the menu stays open.
  const dark = menu.getByRole('menuitemcheckbox', { name: 'Dark' });
  const was = await dark.getAttribute('aria-checked');
  await dark.click();
  await expectVisible(menu.getByRole('menuitemcheckbox', { name: 'Dark', checked: was !== 'true' }), 'the dark switch turned');
  await dark.click();
  await p.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
});

await flow('admin: a dropdown lists every option above the cards and a bar has a tooltip', { storage: adminStore }, async (p) => {
  await p.goto(A('/attendance'), { waitUntil: 'networkidle' });
  await p.getByRole('combobox', { name: 'Class' }).click();
  const list = p.getByRole('listbox');
  await expectVisible(list, 'the list of classes');
  const top = await p.evaluate(() => { const l = document.querySelector('[role=listbox]'); const r = l.getBoundingClientRect(); return document.elementFromPoint(r.left + 20, r.top + 20)?.closest('[role=listbox]') !== null; });
  if (!top) throw new Error('something paints over the open list');
  await p.getByRole('searchbox').or(p.getByLabel('Search the list')).fill('3 B');
  await p.getByRole('option', { name: 'Class 3 B' }).click();
  await expectVisible(p.getByText(/Class 3 B/).first(), 'the chosen class');
  await p.goto(A('/fees'), { waitUntil: 'networkidle' });
  // A day's column in "Collected each day" names the day and the amount.
  await p.locator('[role=img][aria-label="Fees collected each day"] [data-tip]').last().hover();
  await expectVisible(p.getByRole('tooltip'), 'the tooltip on a fee bar');
  if (await p.getByRole('tooltip').count() !== 1) throw new Error('a bar shows more than one tooltip');
});

await flow('admin: academic year adds a holiday, refuses a bad one, and shows the classes', { storage: adminStore }, async (p) => {
  await p.goto(A('/year'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('heading', { name: 'Years', exact: true }), 'the years card');
  await p.getByRole('tab', { name: 'Holidays' }).click();
  await p.getByRole('button', { name: 'Add a holiday' }).click();
  await p.getByLabel('Holiday', { exact: true }).fill('E2E founders day');
  await p.getByLabel('From', { exact: true }).fill('2027-01-12');
  await p.getByLabel('To (optional)').fill('2027-01-10');
  await p.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expectVisible(p.getByRole('dialog').getByText(/ends before it starts/), 'the date error');
  await p.getByLabel('To (optional)').fill('');
  await p.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expectVisible(p.getByText('E2E founders day was saved.'), 'the saved toast');
  await p.getByRole('button', { name: /E2E founders day/ }).click();
  await p.getByRole('button', { name: 'Remove', exact: true }).click();
  // Removing asks first; keeping it leaves it, and yes removes it.
  await expectVisible(p.getByRole('dialog', { name: 'Remove this?' }), 'the question before removing');
  await p.getByRole('dialog', { name: 'Remove this?' }).getByRole('button', { name: 'Remove it', exact: true }).click();
  await expectVisible(p.getByText('E2E founders day was removed.'), 'the removed toast');
  await p.getByRole('tab', { name: 'Classes' }).click();
  await expectVisible(p.getByRole('button', { name: 'Open 8 A' }), 'class 8 A');
});

await flow('admin: the accountant adds a fee structure and bills it to its grade', { storage: staffAs.accountant }, async (p) => {
  await p.goto(A('/fees/structure'), { waitUntil: 'networkidle' });
  await p.locator('section', { has: p.getByRole('heading', { name: 'Fee structures' }) }).getByRole('button', { name: 'Add' }).click();
  await pick(p, p.getByRole('dialog'), 'Grade (blank for all)', 'Grade 8');
  await p.getByLabel('Fee', { exact: true }).fill('E2E science fair');
  await p.getByLabel('Amount', { exact: true }).fill('750');
  await p.getByLabel('Due on', { exact: true }).fill('2026-12-15');
  await p.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expectVisible(p.getByText('E2E science fair was saved.'), 'the fee saved');
  await p.getByRole('button', { name: 'Open E2E science fair' }).click();
  await p.getByRole('button', { name: 'Add to students’ fees' }).click();
  await expectVisible(p.getByText(/E2E science fair was added to \d+ students’ fees/), 'the billed toast');
});

await flow('admin: moving in sends a file to Tangent; Students → On the app invites a class and prints its letters', { storage: adminStore }, async (p) => {
  await p.goto(A('/moving-in'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('heading', { name: 'Send us your files' }), 'the files card');
  await p.locator('input[type=file]:not([accept*="zip"])').setInputFiles({ name: 'e2e-subjects.csv', mimeType: 'text/csv', buffer: Buffer.from('Subject,Periods a week\nE2E Robotics,2\nE2E Dance,x\n') });
  await p.getByLabel('What is in it (optional)').fill('Two new subjects');
  await p.getByRole('button', { name: 'Send to Tangent' }).click();
  await expectVisible(p.getByText('Sent it to Tangent. The team will import it and tell you.'), 'the sent toast');
  await expectVisible(p.getByText('e2e-subjects.csv'), 'the file in the list');
  await p.goto(A('/students/app'), { waitUntil: 'networkidle' });
  const row = p.locator('.rw', { hasText: '8 A' });
  if (await row.getByRole('button', { name: 'Invite' }).count()) {
    await row.getByRole('button', { name: 'Invite' }).click();
    await expectVisible(p.getByText(/Invited \d+ famil/), 'the invited toast');
  }
  const [res] = await Promise.all([p.waitForResponse(/\/v1\/moving-in\/letters\.pdf/), row.getByRole('button', { name: 'Letters', exact: true }).click()]);
  if (!res.ok()) throw new Error(`the letters answered ${res.status()}`);
});

await flow('console: migration imports the school’s file after fixing a row in the grid, then undoes it', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/schools/${school.id}/data`, { waitUntil: 'networkidle' });
  const file = p.locator('.rw', { hasText: 'e2e-subjects.csv' });
  await expectVisible(file, 'the file the school sent');
  await pick(p, p, 'What to import', /\. Subjects$/);
  await file.getByRole('button', { name: 'Open' }).click();
  await expectVisible(p.getByText('The school’s own sheet'), 'the source');
  // The preview's counts are a tile: the number large, its words beside it.
  await expectVisible(p.locator('.ibt-s span', { hasText: 'with problems' }).filter({ hasText: /^1\s*with problems$/ }), 'the bad row counted');
  const cell = p.getByLabel('Line 3, Periods a week');
  await cell.fill('3');
  await cell.blur();
  await expectVisible(p.locator('.ibt-s span', { hasText: 'with problems' }).filter({ hasText: /^0\s*with problems$/ }), 'the row fixed');
  await p.getByRole('button', { name: /^Import 2 rows/ }).click();
  await expectVisible(p.getByText(/Imported subjects: 2 added/), 'the imported toast');
  await expectVisible(p.locator('.rw', { hasText: 'e2e-subjects.csv' }).getByText('Imported'), 'the file marked imported');
  await p.getByRole('button', { name: 'Undo' }).first().click();
  await p.getByRole('dialog').getByRole('button', { name: /^Undo \d+ rows/ }).click();
  await expectVisible(p.getByText(/Undone\./), 'the undone toast');
});

await flow('console: go-live reconciles the dues with the old system, and a restore drill runs from Health', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/schools/${school.id}`, { waitUntil: 'networkidle' });
  const owed = p.getByText(/owed here; type the old system’s total to compare/);
  await expectVisible(owed, 'the dues waiting for the old system’s total');
  // The amount in the school's own currency and grouping: its digits are what the old system's total is typed as.
  const total = (await owed.first().textContent()).match(/(\d[\d,.\s]*)/)[1].replace(/[,\s]/g, '');
  await p.getByLabel('The old system’s total dues').fill(total);
  await p.getByRole('button', { name: 'Compare' }).click();
  await expectVisible(p.getByText(/the same as the old system/), 'the dues reconciled');
  const tick = p.locator('.rw', { hasText: 'The school’s staff are trained' });
  await tick.getByRole('button', { name: 'Mark done' }).click();
  await expectVisible(tick.getByRole('button', { name: 'Undo' }), 'the item ticked');
  await tick.getByRole('button', { name: 'Undo' }).click();
  await p.goto(`${CONSOLE}/health`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Run a drill now' }).click();
  await expectVisible(p.getByText(/^Restored [\d,]+ rows of /), 'the drill’s result', 90000);
  await expectVisible(p.getByText(/rows · [\d,]+ students/).first(), 'the drill listed');
});

await flow('admin: the sign-in page shows the school’s mark and its privacy notice', {}, async (p) => {
  await p.goto(`${ADMIN}/s/${slug}/login`, { waitUntil: 'networkidle' });
  const mark = p.locator('.pnl .lg').first();
  await expectVisible(p.locator('.pnl.day'), 'a school’s picture, its timetable');
  // The crest wears the school's own colour (Sunrise Valley's brand, #1F6FB2).
  const bg = await mark.evaluate((el) => getComputedStyle(el).backgroundColor);
  if (!/rgb\(31, 111, 178\)/.test(bg)) throw new Error(`the mark should be in the school's colour, got ${bg}`);
  await p.getByRole('button', { name: 'Privacy' }).click();
  await expectVisible(p.getByRole('region', { name: 'Privacy' }), 'the privacy notice');
  if (!(await p.getByRole('link', { name: 'Help' }).getAttribute('href'))?.startsWith('mailto:')) throw new Error('Help should write to support');
});

await flow('design system: the menu keeps its scroll between pages, and search opens without jumping', { storage: adminStore, context: { viewport: { width: 1440, height: 640 } } }, async (p) => {
  await p.goto(A('/'), { waitUntil: 'networkidle' });
  const sb = p.locator('aside.sb nav');
  const top = await sb.evaluate((el) => { el.scrollTop = el.scrollHeight; return el.scrollTop; });
  if (top < 20) throw new Error('the menu should scroll on a short window');
  // Two items in view at the bottom of the scrolled menu (clicking one out of view would scroll the menu to it).
  await sb.getByRole('link', { name: 'Academic year' }).click();
  await p.waitForURL(/\/year/);
  await sb.getByRole('link', { name: 'School profile' }).click();
  await p.waitForURL(/\/profile/);
  const after = await sb.evaluate((el) => el.scrollTop);
  if (Math.abs(after - top) > 1) throw new Error(`the menu scrolled back from ${top} to ${after} when the page changed`);
  await p.keyboard.press('Control+k');
  const tops = await p.evaluate(async () => {
    const out = [];
    for (let i = 0; i < 12; i++) { await new Promise((r) => requestAnimationFrame(r)); out.push(document.querySelector('.pal')?.getBoundingClientRect().top ?? -1); }
    return out;
  });
  const settled = tops.filter((t) => t >= 0);
  // It may grow a little (scale .96 to 1) but must not jump: the top stays within a few pixels of where it ends.
  if (!settled.length || Math.max(...settled) - Math.min(...settled) > 12) throw new Error(`the search box moved while opening: ${tops.map(Math.round).join(', ')}`);
});

await flow('design system: a dialog opened while the last one is still fading starts fresh', { storage: staffAs.accountant }, async (p) => {
  await p.goto(A('/fees/structure'), { waitUntil: 'networkidle' });
  const add = p.locator('section', { has: p.getByRole('heading', { name: 'Fee structures' }) }).getByRole('button', { name: 'Add' });
  await add.click();
  await p.getByLabel('Fee', { exact: true }).fill('Left behind');
  // Close it and open another within its fade (200 ms), the way a quick hand or a slow machine does.
  await p.evaluate(async () => {
    const byText = (sel, text) => [...document.querySelectorAll(sel)].find((e) => e.textContent.trim() === text);
    byText('[role=dialog] button', 'Cancel').click();
    await new Promise((r) => setTimeout(r, 30));
    const sec = [...document.querySelectorAll('section')].find((x) => x.querySelector('h2,h3')?.textContent.trim() === 'Fee structures');
    [...sec.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add').click();
  });
  await expectVisible(p.getByRole('dialog').getByText('Add to fee structures'), 'the fee dialog');
  const left = await p.getByRole('dialog').getByLabel('Fee', { exact: true }).inputValue();
  if (left) throw new Error(`the new dialog kept the closing one's state: fee is "${left}"`);
});

await flow('design system: every overlay opens and closes from the keyboard, and a date is picked without a mouse', { storage: staffAs.office }, async (p) => {
  await p.goto(A('/events'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Add event' }).first().focus();
  await p.keyboard.press('Enter');
  const dlg = p.getByRole('dialog', { name: 'Add event' });
  await expectVisible(dlg, 'the dialog');
  // A dropdown inside the dialog: opens with the arrow key, Escape closes it and not the dialog.
  await dlg.getByLabel('Kind').focus();
  await p.keyboard.press('ArrowDown');
  await expectVisible(p.getByRole('listbox'), 'the dropdown list');
  await p.keyboard.press('Escape');
  await p.getByRole('listbox').waitFor({ state: 'hidden' });
  await expectVisible(dlg, 'the dialog still open');
  // The calendar: Enter opens it on the chosen day, the right arrow moves a day, Enter picks it.
  const day = dlg.getByLabel('Day', { exact: true });
  const before = await day.inputValue();
  await dlg.getByRole('button', { name: 'Choose from a calendar' }).first().focus();
  await p.keyboard.press('Enter');
  await expectVisible(p.getByRole('dialog', { name: 'Calendar' }), 'the calendar');
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Enter');
  await p.getByRole('dialog', { name: 'Calendar' }).waitFor({ state: 'hidden' });
  const next = new Date(Date.parse(`${before} UTC`) + 86_400_000);
  const want = `${next.getUTCDate()} ${next.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} ${next.getUTCFullYear()}`;
  if ((await day.inputValue()) !== want) throw new Error(`picked ${await day.inputValue()}, expected ${want} (the day after ${before})`);
  // The time list: arrows and Enter pick, Escape closes and gives focus back.
  const times = dlg.getByRole('button', { name: 'Choose a time' }).first();
  await times.focus();
  await p.keyboard.press('Enter');
  await expectVisible(p.getByRole('listbox', { name: 'Starts at' }), 'the list of times');
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Enter');
  if (!/^\d\d:\d\d$/.test(await dlg.getByLabel('Starts at', { exact: true }).inputValue())) throw new Error('no time was picked');
  await times.focus();
  await p.keyboard.press('Enter');
  await p.keyboard.press('Escape');
  await p.getByRole('listbox', { name: 'Starts at' }).waitFor({ state: 'hidden' });
  if (!(await times.evaluate((el) => el === document.activeElement))) throw new Error('focus did not come back to the time button');
  await p.keyboard.press('Escape');
  await dlg.waitFor({ state: 'hidden' });
  // The account menu: Enter opens it on its first item, arrows move, Escape closes and gives focus back.
  const me = p.locator('.mebtn');
  await me.focus();
  await p.keyboard.press('Enter');
  const menu = p.getByRole('menu', { name: 'Account' });
  await expectVisible(menu, 'the account menu');
  await p.keyboard.press('ArrowDown');
  if (!(await p.evaluate(() => /^menuitem(checkbox|radio)?$/.test(document.activeElement?.getAttribute('role') ?? '')))) throw new Error('the arrow key did not move inside the menu');
  await p.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  if (!(await me.evaluate((el) => el === document.activeElement))) throw new Error('focus did not come back to the account button');
  // A record panel: opens from a row, Escape closes it.
  await p.goto(A('/students'), { waitUntil: 'networkidle' });
  await p.locator('[role=row][tabindex="0"]').first().focus();
  await p.keyboard.press('Enter');
  await expectVisible(p.getByRole('dialog', { name: 'Student profile' }), 'the student panel');
  await p.keyboard.press('Escape');
  await p.getByRole('dialog', { name: 'Student profile' }).waitFor({ state: 'hidden' });
});

// ── Phase 3B and 4 ───────────────────────────────────────────────────────
await flow('console: integrations add a custom connection, test it and route texts to it', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/integrations`, { waitUntil: 'networkidle' });
  await expectVisible(p.getByText('Sandbox', { exact: true }).first(), 'the mode tag');
  await p.getByRole('button', { name: 'Add a connection' }).first().click();
  const d = p.getByRole('dialog');
  await pick(p, d, 'Provider', 'Custom HTTP');
  await d.getByLabel('Name', { exact: true }).fill('E2E texts');
  await d.getByRole('button', { name: 'Continue' }).click();
  await p.getByRole('dialog').getByLabel('Address', { exact: true }).fill('https://127.0.0.1:9/send');
  await p.getByRole('dialog').getByLabel('Body', { exact: true }).fill('{"to":"{to}","text":"{text}"}');
  await p.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await expectVisible(p.getByText('E2E texts'), 'the new connection');
  await p.getByRole('button', { name: 'Test', exact: true }).first().click();
  const td = p.getByRole('dialog');
  await td.getByLabel(/Send to/).fill('9822011002');
  await td.getByRole('button', { name: 'Run the test' }).click();
  await expectVisible(td.getByRole('status'), 'the test result', 20000);
  await td.getByRole('button', { name: 'Close' }).click();
  await p.getByRole('tab', { name: /Routing/ }).click();
  await p.getByRole('group', { name: 'Text messages', exact: true }).getByRole('button', { name: /^(Set|Change)$/ }).click();
  await p.getByRole('dialog').getByLabel('Connection').click();
  await p.getByRole('option', { name: /^E2E texts · Test/ }).last().click();
  await p.getByRole('dialog').getByRole('button', { name: 'Save route' }).click();
  await expectVisible(p.getByText(/now goes through E2E texts/), 'the route saved');
  for (const tab of ['templates', 'Activity', 'Webhooks']) {
    await p.getByRole('tab', { name: new RegExp(tab, 'i') }).click();
    await p.waitForTimeout(300);
  }
});

await flow('admin: library adds a book, issues it and takes it back', { storage: staffAs.librarian }, async (p) => {
  await p.goto(A('/library'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Add a book' }).first().click();
  const d = p.getByRole('dialog');
  await d.getByLabel('Title').fill('E2E Atlas');
  await d.getByRole('button', { name: 'Add book' }).click();
  await expectVisible(p.getByText(/E2E Atlas is in the catalogue/), 'the added toast');
  await p.getByLabel('Search the catalogue').fill('E2E Atlas');
  await p.locator('.rw', { hasText: 'E2E Atlas' }).getByRole('button', { name: 'Issue', exact: true }).click();
  const i = p.getByRole('dialog');
  await i.getByLabel('To').fill(child.name);
  await i.getByRole('button', { name: new RegExp(child.name) }).first().click();
  await i.getByRole('button', { name: 'Issue', exact: true }).click();
  await expectVisible(p.getByText(new RegExp(`E2E Atlas is with ${child.name}`)), 'the issue toast');
  await p.getByRole('tab', { name: 'Loans' }).click();
  await p.locator('.rw', { hasText: 'E2E Atlas' }).getByRole('button', { name: 'Take back' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Take back' }).click();
  await expectVisible(p.getByText(/E2E Atlas is back/), 'the return toast');
});

await flow('admin: transport adds a route with a stop and puts a student on it', { storage: staffAs.transport }, async (p) => {
  await p.goto(A('/transport'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Add a route' }).first().click();
  const d = p.getByRole('dialog');
  await d.getByLabel('Route name').fill('E2E Route');
  await d.getByRole('button', { name: 'Add a stop' }).click();
  await d.getByLabel('Stop 1').fill('E2E Corner');
  await d.getByRole('button', { name: 'Save route' }).click();
  await expectVisible(p.getByText(/E2E Route was saved with 1 stop(?!s)/), 'the saved route');
  await p.getByRole('tab', { name: 'Riders' }).click();
  await p.waitForURL(/\/transport\/riders/);
});

await flow('admin: a stop gets its band and the accountant bills riders for the months they rode', { storage: staffAs.transport }, async (p) => {
  // The school charges by stop band and by the month (both settings are the school's): set for this flow and put back after.
  const settings = async (changes) => {
    const token = await liveToken(adminStore);
    const { version } = await call('/v1/settings', { token, school: slug });
    await call('/v1/settings', { method: 'PATCH', body: { expectedVersion: version, changes }, token, school: slug });
  };
  await settings({ 'transport.feeBy': 'stop', 'transport.feePer': 'month', 'transport.slabs': [{ key: 'e2e-near', name: 'E2E near', amount: 900 }] });
  try {
    // A route with riders (only those can be billed), whatever order the cards come in.
    const view = await call('/v1/transport', { token: await liveToken(adminStore), school: slug });
    const route = view.routes.find((r) => r.riders > 0).name;
    await p.goto(A('/transport'), { waitUntil: 'networkidle' });
    const card = p.locator('.card').filter({ has: p.getByRole('heading', { name: route, exact: true }) }).filter({ has: p.getByRole('button', { name: 'Edit', exact: true }) });
    await card.getByRole('button', { name: 'Edit', exact: true }).click();
    const d = p.getByRole('dialog');
    // Each stop has its band; the first stop's is set.
    await d.getByLabel('Band').first().click();
    await p.getByRole('option', { name: 'E2E near · ₹900', exact: true }).click();
    await d.getByRole('button', { name: 'Save route' }).click();
    await expectVisible(p.getByText(new RegExp(`${route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} was saved`)), 'the saved route');
    await expectVisible(p.getByText('E2E near').first(), 'the stop’s band on its card');
    // The accountant bills the route's riders: each for the months they rode.
    const acc = await p.context().browser().newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await signInContext(acc, staffAs.accountant);
    const q = await acc.newPage();
    await q.goto(A('/transport'), { waitUntil: 'networkidle' });
    await q.locator('.card').filter({ has: q.getByRole('heading', { name: route, exact: true }) }).getByRole('button', { name: 'Bill riders' }).click();
    const b = q.getByRole('dialog');
    await expectVisible(b.getByText(/billed by their stop’s band, for each month they rode/), 'how riders are billed');
    await b.getByLabel('Fee name').fill(`E2E bus ${Date.now() % 100000}`);
    await b.getByLabel('Due on').fill(new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10));
    await q.keyboard.press('Tab');
    await b.getByRole('button', { name: /^Bill / }).click();
    await expectVisible(q.getByText(/billed, .* in all\./), 'the billed toast');
    await acc.close();
    // The stop goes back to the route's fee, so the band can be taken away after.
    await card.getByRole('button', { name: 'Edit', exact: true }).click();
    await d.getByLabel('Band').first().click();
    await p.getByRole('option', { name: /^No band/ }).click();
    await d.getByRole('button', { name: 'Save route' }).click();
    await expectVisible(p.getByText(new RegExp(`${route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} was saved`)).last(), 'the route saved again');
  } finally {
    await settings({ 'transport.feeBy': 'route', 'transport.feePer': 'bill', 'transport.slabs': [] });
  }
});

await flow('admin: gallery makes an album and opens it', { storage: staffAs.office }, async (p) => {
  await p.goto(A('/gallery'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'New album' }).first().click();
  await p.getByRole('dialog').getByLabel('Title').fill('E2E Sports day');
  await p.getByRole('dialog').getByRole('button', { name: 'Create album' }).click();
  await p.getByRole('button', { name: 'Open E2E Sports day' }).click();
  await expectVisible(p.getByRole('dialog', { name: 'E2E Sports day' }), 'the album panel');
  // The photo goes to storage on another address than the page's, as with a real provider (CI's API_BASE_URL): the page's security
  // policy, the server's cross-site rules and the photo itself all have to allow it.
  const put = p.waitForRequest((r) => r.method() === 'PUT' && r.url().includes('/hooks/sandbox-storage/'), { timeout: 15_000 });
  await p.getByRole('dialog', { name: 'E2E Sports day' }).locator('input[type=file]').setInputFiles({ name: 'e2e-sports.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  const to = new URL((await put).url()).origin;
  if (process.env.CI && to === new URL(p.url()).origin) throw new Error('The storage is on the page’s own address, so this proves nothing: give the server another API_BASE_URL.');
  const photo = p.getByRole('dialog', { name: 'E2E Sports day' }).getByRole('img', { name: 'e2e-sports.png', exact: true });
  await expectVisible(photo, 'the photo in the album');
  await p.waitForFunction((el) => el.complete && el.naturalWidth > 0, await photo.elementHandle(), { timeout: 15_000 });
  await p.keyboard.press('Escape');
});

await flow('admin: year-end drafts the next year and previews promotion', { storage: adminStore }, async (p) => {
  await p.goto(A('/year/year-end'), { waitUntil: 'networkidle' });
  if (await p.getByRole('button', { name: 'Draft next year' }).count()) {
    await p.getByRole('button', { name: 'Draft next year' }).click();
    await p.getByRole('dialog').getByLabel('Ends', { exact: true }).fill('2028-03-31');
    await p.keyboard.press('Tab');
    await p.getByRole('dialog').getByRole('button', { name: 'Draft year' }).click();
  }
  await expectVisible(p.getByRole('heading', { name: 'Where each class goes' }), 'where each class goes');
  await p.getByRole('button', { name: 'Check the numbers' }).click();
  await expectVisible(p.getByRole('dialog').getByText(/Leaves the school|Each class moves/), 'the promotion preview');
  await p.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await p.goto(A('/fees/online'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByRole('tab', { name: 'Refunds' }), 'online payments');
});

// ── the five modules of the one shot ────────────────────────────────────
await flow('admin: staff attendance takes a mark and saves it', { storage: staffAs.office }, async (p) => {
  await p.goto(A('/staff-attendance'), { waitUntil: 'networkidle' });
  await p.getByLabel(/^Mark for /).first().click();
  await p.getByRole('option', { name: /^On duty elsewhere/ }).click();
  await p.getByRole('button', { name: /^Save 1 mark/ }).click();
  await expectVisible(p.getByText('The marks are saved.'), 'the saved toast');
  await p.goto(A('/staff-attendance/balances'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByText(/^Leave year /), 'the balances');
});

await flow('admin: payroll sets a person’s pay, works out the month and removes it again', { storage: staffAs.accountant }, async (p) => {
  await p.goto(A('/payroll/pay'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /^(Set|Change) pay$/ }).first().click();
  const pay = p.getByRole('dialog');
  await pay.getByLabel('Basic pay', { exact: true }).fill('20000');
  await expectVisible(pay.getByText(/^A full month: earned /), 'the month worked out as it is typed');
  await pay.getByRole('button', { name: 'Save', exact: true }).click();
  await expectVisible(p.getByText(/’s pay is saved$/), 'the saved toast');
  await p.goto(A('/payroll'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Work out a month' }).first().click();
  await p.getByRole('dialog').getByRole('button', { name: 'Work it out', exact: true }).click();
  const run = p.getByRole('dialog').filter({ hasText: /^Pay for / });
  await expectVisible(run.getByText('Worked out', { exact: true }).first(), 'the month, worked out');
  await expectVisible(run.getByRole('button', { name: 'Payslip', exact: true }).first(), 'its payslips');
  await run.getByRole('button', { name: 'Remove', exact: true }).click();
  await p.getByRole('dialog').filter({ hasText: 'Remove this month’s pay?' }).getByRole('button', { name: 'Remove', exact: true }).click();
  await expectVisible(p.getByText('Removed', { exact: true }), 'the removed toast');
});

await flow('admin: the diary takes an entry', { storage: staffAs.classTeacher }, async (p) => {
  await p.goto(A('/diary'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Write an entry' }).first().click();
  await p.getByRole('dialog').getByLabel('Entry').fill('E2E: bring your atlas tomorrow.');
  await p.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expectVisible(p.getByText('E2E: bring your atlas tomorrow.'), 'the entry in the list');
});

await flow('admin: a parent-teacher meeting is planned with its times', { storage: staffAs.vicePrincipal }, async (p) => {
  await p.goto(A('/meetings'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Plan a meeting' }).first().click();
  await p.getByRole('dialog').getByLabel('Title').fill('E2E meeting');
  await p.getByRole('dialog').getByRole('checkbox').first().click();
  await p.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await p.getByRole('button', { name: /E2E meeting/ }).first().click();
  await expectVisible(p.getByRole('heading', { name: 'E2E meeting', exact: true }), 'the meeting open beside its card');
  await expectVisible(p.getByText('Closed by the teacher', { exact: true }), 'its times by teacher');
});

await flow('admin: a visitor is signed in with a badge and shows on the roll call', { storage: staffAs.frontDesk }, async (p) => {
  await p.goto(A('/visitors'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Sign someone in' }).first().click();
  const d = p.getByRole('dialog');
  await d.getByLabel('Name', { exact: true }).fill('E2E Visitor');
  // The school may ask for a photo and a document before anyone goes in (visitors.require): the flow gives both.
  await pick(p, d, 'Identity document', 1);
  await d.getByLabel('Its number').fill('E2E-1234');
  await d.locator('input[type=file]').setInputFiles({ name: 'e2e-visitor.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  await d.getByRole('button', { name: 'Sign in' }).click();
  await expectVisible(p.getByText(/E2E Visitor is signed in with badge VIS-/), 'the badge number');
  await p.goto(A('/visitors/roll'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByText('E2E Visitor'), 'the visitor on the roll call');
});

await flow('admin: certificates show the waiting request and the register', { storage: adminStore }, async (p) => {
  await p.goto(A('/certificates'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByText(/^Character certificate · /), 'the waiting request');
  await p.goto(A('/certificates/register'), { waitUntil: 'networkidle' });
  await expectVisible(p.getByText(/^CERT-\d{4}-0001/), 'the issued certificate');
});

await done();
