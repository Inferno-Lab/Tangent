#!/usr/bin/env node
// Moves the dataset's school into a running Tangent through its real doors, as onboarding would: the console's new-school
// wizard (a school started for an import), its configuration, every file through the console's Migration import, then the
// principal signs in to the admin (the temporary password and the code from the Test inbox), sends the photo and report-card
// zips, and the staff a tester signs in as get the test password (TEST_PASSWORD) through "Forgot it?".
// Used by tools/dev-reset.sh, CI's browser flows and the app's tests.
// Usage: node tools/dataset/load.mjs [--today 2026-11-20]   (API, BOOTSTRAP_EMAIL, BOOTSTRAP_PASSWORD, DEMO_CODE, TEST_PASSWORD from the env)
import { generateSchool } from './school.mjs';
import { asUpload } from './build.mjs';
import { API, STAFF_PASSWORD, authenticatorCode, call, codeIn, consoleSignIn, familySignIn, fromApp, newMessage, saveManifest, setPassword, staffSignIn } from './session.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const today = arg('today', undefined);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

const { manifest, files } = generateSchool({ today });
const s = manifest.school;
const principal = manifest.people.principal;

const { accessToken: ct } = await consoleSignIn();
// The tools read who is who from here (session.mjs).
saveManifest(manifest);
if ((await call(`/console/v1/schools?query=${s.slug}`, { token: ct })).some((x) => x.slug === s.slug)) {
  console.log(`${s.name} already exists.`);
  process.exit(0);
}
const cell = (await call('/console/v1/cells', { token: ct }))[0];
const payload = {
  basics: { name: s.name, shortName: s.shortName, slug: s.slug, board: s.board, address: s.address, city: s.city, contactName: s.contactName, contactPhone: s.contactPhone, contactEmail: s.contactEmail, gstin: '', language: s.language, country: s.country, timezone: s.timezone, locale: s.locale, currency: s.currency },
  plan: { plan: 'premium', modules: manifest.modules, addOns: [], locks: [], students: 1200 },
  branding: { color: s.color, logoText: s.logoText, appName: s.appName, tagline: s.tagline },
  placement: { target: cell.target, cell: cell.key, addressing: 'path', customDomain: '' },
  admin: { name: principal.name, email: principal.email, phone: principal.phone, invite: 'email', roles: ['principal'] },
  data: { start: 'import' },
};
const { message: welcome, result: run } = await newMessage(s.slug, [principal.email], /temporary password/, async () => {
  const r = await call('/console/v1/wizard/launch', { body: { payload }, token: ct });
  console.log(`Setting up ${s.name} (run ${r.id})…`);
  for (;;) {
    await sleep(800);
    const x = await call(`/console/v1/runs/${r.id}`, { token: ct });
    if (x.status === 'succeeded') return r;
    if (x.status === 'failed') throw new Error(`Setup stopped: ${x.steps.find((y) => y.status === 'failed')?.error}`);
  }
});
const id = (await call(`/console/v1/schools?query=${s.slug}`, { token: ct })).find((x) => x.slug === s.slug).id;

// What Tangent sets for the school before its files come in.
const config = await call(`/console/v1/schools/${id}/config`, { token: ct });
await call(`/console/v1/schools/${id}/config`, { method: 'PATCH', body: { expectedVersion: config.version, changes: manifest.settings, note: 'Before moving in' }, token: ct });

for (const f of files.filter((x) => x.kind)) {
  const input = { kind: f.kind, csv: asUpload(f), fileName: f.name };
  const preview = await call(`/console/v1/schools/${id}/import/preview`, { body: input, token: ct });
  const bad = preview.rows.filter((r) => r.errors.length);
  if (preview.missing.length || bad.length) throw new Error(`${f.name}: ${bad.length} rows would be left out, e.g. ${bad.slice(0, 2).map((r) => `line ${r.line}: ${r.errors.join(' ')}`).join(' | ')}${preview.missing.length ? `; no column for ${preview.missing.join(', ')}` : ''}`);
  const done = await call(`/console/v1/schools/${id}/import/commit`, { body: input, token: ct });
  if (done.run) {
    // A big file imports in the background: wait for it.
    for (;;) {
      await sleep(1000);
      const r = (await call(`/console/v1/schools/${id}/import`, { token: ct })).runs.find((x) => x.id === done.run.id);
      if (r?.status === 'done') break;
      if (r?.status === 'failed') throw new Error(`${f.name}: ${r.error}`);
    }
  }
  console.log(`  ${f.name}`);
}

// The principal signs in with the invite's temporary password and a code, sends the zips, then chooses the test password.
const temporary = /temporary password (\S+?)\.?\s/.exec(`${welcome.body} `)[1];
const { message: codeMsg, result: challenge } = await newMessage(s.slug, [principal.email, principal.phone], /sign-in code/, () =>
  call('/v1/auth/login', { body: { identifier: principal.email, password: temporary }, school: s.slug }));
// The principal runs the school, so their first sign-in adds an authenticator (its key is kept in .tangent-data).
const principalCode = fromApp(challenge) ? await authenticatorCode(`${API}|${s.slug}|${principal.email}`, challenge.challenge) : codeIn(codeMsg);
const { accessToken: pt } = await call('/v1/auth/verify', { body: { challengeId: challenge.challenge.challengeId, code: principalCode }, school: s.slug });
for (const f of files.filter((x) => x.upload)) {
  const bytes = Buffer.from(f.content);
  const { fileId, upload } = await call('/v1/files', { body: { kind: 'photo_zip', ownerId: 'school', name: f.name, mime: 'application/zip', bytes: bytes.length }, token: pt, school: s.slug });
  const put = await fetch(upload.url.startsWith('http') ? upload.url : `${API}${upload.url}`, { method: upload.method, headers: upload.headers, body: bytes });
  if (!put.ok) throw new Error(`${f.name}: the upload was refused (${put.status}).`);
  await call(`/v1/files/${fileId}/done`, { method: 'POST', token: pt, school: s.slug });
  await call('/v1/moving-in/photos', { body: { fileId }, token: pt, school: s.slug });
  for (;;) {
    await sleep(1000);
    const r = (await call('/v1/moving-in/photos', { token: pt, school: s.slug }))[0];
    if (r?.status === 'done') { console.log(`  ${f.name}: ${r.matched} of ${r.total} matched`); break; }
    if (r?.status === 'failed') throw new Error(`${f.name}: ${r.error}`);
  }
}
await call('/v1/auth/password', { body: { current: temporary, next: STAFF_PASSWORD }, token: pt, school: s.slug });
// Every member of staff a tester signs in as (manifest.people with an email: one for each starting role).
const staff = Object.entries(manifest.people).filter(([k, p]) => k !== 'principal' && p.email && !p.children && !p.admissionNo).map(([, p]) => p);
for (const p of staff) await setPassword(s.slug, p);
// What the principal sets in the admin once the files are in: the classes the coordinator looks after (a staff record, not a file).
const { coordinator } = manifest.people;
// The principal signs in again (the password change ended the moving-in session).
const head = (await staffSignIn(s.slug, principal, { fresh: true })).accessToken;
if (coordinator?.looksAfter) {
  const [classes, people] = await Promise.all([call('/v1/classes', { token: head, school: s.slug }), call('/v1/staff', { token: head, school: s.slug })]);
  const who = people.find((x) => x.email === coordinator.email);
  await call(`/v1/staff/${who.id}`, { method: 'PATCH', body: { looksAfter: classes.filter((c) => coordinator.looksAfter.includes(c.name)).map((c) => c.id) }, token: head, school: s.slug });
}

// ── A few days of school life after moving in ─────────────────────────────────────────────────────────────────────
// What files do not bring (homework set, the diary, a notice, a family's leave request, a colleague's leave, a visitor
// expected) is done by the person whose job it is, through the API, so every role finds its work on any day. A day the
// school is closed is refused by the server; that step is then left out, never the load.
const day = (n) => new Date(Date.now() + n * 86_400_000 + 330 * 60_000).toISOString().slice(0, 10);
const tryDays = async (from, to, make) => { for (let n = from; n <= to; n++) if (await make(day(n)).then(() => true, () => false)) return day(n); return null; };
const done = [];
{
  const { classTeacher, mathsTeacher, frontDesk, parentOfTwo } = manifest.people;
  const as = (token) => ({ token: token.accessToken, school: s.slug });
  const teacher = await staffSignIn(s.slug, classTeacher);
  const [classes, subjects] = await Promise.all([call('/v1/classes', as(teacher)), call('/v1/subjects', as(teacher))]);
  const cls = (name) => classes.find((c) => c.name === name)?.id;
  const science = subjects.find((x) => x.name === 'Science')?.id;
  if (science && await tryDays(2, 8, (d) => call('/v1/homework', { body: { classId: cls('8 A'), subjectId: science, title: 'Light and shadows: worksheet 4', dueOn: d, maxMarks: 10 }, ...as(teacher) }))) done.push('homework');
  if (science && await tryDays(3, 9, (d) => call('/v1/homework', { body: { classId: cls('8 B'), subjectId: science, title: 'Read chapter 11 and answer questions 1 to 5', dueOn: d }, ...as(teacher) }))) done.push('homework');
  if (await tryDays(0, 0, (d) => call('/v1/f/diary', { body: { classId: cls('8 A'), date: d, kind: 'note', subjectId: null, text: 'Bring a torch and a white sheet for Thursday’s science lab.', fileIds: [] }, ...as(teacher) }))) done.push('diary');
  await call('/v1/notices', { body: { title: 'Annual Day rehearsals', body: 'Rehearsals for Annual Day run after school next week. Children taking part are told by their class teacher.', audience: 'everyone', publish: true }, ...as({ accessToken: head }) })
    .then(() => done.push('notice'), () => undefined);
  const parent = await familySignIn(s.slug, parentOfTwo);
  const me = await call('/v1/f/me', as(parent));
  if (await tryDays(7, 20, (d) => call('/v1/f/leave', { body: { studentId: me.childIds[0], from: d, to: d, reason: 'Family function' }, ...as(parent) }))) done.push('a family’s leave request');
  const maths = await staffSignIn(s.slug, mathsTeacher, { client: 'mobile' });
  if (await tryDays(10, 40, (d) => call('/v1/f/staff/leave', { body: { type: 'casual', from: d, to: d, reason: 'A family wedding', halfDay: null }, ...as(maths) }))) done.push('a colleague’s leave');
  const desk = await staffSignIn(s.slug, frontDesk);
  const host = (await call('/v1/staff', as(desk))).find((x) => x.email === classTeacher.email)?.id ?? null;
  if (await tryDays(1, 10, (d) => call('/v1/visitors', { body: { name: 'Ruth Okafor', phone: '', purpose: 'meeting', hostId: host, expectedOn: d }, ...as(desk) }))) done.push('a visitor expected');
}
console.log(`  School life: ${done.join(', ') || 'nothing (the school is closed these days)'}`);
console.log(`${s.name} has moved in (run ${run.id}): ${manifest.expect.students} students, ${manifest.expect.staff} staff. Staff a tester signs in as use TEST_PASSWORD; families set a password with “Forgot it?” and the code from the console's Test inbox.`);
