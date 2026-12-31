#!/usr/bin/env node
// Moves the dataset's school into a running Tangent through its real doors, as onboarding would: the console's new-school
// wizard (a school started for an import), its configuration, every file through the console's Migration import, then the
// principal signs in to the admin (the temporary password and the code from the Test inbox), sends the photo and report-card
// zips, and the staff a tester signs in as get the test password (TEST_PASSWORD) through "Forgot it?".
// Used by tools/dev-reset.sh, CI's browser flows and the app's tests.
// Usage: node tools/dataset/load.mjs [--today 2026-11-20] [--school little-lanterns]   (the preschool; without it, Sunrise Valley) (API, BOOTSTRAP_EMAIL, BOOTSTRAP_PASSWORD, DEMO_CODE, TEST_PASSWORD from the env)
import { generatePreschool } from './preschool.mjs';
import { generateSchool } from './school.mjs';
import { asUpload } from './build.mjs';
import { placeStops } from './places.mjs';
import { API, STAFF_PASSWORD, authenticatorCode, call, codeIn, consoleSignIn, familySignIn, fromApp, newMessage, saveManifest, setPassword, staffSignIn } from './session.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const today = arg('today', undefined);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

const { manifest, files } = (arg('school', 'sunrise-valley') === 'little-lanterns' ? generatePreschool : generateSchool)({ today });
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
  basics: { schoolType: manifest.type ?? 'school', name: s.name, shortName: s.shortName, slug: s.slug, board: s.board, address: s.address, city: s.city, contactName: s.contactName, contactPhone: s.contactPhone, contactEmail: s.contactEmail, taxNumber: '', language: s.language, country: s.country, timezone: s.timezone, locale: s.locale, currency: s.currency },
  plan: { plan: manifest.plan ?? 'premium', modules: manifest.modules, features: manifest.features ?? {}, addOns: [], locks: [], students: manifest.students ?? 1200 },
  classes: { rows: manifest.classes ?? [] },
  branding: { color: s.color, logoText: s.logoText, appName: s.appName, tagline: s.tagline },
  placement: { target: cell.target, cell: cell.key, customDomain: '' },
  admin: { name: principal.name, email: principal.email, phone: principal.phone, invite: 'email', roles: ['principal'], ...manifest.post },
  data: { start: manifest.start ?? 'import' },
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
if (Object.keys(manifest.settings).length) await call(`/console/v1/schools/${id}/config`, { method: 'PATCH', body: { expectedVersion: config.version, changes: manifest.settings, note: 'Before moving in' }, token: ct });
// The two test schools belong to one owner, so each sees the other under Branches.
await call(`/console/v1/schools/${id}/details`, { method: 'PATCH', body: { contact: { name: s.contactName, phone: s.contactPhone, email: s.contactEmail }, board: s.board, group: 'Tangent test schools' }, token: ct });
// Live tracking of the van is paused for every school; the console lifts it for one that runs it (the preschool's office does).
for (const key of manifest.lift ?? []) await call(`/console/v1/flags/kill.${key}`, { method: 'PUT', body: { enabled: false, schoolId: id, label: 'Lifted for this school' }, token: ct });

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
// What the principal sets in the admin once the files are in: the wing the coordinator looks after (a staff record, not a file).
const { coordinator } = manifest.people;
const preschool = s.slug === 'little-lanterns';
// The principal signs in again (the password change ended the moving-in session).
const head = (await staffSignIn(s.slug, principal, { fresh: true })).accessToken;
if (coordinator?.looksAfter) {
  const who = (await call('/v1/staff', { token: head, school: s.slug })).find((x) => x.email === coordinator.email);
  await call(`/v1/staff/${who.id}`, { method: 'PATCH', body: { looksAfter: [coordinator.looksAfter] }, token: head, school: s.slug });
}
// Whoever looks after the buses puts the stops on the map; a small school's principal does it.
await placeStops({ token: manifest.people.transport ? (await staffSignIn(s.slug, manifest.people.transport)).accessToken : head, school: s.slug });

// ── A few days of school life after moving in ─────────────────────────────────────────────────────────────────────
// What files do not bring (homework set, the diary, a notice, a family's leave request, a colleague's leave, a visitor
// expected) is done by the person whose job it is, through the API, so every role finds its work on any day. A day the
// school is closed is refused by the server; that step is then left out, never the load.
const day = (n) => new Date(Date.now() + n * 86_400_000 + 330 * 60_000).toISOString().slice(0, 10);
const tryDays = async (from, to, make) => { for (let n = from; n <= to; n++) if (await make(day(n)).then(() => true, () => false)) return day(n); return null; };
const done = [];
if (preschool) {
  const { classTeacher, parentOfTwo, parentOfOne } = manifest.people;
  const as = (token) => ({ token: token.accessToken, school: s.slug });
  // A preschool's teachers work in the app: the web admin is the office's.
  const teacher = await staffSignIn(s.slug, classTeacher, { client: 'mobile' });
  const cls = (await call('/v1/classes', as({ accessToken: head }))).find((c) => c.name === classTeacher.class)?.id;
  if (await tryDays(0, 0, (d) => call('/v1/f/diary', { body: { classId: cls, date: d, kind: 'note', subjectId: null, text: 'We are painting leaves this week. Please send an old T-shirt.', fileIds: [] }, ...as(teacher) }))) done.push('a note in the diary');
  await call('/v1/notices', { body: { title: 'Grandparents’ day', body: 'Grandparents are invited for songs and snacks next Friday from 11 am.', audience: 'everyone', publish: true }, ...as({ accessToken: head }) }).then(() => done.push('notice'), () => undefined);
  const parent = await familySignIn(s.slug, parentOfTwo);
  const me = await call('/v1/f/me', as(parent));
  if (await tryDays(7, 20, (d) => call('/v1/f/leave', { body: { studentId: me.childIds[0], from: d, to: d, reason: 'Family function' }, ...as(parent) }))) done.push('a family’s leave request');
  await familySignIn(s.slug, parentOfOne);
  // The preschool's own days: this week's topics, two weeks of reports, a term's progress, health, daycare, the menu and stock.
  const office = as({ accessToken: head }), put = (path, body, who = office) => call(path, { method: 'PUT', body, ...who });
  const [classes, subjects, roll] = await Promise.all([call('/v1/classes', office), call('/v1/subjects', office), call(`/v1/students?classId=${cls}&limit=100`, office)]);
  const kids = roll.items ?? roll, month = [`${day(0).slice(0, 8)}01`, day(20)];
  const areas = { Language: ['The sound of S', 'Rhymes about rain'], Numbers: ['Counting to twenty', 'Big, bigger, biggest'], 'Art and music': ['Leaf prints'], 'Motor skills': ['Walking on a line'] };
  for (const [name, titles] of Object.entries(areas)) {
    await call('/v1/syllabus', { body: { classIds: classes.map((c) => c.id), subjectId: subjects.find((x) => x.name === name).id, titles, unit: 'The rainy season', from: month[0], to: month[1] }, ...office });
  }
  const topics = (await call('/v1/f/syllabus/week', as(teacher))).topics.filter((t) => t.classId === cls);
  if (topics[0]) await call(`/v1/f/syllabus/${topics[0].id}/mark`, { body: { state: 'done', note: 'Everyone brought a word from home.' }, ...as(teacher) });
  done.push('topics');
  let reports = 0;
  for (let n = -14; n <= 0; n++) {
    const rows = kids.map((k, i) => ({ studentId: k.id, values: { meals: ['Ate everything', 'Ate some'][(i + n + 20) % 3 ? 0 : 1], nap: ['Slept well', 'Slept a little', 'Did not sleep'][(i + n + 20) % 3], mood: ['Happy', 'Calm', 'Tired'][(i + n + 20) % 4 % 3], activity: 'Clay animals and a story about a kite' }, ...(i % 4 ? {} : { note: 'Helped a friend with the blocks.' }) }));
    if ([0, 6].includes(new Date(`${day(n)}T00:00:00Z`).getUTCDay())) continue;
    if (await put('/v1/f/daily/class', { classId: cls, date: day(n), rows }, as(teacher)).then(() => call('/v1/f/daily/class/send', { body: { classId: cls, date: day(n) }, ...as(teacher) })).then(() => true, () => false)) reports++;
  }
  if (reports) done.push(`${reports} daily reports`);
  const page = await call(`/v1/progress?classId=${cls}`, office);
  await put('/v1/f/progress/class', { classId: cls, termId: page.termId, rows: kids.map((k, i) => ({ studentId: k.id, ratings: Object.fromEntries(page.skills.map((x, j) => [x.key, page.levels[(i + j) % page.levels.length].key])), remark: 'Curious and kind. Loves a story and asks good questions about it.' })) }, as(teacher));
  await call('/v1/f/progress/notes', { body: { studentId: kids[0].id, on: day(0), skill: page.skills[7].key, text: 'Counted the steps to the garden and back, all eighteen.' }, ...as(teacher) });
  await call('/v1/progress/send', { body: { classId: cls, termId: page.termId }, ...office });
  done.push('progress cards');
  await call('/v1/health/notes', { body: { studentId: kids[1].id, kind: 'allergy', text: 'Peanuts', action: 'Give the syrup in the bag and call the parents.' }, ...office });
  await call('/v1/health/notes', { body: { studentId: me.childIds[0], kind: 'food', text: 'No eggs', action: '' }, ...office });
  await call('/v1/f/health/medicine', { body: { studentId: me.childIds[0], name: 'Cough syrup', dose: '5 ml after the snack', times: ['11:00'], from: day(0), to: day(3), reason: 'A cough since Sunday' }, ...as(parent) });
  await call('/v1/f/health/accidents', { body: { studentId: kids[2].id, at: new Date(Date.now() - 3_600_000).toISOString(), place: 'Playground', what: 'Slipped by the swing and grazed a knee.', done: 'Washed it and put on a plaster.' }, ...as(teacher) });
  await put('/v1/health/checkups', { classId: cls, on: day(0), rows: kids.map((k, i) => ({ studentId: k.id, values: { height: String(98 + i), weight: String(14 + (i % 4)) } })) });
  done.push('health');
  for (const [i, k] of kids.slice(0, 3).entries()) await call('/v1/daycare/bookings', { body: { studentId: k.id, plan: i ? 'half' : 'full', from: month[0], days: ['mon', 'tue', 'wed', 'thu', 'fri'] }, ...office });
  await call('/v1/f/daycare/bookings', { body: { studentId: me.childIds[0], plan: 'half', from: day(1), days: ['mon', 'wed', 'fri'] }, ...as(parent) }).catch(() => undefined);
  const monday = -((new Date(`${day(0)}T00:00:00Z`).getUTCDay() + 6) % 7);
  await put('/v1/menu', { days: [['Poha', 'Dal rice'], ['Banana and milk', 'Vegetable pulao'], ['Upma', 'Roti and potato'], ['Idli', 'Curd rice'], ['Fruit bowl', 'Khichdi']].map(([snack, lunch], i) => ({ date: day(monday + i), meals: { snack, lunch } })) });
  for (const [name, kind, unit, price, lowAt, qty] of [['Activity kit', 'kit', 'sets', 1200, 5, 40], ['Uniform T-shirt', 'uniform', 'pieces', 350, 10, 8], ['Crayons', '', 'boxes', 0, 10, 60]]) {
    const { id: itemId } = [await call('/v1/stock/items', { body: { name, kind, unit, price, lowAt }, ...office })].flat().find((x) => x.name === name);
    await call('/v1/stock/count', { body: { itemId, qty, note: 'Counted at the start of term' }, ...office });
  }
  done.push('daycare, the menu and stock');
} else {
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
  // The modules a school may add to those its files filled: a term's science topics, what a teacher must know, and the store.
  const office = as(await staffSignIn(s.slug, manifest.people.office));
  await call('/v1/syllabus', { body: { classIds: [cls('8 A'), cls('8 B')], subjectId: science, titles: ['Reflection of light', 'The human eye', 'Shadows and eclipses'], unit: 'Light', from: `${day(0).slice(0, 8)}01`, to: day(20) }, ...as(teacher) });
  await call('/v1/health/notes', { body: { studentId: me.childIds[0], kind: 'allergy', text: 'Penicillin', action: 'Tell the hospital and call the parents.' }, ...office });
  for (const [name, kind, unit, price, lowAt, qty] of [['Science notebook', '', 'pieces', 60, 50, 240], ['Tie', 'uniform', 'pieces', 180, 20, 12]]) {
    const { id: itemId } = [await call('/v1/stock/items', { body: { name, kind, unit, price, lowAt }, ...office })].flat().find((x) => x.name === name);
    await call('/v1/stock/count', { body: { itemId, qty, note: 'Counted at the start of term' }, ...office });
  }
  done.push('topics, health and stock');
}
console.log(`  School life: ${done.join(', ') || 'nothing (the school is closed these days)'}`);
console.log(`${s.name} has moved in (run ${run.id}): ${manifest.expect.students} students, ${manifest.expect.staff} staff. Staff a tester signs in as use TEST_PASSWORD; families set a password with “Forgot it?” and the code from the console's Test inbox.`);
