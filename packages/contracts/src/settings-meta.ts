import type { StudentFormField } from './student-form.js';
import type { SettingKey } from './config.js';
import type { TextFormat } from './formats.js';
import { COUNTRIES, LOCALES, ZONES } from './locale.js';
import { localized, LANGUAGE_LIST, languageLabel } from './i18n.js';
import { detailValue, detailWord } from './audit-words.js';
import { fmtDate } from './locale.js';

const regionName = (c: string): string => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) ?? c;
  } catch {
    return c;
  }
};

/** How the console edits a setting. The console builds its Configuration forms from this list, so a new setting needs no new screen. */
export type SettingKind =
  | 'text' | 'textarea' | 'number' | 'ownValues' | 'place' | 'bool' | 'enum' | 'color' | 'time' | 'date' | 'language'
  | 'multi' | 'appRoles' | 'appLayout' | 'appSignIn' | 'notifyRules' | 'templates' | 'classes' | 'logo'
  | 'houses' | 'rows' | 'categories' | 'strings' | 'gradingScale' | 'paymentMethods' | 'attendanceMarks' | 'vocabulary' | 'list' | 'customFields' | 'workflows' | 'reportDefs' | 'taxSplit' | 'addressFormat' | 'gradingSchemes' | 'documentTemplates' | 'admissionStages' | 'timetableCycle' | 'weights' | 'lateRule' | 'reminderDays' | 'hours' | 'libraryTypes' | 'libraryMembers' | 'tripSessions' | 'leaveTypes' | 'certificateTypes';

/** One part of a row of a list setting (kind `rows`), drawn by RowsEditor: a new list needs only its schema and these. */
export interface RowField {
  key: string;
  label: string;
  help?: string;
  example?: string;
  /** grades: from one year group to another; pick: several of the choices; words: short words with commas; rows: a list inside the row. */
  kind: 'text' | 'long' | 'number' | 'bool' | 'enum' | 'date' | 'time' | 'grades' | 'pick' | 'words' | 'rows';
  options?: [value: string, label: string][];
  /** The choices are another setting's list (the kinds of exam), or the school's fee heads. */
  from?: SettingKey | '@feeHeads';
  min?: number;
  max?: number;
  decimals?: true;
  /** What a new row starts with. */
  start?: unknown;
  /** Shown only while another part of the row has one of these values. */
  when?: [key: string, values: string[]];
  /** Its name in the school's other languages is asked for too. */
  named?: true;
  rows?: RowField[];
}

export interface SettingMeta {
  /** One of the school-wide groups, or the key of the module that owns the setting (config-engine's MODULES lists it there too). */
  group: SchoolWideGroup | (string & {});
  label: string;
  help?: string;
  kind: SettingKind;
  options?: [value: string, label: string][];
  min?: number;
  max?: number;
  /** A change needs a second person's approval (in the console for Tangent, in the school's Approvals for the school). */
  risky?: true;
  /** Saved, but nothing acts on it yet: the console hides it unless asked (AGENTS.md: a new setting is marked until it is used). */
  notUsedYet?: true;
  /** A list of categories whose each item can say which roles use it (kind `categories`). */
  byRole?: true;
  /** The parts of each row (kind `rows`). */
  rows?: RowField[];
  /** What the box shows while empty: an example of a value, never a real school's. */
  example?: string;
  /** A shape that depends on the school's country (formats.ts): checked in the box and on the server, with its own example. */
  format?: TextFormat;
  /** Only where the school also has this other module or feature: the admin leaves the setting out without it. */
  with?: string;
}

/**
 * Who changes a setting (docs/one-shot-plan.md §1). The school runs its own day, so every setting is the school's (edited in
 * the admin on the page of the module it changes) except these: the look Tangent builds the app with, and the switches that
 * lock a whole area of the school's data. Tangent can still change any setting for support, and lock one for one school.
 */
export const TANGENT_SETTINGS: readonly SettingKey[] = [
  'brand.color', 'school.country', 'school.currency', 'classes.schoolEdits', 'calendar.schoolEdits', 'timetable.schoolEdits', 'feeStructures.schoolEdits', 'roles.schoolEdits',
  'documents.templates', 'brand.logoFileId', 'documents.signatureFileId', 'homework.handInWith', 'tax.yearStarts', 'fees.taxStatementHeads', 'fees.taxStatementTitle', 'fees.taxStatementNote',
];
/**
 * Whole areas Tangent sets up for the school (the owner's call, 28 November 2026): how people sign in, what the app shows
 * each role, how messages travel and are worded, and the privacy notice. The school asks Tangent to change them.
 */
export const TANGENT_GROUPS: readonly SchoolWideGroup[] = ['Look', 'The app', 'Sign-in and security', 'Privacy', 'Messaging'];
export const settingOwner = (key: string): 'school' | 'tangent' =>
  (TANGENT_SETTINGS as readonly string[]).includes(key) || (TANGENT_GROUPS as readonly string[]).includes(SETTINGS_META[key as SettingKey]?.group ?? '') ? 'tangent' : 'school';

/**
 * Settings where a value Tangent locks is a floor, not a fixed value: the school may only make them stricter (a longer
 * password, a shorter sign-in, keeping records longer, asking for consent). `min`: the school's number may not go below
 * Tangent's; `max`: not above; `on`: once Tangent turns it on, the school cannot turn it off.
 */
export const TIGHTEN: Partial<Record<SettingKey, 'min' | 'max' | 'on'>> = {
  'security.twoFactor': 'on', 'security.staffAuthenticator': 'on', 'security.passwordMinLength': 'min', 'security.webSessionDays': 'max', 'security.appSessionDays': 'max',
  'privacy.retentionMonths': 'min', 'privacy.photoConsent': 'on', 'privacy.consentRequired': 'on', 'privacy.consentAge': 'min',
};

/** Settings that belong to the whole school rather than one module (docs/product-map.md §5). */
export const SETTING_GROUPS = ['School identity', 'Look', 'The app', 'Sign-in and security', 'Privacy', 'Messaging'] as const;
export type SchoolWideGroup = (typeof SETTING_GROUPS)[number];

/** The languages the apps and messages come in: the one list every page offers. */
export const LANGUAGES: [string, string][] = LANGUAGE_LIST.map((l) => [l.code, languageLabel(l.code)]);

/** The parts of the student form a school needs, leaves optional or leaves out. */
const STUDENT_FORM: [StudentFormField, string][] = [['nameLocal', 'Name in the second script'], ['gender', 'Gender'], ['house', 'House'], ['admissionNo', 'Admission number'], ['rollNo', 'Roll number'], ['bloodGroup', 'Blood group'], ['address', 'Address'], ['feeCategory', 'Fee category'], ['photo', 'Photo'], ['guardianRelation', 'How the guardian is related'], ['guardianEmail', 'Guardian’s email'], ['second', 'The other parent']];
export const SETTINGS_META: Record<SettingKey, SettingMeta> = localized({
  'school.name': { group: 'School identity', label: 'School name', kind: 'text', example: 'Riverside International School', help: 'On the sign-in pages, the app, receipts and report cards.' },
  'school.shortName': { group: 'School identity', label: 'Short name', kind: 'text', example: 'Riverside', help: 'Where space is tight: the app’s header, messages.' },
  'school.tagline': { group: 'School identity', label: 'Tagline', kind: 'text', example: 'Curious minds, kind hearts' },
  'school.place': { group: 'School identity', label: 'Town or city', kind: 'text', example: 'Springfield' },
  'school.phone': { group: 'School identity', label: 'Office phone', kind: 'text', format: 'phone', help: 'The app’s Help and the transport page call it.' },
  'school.email': { group: 'School identity', label: 'Office email', kind: 'text', format: 'email', help: 'The app’s Help writes to it.' },
  'school.address': { group: 'School identity', label: 'Address', kind: 'textarea', example: '12 Park Road, Springfield', help: 'On receipts, report cards and the app’s Help.' },
  'school.numbers': { group: 'School identity', label: 'The school’s numbers', kind: 'ownValues', help: 'Its affiliation, registration and government codes, as documents and returns print them. Which numbers are kept is under the school’s own fields.' },
  'school.language': { group: 'School identity', label: 'Default language', kind: 'language', options: LANGUAGES },
  'school.country': { group: 'School identity', label: 'Country', kind: 'enum', options: COUNTRIES.map((c) => [c, regionName(c)]), help: 'Sets the rules that follow the country: tax, IDs, phone numbers, holidays and reports to the government.' },
  'school.timezone': { group: 'School identity', label: 'Time zone', kind: 'enum', options: ZONES.map((z) => [z, z.replace(/_/g, ' ')]), help: 'The school’s “today”: attendance, due dates, reminders and every time shown.' },
  'school.locale': { group: 'School identity', label: 'How dates and numbers are written', kind: 'enum', options: LOCALES, help: 'For example 1,50,000 or 150,000, and 14 Oct or Oct 14.' },
  'school.currency': { group: 'School identity', label: 'Currency', kind: 'text', example: 'EUR', help: 'Fees, fines and receipts. Changing it does not convert amounts already recorded, so Tangent changes it.' },
  'brand.logoText': { group: 'School identity', label: 'Logo letters', kind: 'text', example: 'RS', help: 'One or two letters, until a logo image is uploaded.' },
  'documents.signatureFileId': { group: 'School identity', label: 'The head’s signature', kind: 'logo', help: 'A PNG or JPEG of the signature on a plain background. Printed above the head’s line on certificates and report cards; without one, the line is signed by hand.' },
  'brand.logoFileId': { group: 'School identity', label: 'Logo image', kind: 'logo', help: 'A square PNG or JPEG. Shown in the admin menu, on the sign-in pages, receipts and the app.' },
  'brand.color': { group: 'Look', label: 'Brand colour', kind: 'color', help: 'Every colour of the school’s admin, sign-in pages and app is worked out from this colour’s hue (Tangent Hue), in light, dark and AMOLED. Any colour reads well: the contrast is checked for every hue.' },
  'app.roles': { group: 'The app', label: 'Who uses the app', kind: 'appRoles', help: 'A role that is off cannot sign in to the app and is told to ask the school. Staff always have the admin.' },
  'app.layout': { group: 'The app', label: 'What each role sees', kind: 'appLayout', help: 'For each role: up to three bottom tabs in order of importance (More is always the fourth and holds every other page), the Home cards and the quick buttons, in order. Only what the school’s modules offer that role can be chosen.' },
  'app.signIn': { group: 'The app', label: 'How each role signs in to the app', kind: 'appSignIn', help: 'For each role: its phone, its email or either; a password or a 6-digit PIN; and whether a one-time code is asked after them, or can be used instead. A forgotten or first password or PIN is always set with a code to the phone or email. Easy PINs are refused; ten wrong tries and it must be set again. Staff who run the school still give their authenticator app’s code, as in the admin; the admin on the web keeps its own sign-in (Sign-in and security).' },
  'app.askRole': { group: 'The app', label: 'Always ask who is signing in', kind: 'bool', help: 'The app’s sign-in page shows the roles that use the app (such as Parent, Staff and Driver) to pick from. Off, it asks only when the roles sign in differently. Each person still gets the role of their own phone or email.' },
  'app.splashGround': { group: 'The app', label: 'Splash screen background', kind: 'enum', options: [['school', 'The school’s colour'], ['theme', 'Light (dark on a phone in dark mode)'], ['night', 'Black']], help: 'The first screen of the app: the school’s logo and name, from School identity. A change shows the next time the app opens. Choose the one the logo reads best on.' },
  'app.splashTagline': { group: 'The app', label: 'Tagline on the splash screen', kind: 'bool', help: 'The school’s tagline at the bottom of the splash screen. Nothing shows while the school has none.' },
  'app.splashPoweredBy': { group: 'The app', label: '“Powered by Tangent” on the splash screen', kind: 'bool', help: 'A small line at the very bottom of the splash screen.' },
  'app.languages': { group: 'The app', label: 'Languages offered', kind: 'multi', options: LANGUAGES, help: 'The app’s language choices. Someone who picked one taken away gets the school’s default.' },
  'security.twoFactor': { group: 'Sign-in and security', label: 'Staff confirm sign-in with a code', kind: 'bool', risky: true, help: 'Turning this off weakens every staff account.' },
  'security.staffAuthenticator': { group: 'Sign-in and security', label: 'Staff who run the school use an authenticator app', kind: 'bool', risky: true, help: 'Anyone who can change settings, staff or refunds confirms sign-in with a code from an authenticator app, which someone holding their phone number cannot pass. Turning this off lets a text message do instead.' },
  'security.schoolGivesSecrets': { group: 'Sign-in and security', label: 'The school gives out passwords and PINs', kind: 'bool', risky: true, help: 'For a school with no text messages. The office makes each person’s password or PIN in the admin (Students → On the app, and Staff) and hands it over; Tangent makes the first administrator’s on the Roles tab. No code is sent, so signing in asks for none after the password. People cannot change their password, PIN, phone or email themselves: they are shown how to reach the school.' },
  'security.passwordMinLength': { group: 'Sign-in and security', label: 'Shortest password allowed', kind: 'number', min: 8, max: 64 },
  'security.webSessionDays': { group: 'Sign-in and security', label: 'Admin sign-in lasts (days)', kind: 'number', min: 1, max: 30 },
  'security.appSessionDays': { group: 'Sign-in and security', label: 'App sign-in lasts (days)', kind: 'number', min: 1, max: 90 },
  'documents.templates': { group: 'School identity', label: 'Printed documents', kind: 'documentTemplates', help: 'The layout and wording of receipts and report cards: blocks in order, with {placeholders} the document fills, in each of the school’s languages. Preview shows it with real data.' },
  'privacy.notice': { group: 'Privacy', label: 'Privacy notice', kind: 'textarea', example: 'What the school keeps about each family, why, and how to ask for a copy.', help: 'Shown in the app (Settings → Privacy, and when someone is asked to consent) and behind “Privacy” on the school’s sign-in page. {school} becomes the school’s name.' },
  'privacy.officerName': { group: 'Privacy', label: 'Privacy officer', kind: 'text', example: 'Alex Morgan', help: 'Shown with the privacy notice.' },
  'privacy.officerEmail': { group: 'Privacy', label: 'Privacy officer’s email', kind: 'text', format: 'email' },
  'privacy.officerPhone': { group: 'Privacy', label: 'Privacy officer’s phone', kind: 'text', format: 'phone' },
  'privacy.retentionMonths': { group: 'Privacy', label: 'Keep records of students who left for (months)', kind: 'number', min: 12, max: 120, risky: true, help: 'After this, a leaver’s records are listed for erasure; erasing needs a second person in the console.' },
  'privacy.photoConsent': { group: 'Privacy', label: 'Ask for photo consent', kind: 'bool', help: 'The consent step in the app also asks whether the school may share photos of the child. Families can change the answer in the app at any time.' },
  'privacy.consentAge': { group: 'Privacy', label: 'Students agree for themselves from age', kind: 'number', min: 10, max: 21, help: 'Set from the country’s law. A younger student is covered by their family’s consent; from this age a student signing in to the app is asked too.' },
  'privacy.consentRequired': { group: 'Privacy', label: 'People must consent before using the app', kind: 'bool', help: 'The app shows the privacy notice once after sign-in and records the consent; Moving in counts who has consented.' },
  'notify.rules': { group: 'Messaging', label: 'Which message goes where', kind: 'notifyRules' },
  'notify.quietFrom': { group: 'Messaging', label: 'Quiet hours start', kind: 'time', help: 'Only urgent messages (absence, the bus) go out in quiet hours.' },
  'notify.quietTo': { group: 'Messaging', label: 'Quiet hours end', kind: 'time' },
  'templates.messages': { group: 'Messaging', label: 'Wording of each message', kind: 'templates' },

  // School (the academic year)
  'approvals.inApp': { group: 'school', label: 'Staff answer requests in the app', kind: 'bool', help: 'A class teacher, line manager or anyone a step names sees what waits for them on their Home in the app and answers it there. Off: they answer in the admin (Approvals), where their role lets them.' },
  'reports.registers': { group: 'school', label: 'Registers and the school’s own reports', kind: 'reportDefs', help: 'Each one reads a list the school keeps (students, payments, marks…) and shows the columns chosen, grouped, totalled or laid across as a register.' },
  'approvals.alone': { group: 'school', label: 'Decide your own request when nobody else can', kind: 'bool', risky: true, help: 'For a school with one admin: when nobody else could decide a request, whoever asked decides it with their password, and the activity log says so. Off: it waits for a second person.' },
  'workflows.steps': { group: 'school', label: 'Steps for each kind of request', kind: 'workflows', help: 'Who decides each request, in order. A kind with one step is decided by anyone allowed to; add a step for a second person, a step only above an amount, and what happens when a step waits too long.' },
  'roles.schoolEdits': { group: 'school', label: 'The school makes its own roles and puts its staff in them', kind: 'bool', help: 'Off: only Tangent changes the school’s roles and who is in them. Either way, only permissions the plan includes can be given.' },
  'classes.schoolEdits': { group: 'school', label: 'The school may edit its classes, subjects and periods', kind: 'bool', help: 'Off: only Tangent changes them (Data, or the school asks).' },
  'calendar.weeklyOff': { group: 'school', label: 'Closed every week on', kind: 'multi', options: [['sun', 'Sunday'], ['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday']], help: 'Attendance, the dashboard, fee charts and the app’s calendars skip these days. Holidays are added under Academic year.' },
  'calendar.weeksOffDay': { group: 'school', label: 'Also closed in some weeks on', kind: 'enum', options: [['', 'No such day'], ['sun', 'Sunday'], ['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday']], help: 'A day the school is closed only in some weeks of the month, such as the 2nd and 4th Saturday.' },
  'calendar.weeksOff': { group: 'school', label: 'In these weeks of the month', kind: 'multi', options: [['1', '1st'], ['2', '2nd'], ['3', '3rd'], ['4', '4th'], ['5', '5th'], ['last', 'The last']], help: 'With the day above: closed on, say, the 2nd and 4th of it in every month. Attendance, leave, the timetable and the app skip those days.' },
  'calendar.studentsAway': { group: 'school', label: 'Students stay home on', kind: 'multi', options: [['staff', 'Staff days'], ['ptm', 'Parents’ meeting days'], ['exam', 'Exam days']], help: 'Days of these kinds on the calendar have no roll call and no lessons; staff still come.' },
  'calendar.weekStarts': { group: 'school', label: 'Weeks start on', kind: 'enum', options: [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']], help: 'The first column of every week grid in the admin and the app.' },
  'calendar.schoolEdits': { group: 'school', label: 'The school may edit its terms and holidays', kind: 'bool', help: 'Off: only Tangent changes them.' },
  'dashboard.rollClasses': { group: 'school', label: 'Classes on the dashboard’s roll-call card', kind: 'classes', max: 8 },

  // People
  'vocab.words': { group: 'people', label: 'The school’s words', kind: 'vocabulary', help: 'What the school calls a student, a parent, a class, a term… in each language it uses. Every page, the app and messages use them. Leave a word empty to keep the usual one.' },
  'letters.family': { group: 'people', label: 'Letter to families about the app', kind: 'textarea', example: 'Dear family, {school} now has an app…', help: 'Printed for each family from Students → On the app, with a code that opens the app. Use {school}, {student}, {class}, {guardian}, {phoneEnd}, {link} and {signIn} (how families sign in, as the app is set).' },
  'letters.student': { group: 'people', label: 'Letter to students about the app', kind: 'textarea', example: 'Dear {student}, {school} now has an app…', help: 'Printed for each student when the school uses the app for students. Use {school}, {student}, {class}, {link} and {signIn} (how students sign in, as the app is set).' },
  'students.required': { group: 'people', label: 'What must be filled in for a new student', kind: 'multi', options: STUDENT_FORM, help: 'Checked when a student is added, enrolled or changed. The name, class, date of birth, guardian and their phone are always needed. Your own fields say it for themselves, below.' },
  'students.off': { group: 'people', label: 'What the student form leaves out', kind: 'multi', options: STUDENT_FORM, help: 'Not asked for when a student is added, enrolled or changed, even when chosen above. What was filled in before stays on the record.' },
  'students.documents': { group: 'people', label: 'Documents for each student', kind: 'rows', max: 30, help: 'Asked for when a child is added or enrolled, and listed on their record: upload a photo or a PDF, or tick one you have on paper. A needed one must be there before the child is added.', rows: [
    { key: 'name', label: 'Document', kind: 'text', max: 40, example: 'Birth certificate' },
    { key: 'needed', label: 'Needed', kind: 'bool' },
  ] },
  'students.correctable': { group: 'people', with: 'people.corrections', label: 'What families may ask to correct on their child’s record', kind: 'multi', options: [['name', 'Name'], ['nameLocal', 'Name in the second script'], ['dob', 'Date of birth'], ['bloodGroup', 'Blood group']], help: 'Asked from the app when Corrections from families is on; each one goes through the school’s steps and changes the record once approved.' },
  'people.admissionNumber': { group: 'people', label: 'Admission numbers', kind: 'text', example: 'ADM-{yyyy}-{seq:4}', help: 'For a new student when none is typed in. {yyyy}/{seq:4} gives 2026/0001; ADM-{ay}-{seq} gives ADM-2026-27-1. Tokens: {yyyy} {yy} {mm} {ay} {seq}.' },
  'people.admissionStart': { group: 'people', label: 'First admission number', kind: 'number', min: 1, max: 99_999_999 },
  'fields.custom': { group: 'people', label: 'The school’s own fields', kind: 'customFields', help: 'Fields the school keeps beyond Tangent’s own, on student and staff records: they appear on the forms and the record, in the import and its template. Removing a field hides it; what was written stays.' },
  'people.nameOrder': { group: 'people', label: 'Name order', kind: 'enum', options: [['given-family', 'Given name, then family name'], ['family-given', 'Family name, then given name']], help: 'How a student’s full name is made from the given and family names the office enters.' },
  'people.addressFormat': { group: 'people', label: 'How addresses are written', kind: 'addressFormat', help: 'The parts of an address the forms ask for, in order, under the names people know (PIN code, Postcode, ZIP code). Set from the school’s country.' },
  'lists.genders': { group: 'people', label: 'Genders', kind: 'list', max: 40, help: 'What the office can choose on a student’s record and in an import. Retire one rather than remove it, so records that use it keep their word.' },
  'lists.relationships': { group: 'people', label: 'How guardians are related', kind: 'list', max: 40, help: 'Mother, grandparent, carer…: chosen on each guardian of a student.' },
  'lists.bloodGroups': { group: 'people', label: 'Blood groups', kind: 'list', max: 40 },
  'staff.qualifications': { group: 'people', with: 'people.serviceBook', label: 'Qualifications', kind: 'list', max: 60, help: 'The qualifications a service book records (a teaching degree, an eligibility test).' },
  'staff.documents': { group: 'people', with: 'people.serviceBook', label: 'Documents kept for staff', kind: 'rows', max: 30, help: 'The papers the school keeps for each member of staff, and how many days before one runs out the office and the person are reminded.', rows: [
    { key: 'name', label: 'Document', kind: 'text', example: 'Police verification' },
    { key: 'remindDays', label: 'Remind this many days before', kind: 'number', min: 0, max: 365, start: 30 },
  ] },
  'classes.mediums': { group: 'school', label: 'Mediums of instruction', kind: 'list', max: 12, help: 'The languages the school teaches in, where it has more than one (English, Gujarati, Hindi…). Each class is taught in one: set it on the class. With none, no medium is asked for or shown.' },
  'classes.subjectKinds': { group: 'school', label: 'Kinds of subject', kind: 'list', max: 20, help: 'How the school sorts its subjects (a language, an elective, an activity). Say which kind each is under Subjects; results can then treat each kind its own way.' },
  'year.rollOrder': { group: 'school', label: 'Roll numbers when students move up', kind: 'enum', options: [['keep', 'Keep each student’s number'], ['name', 'Number each class anew by name'], ['girlsFirst', 'Number each class anew, girls first, each by name'], ['boysFirst', 'Number each class anew, boys first, each by name'], ['admissionNo', 'Number each class anew by admission number']], help: 'Done as the promotion runs; undoing it puts the old numbers back.' },
  'classes.wings': { group: 'school', label: 'Wings of the school', kind: 'rows', max: 12, rows: [{ key: 'name', label: 'Wing', kind: 'text', max: 40, example: 'Primary' }, { key: 'grades', label: 'Grades', kind: 'grades', start: [1, 2, 3, 4, 5] }], help: 'Groups of grades under a name (Primary, Middle). A head of a wing sees every class in it, whatever the year.' },
  'people.houses': { group: 'people', label: 'Houses', kind: 'houses', max: 12, help: 'The school’s houses and their colours, if it has them: on student profiles, the roll-call grid and the app. Students are put in a house by import or on their profile.' },
  'admissions.followupKinds': { group: 'people', with: 'people.followups', label: 'What comes next with an enquiry', kind: 'list', max: 16, help: 'The follow-ups the office plans: a call, a visit, a trial class.' },
  'admissions.declineReasons': { group: 'people', label: 'Why a family says no', kind: 'strings', max: 20, help: 'Chosen when an enquiry is closed, and counted under Follow-ups.' },
  'admissions.sources': { group: 'people', label: 'Where enquiries come from', kind: 'strings', max: 16, help: 'The choices on a new enquiry, and how Admissions counts them.' },
  'admissions.stages': { group: 'people', label: 'Admission stages', kind: 'admissionStages', help: 'Every step from the first enquiry to enrolment, in order, each with what it needs: a day (a test or an interview), a score, documents to collect, and whether the family is told. The first and the last are always there, under the names you give them.' },
  'admissions.onlineForm': { group: 'people', label: 'Families can apply online', kind: 'bool', help: 'A page on the school’s address where a family applies; the application lands in the first stage, with how they found the school as “Website”.' },
  'admissions.applicationFee': { group: 'people', label: 'Application fee (in the school’s currency)', kind: 'number', min: 0, max: 100_000, help: 'Paid online after a family applies, when the school takes payments online; otherwise the office marks it paid. 0: no fee.' },
  'admissions.acceptDays': { group: 'people', label: 'Days a family has to accept an offer', kind: 'number', min: 0, max: 90, help: 'Counted from the day a seat is offered; the board shows offers not accepted in time. 0: no deadline.' },
  'admissions.ageCutoff': { group: 'people', label: 'Age is counted on', kind: 'text', example: '03-31', help: 'Month and day, like 03-31 for 31 March, in the year the admission year starts. Empty: ages are not checked.' },
  'admissions.ageRules': { group: 'people', label: 'Age for each grade', kind: 'rows', max: 30, help: 'The age a child must be on that day. Over a range of grades it steps up a year a grade. An online application outside it is refused; the office sees a warning.', rows: [
    { key: 'grades', label: 'Grades', kind: 'grades', start: [1] },
    { key: 'minYears', label: 'At least (years)', kind: 'number', min: 0, max: 25, decimals: true, start: 6 },
    { key: 'maxYears', label: 'Under (years, 0: no limit)', kind: 'number', min: 0, max: 30, decimals: true, start: 0 },
  ] },
  'admissions.seats': { group: 'people', label: 'Seats for new children', kind: 'rows', max: 30, help: 'How many children each grade takes this admission year. An offer past them is refused. A grade not listed has no limit.', rows: [
    { key: 'grades', label: 'Grades', kind: 'grades', start: [1] },
    { key: 'seats', label: 'Seats in each grade', kind: 'number', min: 0, max: 5000, start: 40 },
  ] },
  'admissions.categories': { group: 'people', label: 'Seats kept for categories', kind: 'rows', max: 12, help: 'A share of each grade’s seats kept for a category. Its seats are offered only to its applications; the rest are open to all.', rows: [
    { key: 'name', label: 'Category', kind: 'text', named: true, example: 'Staff children' },
    { key: 'share', label: 'Share of seats (%)', kind: 'number', min: 0, max: 100, decimals: true, start: 10 },
    { key: 'refLabel', label: 'Reference it needs', kind: 'text', example: 'Allotment number', help: 'Asked on each application of the category. Empty: none.' },
  ] },
  'admissions.points': { group: 'people', label: 'Points that rank applications', kind: 'rows', max: 24, help: 'What an application earns points for. The ranked list orders a grade by points, then score, then the draw. Of one group a child gets one.', rows: [
    { key: 'name', label: 'For', kind: 'text', named: true, example: 'A sibling in the school' },
    { key: 'points', label: 'Points', kind: 'number', min: 0, max: 1000, start: 10 },
    { key: 'group', label: 'Group', kind: 'text', example: 'Distance', help: 'Rows with the same group: one of them.' },
  ] },

  // Attendance
  'attendance.notifyParents': { group: 'attendance', with: 'attendance.parentAlerts', label: 'Tell families when a child is marked absent, or late where the school marks it', kind: 'bool' },
  'timetable.cycle': { group: 'timetable', label: 'How the timetable repeats', kind: 'timetableCycle', help: 'Every week, two alternating weeks (A and B), or a cycle of school days (Day 1 to Day 6) that moves on only on days the school is open. Changing it keeps each lesson on the day with the same number.' },
  'timetable.maxInARow': { group: 'timetable', label: 'Most periods a teacher teaches running', kind: 'number', min: 1, max: 12, help: 'When the timetable is made for you, no teacher is given more periods than this one after another.' },
  'timetable.maxADay': { group: 'timetable', label: 'Most lessons of a subject a class has in a day', kind: 'number', min: 1, max: 6, help: 'When the timetable is made for you, a subject is spread over the week. A subject with more lessons a week than there are days gets more.' },
  'timetable.shortDays': { group: 'timetable', label: 'Days with fewer lessons', kind: 'rows', max: 7, help: 'A half day every week, such as Saturday: the timetable made for you uses only that day’s first lessons. In a cycle of days it is not used.', rows: [
    { key: 'day', label: 'Day', kind: 'enum', options: [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']], start: 'sat' },
    { key: 'lessons', label: 'Lessons', kind: 'number', min: 0, max: 20, start: 4 },
  ] },
  'timetable.weeklyLimit': { group: 'timetable', label: 'A new teacher’s limit of lessons a week', kind: 'number', min: 1, max: 60, help: 'What a new member of staff starts with; each person’s own limit is on their record (Staff).' },
  'timetable.overLimit': { group: 'timetable', label: 'One more lesson for a teacher at their limit', kind: 'enum', options: [['allow', 'Is placed'], ['confirm', 'Is placed after asking “are you sure?”'], ['publisher', 'Is placed only by someone who may publish the timetable'], ['refuse', 'Is refused']], help: 'Covering a lesson for one day is always allowed.' },
  'exams.types': { group: 'exams', label: 'Kinds of exam', kind: 'list', max: 12, help: 'Chosen when an exam is made; the year’s result weighs each kind as set below.' },
  'exams.weights': { group: 'exams', label: 'How much each kind counts in the year’s result', kind: 'weights', help: 'A number for each kind of exam (they need not add up to 100). A kind left out counts nothing; none at all: every exam counts the same.' },
  'fees.plans': {
    group: 'fees', label: 'Paying in parts', kind: 'rows', max: 20, help: 'A fee can be due in one go or in parts over the year. Each part has a day and its share; together they make 100%. Choose a plan on the fee itself, in Fee structure.',
    rows: [
      { key: 'name', label: 'Name', kind: 'text', named: true, example: 'By term' },
      { key: 'parts', label: 'Parts', kind: 'rows', max: 24, start: [], rows: [
        { key: 'name', label: 'Part', kind: 'text', named: true, example: 'Term 1' }, { key: 'day', label: 'Due on day', kind: 'number', min: 1, max: 31, start: 10 },
        { key: 'month', label: 'of month (1 to 12)', kind: 'number', min: 1, max: 12, start: 1 }, { key: 'share', label: 'Share, %', kind: 'number', min: 1, max: 100, decimals: true, start: 100 },
      ] },
    ],
  },
  'fees.concessions': {
    group: 'fees', label: 'Concessions', kind: 'rows', max: 40, help: 'What is taken off a bill when it is made, and for whom. The bill shows the full fee, the concession and what is left to pay.',
    rows: [
      { key: 'name', label: 'Name', kind: 'text', named: true, example: 'Second child' },
      { key: 'who', label: 'For', kind: 'enum', start: 'chosen', options: [['chosen', 'Those the school picks'], ['sibling', 'Brothers and sisters'], ['category', 'A fee category'], ['staff', 'Children of staff']] },
      { key: 'fromChild', label: 'From which child', kind: 'number', min: 2, max: 9, start: 2, when: ['who', ['sibling']] },
      { key: 'kind', label: 'Taken off', kind: 'enum', start: 'percent', options: [['percent', 'A percentage'], ['fixed', 'An amount of each bill']] }, { key: 'amount', label: 'How much', kind: 'number', min: 0, max: 100_000_000, decimals: true, start: 10 },
      { key: 'grades', label: 'Grades', kind: 'grades', start: [] },
      { key: 'categories', label: 'Which categories', kind: 'pick', from: 'fees.categories', start: [], when: ['who', ['category']] },
      { key: 'heads', label: 'Only these fee heads (none: every head that takes concessions)', kind: 'pick', from: '@feeHeads', start: [] },
    ],
  },
  'fees.concessionsAddUp': { group: 'fees', label: 'Several concessions add up', kind: 'bool', help: 'When more than one fits a student: on takes off all of them, off takes off only the largest.' },
  'exams.structures': {
    group: 'exams', label: 'How the year’s result is made', kind: 'rows', max: 30, help: 'For each year group: the parts of a subject, the exams that feed them, what passes and what follows. Every subject is marked by the first that fits it. None: each exam counts by its kind, as set above.',
    rows: [
      { key: 'name', label: 'Name', kind: 'text', named: true, example: 'Middle years' }, { key: 'grades', label: 'Grades', kind: 'grades', start: [] },
      { key: 'passPct', label: 'Each subject passes at %', kind: 'number', min: 0, max: 100, decimals: true, start: 33 }, { key: 'overallPct', label: 'The whole passes at %', kind: 'number', min: 0, max: 100, decimals: true, start: 0 },
      { key: 'graceMarks', label: 'Marks that may be added', kind: 'number', min: 0, max: 20, decimals: true, start: 0 }, { key: 'graceSubjects', label: 'In up to so many subjects', kind: 'number', min: 0, max: 10, start: 0 },
      { key: 'retakeUpTo', label: 'Subjects that can be retaken', kind: 'number', min: 0, max: 15, start: 0 }, { key: 'minAttendancePct', label: 'Attendance needed for finals, %', kind: 'number', min: 0, max: 100, start: 0 },
      { key: 'detention', label: 'Who does not pass may be held back', kind: 'enum', start: 'yes', options: [['yes', 'Yes, past the subjects that can be retaken'], ['afterRetake', 'Only after failing a re-exam too'], ['never', 'Never: they move up']] },
      { key: 'retakeKind', label: 'The re-exam', kind: 'enum', from: 'exams.types', start: '', options: [['', 'None']] },
      { key: 'words.passed', label: 'Passed is called', kind: 'text', example: 'Promoted' }, { key: 'words.grace', label: 'Passed with grace is called', kind: 'text', example: 'Promoted with grace' },
      { key: 'words.retake', label: 'To retake is called', kind: 'text', example: 'Compartment' }, { key: 'words.repeat', label: 'To repeat the year is called', kind: 'text', example: 'Detained' },
      { key: 'subjectKinds', label: 'Only for these kinds of subject', kind: 'pick', from: 'classes.subjectKinds', start: [] },
      { key: 'parts', label: 'Parts of a subject', kind: 'rows', max: 10, start: [], rows: [
        { key: 'name', label: 'Part', kind: 'text', named: true, example: 'Written exam' }, { key: 'max', label: 'Counts', kind: 'number', min: 1, max: 1000, start: 100 },
        { key: 'how', label: 'From its exams', kind: 'enum', start: 'average', options: [['average', 'Their average'], ['best', 'The best so many'], ['latest', 'The latest']] },
        { key: 'best', label: 'How many', kind: 'number', min: 1, max: 12, start: 1, when: ['how', ['best']] }, { key: 'passPct', label: 'Passes alone at %', kind: 'number', min: 0, max: 100, decimals: true, start: 0 },
        { key: 'kinds', label: 'What counts', kind: 'pick', from: 'exams.types', options: [['homework', 'Marked homework']], start: [] },
      ] },
    ],
  },
  'results.areas': {
    group: 'exams', label: 'Areas beside the marks', kind: 'rows', max: 80, help: 'What the report says besides marks: art, discipline, a skill, a reflection. Each is rated on its own scale, or written in a sentence, once a term.',
    rows: [
      { key: 'name', label: 'Area', kind: 'text', max: 80, named: true, example: 'Works well with others' }, { key: 'group', label: 'Under the heading', kind: 'text', example: 'Personal qualities', start: '' },
      { key: 'grades', label: 'Grades', kind: 'grades', start: [] }, { key: 'scale', label: 'Ratings, best first (none: written in words)', kind: 'words', example: 'Always, Often, Sometimes', start: [] },
    ],
  },
  'results.card': {
    group: 'exams', label: 'What the year’s report card shows', kind: 'multi',
    options: [['parts', 'Each part of a subject'], ['terms', 'Term by term'], ['areas', 'Areas beside the marks'], ['attendance', 'Attendance'], ['remark', 'The remark'], ['outcome', 'What follows: passed, retake or repeat, in the school’s words']],
  },
  'exams.remarks': { group: 'exams', label: 'Remarks to pick from', kind: 'list', max: 60, help: 'Short remarks a teacher can pick for a student’s report card (they can still write their own). Each can be written in the school’s other languages.' },
  'exams.bestOf': { group: 'exams', label: 'Only the best so many count', kind: 'weights', max: 20, help: 'For a kind of exam, how many of a student’s best results count in the year’s result (3: the best three unit tests). Empty: every one.' },
  'results.rounding': { group: 'exams', label: 'Round percentages', kind: 'enum', options: [['nearest', 'To the nearest'], ['up', 'Always up'], ['down', 'Always down']] },
  'results.decimals': { group: 'exams', label: 'Decimals in the year’s result', kind: 'number', min: 0, max: 2 },
  'results.rankWithin': { group: 'exams', label: 'Rank students within', kind: 'enum', options: [['class', 'Their class'], ['year', 'Their year group (every class sitting the exam)']], help: 'Where ranks are shown at all is the setting above.' },
  'chat.familiesWriteTo': { group: 'chat', label: 'Families can write to', kind: 'multi', options: [['classTeacher', 'Their child’s class teacher'], ['subjectTeachers', 'Their child’s subject teachers'], ['anyTeacher', 'Any teacher who takes their child’s class']], help: 'None ticked: families only answer conversations the school starts.' },
  'chat.studentsWriteTo': { group: 'chat', label: 'Students can write to', kind: 'multi', options: [['classTeacher', 'Their class teacher'], ['subjectTeachers', 'Their subject teachers'], ['anyTeacher', 'Any teacher who takes their class']], help: 'Only where the school lets students message from the app at all.' },
  'chat.officeHours': { group: 'chat', label: 'When teachers answer', kind: 'hours', help: 'Outside these hours the app tells a family when to expect an answer. Empty: any time.' },
  'chat.quickReplies': { group: 'chat', label: 'Quick replies', kind: 'list', max: 20, help: 'Short answers staff can pick when replying, in the admin and the teachers’ app.' },
  'attendance.rollBy': { group: 'attendance', label: 'Who takes the daily roll call', kind: 'enum', options: [['classTeacher', 'The class teacher (or whoever covers their class that day)'], ['teachers', 'Any teacher of the class']], help: 'Period attendance is always taken by whoever teaches the period. People who work with every class can always take it.' },
  'attendance.changeSaved': { group: 'attendance', label: 'Who can change a roll once it is saved', kind: 'enum', options: [['approver', 'Only someone who approves requests'], ['taker', 'Whoever takes the roll too']], help: 'With the first, a teacher saves each roll once, in the app and in the admin, and asks someone who approves requests to put a mistake right.' },
  'attendance.registers': { group: 'attendance', label: 'Registers a day', kind: 'enum', options: [['day', 'One roll call a day'], ['ampm', 'A morning and an afternoon register']], help: 'With two, each half is marked on its own and counted as a session; screens that show one mark a day put the two together.' },
  'attendance.pmFrom': { group: 'attendance', label: 'The afternoon register starts at', kind: 'time', help: 'With two registers a day, the teachers’ app marks the morning one before this time and the afternoon one after it.' },
  'attendance.remindAt': { group: 'attendance', label: 'Remind teachers who have not marked at', kind: 'time', help: 'On days the school is open, class teachers whose register is still empty at this time are reminded in the app (and by text, as Notifications says). Empty: only when someone presses Remind.' },
  'attendance.lockAfterDays': { group: 'attendance', label: 'Attendance can be corrected for this many days', kind: 'number', min: 0, max: 30, help: 'In the admin and in the teachers’ app; after that, only someone allowed to approve can change it.' },
  'attendance.persistentPct': { group: 'attendance', label: 'Persistent absence below', kind: 'number', min: 50, max: 100, help: 'A student present for less than this share of the year’s registers (leave counted as absence) is on the Persistent absence report.' },
  'attendance.goalPct': { group: 'attendance', label: 'Attendance goal (%)', kind: 'number', min: 50, max: 100, help: 'The dashboard and reports measure against it.' },
  'attendance.statuses': { group: 'attendance', label: 'Marks the school uses', kind: 'attendanceMarks', max: 20, help: 'Each with the name and letter the register uses, and what it means for attendance figures. Approved leave is filled in with the first mark that means authorised absence.' },
  'leave.reasons': { group: 'attendance', with: 'attendance.leave', label: 'Reasons families give for leave', kind: 'list', max: 12, help: 'Offered in the app when a family asks for leave, each in the family’s language where the school names it.' },

  // Timetable
  'timetable.schoolEdits': { group: 'timetable', label: 'The school may edit its own timetable', kind: 'bool', help: 'Off: the timetable is locked and only Tangent changes it. Covering an absent teacher for a day is always allowed.' },

  // Homework
  'homework.goalPct': { group: 'homework', label: 'Homework on time goal (%)', kind: 'number', min: 50, max: 100 },
  'homework.showClassProgress': { group: 'homework', label: 'Families see how many classmates have handed in', kind: 'bool' },
  'homework.defaultDueDays': { group: 'homework', label: 'New homework is due after', kind: 'number', min: 1, max: 30, help: 'Days after it is set, as the date a teacher starts from.' },
  'homework.marked': { group: 'homework', label: 'New homework is marked out of a number', kind: 'bool', help: 'Off: new homework is only checked when handed in, with no marks. A teacher can change it for each homework.' },
  'homework.defaultMarks': { group: 'homework', label: 'New marked homework is out of', kind: 'number', min: 1, max: 100, help: 'The marks a teacher starts from; they can change it.' },
  'homework.handInWith': { group: 'homework', label: 'Homework is handed in from the app as', kind: 'multi', options: [['photo', 'Photos of the work'], ['text', 'A written answer']], help: 'Tick one or both. Families and students see only the ways ticked; the teacher sees what was handed in either way.' },
  'homework.setBy': { group: 'homework', label: 'Who sets a subject’s homework', kind: 'enum', options: [['teachers', 'Any teacher of the class'], ['subject', 'The teacher who takes the subject, and the class teacher']], help: 'People who work with every class can always set homework.' },
  'homework.busyDay': { group: 'homework', label: 'A day is busy with this much homework due', kind: 'number', min: 0, max: 10, help: 'A teacher setting homework is told when the class already has this much due that day, or sits an exam paper. 0: only exam days.' },
  'homework.handedInBy': { group: 'homework', label: 'Who hands homework in from the app', kind: 'enum', options: [['either', 'The student or a parent'], ['student', 'The student only'], ['parent', 'A parent only']], help: 'Students hand in only when students use the app.' },

  // Exams and results
  'exams.marksBy': { group: 'exams', label: 'Who enters a subject’s marks', kind: 'enum', options: [['teachers', 'Any teacher of the class'], ['subject', 'The teacher who takes the subject, and the class teacher']], help: 'People who work with every class can always enter marks.' },
  'exams.defaultMaxMarks': { group: 'exams', label: 'A new paper is out of', kind: 'number', min: 1, max: 200, help: 'The marks a new exam paper starts from; each paper can be changed.' },
  'exams.leadDays': { group: 'exams', label: 'A new exam starts after', kind: 'number', min: 0, max: 120, help: 'Days from today, as the first day a new exam starts from.' },
  'results.showRank': { group: 'exams', label: 'Families see the class rank', kind: 'bool' },
  'grading.scale': { group: 'exams', label: 'Grading scale', kind: 'gradingScale', max: 12, help: 'Each grade from the lowest percentage that earns it, highest first. Results, report cards, homework grades and the app use it.' },
  'grading.passPct': { group: 'exams', label: 'Pass mark (%)', kind: 'number', min: 0, max: 100 },
  'grading.schemes': { group: 'exams', label: 'Other grading schemes', kind: 'gradingSchemes', help: 'Where some year groups or subjects are graded differently: grades with points for a GPA, descriptors, or pass and fail. A mark uses the scheme for its subject and year group, else the scale above.' },

  // Fees
  'fees.receiptPrefix': { group: 'fees', label: 'Receipt numbers', kind: 'text', example: 'RC/{yyyy}/', help: 'A pattern: {yyyy} the year, {yy} its last two digits, {mm} the month, {ay} the academic year, {seq} the running number ({seq:5} pads it to 5 digits). RCPT-{yyyy}-{seq:5} gives RCPT-2026-00001; the numbers start again when the year changes.' },
  'fees.receiptStart': { group: 'fees', label: 'First receipt number', kind: 'number', min: 1, max: 99_999_999, help: 'For a school arriving from another system: the series carries on after its highest number either way.' },
  'fees.receiptNote': { group: 'fees', label: 'Printed on receipts', kind: 'textarea', example: 'Run by the Riverside Education Trust', help: 'Under the school’s name and address on every receipt: the trust, its registration or tax number.' },
  'fees.paymentMethods': { group: 'fees', label: 'How the office records payments', kind: 'paymentMethods', max: 16, help: 'Each with the name the office uses and what kind of money it is.' },
  'fees.lateFeePct': { group: 'fees', label: 'Late fee (%)', kind: 'number', min: 0, max: 25, help: 'Charged once a month on each overdue invoice while the school has Late fines. 0 charges nothing.' },
  'fees.lateRule': { group: 'fees', label: 'Late fee rule', kind: 'lateRule', help: 'A percentage of what is still owed, or a fixed amount, charged once or every day, week or month an invoice stays unpaid after the grace days, up to a cap. Without a rule, the late fee above is charged once a month.' },
  'fees.reminderDays': { group: 'fees', label: 'Reminder days', kind: 'reminderDays', help: 'Days from the due date when families are reminded: minus before it, plus after it (a reminder after the due date says it is overdue). Without any, families are reminded the days before set above.' },
  'fees.categories': { group: 'fees', label: 'Fee categories', kind: 'list', max: 20, help: 'Groups of students who pay differently (staff children, scholarships, boarders). A student is put in one on their record; a fee structure for a category takes the place of the everyone fee of that head for them.' },
  'fees.remindDaysBefore': { group: 'fees', label: 'Remind families this many days before a due date', kind: 'number', min: 0, max: 30, help: 'Sent each morning while the school has Fee reminders, once per invoice per day.' },
  'tax.name': { group: 'fees', label: 'What the tax is called', kind: 'text', example: 'VAT', help: 'VAT, GST, sales tax: printed on tax receipts.' }, // india-pack: examples from several countries
  'tax.number': { group: 'fees', label: 'The school’s tax registration', kind: 'text', format: 'taxNumber', help: 'Printed on receipts with the tax lines while the school has tax receipts. Receipts carry no tax until it is filled in.' },
  // india-pack: India’s is one example among several countries’.
  'tax.numberLabel': { group: 'fees', label: 'What the registration is called', kind: 'text', example: 'VAT number', help: 'GSTIN, VAT number, TRN…' },
  // india-pack: India’s is one example among several countries’.
  'tax.code': { group: 'fees', label: 'Service code', kind: 'text', example: '8521', help: 'Where the country asks for one on receipts (a SAC in India).' },
  'tax.codeLabel': { group: 'fees', label: 'What the service code is called', kind: 'text', example: 'Service code' },
  'tax.ratePct': { group: 'fees', label: 'Tax rate (%)', kind: 'number', min: 0, max: 50 },
  'tax.inclusive': { group: 'fees', label: 'Fees include the tax', kind: 'bool', help: 'On: the receipt shows the tax inside each fee. Off: the tax is added on top of the fee when it is billed.' },
  'tax.split': { group: 'fees', label: 'Parts of the tax on a receipt', kind: 'taxSplit', help: 'Where a country shows the tax in parts (central and state GST in India), each part and its share. Empty: one line.' }, // india-pack: an example
  'tax.heads': { group: 'fees', label: 'Fee heads that carry tax', kind: 'multi', help: 'From the school’s own fee heads.' },
  'tax.yearStarts': { group: 'fees', label: 'The tax year starts on (month-day)', kind: 'text', example: '04-01', help: 'A fee certificate for tax covers a year from this day: 04-01 is 1 April.' },
  'fees.taxStatementHeads': { group: 'fees', label: 'Fee heads a fee certificate for tax counts', kind: 'multi', help: 'Empty: every head except fines and deposits.' },
  'fees.taxStatementTitle': { group: 'fees', label: 'Fee certificate for tax: its title', kind: 'text', example: 'Fees paid in the year' },
  'fees.taxStatementNote': { group: 'fees', label: 'Fee certificate for tax: the note under it', kind: 'textarea', help: 'What the country’s tax office asks the school to say.' },
  'tax.headRates': { group: 'fees', label: 'Fee heads taxed at their own rate', kind: 'rows', help: 'A head here is taxed at its own rate instead of the tax rate above (0: no tax on it). Empty: the fee heads that carry tax take the one rate.', rows: [
    { key: 'head', label: 'Fee head', kind: 'enum', from: '@feeHeads' },
    { key: 'ratePct', label: 'Tax rate (%)', kind: 'number', min: 0, max: 50, decimals: true },
  ] },
  'fees.refundApprovalAbove': { group: 'fees', label: 'Refunds above this need a second person (in the school’s currency)', kind: 'number', min: 0, max: 10_000_000, risky: true, help: 'Raising it lets one person refund more on their own, so a change waits for a second person.' },
  'fees.advances': { group: 'fees', label: 'Keep money paid beyond the bills as credit', kind: 'bool', help: 'On: the desk can take more than is due, and the rest is used on the student’s next bills. Off: it takes only what is due.' },
  'fees.anyAmount': { group: 'fees', label: 'Families may pay any amount in the app', kind: 'bool', help: 'On: a family can type how much it pays, part of a fee or the next fees too. Off: each fee is paid whole.' },
  'fees.bounceCharge': { group: 'fees', label: 'A bounced cheque costs (in the school’s currency)', kind: 'number', min: 0, max: 100_000, help: 'Billed as a fine when a cheque bounces. 0: nothing is charged.' },
  'fees.dailyTarget': { group: 'fees', label: 'Daily fee collection target (in the school’s currency)', kind: 'number', min: 0, max: 100_000_000, help: 'The dashboard measures each day’s collection against it.' },
  'feeStructures.schoolEdits': { group: 'fees', label: 'The school may edit its fee heads and fee structures', kind: 'bool', help: 'Off: only Tangent changes what each grade pays. Who approves a fee waiver is whoever’s role may waive fees (Roles).' },

  // Notices
  'exams.recheckDays': { group: 'exams', label: 'Days families may ask for a subject to be rechecked after results go out', kind: 'number', min: 0, max: 60, help: '0: families do not ask in the app.' },
  'exams.recheckFee': { group: 'exams', label: 'Fee for each subject rechecked (in the school’s currency)', kind: 'number', min: 0, max: 100000, help: 'Billed with the request when the school takes fees here, and paid before the recheck is accepted. 0: free.' },
  'exams.reevaluation': { group: 'exams', label: 'Families may also ask for a paper to be marked again', kind: 'bool', help: 'Besides a recheck of the totals, a re-evaluation: the answers marked again, in the same days. Some boards offer both.' },
  'exams.reevaluationFee': { group: 'exams', label: 'Fee for each paper marked again (in the school’s currency)', kind: 'number', min: 0, max: 100000, help: 'Billed with the request when the school uses Fees; 0: free.' },
  'approvals.results': { group: 'exams', label: 'Results are checked before they go out', kind: 'enum', options: [['off', 'No: only those allowed to publish send them out'], ['required', 'Yes: whoever enters the marks sends them to be checked']], help: 'Someone allowed to publish still sends them out. Who checks the rest is set under Approvals → Settings; changing a mark while they wait calls the request off.' },
  'approvals.notice': { group: 'notices', label: 'Notices need approval before they go out', kind: 'enum', options: [['required', 'Yes, unless written by someone allowed to publish'], ['off', 'No']] },
  'notices.number': { group: 'notices', with: 'notices.numbered', label: 'Circular numbers', kind: 'text', example: 'Circular No. {seq}/{ay}', help: 'Where the school numbers its circulars, each notice takes the next number when it goes out. A pattern, like Circular No. {seq}/{ay}. Tokens: {yyyy} {yy} {mm} {ay} {seq}.' },
  'notices.categories': { group: 'notices', label: 'Notice categories', kind: 'categories', max: 16, byRole: true, help: 'The same list for the people who write notices and the people who read them. A category can be kept to some roles (a Fees notice from the accounts office); with none chosen, anyone who writes notices uses it.' },

  // Events
  'events.categories': { group: 'events', label: 'Event categories', kind: 'categories', max: 16 },
  'events.showGoing': { group: 'events', label: 'Families see how many are going', kind: 'bool' },

  // Library
  'library.loanDays': { group: 'library', label: 'Loan (days)', kind: 'number', min: 1, max: 60 },
  'library.finePerDay': { group: 'library', label: 'Fine per late day (in the school’s currency)', kind: 'number', min: 0, max: 100 },
  'library.maxRenewals': { group: 'library', label: 'Renewals per loan', kind: 'number', min: 0, max: 5, help: 'A book someone is waiting for cannot be renewed.' },
  'library.maxLoans': { group: 'library', label: 'Books a student may have out', kind: 'number', min: 1, max: 20 },
  'library.staffMaxLoans': { group: 'library', label: 'Books a member of staff may have out', kind: 'number', min: 1, max: 50 },
  'library.itemTypes': { group: 'library', label: 'Item types', kind: 'list', max: 20, help: 'What the library lends: books, laptops, cameras, kits.' },
  'library.typeRules': { group: 'library', label: 'Rules per item type', kind: 'libraryTypes', help: 'Loan days, fine per late day and renewals for a type; a box left empty is the library’s own.' },
  'library.memberTypes': { group: 'library', label: 'Member types', kind: 'libraryMembers', help: 'Staff, or students of some year groups, with their own loan days and limit. A borrower is the first type that fits; with none, the numbers above.' },
  'library.fineGraceDays': { group: 'library', label: 'Late days not charged', kind: 'number', min: 0, max: 30 },
  'library.fineCap': { group: 'library', label: 'Most one loan’s late fine comes to (0: no cap)', kind: 'number', min: 0, max: 100000 },
  'library.accessionPrefix': { group: 'library', label: 'Accession numbers start with', kind: 'text', example: 'LIB/', help: 'Each new copy takes the next number after it: LIB/1, LIB/2… Leave it empty for plain numbers. Copies already numbered keep theirs.' },
  'library.classification': { group: 'library', label: 'Class numbers', kind: 'enum', options: [['own', 'The library’s own'], ['ddc', 'Dewey Decimal (DDC)']], help: 'With Dewey, a class number starts with its three digits, like 823.914 ROW.' },
  'library.lostTimes': { group: 'library', label: 'A lost item costs its price times', kind: 'number', min: 0, max: 5, decimals: true, help: 'What the desk suggests charging for a lost item: 1 is its price, 1.5 adds half again. The desk can change it.' },
  'library.finesTo': { group: 'library', label: 'Fines go', kind: 'enum', options: [['fees', 'On the family’s fees'], ['desk', 'Paid at the desk']], help: 'What the desk offers first when an item comes back late; it can still choose the other.' },

  // Transport
  'transport.nearMinutes': { group: 'transport', with: 'transport.liveBus', label: 'Tell families the bus is near (minutes away)', kind: 'number', min: 2, max: 30 },
  'transport.sessions': { group: 'transport', label: 'Trips a day', kind: 'tripSessions', help: 'Each bus trip the school runs (morning, afternoon, late bus, activity bus) and from what time the driver’s app offers it. A route can run only some of them.' },
  'transport.feeBy': { group: 'transport', with: 'fees', label: 'A rider pays', kind: 'enum', options: [['route', 'Their route’s fee'], ['stop', 'Their stop’s band']], help: 'By band: each stop is in a band (by distance), and the band says what its riders pay. A stop with no band takes the route’s fee.' },
  'transport.slabs': { group: 'transport', with: 'fees', label: 'Bands for stops', kind: 'rows', max: 20, help: 'Each band and what its riders pay, like 0 to 5 km. Give each stop its band on its route.', rows: [
    { key: 'name', label: 'Band', kind: 'text', example: '0 to 5 km' },
    { key: 'amount', label: 'Fee', kind: 'number', min: 0, max: 10_000_000, decimals: true },
  ] },
  'transport.feePer': { group: 'transport', with: 'fees', label: 'The fee is for', kind: 'enum', options: [['bill', 'Each bill (a term or the year)'], ['month', 'Each month ridden']], help: 'Each month ridden: a bill covers the months chosen, and a rider who joined later pays only from their month.' },
  'transport.families': { group: 'transport', label: 'Families see', kind: 'enum', options: [['live', 'The route, and the bus on the map while it runs'], ['route', 'The route, its stops and times; never where the bus is'], ['none', 'Nothing: the bus is the office’s own']], help: 'What the app shows families (and teachers) of the bus. The office’s own view is the switch below. With Nothing, no message about the bus goes to them either. The street map comes from OpenStreetMap, which sees the area looked at, never a child’s details.' },
  'transport.officeLive': { group: 'transport', with: 'transport.liveBus', label: 'The office sees each bus live on a map', kind: 'bool',
    help: 'The bus moves on Live bus while its trip runs, for whoever may see Transport. The street map comes from OpenStreetMap, which sees the area looked at, never a child’s details. Off: trips and delays are still shown, not where the bus is.' },
  'transport.crewMarks': { group: 'transport', with: 'transport.liveBus', label: 'The driver marks children on and off the bus', kind: 'bool',
    help: 'On, Off and Absent beside each child in the driver’s app, and a message to the child’s family each time. Off: the driver and the attendant see only the list of children at each stop.' },
  'transport.crewCalls': { group: 'transport', with: 'transport.liveBus', label: 'The driver sees families’ phone numbers', kind: 'bool',
    help: 'Beside each child on a running trip in the driver’s app: the parents who get the school’s messages, with their number to call. The attendant sees them too. Off: no number reaches the driver’s phone.' },
  'transport.familyCalls': { group: 'transport', label: 'Families call about the bus', kind: 'enum', options: [['office', 'The office'], ['attendant', 'The bus attendant'], ['none', 'Nobody: messages only']], help: 'Never the driver, who is driving.' },
  'transport.needsAttendant': { group: 'transport', label: 'Every bus has an attendant', kind: 'bool',
    help: 'A bus with no attendant is shown as missing one. Turn it on where the board or the law asks for an attendant (in some places, a woman) on every bus that carries children.' },
  'transport.attendantGender': { group: 'transport', label: 'The attendant must be', kind: 'enum', options: [['', 'Anyone'], ['female', 'A woman'], ['male', 'A man']],
    help: 'A bus whose attendant is not, or not yet said to be, is shown on its route. Some boards and laws ask for a woman attendant on every bus that carries children.' },
  'transport.documents': { group: 'transport', label: 'Documents kept for each bus', kind: 'rows', max: 30, help: 'The papers the school keeps for each route’s vehicle, driver and attendant, and how many days before one runs out the transport office and the driver are reminded.', rows: [
    { key: 'name', label: 'Document', kind: 'text', example: 'Insurance' },
    { key: 'of', label: 'Of', kind: 'enum', start: 'vehicle', options: [['vehicle', 'The vehicle'], ['driver', 'The driver'], ['attendant', 'The attendant']] },
    { key: 'remindDays', label: 'Remind this many days before', kind: 'number', min: 0, max: 180, start: 30 },
  ] },

  // Staff attendance and leave
  'staffAttendance.checkIn': { group: 'staffAttendance', label: 'How staff attendance is taken', kind: 'enum', options: [['app', 'Staff check in and out on the app'], ['device', 'The school’s attendance machine'], ['both', 'The machine or the app'], ['office', 'Only the office marks staff']],
    help: 'A machine (fingerprint, face or card) sends each punch to Tangent once Tangent connects it: ask Tangent, then give each member of staff their number on the machine under Staff.' },
  'staffAttendance.from': { group: 'staffAttendance', label: 'Check-in opens at', kind: 'time' },
  'staffAttendance.lateAfter': { group: 'staffAttendance', label: 'Late after', kind: 'time', help: 'A check-in after this time is marked late.' },
  'staffAttendance.until': { group: 'staffAttendance', label: 'Check-in closes at', kind: 'time', help: 'After this, the office marks anyone who did not check in.' },
  'staffAttendance.earlyBefore': { group: 'staffAttendance', label: 'Leaving before this is early', kind: 'time' },
  'staffAttendance.checkOut': { group: 'staffAttendance', label: 'Staff check out at the end of the day', kind: 'bool', help: 'Off: a check-in is the whole day, and no one is asked to check out.' },
  'staffAttendance.outUntil': { group: 'staffAttendance', label: 'Check-out closes at', kind: 'time', help: 'After this, the day keeps no check-out time; the office can add one.' },
  'staffAttendance.outAtSchool': { group: 'staffAttendance', label: 'Check out at school too', kind: 'bool', help: 'Staff are as close to school to check out as to check in. Off: they check out from anywhere.' },
  'staffAttendance.place': { group: 'staffAttendance', label: 'The middle of the school grounds (latitude, longitude)', kind: 'place', help: 'Stand there and use where you are, or copy it from a map, like 51.5074, -0.1278. With a distance below, staff check in only inside that circle.' },
  'staffAttendance.radius': { group: 'staffAttendance', label: 'Staff check in within this many metres of it (0: anywhere)', kind: 'number', min: 0, max: 5000, help: 'Wide enough for the whole grounds and the gate, like 150.' },
  'staffAttendance.accuracy': { group: 'staffAttendance', label: 'Allowance for a phone’s uncertain location, in metres', kind: 'number', min: 0, max: 500, help: 'A phone knows where it is only roughly, indoors most of all: up to this much of its own uncertainty is added to the distance. 0 counts none.' },
  'staffAttendance.marks': { group: 'staffAttendance', label: 'Marks for staff', kind: 'attendanceMarks', max: 20, help: 'Each with its name, letter and what it means. Approved leave shows as the first mark that means authorised absence.' },
  'staffLeave.types': { group: 'staffAttendance', label: 'Leave types', kind: 'leaveTypes', help: 'Days a year (0 keeps no balance, like unpaid leave), given at the start of the year or a twelfth a month, what carries over, and whether half days and pay apply.' },
  'staffLeave.year': { group: 'staffAttendance', label: 'The leave year', kind: 'enum', options: [['academic', 'The academic year'], ['calendar', 'The calendar year']] },

  // Payroll
  'payroll.heads': { group: 'payroll', label: 'Salary heads', kind: 'rows', max: 30, help: 'What each month’s pay is made of: basic pay and allowances, and anything taken off it, like an advance being repaid. Set each person’s amounts on Payroll → Staff pay.', rows: [
    { key: 'name', label: 'Head', kind: 'text', named: true, example: 'House rent allowance' },
    { key: 'kind', label: 'It is', kind: 'enum', options: [['earning', 'Paid'], ['deduction', 'Taken off']], start: 'earning' },
  ] },
  'payroll.rules': { group: 'payroll', label: 'Deductions the law asks for', kind: 'rows', max: 20, help: 'Each worked out from the pay: a share up to a ceiling, a fixed amount by slab, a share of each slice of the month’s pay, or income tax on the year’s pay. The country’s rates come filled in; check them each tax year.', rows: [
    { key: 'name', label: 'Deduction', kind: 'text', named: true, example: 'Provident fund' },
    { key: 'kind', label: 'Worked out as', kind: 'enum', options: [['rate', 'A share of pay'], ['slab', 'A fixed amount by slab'], ['bands', 'A share of each slice of the month’s pay'], ['tax', 'Income tax on the year’s pay']], start: 'rate' },
    { key: 'rate', label: 'Taken from pay (%)', kind: 'number', min: 0, max: 100, decimals: true, start: 0, when: ['kind', ['rate']] },
    { key: 'employerRate', label: 'The school adds (%)', kind: 'number', min: 0, max: 100, decimals: true, start: 0, when: ['kind', ['rate']] },
    { key: 'ceiling', label: 'Pay it stops at (0: none)', kind: 'number', min: 0, max: 1e9, start: 0, when: ['kind', ['rate']] },
    { key: 'onlyUpTo', label: 'Only for pay up to (0: everyone)', kind: 'number', min: 0, max: 1e9, start: 0, when: ['kind', ['rate']] },
    { key: 'allowance', label: 'Taken off the year’s pay first', kind: 'number', min: 0, max: 1e9, start: 0, when: ['kind', ['tax']] },
    { key: 'noTaxUpTo', label: 'No tax on a year’s taxable pay up to (0: none)', kind: 'number', min: 0, max: 1e9, start: 0, when: ['kind', ['tax']] },
    { key: 'cess', label: 'Added on the tax (%)', kind: 'number', min: 0, max: 100, decimals: true, start: 0, when: ['kind', ['tax']] },
    { key: 'month', label: 'In month (1 to 12, 0: none)', kind: 'number', min: 0, max: 12, start: 0, when: ['kind', ['slab']] },
    { key: 'monthAmount', label: 'The top slab’s amount that month', kind: 'number', min: 0, max: 1e9, start: 0, when: ['kind', ['slab']] },
    { key: 'on', label: 'Worked on (none: every head paid)', kind: 'pick', from: 'payroll.heads' },
    { key: 'bands', label: 'Slabs: the month’s pay from', kind: 'rows', max: 20, when: ['kind', ['slab']], rows: [
      { key: 'from', label: 'Pay from', kind: 'number', min: 0, max: 1e9, start: 0 }, { key: 'amount', label: 'Amount', kind: 'number', min: 0, max: 1e9, decimals: true, start: 0 }] },
    { key: 'bands', label: 'Slices: the share of pay above each', kind: 'rows', max: 20, when: ['kind', ['bands', 'tax']], rows: [
      { key: 'from', label: 'Pay from', kind: 'number', min: 0, max: 1e9, start: 0 }, { key: 'rate', label: 'Share (%)', kind: 'number', min: 0, max: 100, decimals: true, start: 0 }] },
    { key: 'employerBands', label: 'What the school adds, by slice', kind: 'rows', max: 20, when: ['kind', ['bands']], rows: [
      { key: 'from', label: 'Pay from', kind: 'number', min: 0, max: 1e9, start: 0 }, { key: 'rate', label: 'Share (%)', kind: 'number', min: 0, max: 100, decimals: true, start: 0 }] },
  ] },
  'payroll.dayBasis': { group: 'payroll', label: 'An unpaid day takes off', kind: 'enum', options: [['calendar', 'A day of the month’s days'], ['working', 'A day of the school’s working days that month'], ['30', 'A thirtieth of the month'], ['26', 'A twenty-sixth of the month']], help: 'Absence and unpaid leave on the staff attendance register come off each paid head this way.' },
  'payroll.secondPerson': { group: 'payroll', label: 'Someone else approves each month’s pay', kind: 'bool', risky: true, help: 'The month’s pay waits in Approvals for a second person before it can be paid. Off: whoever runs it approves it.' },
  'payroll.bankCodeName': { group: 'payroll', label: 'What the bank file calls a branch', kind: 'text', example: 'IFSC', help: 'The column beside each account number in the bank file.' },
  'payroll.taxNumberField': { group: 'payroll', label: 'The staff field with each person’s tax number (its key)', kind: 'text', example: 'pan', help: 'One of the school’s own staff fields; its value prints on the year’s form.' },
  'payroll.taxFormTitle': { group: 'payroll', label: 'The year’s pay and tax form is called', kind: 'text', example: 'Form 16, Part B', help: 'Printed at the top of each person’s form for the tax year.' },

  // Diary
  'gallery.videoMb': { group: 'gallery', with: 'gallery.videos', label: 'The biggest video in an album (MB)', kind: 'number', min: 10, max: 300, help: 'A minute of phone video is about 60 to 130 MB. Big videos fill the school’s storage and are slow to open on mobile data.' },
  'diary.kinds': { group: 'diary', label: 'Kinds of diary entry', kind: 'list', max: 20 },
  'diary.rules': { group: 'diary', label: 'The school’s rules, for the diary', kind: 'textarea', example: 'Be in school by 7:50.\nWear the full uniform on Mondays.', help: 'One rule a line. They print on the class’s diary pages, with the year’s holidays and each child’s days on leave and late.' },
  'diary.writers': { group: 'diary', label: 'Who writes a class’s diary', kind: 'enum', options: [['classTeacher', 'The class teacher'], ['subjectTeachers', 'Every teacher of the class']] },
  'syllabus.states': { group: 'syllabus', label: 'States a topic goes through', kind: 'rows', max: 8, help: 'What a teacher marks a topic as. One state means not started; at least one means done.', rows: [
    { key: 'name', label: 'State', kind: 'text', max: 40, named: true, example: 'Revised' },
    { key: 'means', label: 'It means', kind: 'enum', options: [['none', 'Not started'], ['started', 'Started'], ['done', 'Done']], start: 'started' },
  ] },
  'syllabus.by': { group: 'syllabus', label: 'The syllabus is planned by', kind: 'enum', options: [['month', 'Month'], ['week', 'Week']] },
  'syllabus.approval': { group: 'syllabus', label: 'A plan is approved before it is taught', kind: 'bool', help: 'Whoever writes a plan sends it for approval; teachers and families see it once it is approved. Changing an approved plan sends it back to draft.' },
  'syllabus.families': { group: 'syllabus', label: 'Families see what their child is learning', kind: 'bool', help: 'The app shows this week’s topics and the ones just finished, with the teacher’s note and photos.' },
  'syllabus.goals': { group: 'syllabus', with: 'syllabus.goals', label: 'Learning goals', kind: 'rows', max: 120, help: 'The goals a topic can be tied to, from your curriculum or your own.', rows: [
    { key: 'name', label: 'Goal', kind: 'text', max: 200, example: 'Counts and compares up to 20' },
    { key: 'group', label: 'Under the heading', kind: 'text', max: 80, example: 'Cognitive development', start: '' },
    { key: 'grades', label: 'Grades (none: every grade)', kind: 'grades', start: [] },
  ] },
  'diary.ack': { group: 'diary', label: 'Families acknowledge each entry', kind: 'bool', help: 'The app asks families to tick that they read it, and the class teacher sees who has.' },

  // The daily report
  'daily.items': { group: 'daily', label: 'What the daily report asks', kind: 'rows', max: 20, help: 'Filled for each child, most of it in one tap. Leave grades empty for every class.', rows: [
    { key: 'name', label: 'Item', kind: 'text', max: 60, example: 'Nap' },
    { key: 'kind', label: 'Filled as', kind: 'enum', options: [['choice', 'One of a few choices'], ['number', 'A number'], ['time', 'A time'], ['tick', 'A tick'], ['text', 'Words']], start: 'choice' },
    { key: 'grades', label: 'Grades (none: every grade)', kind: 'grades', start: [] },
    { key: 'choices', label: 'The choices', kind: 'words', example: 'Slept well, Slept a little, Did not sleep', start: [], when: ['kind', ['choice']] },
  ] },
  'daily.send': { group: 'daily', label: 'The report goes to families', kind: 'enum', options: [['hand', 'When the teacher sends it'], ['time', 'By itself, at a time']] },
  'daily.sendAt': { group: 'daily', label: 'Goes out at', kind: 'time', help: 'Used when the report goes by itself. What is filled by then is sent; a child with nothing filled gets none.' },
  'daily.photos': { group: 'daily', label: 'Photos may be added to a child’s report', kind: 'bool' },

  // The progress card
  'progress.skills': { group: 'progress', label: 'Skills on the progress card', kind: 'rows', max: 80, help: 'What a teacher observes, under headings of your own.', rows: [
    { key: 'name', label: 'Skill', kind: 'text', max: 120, example: 'Shares and takes turns' },
    { key: 'group', label: 'Under the heading', kind: 'text', max: 80, example: 'Cognitive development', start: '' },
    { key: 'grades', label: 'Grades (none: every grade)', kind: 'grades', start: [] },
  ] },
  'progress.levels': { group: 'progress', label: 'Levels', kind: 'rows', max: 6, help: 'Each skill is at one of these, from the first to the last. The picture is what a child sees.', rows: [
    { key: 'name', label: 'Level', kind: 'text', max: 40, example: 'Progressing' },
    { key: 'picture', label: 'Picture', kind: 'enum', options: [['seed', 'A seed'], ['sprout', 'A sprout'], ['bud', 'A bud'], ['flower', 'A flower'], ['star', 'A star']], start: 'flower' },
  ] },
  'progress.card': { group: 'progress', label: 'What the progress card shows beside the skills', kind: 'multi', options: [['attendance', 'Attendance'], ['observations', 'The teacher’s notes and photos'], ['child', 'The child’s own page'], ['parent', 'The parents’ view'], ['remark', 'The teacher’s remark'], ['measures', 'Height and weight, from the last check-up']] },
  'progress.childAsks': { group: 'progress', label: 'The child’s own page', kind: 'rows', max: 12, help: 'What the child says about themselves; the teacher writes it down.', rows: [{ key: 'name', label: 'The child finishes', kind: 'text', max: 120, example: 'I like to' }] },
  'progress.parentAsks': { group: 'progress', label: 'What parents are asked', kind: 'rows', max: 12, help: 'Families answer in the app, on the card they receive.', rows: [{ key: 'name', label: 'Question', kind: 'text', max: 120, example: 'What does your child enjoy at home?' }] },
  'progress.notes': { group: 'progress', label: 'Families see a teacher’s note', kind: 'enum', options: [['card', 'On the progress card'], ['now', 'The day it is written'], ['never', 'Never']] },

  // Health and safety
  'health.kinds': { group: 'health', label: 'What is kept about a child’s health', kind: 'rows', max: 12, rows: [
    { key: 'name', label: 'Name', kind: 'text', max: 60, example: 'Allergy' },
    { key: 'alert', label: 'Shown to teachers on the roll call and the daily report', kind: 'bool', start: true },
  ] },
  'health.families': { group: 'health', label: 'Families see about their own child', kind: 'multi', options: [['notes', 'Allergies and conditions'], ['medicine', 'Medicine given at school'], ['accidents', 'Accidents'], ['checkups', 'Check-ups']] },
  'health.familiesAsk': { group: 'health', label: 'Families may add an allergy and ask for a medicine in the app', kind: 'bool' },
  'health.medicineConsent': { group: 'health', label: 'No medicine without the family’s consent', kind: 'bool', help: 'A medicine the office writes down waits until the family agrees in the app, or the office ticks that it was signed on paper.' },
  'health.checkupMonths': { group: 'health', label: 'Months between check-ups', kind: 'number', min: 0, max: 24, help: 'The Check-ups tab shows which classes are due. 0: no fixed gap.' },
  'health.checkupItems': { group: 'health', label: 'What a check-up records', kind: 'rows', max: 20, rows: [
    { key: 'name', label: 'Check', kind: 'text', max: 60, example: 'Height' },
    { key: 'kind', label: 'Filled as', kind: 'enum', options: [['number', 'A number'], ['choice', 'One of a few choices'], ['text', 'Words']], start: 'number' },
    { key: 'unit', label: 'Unit', kind: 'text', max: 12, example: 'cm', start: '', when: ['kind', ['number']] },
    { key: 'choices', label: 'The choices', kind: 'words', example: 'Fine, See a doctor', start: [], when: ['kind', ['choice']] },
  ] },

  // Daycare
  'daycare.plans': { group: 'daycare', label: 'Daycare plans', kind: 'rows', max: 12, help: 'The hours a family can book and how they are charged. A charge by the hour or day counts what was used.', rows: [
    { key: 'name', label: 'Plan', kind: 'text', max: 60, example: 'After school' },
    { key: 'from', label: 'From', kind: 'time', start: '13:00' }, { key: 'to', label: 'To', kind: 'time', start: '18:00' },
    { key: 'by', label: 'Charged by', kind: 'enum', options: [['month', 'Month'], ['day', 'Day'], ['hour', 'Hour']], start: 'month' },
    { key: 'price', label: 'Charge', kind: 'number', decimals: true, min: 0, max: 1_000_000, start: 0 },
  ] },
  'daycare.familiesAsk': { group: 'daycare', label: 'Families may ask for daycare in the app', kind: 'bool' },
  'daycare.graceMinutes': { group: 'daycare', label: 'Minutes late before a charge', kind: 'number', min: 0, max: 180 },
  'daycare.lateCharge': { group: 'daycare', label: 'Late pick-up charge', kind: 'number', min: 0, max: 100_000, help: 'For each part of the time below, once the minutes above are over. 0: no charge.' },
  'daycare.lateEvery': { group: 'daycare', label: 'Charged for every so many minutes', kind: 'number', min: 5, max: 240 },

  // The menu
  'menu.meals': { group: 'menu', label: 'Meals the school serves', kind: 'list', max: 8 },
  'menu.families': { group: 'menu', label: 'Families see the week’s menu in the app', kind: 'bool' },

  // Stock
  'inventory.kinds': { group: 'inventory', label: 'Kinds of item', kind: 'list', max: 20 },

  // The inspection folder
  'inspection.papers': { group: 'inspection', label: 'The school’s own papers', kind: 'rows', max: 40, help: 'What an inspector asks to see, and how many days before one runs out the office is reminded.', rows: [
    { key: 'name', label: 'Paper', kind: 'text', max: 80, example: 'Fire safety certificate' },
    { key: 'needed', label: 'Needed', kind: 'bool', start: true },
    { key: 'remindDays', label: 'Days before it runs out to remind', kind: 'number', min: 0, max: 365, start: 60 },
  ] },
  'inspection.childrenPerTeacher': { group: 'inspection', label: 'Children to one teacher, at most', kind: 'number', min: 0, max: 100, help: '0: no rule.' },
  'inspection.childrenPerHelper': { group: 'inspection', label: 'Children to one helper, at most', kind: 'number', min: 0, max: 100, help: '0: no rule.' },
  'inspection.helpers': { group: 'inspection', label: 'Designations that count as a helper', kind: 'strings', max: 12, help: 'Staff with one of these designations are the school’s helpers, shared over its classes.' },

  // Branches
  'campuses.share': { group: 'campuses', label: 'What the other branches see of this one', kind: 'multi', options: [['students', 'Students'], ['attendance', 'Attendance today'], ['fees', 'Fees'], ['admissions', 'Enquiries'], ['staff', 'Staff']] },

  // Parent-teacher meetings
  'ptm.remind': { group: 'ptm', label: 'Remind families the day before', kind: 'bool' },
  'ptm.committeeRoles': { group: 'ptm', label: 'Roles on the parent committee', kind: 'list', max: 20 },
  'ptm.committeeEvery': { group: 'ptm', label: 'Months between committee meetings', kind: 'number', min: 0, max: 12, help: '0: no fixed gap.' },
  'ptm.committeeParents': { group: 'ptm', label: 'Parents on the committee, at least (%)', kind: 'number', min: 0, max: 100, help: '0: no rule.' },
  'ptm.committeeWomen': { group: 'ptm', label: 'Mothers among those parents, at least (%)', kind: 'number', min: 0, max: 100, help: '0: no rule.' },
  'ptm.familiesCancel': { group: 'ptm', label: 'Families may cancel their booking', kind: 'bool', help: 'Until the booking closes. The office can always cancel one.' },

  // Visitors
  'visitors.purposes': { group: 'visitors', label: 'Why visitors come', kind: 'list', max: 30 },
  'visitors.idTypes': { group: 'visitors', label: 'Identity documents the desk accepts', kind: 'list', max: 20 },
  'visitors.invitesNeedApproval': { group: 'visitors', label: 'A visitor invited by staff waits for approval', kind: 'bool', help: 'Their pass is sent once the school’s steps for visitors approve them.' },
  'visitors.badgeNumber': { group: 'visitors', label: 'Visitor badge numbers', kind: 'text', example: 'VIS-{yyyy}-{seq:4}', help: 'A pattern, like VIS-{yyyy}-{seq:4}. Tokens: {yyyy} {yy} {mm} {ay} {seq}.' },
  'visitors.gatePassNumber': { group: 'visitors', label: 'Gate pass numbers', kind: 'text', example: 'GP-{yyyy}-{seq:4}', help: 'A pattern, like GP-{yyyy}-{seq:4}. Tokens: {yyyy} {yy} {mm} {ay} {seq}.' },
  'visitors.passConsent': { group: 'visitors', label: 'A gate pass the school starts needs the family’s OK', kind: 'bool', help: 'The family answers in the app before the pass goes for approval.' },
  'visitors.require': { group: 'visitors', label: 'Before a visitor goes in, the desk takes', kind: 'multi', options: [['photo', 'Their photo'], ['id', 'Their identity document']], help: 'A visitor is not signed in without them. Some boards’ safety rules ask for both.' },
  'visitors.pickupNamedOnly': { group: 'visitors', label: 'Only the people a family named collect a child', kind: 'bool', help: 'The gate lets a child go only with a parent whose record lets them collect, or someone on the family’s list; the family’s code alone is not enough.' },
  'visitors.pickupPhoto': { group: 'visitors', label: 'Each person named to collect a child has a photo', kind: 'bool', help: 'A family adds a photo with each person, so the gate can see it is them.' },
  'visitors.pickupCode': { group: 'visitors', label: 'The gate asks for the family’s pick-up code', kind: 'bool', help: 'Families show a code from the app; whoever collects a child is checked against the people the family named.' },

  // Certificates
  'certificates.types': { group: 'certificates', label: 'Certificates', kind: 'certificateTypes', help: 'Each with its words and {placeholders}, its own numbering if it has one, its fee, and whether it needs nothing to be owed.' },
  'certificates.dues': { group: 'certificates', label: 'What a no-dues certificate checks', kind: 'multi', options: [['fees', 'Fees already due'], ['feesAhead', 'Bills still to come'], ['library', 'Library items not returned']], help: 'For certificate types that need nothing owed. None ticked: nothing is checked.' },
  'certificates.number': { group: 'certificates', label: 'Certificate numbers', kind: 'text', example: 'CERT-{yyyy}-{seq:4}', help: 'For certificates without their own numbering. A pattern, like CERT-{yyyy}-{seq:4}. Tokens: {yyyy} {yy} {mm} {ay} {seq}.' },
});

/**
 * What a change was, in words a person reads: record ids and empty values left out, a list or the settings changed named,
 * never an object's JSON. The keys are the audit's own words (amount, reason, class).
 */
const ISO_DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const RECORD_ID = /^[a-z]{1,6}_[0-9a-z]{8,}$/;
export function auditDetail(d: Record<string, unknown>): string {
  const label = (k: string) => SETTINGS_META[k as keyof typeof SETTINGS_META]?.label ?? detailWord(k) ?? k;
  const read = (v: string) => (ISO_DAY.test(v) ? fmtDate(v, 'dayYear') : detailValue(v));
  return Object.entries(d).flatMap(([k, v]): string[] => {
    if (v === null || v === undefined || v === '' || k === 'id' || /Ids?$/.test(k) || (typeof v === 'string' && RECORD_ID.test(v))) return [];
    const name = detailWord(k) ?? k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    if (Array.isArray(v)) return v.length && v.every((x) => typeof x !== 'object') ? [`${name}: ${v.map((x) => label(String(x))).join(', ')}`] : [];
    if (typeof v === 'object') return Object.keys(v).length ? [`${name}: ${Object.keys(v).map(label).join(', ')}`] : [];
    return [`${name}: ${k === 'keys' || k === 'fields' ? String(v).split(', ').map(label).join(', ') : read(String(v))}`];
  }).join(' · ');
}
