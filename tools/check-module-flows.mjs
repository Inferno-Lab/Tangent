#!/usr/bin/env node
// Proves each module flow in docs/module-flows.html against the local school: the office does the thing the admin does,
// the family's app session is asserted (the live event, where one is sent, and the family route the screen reads), then the
// write is taken back. Writes docs/module-flows.html with the result of this run.
// The API must be up with Sunrise Valley loaded (tools/dev-reset.sh, or a server that has already moved the school in).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from '../packages/db/node_modules/pg/lib/index.js';
import { SCHOOL, call, familySignIn, manifest, staffSignIn } from './dataset/session.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const outFile = fileURLToPath(new URL('../docs/module-flows.html', import.meta.url));
const API = (process.env.API ?? 'http://localhost:4000').replace(/\/$/, '');
const slug = SCHOOL;
const stamp = Date.now().toString(36);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
};
const has = (value, needle) => JSON.stringify(value).includes(needle);
const staffOf = (token) => ({ token: token.accessToken, school: slug });

const env = Object.fromEntries(readFileSync(`${root}.env`, 'utf8').split('\n')
  .filter((l) => l && !l.startsWith('#') && l.includes('='))
  .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }));

let db;
/** The school's own database, for taking back a row the admin has no action to delete (an invoice, a published exam). */
async function schoolDb() {
  if (db) return db;
  const reg = new pg.Client({ connectionString: env.REGISTRY_DATABASE_URL });
  await reg.connect();
  const name = (await reg.query('select db_name from schools where slug = $1', [slug])).rows[0]?.db_name ?? `school_${slug.replace(/-/g, '_')}`;
  await reg.end();
  const url = new URL(env.SHARED_PG_ADMIN_URL ?? env.REGISTRY_DATABASE_URL); // a local .env has only the registry: one server holds both
  url.pathname = `/${name}`;
  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
  return db;
}
const sql = async (q, params) => (await schoolDb()).query(q, params);

/** One live stream, as the app holds GET /v1/f/stream. `wait` hears only events that arrive after it is called. */
function openStream(token) {
  const events = [];
  const waiters = [];
  const ac = new AbortController();
  let failed;
  let opened;
  const ready = new Promise((resolve) => { opened = resolve; });
  const pump = (async () => {
    const res = await fetch(`${API}/v1/f/stream`, {
      headers: { authorization: `Bearer ${token}`, 'x-school': slug, accept: 'text/event-stream' },
      signal: ac.signal,
    });
    if (!res.ok || !res.body) throw new Error(`GET /v1/f/stream: ${res.status}`);
    opened();
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let type = 'message';
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        for (const line of lines) {
          if (line.startsWith('event: ')) type = line.slice(7).trim();
          else if (line.startsWith('data: ')) {
            let data = {};
            try { data = JSON.parse(line.slice(6)); } catch { /* a comment or a partial line */ }
            const e = { type, data };
            events.push(e);
            for (const w of waiters) w(e);
            type = 'message';
          }
        }
      }
    } catch (err) {
      if (err.name !== 'AbortError') failed = err;
    }
  })();
  pump.catch((err) => { failed = err; opened(); });
  return {
    ready,
    wait(pred, ms = 12000) {
      const start = events.length;
      const heard = new Promise((resolve, reject) => {
        const timer = setTimeout(() => { reject(new Error(`No live event arrived within ${ms / 1000}s`)); }, ms);
        const fn = (e) => { if (pred(e)) { clearTimeout(timer); resolve(e); } };
        waiters.push(fn);
        const already = events.slice(start).find(pred);
        if (already) { clearTimeout(timer); resolve(already); }
        if (failed) { clearTimeout(timer); reject(failed); }
      });
      heard.catch(() => undefined); // a flow that stopped before awaiting it must not end the whole run
      return heard;
    },
    close() { ac.abort(); },
  };
}

const people = manifest().people;
const principal = await staffSignIn(slug, people.principal);
const parentSession = await familySignIn(slug, people.parentOfTwo, 'mobile', 'parent');
const staff = staffOf(principal);
const parent = staffOf(parentSession);
const stream = openStream(parent.token);
const child = people.parentOfTwo.children[0];
const student = await call(`/v1/students?query=${encodeURIComponent(child.admissionNo)}&limit=5`, staff);
const stu = student.items.find((s) => s.admissionNo === child.admissionNo) ?? student.items[0];
if (!stu) throw new Error(`No student ${child.admissionNo}`);
const detail = await call(`/v1/students/${stu.id}`, staff);
const settings = await call('/v1/settings', staff);
const note = (key) => `event: ${key}`;
/** Chat and live bus are paused for every school until the console lifts the switch. That refusal is the behavior, not a broken route. */
class Paused extends Error {}
const sessions = new Map();
async function actor(person) {
  const key = person.email;
  if (!sessions.has(key)) sessions.set(key, staffOf(await staffSignIn(slug, person)));
  return sessions.get(key);
}

const flows = [
  {
    id: 'students',
    title: 'Students',
    web: 'Admin → Students, by the office (students.write). Saving the address.',
    api: 'PATCH /v1/students/:id',
    tables: 'students (update the address). A new student also inserts guardians, student_guardians and a users row.',
    hears: 'Next open. Editing a record sends no live event. The profile reads again when the screen opens or is pulled to refresh.',
    app: 'The child’s profile. GET /v1/f/students/:id',
    run: async () => {
      const office = await actor(people.office);
      const before = detail.address ?? '';
      const next = `${before} (flow)`.trim().slice(0, 200);
      try {
        await call(`/v1/students/${stu.id}`, { method: 'PATCH', body: { address: next }, ...office });
        const seen = await call(`/v1/f/students/${stu.id}`, parent);
        if (seen.address !== next) throw new Error(`The app still shows “${seen.address ?? ''}”.`);
        return 'The family route returned the address just saved.';
      } finally {
        await call(`/v1/students/${stu.id}`, { method: 'PATCH', body: { address: before }, ...office });
      }
    },
  },
  {
    id: 'attendance',
    title: 'Attendance',
    web: 'Admin → Attendance, by the class teacher (attendance.mark). Saving one child’s mark.',
    api: 'PUT /v1/attendance/day',
    tables: 'attendance_sessions (one row per class, day and part) and attendance_marks (replaced for that register).',
    hears: 'The bell, when the mark becomes absent or late, or is corrected, and the day is today. The notification event reloads the notification list. The attendance screen itself reads again on next open or pull to refresh.',
    app: 'Attendance. GET /v1/f/students/:id/attendance',
    run: async () => {
      const teacher = await actor(people.classTeacher);
      let day;
      // A holiday refuses the save (reading the register does not say so): the family's history is checked instead.
      const shut = async (err) => {
        if (!/closed|not happened/i.test(err.message)) throw err;
        const history = await call(`/v1/f/students/${stu.id}/attendance`, parent);
        if (!Array.isArray(history)) throw new Error('The attendance history did not come back as a list.');
        return `Today is not a school day (${err.message.replace(/^[A-Z]+ [^:]+: /, '')}). The family’s attendance history still loads.`;
      };
      try {
        day = await call(`/v1/attendance/day?classId=${encodeURIComponent(stu.classId)}&date=${today}`, teacher);
      } catch (err) { return shut(err); }
      const mine = day.marks.find((m) => m.studentId === stu.id);
      if (!mine) throw new Error('That child is not on this class register.');
      const statuses = settings.values['attendance.statuses'] ?? [];
      const keyFor = (meaning) => statuses.find((s) => s.meaning === meaning)?.key ?? meaning;
      const away = mine.status === keyFor('absent') || mine.status === 'absent';
      const next = away ? keyFor('present') : keyFor('absent');
      const kept = day.marks.filter((m) => m.status).map((m) => ({ studentId: m.studentId, status: m.studentId === stu.id ? next : m.status }));
      if (!kept.some((m) => m.studentId === stu.id)) kept.push({ studentId: stu.id, status: next });
      const eventKey = away ? 'attendance.corrected' : 'attendance.absent';
      const pending = stream.wait((e) => e.type === 'notification' && e.data.key === eventKey);
      try {
        await call('/v1/attendance/day', { method: 'PUT', body: { classId: stu.classId, date: today, part: day.part, marks: kept }, ...teacher });
      } catch (err) { return shut(err); }
      try {
        await pending;
        const seen = await call(`/v1/f/students/${stu.id}/attendance`, parent);
        const row = seen.find((r) => r.date === today);
        if (!row || (away ? row.status === 'absent' : row.status !== 'absent' && row.status !== 'late')) {
          if (!row || row.status !== (away ? 'present' : 'absent')) throw new Error(`The app shows ${row ? row.status : 'no mark'} for today.`);
        }
        return `The app shows today’s mark, and the live event was ${note(eventKey)}.`;
      } finally {
        const original = day.marks.filter((m) => m.status).map((m) => ({ studentId: m.studentId, status: m.status }));
        if (original.length) await call('/v1/attendance/day', { method: 'PUT', body: { classId: stu.classId, date: today, part: day.part, marks: original }, ...teacher });
        else await sql('delete from attendance_marks where session_id in (select id from attendance_sessions where class_id = $1 and date = $2)', [stu.classId, today])
          .then(() => sql('delete from attendance_sessions where class_id = $1 and date = $2', [stu.classId, today]));
      }
    },
  },
  {
    id: 'fees',
    title: 'Fees and payments',
    web: 'Admin → Students → Assign a fee, by the accountant (fees.collect).',
    api: 'POST /v1/students/assign-fee',
    tables: 'fee_invoices (insert). A payment later inserts payments and notifies fees.receipt.',
    hears: 'Next open. Posting a fee sends no live event. Recording a payment does: the bell gets fees.receipt. The Fees screen reads again on next open or pull to refresh.',
    app: 'Fees. GET /v1/f/students/:id/fees',
    run: async () => {
      const title = `Flow fee ${stamp}`;
      let invoiceId;
      try {
        const accounts = await actor(people.accountant);
        const made = await call('/v1/students/assign-fee', { method: 'POST', body: { ids: [stu.id], head: 'tuition', title, amount: 50, dueOn: addDays(today, 21) }, ...accounts });
        if (!made.created) throw new Error('No invoice was created.');
        const invoices = await call(`/v1/fees/invoices?studentId=${encodeURIComponent(stu.id)}`, staff);
        invoiceId = invoices.find((i) => i.title === title)?.id;
        if (!invoiceId) throw new Error('The office list does not show the new fee.');
        const seen = await call(`/v1/f/students/${stu.id}/fees`, parent);
        if (!seen.installments.some((i) => i.title === title)) throw new Error('The app’s fee list does not show it.');
        return 'The family’s Fees screen returns the fee that was just posted. Posting a fee does not push a live event; a payment does.';
      } finally {
        if (invoiceId) {
          const gone = await sql('delete from fee_invoices where id = $1 and not exists (select 1 from payments where invoice_id = $1)', [invoiceId]);
          if (!gone.rowCount) throw new Error('The check invoice could not be removed.');
        }
      }
    },
  },
  {
    id: 'homework',
    title: 'Homework',
    web: 'Admin → Homework, by the class teacher (homework.write). Set homework.',
    api: 'POST /v1/homework, then DELETE /v1/homework/:id',
    tables: 'homework (insert) and homework_submissions (one empty row per child in the class).',
    hears: 'The bell, live. Setting homework notifies homework.new, and that event reloads the notification list. The homework screen reads again on next open or pull to refresh.',
    app: 'Homework. GET /v1/f/homework/:id and GET /v1/f/classes/:id/homework',
    run: async () => {
      const subjects = await call('/v1/subjects', staff);
      const subject = subjects[0];
      if (!subject) throw new Error('The school has no subjects.');
      const teacher = await actor(people.classTeacher);
      const title = `Flow homework ${stamp}`;
      const pending = stream.wait((e) => e.type === 'notification' && e.data.key === 'homework.new');
      let id;
      try {
        const made = await call('/v1/homework', { method: 'POST', body: { classId: stu.classId, subjectId: subject.id, title, description: 'Read the passage.', dueOn: addDays(today, 7), maxMarks: 20, graded: true, draft: false }, ...teacher });
        id = made.id;
        await pending;
        const seen = await call(`/v1/f/homework/${id}`, parent);
        if (seen.title !== title) throw new Error('The app did not return this homework.');
        return `The app returned “${title}”, and the live event was ${note('homework.new')}.`;
      } finally {
        if (id) await call(`/v1/homework/${id}`, { method: 'DELETE', ...teacher });
      }
    },
  },
  {
    id: 'notices',
    title: 'Notices',
    web: 'Admin → Notices, by the principal (notices.publish). A notice published to the child’s class.',
    api: 'POST /v1/notices, then DELETE /v1/notices/:id',
    tables: 'notices (insert, then deleted_at when it is taken down). Reading one inserts notice_reads.',
    hears: 'The bell, live, and every signed-in app is told at once (the event names the notice). The notice list itself reads again on next open or pull to refresh.',
    app: 'Notices. GET /v1/f/notices',
    run: async () => {
      const cats = settings.values['notices.categories'] ?? [];
      const category = cats[0]?.key ?? 'academic';
      const title = `Flow notice ${stamp}`;
      const pending = stream.wait((e) => e.type === 'notification' && (e.data.notice || e.data.key === 'notice.published'));
      let id;
      try {
        const made = await call('/v1/notices', { method: 'POST', body: { title, body: 'Please read this and then it will be taken down.', audience: 'class', classId: stu.classId, category, publish: true }, ...staff });
        id = made.id;
        const event = await pending;
        const seen = await call('/v1/f/notices', parent);
        if (!seen.some((n) => n.id === id)) throw new Error('The app’s notice list does not include it.');
        return `The notice is on the family’s list, and the live event was ${event.data.notice ? 'notification for that notice' : note(event.data.key)}.`;
      } finally {
        if (id) await call(`/v1/notices/${id}`, { method: 'DELETE', ...staff });
      }
    },
  },
  {
    id: 'exams',
    title: 'Exams and results',
    web: 'Admin → Exams. The class teacher enters the marks (exams.write) and the principal publishes them (exams.publish).',
    api: 'POST /v1/exams, PUT /v1/exams/:id/marks, POST /v1/exams/:id/publish',
    tables: 'exams, exam_subjects, exam_marks, and exam_results once it is published.',
    hears: 'The bell, live, when results are published (exam.results). Until then the app does not show results. The results screen reads again on next open or pull to refresh.',
    app: 'Results. GET /v1/f/students/:id/results',
    run: async () => {
      const subjects = await call('/v1/subjects', staff);
      const teacher = await actor(people.classTeacher);
      const roster = await call(`/v1/students?classId=${encodeURIComponent(stu.classId)}&limit=200`, staff);
      const title = `Flow exam ${stamp}`;
      let id;
      let subjectId;
      try {
        let made;
        let last;
        for (const subject of subjects) {
          try {
            made = await call('/v1/exams', { method: 'POST', body: { name: title, classId: stu.classId, startsOn: addDays(today, 1), endsOn: addDays(today, 1), subjects: [{ subjectId: subject.id, maxMarks: 20 }] }, ...teacher });
            subjectId = subject.id;
            break;
          } catch (err) { last = err; }
        }
        if (!made) throw last ?? new Error('No exam could be created.');
        id = made.id;
        await call(`/v1/exams/${id}/marks`, { method: 'PUT', body: { marks: roster.items.map((s) => ({ studentId: s.id, subjectId, score: null, absent: true })) }, ...teacher });
        const hidden = await call(`/v1/f/students/${stu.id}/results`, parent);
        if (hidden.some((r) => r.examId === id)) throw new Error('Unpublished marks were already on the results screen.');
        const pending = stream.wait((e) => e.type === 'notification' && e.data.key === 'exam.results', 30000);
        await call(`/v1/exams/${id}/publish`, { method: 'POST', ...staff });
        await pending;
        const seen = await call(`/v1/f/students/${stu.id}/results`, parent);
        if (!seen.some((r) => r.examId === id)) throw new Error('The published result is not on the app’s list.');
        return `Publishing sent ${note('exam.results')}, and the app’s results include this exam. It was removed again afterwards.`;
      } finally {
        if (id) {
          await sql('delete from exam_results where exam_id = $1', [id]);
          await sql('delete from exams where id = $1', [id]);
        }
      }
    },
  },
  {
    id: 'timetable',
    title: 'Timetable',
    web: 'Admin → Timetable, by someone who edits it (timetable.edit). A room change is a draft until the principal publishes (timetable.publish).',
    api: 'PATCH /v1/timetable/slots/:id, then POST /v1/timetable/publish',
    tables: 'timetable_slots. The draft room is the room column. Families read published_room through the live_slots view, which publish copies from the draft.',
    hears: 'Next open, after publish. Publish notifies the teachers whose lessons changed (timetable.published), which reloads their bell. Families are not sent that event; their timetable screen shows the published room the next time it opens. This check publishes only when the timetable has no other unpublished edits, then publishes the original room back.',
    app: 'Timetable. GET /v1/f/classes/:id/timetable',
    run: async () => {
      const vice = await actor(people.vicePrincipal);
      const grid = await call(`/v1/timetable?classId=${encodeURIComponent(stu.classId)}`, vice);
      const slot = grid.slots?.[0];
      if (!slot) throw new Error('This class has no lessons.');
      const rooms = await call('/v1/timetable/rooms', vice);
      const room = rooms.find((r) => r && r !== slot.room) ?? (slot.room ? null : 'Lab');
      if (!room) throw new Error('No other room to move this lesson into.');
      const drafts = grid.draftChanges ?? 0;
      let patched = false;
      try {
        await call(`/v1/timetable/slots/${slot.id}`, { method: 'PATCH', body: { room }, ...vice });
        patched = true;
        const before = await call(`/v1/f/classes/${stu.classId}/timetable`, parent);
        if (has(before, room) && room !== slot.room) throw new Error('The app showed a room that had not been published.');
        if (drafts > 0) return `The room is saved as a draft and the app still shows the published timetable. Publishing was skipped: the timetable already had ${drafts} unpublished edits, and publishing would send those too.`;
        const pending = stream.wait((e) => e.type === 'notification' && e.data.key === 'timetable.published').catch(() => undefined);
        await call('/v1/timetable/publish', { method: 'POST', ...staff });
        await pending;
        const seen = await call(`/v1/f/classes/${stu.classId}/timetable`, parent);
        if (!has(seen, room)) throw new Error('The app’s timetable does not show the published room.');
        return 'The draft room was absent from the app, and it appeared after the timetable was published.';
      } finally {
        if (patched) {
          await call(`/v1/timetable/slots/${slot.id}`, { method: 'PATCH', body: { room: slot.room }, ...vice });
          if (drafts === 0) await call('/v1/timetable/publish', { method: 'POST', ...staff });
        }
      }
    },
  },
  {
    id: 'chat',
    title: 'Chat',
    web: 'Admin → Messages, by a teacher (messages.write). New message to the child’s family.',
    api: 'POST /v1/messages, then PATCH /v1/messages/:id to close it',
    tables: 'threads and thread_messages.',
    hears: 'Live, on the conversation, when chat is switched on. chat.message reloads the open chat, and the same send notifies chat.message so the bell updates. Chat is paused for every school until the console lifts kill.chat.',
    app: 'Chat. GET /v1/f/threads/:id/messages',
    run: async () => {
      const teacher = await actor(people.classTeacher);
      const subject = `Flow chat ${stamp}`;
      const body = 'Can you see this in the app?';
      const pending = stream.wait((e) => e.type === 'chat.message');
      pending.catch(() => undefined);
      let id;
      try {
        let thread;
        try {
          thread = await call('/v1/messages', { method: 'POST', body: { studentId: stu.id, subject, body }, ...teacher });
        } catch (err) {
          if (/paused this feature/.test(err.message)) throw new Paused('Chat is paused for every school (kill.chat, set 19 November 2026). The route refuses until the console lifts it on Plans and modules. When it is lifted, this post writes threads and thread_messages and emits chat.message, and the open chat reloads.');
          throw err;
        }
        id = thread.id;
        const event = await pending;
        if (event?.data.threadId !== id) throw new Error('The live event was for a different conversation.');
        const seen = await call(`/v1/f/threads/${id}/messages`, parent);
        if (!has(seen, body)) throw new Error('The app’s conversation does not contain the message.');
        return 'The message is in the family’s conversation, and chat.message arrived on the live stream.';
      } finally {
        if (id) await call(`/v1/messages/${id}`, { method: 'PATCH', body: { status: 'closed' }, ...teacher });
      }
    },
  },
  {
    id: 'transport',
    title: 'Transport and the bus',
    web: 'The driver starts the trip and shares a position. Admin → Transport shows the same route. Live tracking is a feature the console can pause.',
    api: 'POST /v1/f/driver/trips, POST /v1/f/driver/trips/:id/position, POST /v1/f/driver/trips/:id/end',
    tables: 'bus_trips and bus_positions. Who rides which bus is transport_assignments.',
    hears: 'Live, on the bus screen, when live tracking is switched on. bus.trip and bus.position reload it while it is open. Live tracking is paused for every school until the console lifts kill.transport.liveBus.',
    app: 'Transport. GET /v1/f/students/:id/bus',
    run: async () => {
      try {
        await call('/v1/f/driver/trips', { method: 'POST', body: { routeId: 'none', kind: 'morning' }, ...staff });
      } catch (err) {
        if (/paused this feature/.test(err.message)) throw new Paused('Live bus tracking is paused for every school (kill.transport.liveBus, set 19 November 2026). Starting a trip refuses until the console lifts it. When it is lifted, the driver’s phone writes bus_trips and bus_positions and emits bus.trip and bus.position, and the family’s bus screen reloads. The route and who rides it stay available in Admin → Transport.');
        if (!/not found|That route|does not run/i.test(err.message)) throw err;
      }
      const view = await call('/v1/transport', staff);
      const rider = view.riders.find((r) => r.studentId === stu.id && r.routeId) ?? view.riders.find((r) => r.routeId);
      if (!rider?.routeId) throw new Error('No child in this school rides a bus.');
      const route = view.routes.find((r) => r.id === rider.routeId);
      const kind = route?.sessions?.[0] || 'morning';
      let who = parent;
      let busStream = stream;
      let extra;
      if (rider.studentId !== stu.id) {
        const g = (await sql('select g.phone, g.email from guardians g join student_guardians sg on sg.guardian_id = g.id and sg.is_primary where sg.student_id = $1', [rider.studentId])).rows[0];
        if (!g?.phone && !g?.email) throw new Error('That rider’s family has no phone or email to sign in with.');
        const session = await familySignIn(slug, { phone: g.phone, email: g.email }, 'mobile', 'parent');
        who = staffOf(session);
        extra = openStream(session.accessToken);
        busStream = extra;
        await extra.ready;
      }
      let tripId;
      try {
        const started = busStream.wait((e) => e.type === 'bus.trip' && e.data.running === true);
        const trip = await call('/v1/f/driver/trips', { method: 'POST', body: { routeId: rider.routeId, kind }, ...staff });
        tripId = trip.id;
        await started;
        const moved = busStream.wait((e) => e.type === 'bus.position' && e.data.routeId === rider.routeId);
        const stop = route?.stops?.find((s) => s.lat != null) ?? { lat: 12.9716, lng: 77.5946 };
        await call(`/v1/f/driver/trips/${tripId}/position`, { method: 'POST', body: { lat: stop.lat, lng: stop.lng }, ...staff });
        await moved;
        const seen = await call(`/v1/f/students/${rider.studentId}/bus`, who);
        if (!seen?.running) throw new Error('The app does not show the bus as running.');
        return 'The family’s bus screen shows the trip running, and bus.trip and bus.position both arrived.';
      } finally {
        if (tripId) await call(`/v1/f/driver/trips/${tripId}/end`, { method: 'POST', ...staff }).catch(() => undefined);
        extra?.close();
      }
    },
  },
  {
    id: 'gallery',
    title: 'Gallery',
    web: 'Admin → Gallery, by the office (gallery.write). New album, add a photo, Share.',
    api: 'POST /v1/gallery, POST /v1/files, POST /v1/gallery/:id/publish, DELETE /v1/gallery/:id',
    tables: 'gallery_albums and files (kind gallery).',
    hears: 'The bell, live, the first time an album is shared (gallery.album). The gallery screen reads again on next open or pull to refresh. An album that is not shared is absent from the app.',
    app: 'Gallery. GET /v1/f/albums',
    run: async () => {
      const office = await actor(people.office);
      const title = `Flow album ${stamp}`;
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
      let id;
      try {
        const album = await call('/v1/gallery', { method: 'POST', body: { title, classId: stu.classId }, ...office });
        id = album.id;
        const hidden = await call('/v1/f/albums', parent);
        if (hidden.some((a) => a.id === id)) throw new Error('An unshared album was already on the app.');
        const up = await call('/v1/files', { method: 'POST', body: { kind: 'gallery', ownerId: id, name: 'dot.png', mime: 'image/png', bytes: png.length }, ...office });
        const put = await fetch(up.upload.url, { method: up.upload.method, headers: up.upload.headers, body: png });
        if (!put.ok) throw new Error(`The photo upload was refused (${put.status}).`);
        await call(`/v1/files/${up.fileId}/done`, { method: 'POST', ...office });
        const pending = stream.wait((e) => e.type === 'notification' && e.data.key === 'gallery.album');
        await call(`/v1/gallery/${id}/publish`, { method: 'POST', body: { published: true }, ...office });
        await pending;
        const seen = await call('/v1/f/albums', parent);
        if (!seen.some((a) => a.id === id)) throw new Error('The shared album is not on the app.');
        return `The album is on the family’s gallery, and the live event was ${note('gallery.album')}.`;
      } finally {
        if (id) await call(`/v1/gallery/${id}`, { method: 'DELETE', ...office }).catch(() => undefined);
      }
    },
  },
  {
    id: 'events',
    title: 'Events',
    web: 'Admin → Events, by the office (events.write). A new event for the child’s class.',
    api: 'POST /v1/events, then DELETE /v1/events/:id',
    tables: 'events. A reply later inserts event_rsvps.',
    hears: 'The bell, live (event.created). Taking it down notifies event.cancelled. The events screen reads again on next open or pull to refresh.',
    app: 'Events. GET /v1/f/events',
    run: async () => {
      const office = await actor(people.office);
      const title = `Flow event ${stamp}`;
      const pending = stream.wait((e) => e.type === 'notification' && e.data.key === 'event.created');
      let id;
      try {
        const made = await call('/v1/events', { method: 'POST', body: { title, startsAt: `${addDays(today, 12)}T09:00:00+05:30`, kind: 'event', venue: 'Hall', audience: 'class', classId: stu.classId, needsRsvp: false }, ...office });
        id = made.id;
        await pending;
        const seen = await call('/v1/f/events', parent);
        if (!seen.some((e) => e.id === id)) throw new Error('The app’s event list does not include it.');
        return `The event is on the family’s list, and the live event was ${note('event.created')}.`;
      } finally {
        if (id) await call(`/v1/events/${id}`, { method: 'DELETE', ...office });
      }
    },
  },
  {
    id: 'leave',
    title: 'Leave and approvals',
    web: 'The family asks in the app. Admin → Approvals shows it, and the class’s leave list shows it. The family withdraws it.',
    api: 'POST /v1/f/leave, GET /v1/approvals, POST /v1/f/leave/:id/withdraw',
    tables: 'approvals (kind leave). Deciding one later updates the same row.',
    hears: 'The person the school’s steps name is told (approval.new) and their bell reloads. The family’s Leave screen reads again on next open. This check confirms the request is on both screens, then withdraws it.',
    app: 'Leave. GET /v1/f/students/:id/leave',
    run: async () => {
      const from = addDays(today, 40);
      let id;
      try {
        const made = await call('/v1/f/leave', { method: 'POST', body: { studentId: stu.id, from, to: from, reason: 'unwell' }, ...parent });
        id = made.id;
        const mine = await call(`/v1/f/students/${stu.id}/leave`, parent);
        if (!has(mine, id)) throw new Error('The family’s leave list does not show the request.');
        const waiting = await call('/v1/approvals?view=waiting&kind=leave', staff);
        const inClass = await call(`/v1/f/classes/${stu.classId}/leave`, staff);
        if (!has(waiting, id) && !has(inClass, id)) throw new Error('Neither Approvals nor the class leave list shows the request.');
        return 'The request is on the family’s Leave screen and on the office’s waiting list. It was then withdrawn.';
      } finally {
        if (id) await call(`/v1/f/leave/${id}/withdraw`, { method: 'POST', ...parent }).catch(() => undefined);
      }
    },
  },
  {
    id: 'settings',
    title: 'Settings and the app’s configuration',
    web: 'Admin → Profile → The school → Tagline.',
    api: 'PATCH /v1/settings',
    tables: 'settings (upsert) and meta (settings.version). The change is also written to the registry’s settings history.',
    hears: 'The server tells every signed-in app with a config event. The app does not listen for that event: it reloads GET /v1/config when it comes back to the front. This check confirms the event is sent and that the route the app reads already has the new tagline.',
    app: 'The shell, on resume. GET /v1/config',
    run: async () => {
      const before = settings.values['school.tagline'] ?? '';
      const next = `Flow ${stamp}`.slice(0, 120);
      const version = () => call('/v1/settings', staff).then((s) => s.version);
      try {
        const pending = stream.wait((e) => e.type === 'config');
        await call('/v1/settings', { method: 'PATCH', body: { expectedVersion: await version(), changes: { 'school.tagline': next }, note: 'Flow check' }, ...staff });
        await pending;
        const cfg = await call('/v1/config', parent);
        if (cfg.school?.tagline !== next) throw new Error(`The app config still says “${cfg.school?.tagline ?? ''}”.`);
        return 'The config event arrived, and GET /v1/config (what the app loads on resume) has the new tagline.';
      } finally {
        await call('/v1/settings', { method: 'PATCH', body: { expectedVersion: await version(), changes: { 'school.tagline': before }, note: 'Flow check restored' }, ...staff });
      }
    },
  },
];

await stream.ready;
const results = [];
for (const flow of flows) {
  process.stdout.write(`▸ ${flow.title}\n`);
  try {
    const detail = await flow.run();
    results.push({ ...flow, ok: true, paused: false, detail });
    console.log(`  ✓ ${detail}`);
  } catch (err) {
    const paused = err instanceof Paused;
    results.push({ ...flow, ok: paused, paused, detail: err.message });
    console.error(`  ${paused ? '–' : '✗'} ${err.message}`);
  }
}
stream.close();
await db?.end().catch(() => undefined);

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const when = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', dateStyle: 'long', timeStyle: 'short' });
const passed = results.filter((r) => r.ok && !r.paused).length;
const pausedN = results.filter((r) => r.paused).length;
const failedN = results.filter((r) => !r.ok).length;
const mark = (r) => r.paused ? 'Paused' : r.ok ? 'Passed' : 'Failed';
const tone = (r) => r.paused ? 'paused' : r.ok ? 'ok' : 'bad';
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>How a change in the office reaches the app</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; }
  body { font: 17px/1.5 Palatino, "Palatino Linotype", "Iowan Old Style", Georgia, serif; color: #1c1917; background: #f6f3ee; }
  .shell { display: grid; grid-template-columns: 250px minmax(0, 1fr); height: 100%; }
  nav { background: #1c1917; color: #f6f3ee; overflow: auto; padding: 22px 14px 40px; }
  nav .mark { font-family: ui-sans-serif, system-ui, sans-serif; font-size: 12px; letter-spacing: .14em; text-transform: uppercase; color: #a8a29e; margin: 0 8px 14px; }
  nav a { display: block; color: inherit; text-decoration: none; padding: 7px 10px; border-radius: 8px; font-family: ui-sans-serif, system-ui, sans-serif; font-size: 14px; }
  nav a small { display: block; color: #a8a29e; font-size: 11px; }
  nav a.active { background: #44403c; }
  header.top { position: sticky; top: 0; background: #f6f3ee; padding: 22px 36px 12px; border-bottom: 1px solid #e7e5e4; z-index: 1; }
  header.top h1 { font-size: 28px; line-height: 1.2; margin: 0 0 6px; font-weight: 600; }
  header.top p { margin: 0; color: #57534e; max-width: 68ch; }
  main { overflow: auto; }
  .wrap { padding: 8px 36px 72px; max-width: 980px; }
  section { padding: 26px 0; border-bottom: 1px solid #e7e5e4; }
  section h2 { margin: 0 0 8px; font-size: 24px; }
  .badge { font-family: ui-sans-serif, system-ui, sans-serif; font-size: 12px; font-weight: 650; letter-spacing: .04em; text-transform: uppercase; padding: 3px 8px; border-radius: 999px; vertical-align: 3px; margin-left: 8px; }
  .ok { background: #dcfce7; color: #166534; }
  .paused { background: #fef3c7; color: #92400e; }
  .bad { background: #fee2e2; color: #991b1b; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; font-family: ui-sans-serif, system-ui, sans-serif; font-size: 14.5px; line-height: 1.45; }
  th { text-align: left; width: 9.5rem; color: #78716c; font-weight: 600; vertical-align: top; padding: 7px 12px 7px 0; }
  td { padding: 7px 0; vertical-align: top; }
  .result { background: #fff; border: 1px solid #e7e5e4; border-radius: 12px; padding: 12px 14px; margin-top: 8px; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .86em; }
  ol.paths { padding-left: 1.2rem; }
  ol.paths li { margin: 6px 0; }
  @media (max-width: 800px) {
    .shell { grid-template-columns: 1fr; height: auto; }
    nav { position: static; }
    main { overflow: visible; }
  }
</style>
</head>
<body>
<div class="shell">
<nav>
  <p class="mark">Modules</p>
  ${results.map((r) => `<a href="#${r.id}"><small>${mark(r)}</small>${esc(r.title)}</a>`).join('\n  ')}
</nav>
<div>
<header class="top">
  <h1>How a change in the office reaches the app</h1>
  <p>Checked against Sunrise Valley on ${esc(when)} (India). ${passed} passed, ${pausedN} paused by Tangent, ${failedN} failed. Each one was done through the same routes the admin and the app use, then taken back.</p>
</header>
<main>
<div class="wrap">
<section id="how">
  <h2>The three ways a change arrives</h2>
  <ol class="paths">
    <li><b>Live, on the screen that is open.</b> The API calls <code>pg_notify</code> on the school’s own database (<code>tangent_live</code>). Every server holding a phone’s stream writes it out as server-sent events on <code>GET /v1/f/stream</code>. Chat reloads on <code>chat.message</code>, <code>chat.typing</code> and <code>chat.read</code>. The bus screen reloads on <code>bus.trip</code> and <code>bus.position</code>.</li>
    <li><b>The bell, at once.</b> A message the school sends (<code>homework.new</code>, <code>notice.published</code>, <code>exam.results</code>, and the others) emits <code>notification</code>. The notification list reloads straight away. The screen that message is about — homework, notices, results, fees — loads again the next time it is opened or pulled to refresh.</li>
    <li><b>The next open, or when the app comes to the front.</b> A change with no event (a student’s address, a lesson’s room, a fee just posted) is there the next time that screen reads. Settings are the odd one: the server does emit <code>config</code>, and the app reloads <code>GET /v1/config</code> when it comes back to the front, which is what lays the app out. It does not apply that event while it stays open.</li>
  </ol>
</section>
${results.map((r) => `<section id="${r.id}">
  <h2>${esc(r.title)} <span class="badge ${tone(r)}">${mark(r)}</span></h2>
  <table>
    <tr><th>In the office</th><td>${esc(r.web)}</td></tr>
    <tr><th>The route</th><td><code>${esc(r.api)}</code></td></tr>
    <tr><th>What is stored</th><td>${esc(r.tables)}</td></tr>
    <tr><th>How the app hears</th><td>${esc(r.hears)}</td></tr>
    <tr><th>In the app</th><td>${esc(r.app)}</td></tr>
  </table>
  <div class="result"><b>${r.paused ? 'Paused.' : r.ok ? 'Checked.' : 'Not passing.'}</b> ${esc(r.detail)}</div>
</section>`).join('\n')}
</div>
</main>
</div>
</div>
<script>
  const links = [...document.querySelectorAll('nav a')];
  const main = document.querySelector('main');
  function mark() {
    let current = links[0];
    for (const a of links) {
      const el = document.getElementById(a.getAttribute('href').slice(1));
      if (el && el.getBoundingClientRect().top < 120) current = a;
    }
    for (const a of links) a.classList.toggle('active', a === current);
  }
  main.addEventListener('scroll', mark, { passive: true });
  mark();
</script>
</body>
</html>
`;
writeFileSync(outFile, html);
console.log(`\n${passed} passed, ${pausedN} paused, ${failedN} failed. Wrote ${outFile}`);
if (failedN) process.exit(1);
