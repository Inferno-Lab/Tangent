#!/usr/bin/env node
// The preschool's office at work in the admin (Little Lanterns, tools/dataset/preschool.mjs): what a preschool has that a school
// does not, and what it leaves out. Run after `tools/dev-reset.sh` (it changes the school's data): node tools/e2e-preschool.mjs [outDir]
process.env.SCHOOL ??= 'little-lanterns';
const { PHOTO, expectVisible, flows, pick } = await import('./lib/flow.mjs');
const { API, adminKey, authenticatorCode, consoleKey, call, liveToken, manifest, staffSignIn, familySignIn, STAFF_PASSWORD } = await import('./dataset/session.mjs');

const ADMIN = process.env.ADMIN ?? 'http://127.0.0.1:5173';
const slug = process.env.SCHOOL;
const { people } = manifest();
const { flow, done } = await flows(process.argv[2] ?? 'e2e-shots');
const A = (path) => `${ADMIN}/s/${slug}${path}`;
const office = await adminKey(), { key: consoleStore, school: schoolId } = await consoleKey();
const CONSOLE = process.env.CONSOLE ?? 'http://127.0.0.1:5174';
const as = (token) => ({ token, school: slug });
// Which of the family's two children the dataset asked for is the family API's order: the surname finds either.
const family = people.parentOfTwo.children[0].name.split(' ').at(-1);
/** The picture in [at] has loaded, not only its place: one below the fold loads once it is scrolled to. */
const drawn = async (p, at) => {
  await at.scrollIntoViewIfNeeded({ timeout: 10_000 });
  await p.waitForFunction((i) => i.complete && i.naturalWidth > 0, await at.locator('img').elementHandle({ timeout: 10_000 }), { timeout: 10_000 });
};
const stamp = Date.now().toString(36).slice(-4);

await flow('preschool: the menu holds what a preschool runs and nothing of exams, homework or a timetable', { storage: office }, async (p) => {
  await p.goto(A('/'), { waitUntil: 'networkidle' });
  const menu = p.getByRole('navigation').first();
  for (const has of ['Syllabus', 'Daily report', 'Progress cards', 'Health', 'Daycare', 'Menu', 'Stock', 'Inspection folder', 'Gallery', 'Transport']) await expectVisible(menu.getByRole('link', { name: has, exact: true }), `${has} in the menu`);
  for (const not of ['Exams', 'Homework', 'Timetable', 'Library', 'Payroll', 'Messages']) if (await menu.getByRole('link', { name: not, exact: true }).count()) throw new Error(`the menu shows ${not}`);
});

await flow('preschool: a teacher’s sign-in on the web is told to use the app', {}, async (p) => {
  await p.goto(A('/login'), { waitUntil: 'networkidle' });
  await expectVisible(p.locator('.pnl.blocks'), 'a preschool’s picture, its building blocks');
  await p.getByLabel('Email or phone number').fill(people.otherTeacher.email);
  await p.locator('#lg-pw').fill(STAFF_PASSWORD);
  await p.getByRole('button', { name: /^Sign in/ }).click();
  await expectVisible(p.getByText(/works in the school’s app/), 'where a teacher works');
});

await flow('preschool: the roll is present or absent, and there is no seating plan', { storage: office }, async (p) => {
  await p.goto(A('/attendance'), { waitUntil: 'networkidle' });
  const marks = p.getByRole('group', { name: /^Attendance for/ }).first();
  await expectVisible(marks, 'the roll');
  const words = await marks.getByRole('button').allTextContents();
  if (words.length !== 2) throw new Error(`the roll offers ${words.join(', ')}`);
  if (await p.getByText(/seating/i).count()) throw new Error('the page offers a seating plan');
});

await flow('preschool: an enquiry becomes an enrolled child in one step, with the form and the papers the school asks for', { storage: office }, async (p) => {
  const name = `Tiny Zed ${stamp}`;
  await p.goto(A('/admissions'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'New enquiry' }).click();
  await p.getByLabel('Child’s name').fill(name);
  await p.getByLabel('Guardian’s name').fill('Zed Parent');
  await p.getByLabel('Phone').fill('+91 98000 55511');
  await p.getByRole('button', { name: 'Add enquiry' }).click();
  await expectVisible(p.getByText('Enquiry added.'), 'the added toast');
  await p.getByLabel('Find').fill(name);
  await p.getByRole('button', { name: `Open ${name}` }).first().click();
  const open = p.getByRole('dialog');
  if (await open.getByRole('button', { name: /^Move to (?!Enrolled|Declined)/ }).count()) throw new Error('there is a step between the enquiry and enrolment');
  await open.getByRole('button', { name: /^Enrol/ }).first().click();
  const form = p.getByRole('dialog').last();
  await form.getByLabel(/^Date of birth/).fill('2023-05-06');
  await form.getByLabel(/Birth certificate number/).fill('BC-2023-0099');
  await form.locator('input[type=file]').nth(1).setInputFiles(PHOTO);
  await drawn(p, form.getByRole('button', { name: 'Open photo.png' })); // the paper itself, not its file name
  await form.getByRole('button', { name: /^Enrol/ }).last().click();
  await expectVisible(p.getByText(new RegExp(`${name} is enrolled`)), 'the enrolled toast');
  await p.goto(A('/students'), { waitUntil: 'networkidle' });
  await p.getByLabel('Search students').fill(name);
  await expectVisible(p.getByText(name), 'the child in the list', 10_000);
});

await flow('preschool: a topic is planned, marked done, and the tracker counts it', { storage: office }, async (p) => {
  await p.goto(A('/syllabus'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Add topics' }).click();
  const d = p.getByRole('dialog');
  await pick(p, d, 'Learning area', 1);
  await d.getByLabel(/^Topics/).fill(`Shapes ${stamp}`);
  await d.getByRole('button', { name: 'Add', exact: true }).click();
  const row = p.locator('.rw', { hasText: `Shapes ${stamp}` });
  await expectVisible(row, 'the topic on the plan');
  await row.getByRole('button', { name: 'Mark', exact: true }).click();
  await pick(p, p.getByRole('dialog'), 'State', 'Done');
  await p.getByRole('dialog').locator('input[type=file]').setInputFiles(PHOTO);
  await p.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await expectVisible(row.getByText('Done', { exact: true }), 'the topic done');
  // The photo is a picture on the plan and in the form, not a link with its name; over the form, Escape closes the picture alone.
  await drawn(p, row.getByRole('button', { name: /^Open / }));
  await row.getByRole('button', { name: 'Mark', exact: true }).click();
  await p.getByRole('dialog').getByRole('button', { name: /^Open / }).click();
  await expectVisible(p.getByRole('dialog').nth(1), 'the picture at its full size');
  await drawn(p, p.getByRole('dialog').nth(1));
  await p.keyboard.press('Escape');
  await p.getByRole('dialog').nth(1).waitFor({ state: 'detached', timeout: 5_000 });
  await p.waitForTimeout(500); // longer than a popup takes to fade away
  if (await p.getByRole('dialog').count() !== 1) throw new Error('Escape closed the form under the picture too');
});

await flow('preschool: a family’s medicine and daycare requests are answered, and a child is marked in', { storage: office }, async (p) => {
  await p.goto(A('/health/medicine'), { waitUntil: 'networkidle' });
  const syrup = p.locator('.rw', { hasText: `${family} · Cough syrup` }).first();
  await syrup.getByRole('button', { name: 'Agree' }).click();
  await expectVisible(syrup.getByText('Agreed'), 'the medicine agreed');
  await p.goto(A('/daycare/bookings'), { waitUntil: 'networkidle' });
  const booking = p.locator('.rw', { hasText: family }).filter({ has: p.getByRole('button', { name: 'Agree' }) }).first();
  await booking.getByRole('button', { name: 'Agree' }).click();
  const parent = (await familySignIn(slug, people.parentOfTwo)).accessToken;
  const kids = (await call('/v1/f/me', as(parent))).childIds;
  const read = (await Promise.all(kids.map((id) => call(`/v1/f/health/student/${id}`, as(parent))))).flatMap((h) => h.medicine.map((m) => m.status));
  if (!read.includes('agreed')) throw new Error(`the family reads the medicine as ${read.join(', ') || 'nothing'}`);
});

await flow('preschool: the menu is written, stock is given out, and a paper goes in the inspection folder', { storage: office }, async (p) => {
  await p.goto(A('/menu'), { waitUntil: 'networkidle' });
  await p.locator('.rw').first().getByRole('button', { name: 'Edit' }).click();
  await p.getByRole('dialog').getByLabel('Snack').fill(`Carrot sticks ${stamp}`);
  await p.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await expectVisible(p.getByText(new RegExp(`Carrot sticks ${stamp}`)), 'the snack on the menu');
  await p.goto(A('/inspection'), { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Add a paper' }).first().click();
  const d = p.getByRole('dialog');
  await d.getByLabel(/^Its number/).fill(`REG-${stamp}`);
  await d.getByRole('button', { name: 'Save', exact: true }).click();
  await expectVisible(p.getByText(new RegExp(`REG-${stamp}`)), 'the paper in the folder');
});

await flow('preschool: the office follows the van on the web, and neither a parent nor a teacher sees it', { storage: office }, async (p) => {
  await p.goto(A('/transport/live'), { waitUntil: 'networkidle' });
  // In the school's own word for a bus, on the tab the server names and in the page's own texts.
  await expectVisible(p.getByText('Live van', { exact: true }), 'the live tab');
  await expectVisible(p.getByText('Vans live now'), 'the vans that are out');
  for (const who of [(await familySignIn(slug, people.parentOfOne)).accessToken, (await staffSignIn(slug, people.otherTeacher, { client: 'mobile' })).accessToken]) {
    const cfg = await call('/v1/config', as(who));
    if (cfg.settings['transport.families'] !== 'none') throw new Error('the app shows the van');
  }
  const parent = (await familySignIn(slug, people.parentOfOne)).accessToken;
  const kid = (await call('/v1/f/me', as(parent))).childIds[0];
  const bus = await call(`/v1/f/students/${kid}/bus`, as(parent)).then((x) => x, () => null);
  if (bus?.route) throw new Error('the server tells a parent where the van is');
});

await flow('console: a new preschool starts with its own classes, modules and first post, and rehearses clean', { storage: consoleStore }, async (p) => {
  await p.goto(`${CONSOLE}/onboarding/new`, { waitUntil: 'networkidle' });
  await p.getByRole('radio', { name: /^Preschool/ }).click();
  await p.getByLabel('School name').fill(`Tiny Steps ${stamp}`);
  await pick(p, p, 'Country', 'India');
  await p.getByLabel('Contact name').fill('Asha Rao');
  await p.getByLabel('Phone').fill('98000 55522');
  await p.getByLabel('Email').fill('head@tinysteps.example');
  const next = () => p.getByRole('button', { name: 'Continue', exact: true }).click();
  await next();
  await expectVisible(p.getByRole('radio', { name: /^Preschool/, checked: true }), 'the Preschool plan chosen');
  for (const [name, on] of [['Syllabus', 'true'], ['Daily report', 'true'], ['Exams', 'false'], ['Timetable', 'false']]) {
    const now = await p.getByRole('button', { name: new RegExp(`^${name}`) }).first().getAttribute('aria-pressed');
    if (now !== on) throw new Error(`${name} is ${now === 'true' ? 'on' : 'off'}`);
  }
  await next();
  await expectVisible(p.getByText(/Playgroup, Nursery, LKG.* UKG/), 'the four classes');
  await next(); await next(); await next();
  if (await p.getByLabel('Their post').inputValue() !== 'Centre head') throw new Error('the first admin is not the centre head');
  await p.getByLabel('Name', { exact: true }).fill('Asha Rao');
  await p.getByLabel('Email').fill('asha@tinysteps.example');
  await p.getByLabel('Phone').fill('98000 55523');
  await next(); await next();
  await p.getByRole('button', { name: 'Rehearse' }).click();
  await expectVisible(p.getByText('Rehearsal finished. Nothing was created.'), 'the rehearsal', 30_000);
  if (await p.getByText('Would stop here').count()) throw new Error('a step of the launch would stop');
});

await flow('preschool: the console gives the school another web address, which opens it as the first one still does', { storage: consoleStore }, async (p) => {
  const give = async (name) => {
    await p.goto(`${CONSOLE}/schools/${schoolId}`, { waitUntil: 'networkidle' });
    await p.getByRole('button', { name: 'More' }).click();
    await p.getByRole('menuitem', { name: 'Edit details' }).click();
    await p.getByRole('dialog').getByLabel('Web address').fill(name);
    await p.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  };
  const shows = async (name) => {
    await p.getByRole('dialog').waitFor({ state: 'detached' });
    await p.goto(`${CONSOLE}/schools/${schoolId}/technical`, { waitUntil: 'networkidle' });
    await expectVisible(p.getByText(new RegExp(`/s/${name}$`)), `the address /s/${name}`);
  };
  const web = `lantern-house-${stamp}`;
  await give('sunrise valley');
  await expectVisible(p.getByRole('dialog').getByText(/4 to 32 letters/), 'what an address may be');
  await give(web);
  try {
    await shows(web);
    // Typed with capitals, and signed in there, in a window that has never been here.
    const typed = `${ADMIN}/s/${web.replace('lantern-house', 'Lantern-House')}`, who = people.principal;
    const window_ = await p.context().browser().newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }), a = await window_.newPage();
    await a.goto(`${typed}/login`, { waitUntil: 'networkidle' });
    await a.getByLabel('Email or phone number').fill(who.email);
    await a.locator('#lg-pw').fill(STAFF_PASSWORD);
    await a.getByRole('button', { name: /^Sign in/ }).click();
    await a.getByLabel('6-digit code').fill(await authenticatorCode(`${API}|${slug}|${who.email}`, { channel: 'app' }));
    await a.waitForURL(`${typed}/`, { timeout: 15000 });
    await expectVisible(a.getByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening),/ }), 'the dashboard', 15000);
    await a.goto(A('/login'), { waitUntil: 'networkidle' });
    await expectVisible(a.getByLabel('Email or phone number'), 'the sign-in page at the first address');
    await window_.close();
  } finally {
    await give('');
  }
  await shows(slug);
});

await flow('preschool: a bus moves on the map as its driver’s phone says where it is, and not once the school’s switch is off', { storage: office }, async (p) => {
  const a = as(await liveToken(office));
  const show = async (on) => { await call('/v1/settings', { method: 'PATCH', body: { expectedVersion: (await call('/v1/settings', a)).version, changes: { 'transport.officeLive': on } }, ...a }); };
  const route = (await call('/v1/transport', a)).routes.find((r) => r.riders > 0);
  const trip = await call('/v1/f/driver/trips', { body: { routeId: route.id, kind: route.sessions[0] ?? 'morning' }, ...a });
  // The phone's own line, as the app opens it.
  const phone = new WebSocket(`${API.replace('http', 'ws')}/v1/live`);
  await new Promise((ok, no) => { phone.onopen = ok; phone.onerror = () => no(new Error('the live line did not open')); });
  phone.send(JSON.stringify({ type: 'hello', school: slug, token: a.token }));
  const drive = (lat) => new Promise((ok, no) => { phone.onmessage = (e) => (JSON.parse(e.data).status === 200 ? ok() : no(new Error(`the position was answered ${e.data}`))); phone.send(JSON.stringify({ type: 'position', trip: trip.id, lat, lng: 73.8567 })); });
  try {
    await drive(18.5204);
    const ready = new Promise((ok) => p.on('websocket', (ws) => { if (ws.url().endsWith('/v1/live')) ws.on('framereceived', ok); }));
    await p.goto(A('/transport/live'), { waitUntil: 'networkidle' });
    await Promise.race([ready, p.waitForTimeout(8000).then(() => { throw new Error('the page’s live line did not open'); })]);
    const card = p.locator('.card').filter({ has: p.getByRole('heading', { name: route.name, exact: true }) });
    await expectVisible(card.locator('.busmap .bus'), 'the bus on the map');
    await expectVisible(card.getByRole('link', { name: '© OpenStreetMap contributors', exact: true }), 'the map’s credit');
    // Sooner than the page's half-minute reload, so it is the live line that moved it.
    const tile = card.locator('.busmap img').first();
    const before = await tile.getAttribute('src');
    await drive(18.6204);
    await p.waitForFunction(([el, was]) => el.getAttribute('src') !== was, [await tile.elementHandle(), before], { timeout: 5000 });
    await card.getByRole('button', { name: 'Zoom out', exact: true }).click();
    await expectVisible(card.locator('.busmap img[src*="/14/"]'), 'the map one step out');
    await show(false);
    await p.reload({ waitUntil: 'networkidle' });
    await expectVisible(card.getByText(/running/i), 'the trip, still shown');
    if (await p.locator('.busmap').count() || await p.getByText('Last seen').count() || await p.getByText('Buses live now').count()) throw new Error('where the bus is shows with the switch off');
  } finally {
    await show(true);
    phone.close();
    await call(`/v1/f/driver/trips/${trip.id}/end`, { body: {}, ...a });
  }
});

await done();
