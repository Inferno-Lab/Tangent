#!/usr/bin/env node
// Signs the app's people in once, as the app does (client "mobile", as each role signs in: app.signIn;
// every code from the Test inbox), and writes their sessions for the app's tests: .tangent-data/app-sessions.json.
// The app's tests then share these sessions instead of each sending codes (five a person in fifteen minutes). Only the access
// token is kept: a refresh token shared by test files running side by side would be replayed, and the school ends all of them.
// Run after tools/dev-reset.sh and right before `flutter test` (an access token lasts fifteen minutes).
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { API, SCHOOL, call, familySignIn, manifest, staffSignIn } from './session.mjs';

const { people } = manifest();
// A student signs in on their own app account, which the office gives them (Students → On the app) with a phone of their own.
const studentPhone = '+919811100001';
async function studentSession() {
  try {
    return await familySignIn(SCHOOL, { ...people.student, phone: studentPhone }, 'mobile', 'student', { fresh: true });
  } catch {
    // Not on the app yet (a fresh dev-reset): the office gives the student their account once, then they sign in.
    const office = await staffSignIn(SCHOOL, people.office);
    const [own] = (await call(`/v1/students?query=${encodeURIComponent(people.student.admissionNo)}`, { token: office.accessToken, school: SCHOOL })).items ?? [];
    await call(`/v1/students/${own.id}/app-account`, { body: { phone: studentPhone }, token: office.accessToken, school: SCHOOL });
    return familySignIn(SCHOOL, { ...people.student, phone: studentPhone }, 'mobile', 'student', { fresh: true });
  }
}
const sessions = {
  api: API, school: SCHOOL, people,
  parent: await familySignIn(SCHOOL, people.parentOfTwo, 'mobile', 'parent', { fresh: true }),
  teacher: await staffSignIn(SCHOOL, people.classTeacher, { client: 'mobile', fresh: true }),
  driver: await staffSignIn(SCHOOL, people.driver, { client: 'mobile', fresh: true }),
  student: await studentSession(),
  // The principal, for what a test needs the school's office to set up first (an open exam, a notice).
  admin: await staffSignIn(SCHOOL, people.principal),
  // The people whose job it is, for setup that is not the principal's (docs/roles-and-flows.md): a fee billed, an exam put in.
  accountant: await staffSignIn(SCHOOL, people.accountant),
  examsOfficer: await staffSignIn(SCHOOL, people.examsOfficer),
};
const dir = fileURLToPath(new URL('../../.tangent-data/', import.meta.url));
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}app-sessions.json`, JSON.stringify(sessions, null, 1));
console.log(`Signed in the parent, the class teacher, a student, a driver, the principal, the accountant and the exams officer of ${SCHOOL} for the app's tests.`);
