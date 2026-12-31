import { DEFAULT_ATTENDANCE_MARKS, usesMark, localizedLabels, localized, SETTINGS_META, schoolToday, settingOwner, type ApprovalKind, type AttendanceMarkDef, type CustomEntity, type DocKind, type VocabConcept, type WorkflowProcess, type EntitlementDoc, type Permission } from '@tangent/contracts';

/** The admin menu's groups, in order (docs/product-map.md §3). A group shows once a page in it does. */
export const ADMIN_GROUPS = ['Home', 'People', 'Teach', 'Care', 'Money', 'Reach', 'Campus', 'School'] as const;
export type AdminGroup = (typeof ADMIN_GROUPS)[number];

/** A tab of an admin page, with its own address (`/fees/invoices`). The first tab is the page itself. */
export interface AdminTab {
  key: string;
  label: string;
  feature?: string;
  anyOf?: Permission[];
  /** Shown only while the school's settings call for it (late arrivals need a mark that means late). */
  when?: (settings: Record<string, unknown>) => boolean;
}

/** One page of the school admin. The menu, the shortcuts, the routes test and the console's preview are built from these. */
export interface AdminPage {
  id: string;
  label: string;
  /** The page's icon meaning (design/hue/icon-map.mjs, `@tangent/web-ui`'s IC). */
  icon: string;
  /** `G` then a letter. */
  keys: string;
  path: string;
  group: AdminGroup;
  /** Needs at least one of these to show the page; none means everyone signed in. */
  anyOf: Permission[];
  /** A feature of the module the page needs, beyond the module itself. */
  feature?: string;
  tabs?: AdminTab[];
  /** Leaves the menu once the school is live (Moving in). */
  untilLive?: boolean;
  /** The module's settings shown on this page's Settings tab; a module's first page takes the ones no other page names. */
  settings?: string[];
}

/** Who uses the app. Each role is switched on or off per school in the console (`app.roles`). */
export const APP_ROLES = ['parent', 'student', 'teacher', 'driver'] as const;
export type AppRole = (typeof APP_ROLES)[number];
export const APP_ROLE_LABELS: Record<AppRole, string> = localizedLabels({ parent: 'Parents', student: 'Students', teacher: 'Teachers', driver: 'Bus drivers' });

/** Something a module offers the app: a bottom tab, a Home card or a quick button, for the roles it suits. */
export interface AppPiece {
  slot: 'dock' | 'home' | 'quick';
  key: string;
  label: string;
  roles: AppRole[];
  feature?: string;
  /** Shown only while the school has one of these modules or features: a tab with nothing in it is not a tab. */
  any?: string[];
}

/** A card or a "new" shortcut a module adds to the admin's dashboard. */
export interface DashboardPiece {
  kind: 'widget' | 'new';
  key: string;
  label: string;
  blurb: string;
  /** For `new`: where it goes, its keys and icon. */
  to?: string;
  keys?: string;
  icon?: string;
  anyOf?: Permission[];
  feature?: string;
}

/** Someone in a flow: a permission's holder, a family in the app, any member of staff in the app, or a bus driver. */
export type FlowActor = Permission | 'family' | 'staff' | 'driver';

/**
 * One piece of work a module does, end to end (docs/roles-and-flows.md): who starts it, the request it waits on (decided by
 * whoever the school's steps name), whom it tells and who reads what came of it. A module's pages, permissions, requests and
 * messages all serve one of its flows; modules.test.ts fails on any that serve none.
 */
export interface FlowDef {
  task: string;
  by: FlowActor[];
  decided?: ApprovalKind;
  tells?: string[];
  seen: FlowActor[];
}

/** live: built and sold. beta: built, given to pilot schools. planned: in the features master, not built yet (its switch cannot be turned on). */
export type CatalogueState = 'live' | 'beta' | 'planned';

/** A feature inside a module that the console can give or take per school, like online payment inside Fees. */
export interface FeatureDef {
  key: string;
  name: string;
  state: CatalogueState;
  /** Off until Tangent turns it on for a school: a way of working only some schools keep (numbered circulars). */
  off?: boolean;
  /** Another module or feature it stands on: without it, this one is off too (daycare's bill goes on the family's fees). */
  needs?: string;
}

/**
 * Everything a module is, in one record (docs/product-map.md §7). The admin menu, the app's choices, the dashboard and the
 * console are built from it; `modules.test.ts` fails when a permission, setting, message, import or approval belongs to no
 * module or to two, so a new module cannot scatter.
 */
export interface ModuleManifest {
  key: string;
  name: string;
  blurb: string;
  state: CatalogueState;
  /** Rupees per student a year when the module is added on top of a plan; the console's Plans page can change it per plan. */
  addOnPerStudentYear: number;
  features: FeatureDef[];
  /** Core modules cannot be switched off. */
  core?: boolean;
  /** A permission that lets its holder change this module's settings without running the school's settings (fees: `fees.setup`). */
  setup?: Permission;
  requires: string[];
  /** false while the module only exists in the mobile app on sample data. */
  backend: boolean;
  pages: AdminPage[];
  app: AppPiece[];
  /** Setting keys this module owns, shown together in the console's Configuration. */
  settings: string[];
  permissions: Permission[];
  /** Message keys (MESSAGE_EVENTS) it sends. */
  messages: string[];
  /** Import kinds (IMPORT_KINDS) that bring its data in. */
  imports: string[];
  /** Kinds of request it puts in the approvals queue. */
  approvals: ApprovalKind[];
  /** Its work, end to end: who does what, who decides, who is told and who reads it. */
  flows: FlowDef[];
  dashboard: DashboardPiece[];
  /**
   * The shared building blocks it uses (one-shot plan 3.9.6): its workflows, document templates, number series (by setting),
   * entities that take custom fields, and the vocabulary it lets a school rename. Empty is fine; missing is not.
   */
  blocks: { workflows: WorkflowProcess[]; templates: DocKind[]; series: string[]; entities: CustomEntity[]; vocabulary: VocabConcept[] };
}

/**
 * The currency of Tangent's own prices (module add-ons, plans, its invoices to schools and message costs). One price list
 * today; prices in other currencies per contract (docs/one-shot-plan.md D13) come with that price list.
 */
export const PRICE_CURRENCY = 'INR'; // india-pack: Tangent's one price list is in rupees today (D13).

const NONE = { pages: [], app: [], settings: [], permissions: [], messages: [], imports: [], approvals: [], flows: [], dashboard: [], blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] } };
const planned = (key: string, name: string, blurb: string): ModuleManifest =>
  ({ key, name, blurb, state: 'planned', addOnPerStudentYear: 0, features: [], requires: ['people'], backend: false, ...NONE });
const P = (id: string, label: string, icon: string, keys: string, path: string, group: AdminGroup, anyOf: Permission[], extra: Partial<AdminPage> = {}): AdminPage =>
  ({ id, label, icon, keys, path, group, anyOf, ...extra });
const F = (task: string, by: FlowActor[], seen: FlowActor[], extra: Partial<FlowDef> = {}): FlowDef => ({ task, by, seen, ...extra });
const A = (slot: AppPiece['slot'], key: string, label: string, roles: AppRole[], feature?: string): AppPiece => ({ slot, key, label, roles, ...(feature ? { feature } : {}) });
const FAMILY: AppRole[] = ['parent', 'student'];
const EVERYONE: AppRole[] = ['parent', 'student', 'teacher', 'driver'];

/** One manifest per product module. Within a menu group, pages keep this order. */
export const MODULES: ModuleManifest[] = localized([
  {
    key: 'school', state: 'live', addOnPerStudentYear: 0, core: true, requires: [], backend: true,
    name: 'School', blurb: 'The dashboard, approvals, reports, the academic year, the school profile and its records.',
    features: [{ key: 'school.options', name: 'Options and streams', state: 'live' }, { key: 'school.forms', name: 'Forms families and staff fill in', state: 'live' }, { key: 'school.reports', name: 'Reports', state: 'live' }],
    pages: [
      P('dash', 'Dashboard', 'dashboard', 'G D', '/', 'Home', []),
      P('appr', 'Approvals', 'approvals', 'G Q', '/approvals', 'Home', ['approvals.read'], { settings: ['workflows.steps', 'approvals.alone', 'approvals.inApp'], tabs: [{ key: 'waiting', label: 'Waiting for me' }, { key: 'sent', label: 'Sent by me' }, { key: 'decided', label: 'Decided' }] }),
      P('forms', 'Forms', 'forms', 'G K', '/forms', 'Home', ['forms.read'], { feature: 'school.forms' }),
      P('rep', 'Reports', 'reports', 'G R', '/reports', 'Home', ['reports.read'], { feature: 'school.reports', tabs: [{ key: 'attendance', label: 'Attendance', feature: 'attendance', anyOf: ['attendance.read'] }, { key: 'money', label: 'Money', feature: 'fees', anyOf: ['fees.read'] }, { key: 'learning', label: 'Learning', anyOf: ['exams.read', 'homework.read'] }, { key: 'people', label: 'People', anyOf: ['students.read'] }, { key: 'registers', label: 'Registers' }, { key: 'government', label: 'Government' }], settings: ['reports.registers'] }),
      P('year', 'Academic year', 'year', 'G Y', '/year', 'School', ['settings.read', 'setup.write', 'year.manage'], {
        settings: ['calendar.weeklyOff', 'calendar.weeksOffDay', 'calendar.weeksOff', 'calendar.studentsAway', 'calendar.weekStarts', 'classes.mediums', 'classes.subjectKinds', 'classes.wings', 'dashboard.rollClasses', 'classes.schoolEdits', 'calendar.schoolEdits', 'year.rollOrder'],
        tabs: [{ key: 'terms', label: 'Years and terms' }, { key: 'holidays', label: 'Holidays' }, { key: 'classes', label: 'Classes' }, { key: 'subjects', label: 'Subjects' }, { key: 'options', label: 'Options', feature: 'school.options', anyOf: ['students.read'] }, { key: 'bells', label: 'Bell times' }, { key: 'year-end', label: 'Year-end', anyOf: ['year.manage'] }],
      }),
      P('profile', 'School profile', 'setup', 'G ,', '/profile', 'School', ['settings.read'], {
        // Sign-in, the app, messages and the privacy notice are Tangent's (TANGENT_GROUPS): the console sets them.
        tabs: [{ key: 'identity', label: 'Identity' }, { key: 'plan', label: 'Plan and modules' }, { key: 'roles', label: 'Roles' }, { key: 'data', label: 'Your data', anyOf: ['privacy.manage'] }],
      }),
      P('privacy', 'Privacy requests', 'privacy', 'G P', '/privacy', 'School', ['privacy.manage']),
      P('audit', 'Audit log', 'audit', 'G L', '/audit', 'School', ['audit.read']),
      P('move', 'Moving in', 'moving', 'G U', '/moving-in', 'School', ['setup.write'], { untilLive: true }),
    ],
    app: [A('dock', 'home', 'Home', EVERYONE)],
    settings: ['year.rollOrder', 'classes.schoolEdits', 'classes.mediums', 'classes.subjectKinds', 'classes.wings', 'calendar.weeklyOff', 'calendar.weeksOffDay', 'calendar.weeksOff', 'calendar.studentsAway', 'calendar.weekStarts', 'calendar.schoolEdits', 'dashboard.rollClasses', 'reports.registers', 'workflows.steps', 'approvals.alone', 'approvals.inApp', 'roles.schoolEdits'],
    permissions: ['web.use', 'approvals.read', 'approvals.decide', 'settings.read', 'settings.manage', 'privacy.manage', 'audit.read', 'reports.read', 'setup.write', 'year.manage', 'forms.read', 'forms.manage'],
    messages: ['privacy.answered', 'approval.waiting', 'approval.new', 'form.open'],
    imports: ['years', 'terms', 'reporting_periods', 'holidays', 'subjects', 'periods', 'classes', 'class_subjects', 'options', 'student_options'],
    approvals: ['settings'],
    blocks: { workflows: [], templates: [], series: [], entities: ['school'], vocabulary: ['principal', 'term', 'subject'] },
    flows: [
      F('Someone decides a request the school’s steps send them; one that waits too long is escalated', ['approvals.read', 'approvals.decide'], ['approvals.read'], { tells: ['approval.new', 'approval.waiting'] }),
      F('The roles that work on the web sign in to the admin; the rest work in the app', ['settings.manage'], ['web.use']),
      F('A risky change to the school’s settings waits for a second person', ['settings.manage'], ['settings.read'], { decided: 'settings' }),
      F('The year, terms, holidays, classes and bells are set up; at year-end students move up and the next year starts', ['setup.write', 'year.manage'], ['settings.read', 'students.read']),
      F('Reports are read, downloaded and sent on a schedule', ['reports.read'], ['reports.read']),
      F('A form goes to families and its answers come back', ['forms.manage'], ['forms.read', 'family'], { tells: ['form.open'] }),
      F('A family’s request for a copy, a correction or erasure of its data is logged and answered', ['privacy.manage', 'family'], ['privacy.manage', 'family'], { tells: ['privacy.answered'] }),
      F('What changed, and who changed it, is read in the audit log', ['audit.read'], ['audit.read']),
    ],
    dashboard: [],
  },
  {
    key: 'people', state: 'live', addOnPerStudentYear: 0, core: true, requires: ['school'], backend: true,
    name: 'People', blurb: 'Students, guardians and staff.',
    features: [{ key: 'people.admissions', name: 'Admissions', state: 'live' }, { key: 'people.serviceBook', name: 'Staff service book', state: 'live' }, { key: 'people.corrections', name: 'Corrections from families', state: 'live', off: true }, { key: 'people.followups', name: 'Following up enquiries', state: 'live', off: true }, { key: 'people.returns', name: 'Government returns', state: 'planned' }], // Each country's statutory returns, built from the standard fields.
    pages: [
      P('stu', 'Students', 'students', 'G S', '/students', 'People', ['students.read'], { tabs: [{ key: 'list', label: 'Students' }, { key: 'app', label: 'On the app', when: (s) => ((s['app.roles'] ?? ['parent']) as string[]).some((r) => r === 'parent' || r === 'student') }] }),
      P('staff', 'Staff', 'staff', 'G F', '/staff', 'People', ['staff.read'], { settings: ['staff.qualifications', 'staff.documents'] }),
      P('adm', 'Admissions', 'admissions', 'G M', '/admissions', 'People', ['admissions.read'], { feature: 'people.admissions', settings: ['admissions.sources', 'admissions.stages', 'admissions.onlineForm', 'admissions.applicationFee', 'admissions.acceptDays', 'admissions.ageCutoff', 'admissions.ageRules', 'admissions.seats', 'admissions.categories', 'admissions.points', 'admissions.followupKinds', 'admissions.declineReasons'], tabs: [{ key: 'enquiries', label: 'Enquiries' }, { key: 'followups', label: 'Follow-ups', feature: 'people.followups' }] }),
    ],
    app: [{ ...A('dock', 'academics', 'Academics', FAMILY), any: ['homework', 'exams', 'timetable'] }, A('dock', 'classes', 'My classes', ['teacher'])],
    settings: ['vocab.words', 'people.nameOrder', 'people.admissionNumber', 'people.admissionStart', 'people.houses', 'students.required', 'students.off', 'students.documents', 'students.correctable', 'lists.genders', 'lists.relationships', 'lists.bloodGroups', 'fields.custom', 'people.addressFormat', 'letters.family', 'letters.student', 'admissions.sources', 'admissions.stages', 'admissions.onlineForm', 'admissions.applicationFee', 'admissions.acceptDays', 'admissions.ageCutoff', 'admissions.ageRules', 'admissions.seats', 'admissions.categories', 'admissions.points', 'admissions.followupKinds', 'admissions.declineReasons', 'staff.qualifications', 'staff.documents'],
    permissions: ['students.read', 'students.write', 'students.contacts', 'staff.read', 'staff.write', 'classes.all', 'admissions.read', 'admissions.write'],
    messages: ['admissions.offer', 'admissions.stage', 'admissions.received', 'admissions.followup', 'family.invite', 'student.invite', 'staff.invite', 'staff.inviteApp', 'office.message', 'student.birthday', 'staff.documentDue', 'student.corrected', 'student.notCorrected'],
    imports: ['staff', 'students', 'contacts', 'admissions'],
    approvals: ['admission', 'photo', 'correction'],
    flows: [
      F('Students are added and kept with their families; families are invited to the app', ['students.write'], ['students.read', 'students.contacts', 'classes.all'], { tells: ['family.invite', 'student.invite', 'office.message', 'student.birthday'] }),
      F('A family sends a new photo of their child, and the school decides', ['family'], ['students.read'], { decided: 'photo' }),
      F('A family asks to correct their child’s record (the name, the date of birth…); the school’s steps decide and the record changes', ['family'], ['students.read', 'family'], { decided: 'correction', tells: ['student.corrected', 'student.notCorrected'] }),
      F('Staff are added, given roles and invited', ['staff.write'], ['staff.read'], { tells: ['staff.invite', 'staff.inviteApp'] }),
      F('A member of staff’s service book is kept: qualifications, confirmation, increments, transfers and documents, with reminders before one runs out', ['staff.write'], ['staff.write', 'staff'], { tells: ['staff.documentDue'] }),
      F('The office plans what comes next with a family and hears of it on the day', ['admissions.write'], ['admissions.read'], { tells: ['admissions.followup'] }),
      F('An enquiry becomes an application and an offer, and the child is enrolled', ['admissions.write', 'family'], ['admissions.read', 'family'], { decided: 'admission', tells: ['admissions.received', 'admissions.stage', 'admissions.offer'] }),
    ],
    blocks: { workflows: ['admission', 'photo', 'correction'], templates: [], series: ['people.admissionNumber'], entities: ['student', 'guardian', 'staff'], vocabulary: ['student', 'guardian', 'teacher', 'class', 'section', 'house', 'rollNumber', 'admissionNumber'] },
    dashboard: [
      { kind: 'new', key: 'addStudent', label: 'Add student', blurb: 'A new student and their family', to: '/students?add=1', keys: 'N S', icon: 'students', anyOf: ['students.write'] },
    ],
  },
  {
    key: 'attendance', state: 'live', addOnPerStudentYear: 40, requires: ['people'], backend: true,
    name: 'Attendance', blurb: 'Daily roll calls, leave requests and alerts to families.',
    features: [
      { key: 'attendance.parentAlerts', name: 'Absence alerts to families', state: 'live' }, { key: 'attendance.teacherApp', name: 'Teachers mark from the app', state: 'live' },
      { key: 'attendance.periodWise', name: 'Attendance every period', state: 'live' }, { key: 'attendance.leave', name: 'Families ask for leave', state: 'live' },
      { key: 'attendance.condonation', name: 'Families ask to excuse low attendance', state: 'live' },
      { key: 'attendance.biometric', name: 'Biometric and RFID', state: 'planned' },
    ],
    pages: [P('att', 'Attendance', 'attendance', 'G A', '/attendance', 'Teach', ['attendance.read'], { tabs: [{ key: 'roll', label: 'Roll call' }, { key: 'periods', label: 'Every period', feature: 'attendance.periodWise' }, { key: 'leave', label: 'Leave requests', feature: 'attendance.leave', anyOf: ['approvals.read'] }] })],
    app: [
      A('home', 'attendance', 'Attendance this month', FAMILY), A('quick', 'applyLeave', 'Apply for leave', ['parent'], 'attendance.leave'),
      A('quick', 'markAttendance', 'Mark attendance', ['teacher'], 'attendance.teacherApp'),
    ],
    settings: ['attendance.notifyParents', 'attendance.rollBy', 'attendance.registers', 'attendance.pmFrom', 'attendance.changeSaved', 'attendance.lockAfterDays', 'attendance.remindAt', 'attendance.goalPct', 'attendance.persistentPct', 'attendance.statuses', 'leave.reasons'],
    permissions: ['attendance.read', 'attendance.mark'],
    messages: ['attendance.absent', 'attendance.corrected', 'attendance.reminder', 'leave.decided', 'attendance.condoned', 'attendance.notCondoned'],
    imports: ['attendance'],
    approvals: ['leave', 'attendance', 'condonation'],
    flows: [
      F('The class teacher takes the daily roll call (the school says who); families hear of an absence', ['attendance.mark'], ['attendance.read', 'family'], { tells: ['attendance.absent', 'attendance.corrected', 'attendance.reminder'] }),
      F('A family asks for a child’s leave and the class teacher decides', ['family'], ['attendance.read', 'family'], { decided: 'leave', tells: ['leave.decided'] }),
      F('Classes that have not taken their roll call are reminded', ['attendance.read', 'classes.all'], ['attendance.read'], { decided: 'attendance' }),
      F('A family asks the school to excuse a child’s attendance below the minimum, so the child may sit the finals; the school’s steps decide', ['family'], ['attendance.read', 'family'], { decided: 'condonation', tells: ['attendance.condoned', 'attendance.notCondoned'] }),
    ],
    blocks: { workflows: ['leave', 'condonation'], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [
      { kind: 'widget', key: 'rolls', label: 'Class rolls', blurb: 'Attendance of each class today' },
      { kind: 'new', key: 'markAttendance', label: 'Mark attendance', blurb: 'Today’s roll call', to: '/attendance', keys: 'N A', icon: 'attendance', anyOf: ['attendance.mark'] },
    ],
  },
  {
    key: 'timetable', state: 'live', addOnPerStudentYear: 40, requires: ['people'], backend: true,
    name: 'Timetable', blurb: 'Weekly periods, clashes and cover.',
    features: [{ key: 'timetable.cover', name: 'Cover for absent teachers', state: 'live' }, { key: 'timetable.generate', name: 'Make the timetable for the school', state: 'live' }, { key: 'timetable.rooms', name: 'Rooms and booking them', state: 'live' }],
    pages: [P('tt', 'Timetable', 'timetable', 'G T', '/timetable', 'Teach', ['timetable.read'], { tabs: [{ key: 'grid', label: 'Timetable' }, { key: 'rooms', label: 'Rooms', feature: 'timetable.rooms' }] })],
    app: [
      A('dock', 'timetable', 'Timetable', ['parent', 'student', 'teacher']), A('home', 'dayRibbon', 'Today’s timetable', ['parent', 'student', 'teacher']),
      A('quick', 'timetable', 'Timetable', FAMILY),
    ],
    settings: ['timetable.cycle', 'timetable.weeklyLimit', 'timetable.overLimit', 'timetable.maxInARow', 'timetable.maxADay', 'timetable.shortDays', 'timetable.schoolEdits'],
    permissions: ['timetable.read', 'timetable.edit', 'timetable.publish'],
    messages: ['timetable.published', 'timetable.cover'],
    imports: ['timetable'],
    approvals: [],
    flows: [
      F('The timetable is built and published to teachers and families', ['timetable.edit', 'timetable.publish'], ['timetable.read', 'family'], { tells: ['timetable.published'] }),
      F('An absent teacher’s lesson is covered', ['timetable.edit'], ['timetable.read', 'staff'], { tells: ['timetable.cover'] }),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: ['period'] },
    dashboard: [{ kind: 'widget', key: 'day', label: 'Today at school', blurb: 'The timeline of the school day' }],
  },
  {
    key: 'homework', state: 'live', addOnPerStudentYear: 40, requires: ['people'], backend: true,
    name: 'Homework', blurb: 'Set, hand in, grade and review homework.',
    features: [{ key: 'homework.onlineSubmission', name: 'Hand in from the app', state: 'live' }, { key: 'homework.grading', name: 'Grades and feedback', state: 'live' },
      { key: 'homework.holiday', name: 'Holiday homework, set for a break', state: 'live' }],
    pages: [P('hw', 'Homework', 'homework', 'G H', '/homework', 'Teach', ['homework.read'])],
    app: [
      A('dock', 'homework', 'Homework', FAMILY), A('home', 'homework', 'Homework to do', FAMILY), A('quick', 'homework', 'Homework', FAMILY),
      A('quick', 'assignHomework', 'Set homework', ['teacher']), A('quick', 'grade', 'Grade', ['teacher'], 'homework.grading'),
    ],
    settings: ['homework.goalPct', 'homework.showClassProgress', 'homework.handedInBy', 'homework.handInWith', 'homework.defaultDueDays', 'homework.marked', 'homework.defaultMarks', 'homework.setBy', 'homework.busyDay'],
    permissions: ['homework.read', 'homework.write'],
    messages: ['homework.new', 'homework.graded', 'homework.returned'],
    imports: ['homework'],
    approvals: [],
    flows: [
      F('Homework is set, handed in from the app and graded', ['homework.write', 'family'], ['homework.read', 'family'], { tells: ['homework.new', 'homework.graded', 'homework.returned'] }),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: ['homework'] },
    dashboard: [],
  },
  {
    key: 'exams', state: 'live', addOnPerStudentYear: 60, requires: ['people'], backend: true,
    name: 'Exams and results', blurb: 'The exam timetable, marks, results and report cards.',
    features: [
      { key: 'exams.resultsInApp', name: 'Results in the app', state: 'live' }, { key: 'exams.reportCards', name: 'The year’s result and report cards', state: 'live' },
      { key: 'exams.hpc', name: 'Areas rated beside the marks', state: 'live' }, { key: 'exams.admitCards', name: 'Admit cards', state: 'live' },
      { key: 'exams.seating', name: 'Seating plans', state: 'live' },
    ],
    pages: [P('ex', 'Exams', 'exams', 'G X', '/exams', 'Teach', ['exams.read'], { tabs: [{ key: 'exams', label: 'Exams' }, { key: 'year-results', label: 'The year’s result', feature: 'exams.reportCards' }] })],
    app: [A('home', 'nextExam', 'Next exam', FAMILY), A('quick', 'enterMarks', 'Enter marks', ['teacher'])],
    settings: ['exams.types', 'exams.weights', 'exams.bestOf', 'exams.structures', 'results.areas', 'results.card', 'exams.remarks', 'results.showRank', 'results.rankWithin', 'results.rounding', 'results.decimals', 'grading.scale', 'grading.passPct', 'grading.schemes', 'exams.defaultMaxMarks', 'exams.marksBy', 'approvals.results', 'exams.recheckDays', 'exams.recheckFee', 'exams.reevaluation', 'exams.reevaluationFee', 'exams.leadDays'],
    permissions: ['exams.read', 'exams.write', 'exams.publish'],
    messages: ['exam.timetable', 'exam.results', 'exam.reopened', 'exam.recheck', 'exam.recheckDeclined', 'exam.rechecked'],
    imports: ['marks'],
    approvals: ['results', 'recheck'],
    flows: [
      F('An exam is scheduled and its teachers enter marks', ['exams.write'], ['exams.read', 'family'], { tells: ['exam.timetable'] }),
      F('The year’s result is made from the exams, checked and sent to families', ['exams.publish'], ['exams.read', 'family'], { tells: ['exam.results'] }),
      F('Results are published to families, and reopened with a reason', ['exams.publish'], ['exams.read', 'family'], { tells: ['exam.results', 'exam.reopened'] }),
      F('Where the school checks results first, the people in its results steps decide before families see them', ['exams.publish'], ['exams.read'], { decided: 'results', tells: ['exam.results'] }),
      F('A family asks for a subject’s marks to be rechecked; once the school accepts, that mark is corrected and the family told', ['family'], ['exams.read', 'family'], { decided: 'recheck', tells: ['exam.recheck', 'exam.recheckDeclined', 'exam.rechecked'] }),
    ],
    blocks: { workflows: ['results', 'recheck', 'reevaluation'], templates: ['reportCard', 'admitCard'], series: [], entities: [], vocabulary: ['reportCard', 'exam'] },
    dashboard: [{ kind: 'new', key: 'scheduleExam', label: 'Schedule an exam', blurb: 'Dates and subjects for a class', to: '/exams?new=1', keys: 'N E', icon: 'exams', anyOf: ['exams.write'] }],
  },
  {
    key: 'fees', state: 'live', addOnPerStudentYear: 80, requires: ['people'], backend: true, setup: 'fees.setup',
    name: 'Fees', blurb: 'Fee structures, invoices, payments, receipts and reminders.',
    features: [
      { key: 'fees.onlinePayment', name: 'Families pay in the app', state: 'live' }, { key: 'fees.reminders', name: 'Fee reminders', state: 'live' },
      { key: 'fees.lateFines', name: 'Late fines', state: 'live' }, { key: 'fees.concessions', name: 'Concession rules', state: 'live' },
      { key: 'fees.taxReceipts', name: 'Tax receipts', state: 'live' }, { key: 'fees.refunds', name: 'Refunds', state: 'live' }, { key: 'fees.taxStatement', name: 'Fee certificates for tax', state: 'live' }, { key: 'fees.tally', name: 'Tally export', state: 'planned' },
    ],
    pages: [P('fee', 'Fees', 'fees', 'G E', '/fees', 'Money', ['fees.read'], {
      tabs: [{ key: 'overview', label: 'Overview' }, { key: 'invoices', label: 'Invoices' }, { key: 'receipts', label: 'Receipts' }, { key: 'online', label: 'Online payments', feature: 'fees.onlinePayment' }, { key: 'structure', label: 'Fee structure' }],
    })],
    app: [A('dock', 'fees', 'Fees', ['parent']), A('home', 'dueStack', 'Fees due', ['parent']), A('quick', 'payFees', 'Pay fees', ['parent'], 'fees.onlinePayment')],
    settings: [
      'fees.receiptPrefix', 'fees.receiptStart', 'fees.receiptNote', 'fees.paymentMethods', 'fees.categories', 'fees.plans', 'fees.concessions', 'fees.concessionsAddUp', 'fees.advances', 'fees.anyAmount', 'fees.bounceCharge', 'fees.lateFeePct', 'fees.lateRule', 'fees.remindDaysBefore', 'fees.reminderDays', 'tax.name', 'tax.number', 'tax.numberLabel',
      'tax.code', 'tax.codeLabel', 'tax.ratePct', 'tax.inclusive', 'tax.split', 'tax.heads', 'tax.headRates', 'tax.yearStarts', 'fees.taxStatementHeads', 'fees.taxStatementTitle', 'fees.taxStatementNote', 'fees.refundApprovalAbove', 'fees.dailyTarget', 'feeStructures.schoolEdits',
    ],
    permissions: ['fees.read', 'fees.collect', 'fees.waive', 'fees.refund', 'fees.setup'],
    messages: ['fees.reminder', 'fees.overdue', 'fees.receipt', 'fees.receiptCancelled', 'fees.refunded', 'fees.notReceived'],
    imports: ['fee_heads', 'fee_structures', 'fee_dues', 'payments'],
    approvals: ['fee_waiver', 'receipt_cancel'],
    flows: [
      F('The kinds of fee and what each grade pays are set, and students are billed', ['fees.setup'], ['fees.read']),
      F('A fee is paid at the desk or in the app, with a receipt; families are reminded of what is due', ['fees.collect', 'family'], ['fees.read', 'family'], { tells: ['fees.receipt', 'fees.reminder', 'fees.overdue'] }),
      F('A waiver or concession is asked for and decided', ['fees.collect', 'fees.waive'], ['fees.read'], { decided: 'fee_waiver' }),
      F('A receipt is cancelled, by a second person', ['fees.collect', 'fees.refund'], ['fees.read', 'family'], { decided: 'receipt_cancel', tells: ['fees.receiptCancelled'] }),
      F('A family pays straight into the school’s bank and gives the payment’s number; the office finds it in the bank, or tells them it is not there', ['family', 'fees.collect'], ['fees.read', 'family'], { tells: ['fees.receipt', 'fees.notReceived'] }),
      F('An online payment is refunded', ['fees.refund'], ['fees.read', 'family'], { tells: ['fees.refunded'] }),
    ],
    blocks: { workflows: ['fee_waiver', 'receipt_cancel'], templates: ['receipt', 'feeStatement'], series: ['fees.receiptPrefix'], entities: [], vocabulary: ['fees'] },
    dashboard: [
      { kind: 'widget', key: 'fees', label: 'Fees by type', blurb: 'What each kind of fee has collected' },
      { kind: 'new', key: 'collectFee', label: 'Collect a fee', blurb: 'Record a payment at the desk', to: '/fees?collect=1', keys: 'N F', icon: 'fees', anyOf: ['fees.collect'] },
    ],
  },
  {
    key: 'notices', state: 'live', addOnPerStudentYear: 20, requires: [], backend: true,
    name: 'Notices', blurb: 'Announcements to families and staff: scheduled, acknowledged and approved.',
    features: [{ key: 'notices.attachments', name: 'Photos and files with a notice', state: 'live' }, { key: 'notices.teacherPosts', name: 'Teachers post from the app', state: 'live' }, { key: 'notices.numbered', name: 'Numbered circulars', state: 'live', off: true }],
    pages: [P('notice', 'Notices', 'notices', 'G N', '/notices', 'Reach', ['notices.read'])],
    app: [
      A('dock', 'notices', 'Notices', ['parent', 'student', 'teacher']), A('home', 'notices', 'Latest notices', ['parent', 'student', 'teacher']),
      A('quick', 'postNotice', 'Post a notice', ['teacher'], 'notices.teacherPosts'),
    ],
    settings: ['approvals.notice', 'notices.categories', 'notices.number'],
    permissions: ['notices.read', 'notices.write', 'notices.publish', 'notices.pin'],
    messages: ['notice.published', 'notice.reminder'],
    imports: [],
    approvals: ['notice'],
    flows: [
      F('A notice is written, approved where the school asks, published and pinned', ['notices.write', 'notices.publish', 'notices.pin'], ['notices.read', 'family', 'staff'], { decided: 'notice', tells: ['notice.published', 'notice.reminder'] }),
    ],
    blocks: { workflows: ['notice'], templates: [], series: ['notices.number'], entities: [], vocabulary: [] },
    dashboard: [{ kind: 'new', key: 'postNotice', label: 'Post a notice', blurb: 'To families, a class or staff', to: '/notices?new=1', keys: 'N N', icon: 'notices', anyOf: ['notices.write'] }],
  },
  {
    key: 'chat', state: 'live', addOnPerStudentYear: 40, requires: ['people'], backend: true,
    name: 'Messages', blurb: 'Conversations between staff and families.',
    features: [
      { key: 'chat.familyChat', name: 'Families start conversations', state: 'live' }, { key: 'chat.studentChat', name: 'Students message teachers', state: 'live' },
      { key: 'chat.calls', name: 'Call the office from a chat', state: 'live' },
    ],
    pages: [P('msg', 'Messages', 'messages', 'G G', '/messages', 'Reach', ['messages.read'])],
    app: [A('dock', 'chat', 'Chat', EVERYONE), A('quick', 'messageTeacher', 'Message a teacher', FAMILY, 'chat.familyChat')],
    settings: ['chat.familiesWriteTo', 'chat.studentsWriteTo', 'chat.officeHours', 'chat.quickReplies'],
    permissions: ['messages.read', 'messages.write'],
    messages: ['chat.message'],
    imports: [],
    approvals: [],
    flows: [
      F('A family and the school talk about a child', ['messages.write', 'family'], ['messages.read', 'family'], { tells: ['chat.message'] }),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'events', state: 'live', addOnPerStudentYear: 20, requires: [], backend: true,
    name: 'Events', blurb: 'The school calendar, events and RSVPs.',
    features: [{ key: 'events.rsvp', name: 'RSVPs from families', state: 'live' }, { key: 'events.results', name: 'Participants, winners and house places', state: 'live' }],
    pages: [P('evt', 'Events', 'events', 'G V', '/events', 'Reach', ['events.read'])],
    app: [
      A('dock', 'events', 'Events', ['parent', 'student', 'teacher']), A('home', 'events', 'Coming up', ['parent', 'student', 'teacher']),
      A('quick', 'events', 'Events', FAMILY),
    ],
    settings: ['events.categories', 'events.showGoing'],
    permissions: ['events.read', 'events.write'],
    messages: ['event.created', 'event.changed', 'event.cancelled'],
    imports: [],
    approvals: [],
    flows: [
      F('An event goes on the calendar and families say whether they are coming', ['events.write', 'family'], ['events.read', 'family'], { tells: ['event.created', 'event.changed', 'event.cancelled'] }),
      F('Who took part and who won is kept for each event, by house', ['events.write'], ['events.read']),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'gallery', state: 'live', addOnPerStudentYear: 20, requires: ['people'], backend: true,
    name: 'Gallery', blurb: 'Albums of photos and videos by class and event, shared with families who consented to photos.',
    features: [{ key: 'gallery.videos', name: 'Videos in albums', state: 'live' }, { key: 'gallery.downloads', name: 'Families save and share photos', state: 'live' }],
    pages: [P('gal', 'Gallery', 'gallery', 'G O', '/gallery', 'Reach', ['gallery.read'])],
    app: [A('dock', 'gallery', 'Gallery', ['parent', 'student', 'teacher'])],
    settings: ['gallery.videoMb'],
    permissions: ['gallery.read', 'gallery.write', 'gallery.publish'],
    messages: ['gallery.album'],
    imports: [],
    approvals: [],
    flows: [
      F('Photos and videos are added to an album, on the web or by a teacher in the app', ['gallery.write'], ['gallery.publish']),
      F('An album is shared with families who agreed to photos', ['gallery.publish'], ['gallery.read', 'family'], { tells: ['gallery.album'] }),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'library', state: 'live', addOnPerStudentYear: 30, requires: ['people'], backend: true,
    name: 'Library', blurb: 'The catalogue, loans to students and staff, fines and reservations.',
    features: [{ key: 'library.reservations', name: 'Reserve and renew from the app', state: 'live' }],
    pages: [P('lib', 'Library', 'library', 'G B', '/library', 'Campus', ['library.read'], { tabs: [{ key: 'books', label: 'Books' }, { key: 'loans', label: 'Loans' }, { key: 'waiting', label: 'Waiting', feature: 'library.reservations' }] })],
    app: [A('dock', 'library', 'Library', ['parent', 'student', 'teacher'])],
    settings: ['library.loanDays', 'library.finePerDay', 'library.maxRenewals', 'library.maxLoans', 'library.staffMaxLoans', 'library.itemTypes', 'library.typeRules', 'library.memberTypes', 'library.fineGraceDays', 'library.fineCap', 'library.finesTo', 'library.accessionPrefix', 'library.classification', 'library.lostTimes'],
    permissions: ['library.read', 'library.write'],
    messages: ['library.ready', 'library.overdue', 'library.cancelled'],
    imports: ['library_books', 'library_loans'],
    approvals: [],
    flows: [
      F('Books are catalogued, lent, renewed and returned; families reserve from the app', ['library.write', 'family'], ['library.read', 'family'], { tells: ['library.ready', 'library.overdue', 'library.cancelled'] }),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'transport', state: 'live', addOnPerStudentYear: 60, requires: ['people'], backend: true,
    name: 'Transport', blurb: 'Routes, stops, who rides which bus, route fees, drivers’ trips and the live bus.',
    features: [{ key: 'transport.routes', name: 'Routes, stops and route fees', state: 'live' }, { key: 'transport.liveBus', name: 'Live bus tracking', state: 'live' }],
    pages: [P('bus', 'Transport', 'transport', 'G J', '/transport', 'Campus', ['transport.read'], {
      tabs: [{ key: 'routes', label: 'Routes' }, { key: 'riders', label: 'Riders' }, { key: 'live', label: 'Live bus', feature: 'transport.liveBus' }],
    })],
    app: [A('dock', 'transport', 'Transport', FAMILY), A('dock', 'trips', 'Trips', ['driver'], 'transport.liveBus')],
    settings: ['transport.families', 'transport.officeLive', 'transport.nearMinutes', 'transport.sessions', 'transport.feeBy', 'transport.slabs', 'transport.feePer', 'transport.crewMarks', 'transport.crewCalls', 'transport.familyCalls', 'transport.needsAttendant', 'transport.attendantGender', 'transport.documents'],
    permissions: ['transport.read', 'transport.write'],
    messages: ['bus.near', 'bus.late', 'bus.dropped', 'transport.documentDue'],
    imports: ['transport_routes', 'transport'],
    approvals: [],
    flows: [
      F('Routes, stops, buses and drivers are set, and riders put on them', ['transport.write'], ['transport.read', 'family']),
      F('The papers of each bus, its driver and attendant are kept with when they run out; the office and the driver are reminded first', ['transport.write'], ['transport.read', 'driver'], { tells: ['transport.documentDue'] }),
      F('The driver runs the day’s trips and families follow the bus', ['driver'], ['transport.read', 'family'], { tells: ['bus.near', 'bus.late', 'bus.dropped'] }),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: ['bus'] },
    dashboard: [],
  },
  {
    key: 'staffAttendance', state: 'live', addOnPerStudentYear: 20, requires: ['people'], backend: true,
    name: 'Staff attendance and leave', blurb: 'Staff check in and out on the app or on the school’s attendance machine, or the office marks them; leave types, balances and requests.',
    features: [{ key: 'staffAttendance.leave', name: 'Staff leave and balances', state: 'live' }],
    pages: [P('sat', 'Staff attendance', 'staffTime', 'G .', '/staff-attendance', 'People', ['staffAttendance.read'], {
      tabs: [{ key: 'today', label: 'Today' }, { key: 'leave', label: 'Leave', feature: 'staffAttendance.leave' }, { key: 'balances', label: 'Balances', feature: 'staffAttendance.leave' }, { key: 'month', label: 'Month' }],
    })],
    app: [A('home', 'checkIn', 'Check in', ['teacher', 'driver']), A('quick', 'staffLeave', 'Ask for leave', ['teacher', 'driver'], 'staffAttendance.leave')],
    settings: ['staffAttendance.checkIn', 'staffAttendance.from', 'staffAttendance.lateAfter', 'staffAttendance.until', 'staffAttendance.checkOut', 'staffAttendance.earlyBefore', 'staffAttendance.outUntil',
      'staffAttendance.place', 'staffAttendance.radius', 'staffAttendance.accuracy', 'staffAttendance.outAtSchool', 'staffAttendance.marks', 'staffLeave.types', 'staffLeave.year'],
    permissions: ['staffAttendance.read', 'staffAttendance.manage'],
    messages: ['staffLeave.decided'],
    imports: ['leave_balances'],
    approvals: ['staff_leave'],
    flows: [
      F('Staff check in from the app, or the office marks them', ['staff', 'staffAttendance.manage'], ['staffAttendance.read']),
      F('A member of staff asks for leave and their line manager decides', ['staff', 'staffAttendance.manage'], ['staffAttendance.read', 'staff'], { decided: 'staff_leave', tells: ['staffLeave.decided'] }),
    ],
    blocks: { workflows: ['staff_leave'], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'syllabus', state: 'live', addOnPerStudentYear: 20, requires: ['people'], backend: true,
    name: 'Syllabus', blurb: 'What each class learns this year, planned by month or week, marked as it is taught, with who is behind.',
    features: [{ key: 'syllabus.goals', name: 'Topics tied to learning goals', state: 'live' }, { key: 'syllabus.tracker', name: 'How far every class is', state: 'live' }],
    pages: [P('syllabus', 'Syllabus', 'syllabus', 'G 1', '/syllabus', 'Teach', ['syllabus.read'], { tabs: [
      { key: 'plan', label: 'Plan' }, { key: 'tracker', label: 'Tracker', feature: 'syllabus.tracker' }] })],
    app: [A('home', 'learning', 'Learning this week', FAMILY), A('quick', 'syllabusWeek', 'This week’s topics', ['teacher'])],
    settings: ['syllabus.states', 'syllabus.by', 'syllabus.approval', 'syllabus.families', 'syllabus.goals'],
    permissions: ['syllabus.read', 'syllabus.write', 'syllabus.mark'],
    messages: [],
    imports: ['syllabus'],
    approvals: ['syllabus'],
    flows: [
      F('A class’s syllabus is planned, and approved where the school asks', ['syllabus.write'], ['syllabus.read'], { decided: 'syllabus' }),
      F('A topic is marked as taught, and families see it where the school shows it', ['syllabus.mark'], ['syllabus.read', 'family']),
    ],
    blocks: { workflows: ['syllabus'], templates: [], series: [], entities: [], vocabulary: ['unit', 'topic'] },
    dashboard: [],
  },
  {
    key: 'daily', state: 'live', addOnPerStudentYear: 20, requires: ['people'], backend: true,
    name: 'Daily report', blurb: 'Each young child’s day: food, nap, mood and what they did, filled for the whole class in a few taps and sent to families.',
    features: [],
    pages: [P('daily', 'Daily report', 'daily', 'G 2', '/daily', 'Teach', ['daily.read'])],
    app: [A('home', 'dailyReport', 'Today’s report', ['parent']), A('quick', 'fillDaily', 'Fill the daily report', ['teacher'])],
    settings: ['daily.items', 'daily.send', 'daily.sendAt', 'daily.photos'],
    permissions: ['daily.read', 'daily.write'],
    messages: ['daily.report'],
    imports: [],
    approvals: [],
    flows: [
      F('The day of each child is filled by their teacher and goes to the family', ['daily.write'], ['daily.read', 'family'], { tells: ['daily.report'] }),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'progress', state: 'live', addOnPerStudentYear: 20, requires: ['people'], backend: true,
    name: 'Progress cards', blurb: 'What each child can do, observed and never tested: skills at levels, teachers’ notes with photos, the child’s own page and the parents’ view.',
    features: [{ key: 'progress.observations', name: 'Teachers’ notes through the term', state: 'live' }, { key: 'progress.parentView', name: 'Parents answer on the card', state: 'live' }],
    pages: [P('prog', 'Progress cards', 'progress', 'G 3', '/progress', 'Teach', ['progress.read'], { tabs: [{ key: 'cards', label: 'Cards' }, { key: 'observations', label: 'Notes', feature: 'progress.observations' }] })],
    app: [A('quick', 'rateProgress', 'Progress cards', ['teacher']), A('quick', 'progressCard', 'Progress card', ['parent'])],
    settings: ['progress.skills', 'progress.levels', 'progress.card', 'progress.childAsks', 'progress.parentAsks', 'progress.notes'],
    permissions: ['progress.read', 'progress.write', 'progress.send'],
    messages: ['progress.sent'],
    imports: [],
    approvals: [],
    flows: [
      F('A teacher notes what a child does through the term', ['progress.write'], ['progress.read', 'family']),
      F('The term’s card is filled by the teacher, sent to families and answered by them', ['progress.write', 'progress.send', 'family'], ['progress.read', 'family'], { tells: ['progress.sent'] }),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'health', state: 'live', addOnPerStudentYear: 20, requires: ['people'], backend: true,
    name: 'Health and safety', blurb: 'Allergies and conditions every teacher must know, medicine given with the family’s consent, accidents, and check-ups through the year.',
    features: [{ key: 'health.medicine', name: 'Medicine at school', state: 'live' }, { key: 'health.accidents', name: 'Accidents', state: 'live' }, { key: 'health.checkups', name: 'Check-ups', state: 'live' }],
    pages: [P('health', 'Health', 'health', 'G 4', '/health', 'Campus', ['health.read'], { tabs: [{ key: 'conditions', label: 'Allergies and conditions' }, { key: 'medicine', label: 'Medicine', feature: 'health.medicine' }, { key: 'accidents', label: 'Accidents', feature: 'health.accidents' }, { key: 'checkups', label: 'Check-ups', feature: 'health.checkups' }] })],
    app: [A('quick', 'medicineToday', 'Health and medicine', ['teacher']), A('quick', 'health', 'Health', ['parent'])],
    settings: ['health.kinds', 'health.families', 'health.familiesAsk', 'health.medicineConsent', 'health.checkupMonths', 'health.checkupItems'],
    permissions: ['health.read', 'health.write'],
    messages: ['health.accident', 'health.medicineGiven', 'health.medicineConsent', 'health.medicineAnswered'],
    imports: ['health_notes'],
    approvals: [],
    flows: [
      F('What a teacher must know about a child is written down by the office or the family', ['health.write', 'family'], ['health.read', 'family']),
      F('A family asks for a medicine, or agrees to one; it is given at its times and they are told', ['family', 'health.write'], ['health.read', 'family'], { tells: ['health.medicineConsent', 'health.medicineAnswered', 'health.medicineGiven'] }),
      F('An accident is written down and the family told at once', ['health.write'], ['health.read', 'family'], { tells: ['health.accident'] }),
      F('A class is checked: height, weight and what else the school records', ['health.write'], ['health.read', 'family']),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'daycare', state: 'live', addOnPerStudentYear: 20, requires: ['people'], backend: true,
    name: 'Daycare and extra hours', blurb: 'Hours beyond the school day: who is booked, in and out times, late pick-ups, and the bill on the family’s fees.',
    features: [{ key: 'daycare.billing', name: 'The month’s bill on the family’s fees', state: 'live', needs: 'fees' }],
    pages: [P('daycare', 'Daycare', 'daycare', 'G 5', '/daycare', 'Campus', ['daycare.read'], { tabs: [{ key: 'today', label: 'Today' }, { key: 'bookings', label: 'Bookings' }, { key: 'bill', label: 'Billing', feature: 'daycare.billing', anyOf: ['daycare.manage'] }] })],
    app: [A('quick', 'daycareToday', 'Daycare', ['teacher']), A('quick', 'daycare', 'Daycare', ['parent'])],
    settings: ['daycare.plans', 'daycare.familiesAsk', 'daycare.graceMinutes', 'daycare.lateCharge', 'daycare.lateEvery'],
    permissions: ['daycare.read', 'daycare.mark', 'daycare.manage'],
    messages: ['daycare.answered', 'daycare.late'],
    imports: [],
    approvals: [],
    flows: [
      F('A family asks for daycare or the office books it', ['family', 'daycare.manage'], ['daycare.read', 'family'], { tells: ['daycare.answered'] }),
      F('Children are marked in and out, a late pick-up is charged, and the month is billed', ['daycare.mark', 'daycare.manage'], ['daycare.read', 'family'], { tells: ['daycare.late'] }),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'menu', state: 'live', addOnPerStudentYear: 5, requires: ['people'], backend: true,
    name: 'Weekly menu', blurb: 'What the school serves each day, planned a week at a time and shown to families.',
    features: [],
    pages: [P('menu', 'Menu', 'menu', 'G 6', '/menu', 'Campus', ['menu.write'])],
    app: [A('home', 'menuToday', 'Today’s menu', FAMILY)],
    settings: ['menu.meals', 'menu.families'],
    permissions: ['menu.write'],
    messages: [],
    imports: [],
    approvals: [],
    flows: [
      F('The week’s menu is written and families read it', ['menu.write'], ['family']),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'inventory', state: 'live', addOnPerStudentYear: 10, requires: ['people'], backend: true,
    name: 'Stock and kits', blurb: 'Uniforms, books and kits: how many are left, who was given what, and the charge on their fees.',
    features: [{ key: 'inventory.issue', name: 'Giving things out to children', state: 'live' }],
    pages: [P('stock', 'Stock', 'stock', 'G 7', '/stock', 'Campus', ['stock.read'], { tabs: [{ key: 'items', label: 'Items' }, { key: 'given', label: 'Given out', feature: 'inventory.issue' }] })],
    app: [],
    settings: ['inventory.kinds'],
    permissions: ['stock.read', 'stock.manage'],
    messages: [],
    imports: ['stock_items'],
    approvals: [],
    flows: [
      F('Stock comes in, is given to children and charged to their fees', ['stock.manage'], ['stock.read']),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'inspection', state: 'live', addOnPerStudentYear: 10, requires: ['people'], backend: true,
    name: 'Inspection folder', blurb: 'The school’s own papers with a reminder before each runs out, grown-ups per class, missing papers, the registers in one file, and a private record of concerns.',
    features: [{ key: 'inspection.concerns', name: 'Concerns about a child’s safety', state: 'live' }],
    pages: [P('insp', 'Inspection folder', 'inspection', 'G 8', '/inspection', 'School', ['inspection.read', 'concerns.manage'], { tabs: [{ key: 'folder', label: 'Folder', anyOf: ['inspection.read'] }, { key: 'concerns', label: 'Concerns', feature: 'inspection.concerns', anyOf: ['concerns.manage'] }] })],
    app: [],
    settings: ['inspection.papers', 'inspection.childrenPerTeacher', 'inspection.childrenPerHelper', 'inspection.helpers'],
    permissions: ['inspection.read', 'inspection.manage', 'concerns.manage'],
    messages: ['inspection.due'],
    imports: [],
    approvals: [],
    flows: [
      F('The school’s papers are kept, renewed in time and shown to an inspector with the registers', ['inspection.manage'], ['inspection.read'], { tells: ['inspection.due'] }),
      F('A concern about a child’s safety is written down and followed up, seen by few', ['concerns.manage'], ['concerns.manage']),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'campuses', state: 'live', addOnPerStudentYear: 0, requires: ['people'], backend: true,
    name: 'Branches', blurb: 'One view of an owner’s schools: students, attendance, fees and enquiries side by side.',
    features: [],
    pages: [P('branches', 'Branches', 'campus', 'G 9', '/branches', 'Home', ['campuses.read'])],
    app: [],
    settings: ['campuses.share'],
    permissions: ['campuses.read'],
    messages: [],
    imports: [],
    approvals: [],
    flows: [
      F('The owner reads how each branch is doing', ['campuses.read'], ['campuses.read']),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'diary', state: 'live', addOnPerStudentYear: 20, requires: ['people'], backend: true,
    name: 'Class diary', blurb: 'What was done in class, what to bring and notes to families, with remarks for one child and families’ acknowledgements.',
    features: [],
    pages: [P('diary', 'Diary', 'diary', 'G W', '/diary', 'Teach', ['diary.read', 'diary.write'])],
    app: [A('dock', 'diary', 'Diary', FAMILY), A('home', 'diary', 'Today’s diary', FAMILY), A('quick', 'writeDiary', 'Write the diary', ['teacher'])],
    settings: ['diary.kinds', 'diary.writers', 'diary.ack', 'diary.rules'],
    permissions: ['diary.read', 'diary.write'],
    messages: ['diary.entry'],
    imports: ['diary'],
    approvals: [],
    flows: [
      F('A class’s diary is written and families acknowledge it', ['diary.write', 'family'], ['diary.read', 'family'], { tells: ['diary.entry'] }),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'ptm', state: 'live', addOnPerStudentYear: 10, requires: ['people'], backend: true,
    name: 'Parent-teacher meetings', blurb: 'Meeting days with each teacher’s slots, booked by families in the app, in person or online, with reminders.',
    features: [{ key: 'ptm.register', name: 'A register of who came', state: 'live' }, { key: 'ptm.committee', name: 'The parent committee', state: 'live', off: true }],
    pages: [P('ptm', 'Meetings', 'meetings', 'G Z', '/meetings', 'Reach', ['meetings.read'], { tabs: [{ key: 'meetings', label: 'Meetings' }, { key: 'committee', label: 'Parent committee', feature: 'ptm.committee' }] })],
    app: [A('quick', 'bookMeeting', 'Book a meeting', ['parent']), A('quick', 'mySlots', 'My meeting slots', ['teacher'])],
    settings: ['ptm.remind', 'ptm.familiesCancel', 'ptm.committeeRoles', 'ptm.committeeEvery', 'ptm.committeeParents', 'ptm.committeeWomen'],
    permissions: ['meetings.read', 'meetings.manage'],
    messages: ['meeting.open', 'meeting.reminder', 'meeting.cancelled', 'committee.meeting'],
    imports: [],
    approvals: [],
    flows: [
      F('A meeting day is planned and families book a time with each teacher', ['meetings.manage', 'family'], ['meetings.read', 'staff', 'family'], { tells: ['meeting.open', 'meeting.reminder', 'meeting.cancelled'] }),
      F('The parent committee is named, meets and keeps its minutes', ['meetings.manage'], ['meetings.read'], { tells: ['committee.meeting'] }),
      F('Who came on the day is marked for each class, booked or not', ['meetings.read'], ['meetings.read']),
    ],
    blocks: { workflows: [], templates: [], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'visitors', state: 'live', addOnPerStudentYear: 20, requires: ['people'], backend: true,
    name: 'Visitors and gate pass', blurb: 'The visitor log and invitations, gate passes for leaving early, who may collect a child, late arrivals and the emergency roll call.',
    features: [{ key: 'visitors.invites', name: 'Visitors invited ahead', state: 'live' }, { key: 'visitors.gatePass', name: 'Gate passes for leaving early', state: 'live' }, { key: 'visitors.pickup', name: 'Who may collect a child', state: 'live' },
      { key: 'visitors.handover', name: 'Hand children over in the teacher’s app', state: 'live', off: true, needs: 'visitors.pickup' }, { key: 'visitors.lateArrivals', name: 'Late arrivals at the desk', state: 'live' }, { key: 'visitors.headcount', name: 'Emergency roll call', state: 'live' }],
    pages: [P('vis', 'Visitors', 'visitors', 'G I', '/visitors', 'Campus', ['visitors.read'], {
      tabs: [{ key: 'today', label: 'On site' }, { key: 'expected', label: 'Expected', feature: 'visitors.invites' }, { key: 'passes', label: 'Gate passes', feature: 'visitors.gatePass' }, { key: 'pickup', label: 'Pick-up', feature: 'visitors.pickup' }, { key: 'late', label: 'Late arrivals', feature: 'visitors.lateArrivals', when: (s) => usesMark((s['attendance.statuses'] ?? DEFAULT_ATTENDANCE_MARKS) as AttendanceMarkDef[], 'late') }, { key: 'roll', label: 'Roll call', feature: 'visitors.headcount' }],
    })],
    app: [{ ...A('quick', 'gatePass', 'Leave early and pick-up', ['parent']), any: ['visitors.gatePass', 'visitors.pickup'] }, A('quick', 'inviteVisitor', 'Invite a visitor', ['teacher'], 'visitors.invites'), A('quick', 'handover', 'Hand over at the gate', ['teacher'], 'visitors.handover')],
    settings: ['visitors.purposes', 'visitors.idTypes', 'visitors.invitesNeedApproval', 'visitors.badgeNumber', 'visitors.gatePassNumber', 'visitors.passConsent', 'visitors.pickupCode', 'visitors.require', 'visitors.pickupNamedOnly', 'visitors.pickupPhoto'],
    permissions: ['visitors.read', 'visitors.manage', 'visitors.handover'],
    messages: ['visitor.arrived', 'visitor.pass', 'gatepass.consent', 'gatepass.decided', 'pickup.done'],
    imports: ['pickup_people'],
    approvals: ['gate_pass', 'visitor'],
    flows: [
      F('A visitor is invited or signed in at the gate, and their host told', ['visitors.manage', 'staff'], ['visitors.read'], { decided: 'visitor', tells: ['visitor.arrived', 'visitor.pass'] }),
      F('A child leaves early on an approved pass, or is collected with the family’s code', ['family', 'visitors.manage', 'visitors.handover'], ['visitors.read', 'family'], { decided: 'gate_pass', tells: ['gatepass.consent', 'gatepass.decided', 'pickup.done'] }),
    ],
    blocks: { workflows: ['gate_pass', 'visitor'], templates: ['visitorBadge', 'gatePass'], series: ['visitors.badgeNumber', 'visitors.gatePassNumber'], entities: ['visitor'], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'certificates', state: 'live', addOnPerStudentYear: 10, requires: ['people'], backend: true,
    name: 'Certificates and ID cards', blurb: 'Certificates in the school’s own words, asked for by families, checked and numbered, each with a QR code to prove it; ID cards for students and staff.',
    features: [{ key: 'certificates.idCards', name: 'ID cards', state: 'live' }],
    pages: [P('cert', 'Certificates', 'certificates', 'G C', '/certificates', 'People', ['certificates.read'], { tabs: [{ key: 'requests', label: 'Requests' }, { key: 'register', label: 'Issued' }, { key: 'cards', label: 'ID cards', feature: 'certificates.idCards', anyOf: ['certificates.issue'] }] })],
    app: [A('quick', 'certificates', 'Certificates', ['parent'])],
    settings: ['certificates.types', 'certificates.dues', 'certificates.number'],
    permissions: ['certificates.read', 'certificates.issue'],
    messages: ['certificate.ready', 'certificate.declined', 'certificate.revoked'],
    imports: [],
    approvals: ['certificate'],
    flows: [
      F('A certificate is asked for, checked and issued with its QR code; ID cards are printed', ['family', 'certificates.read', 'certificates.issue'], ['certificates.read', 'family'], { decided: 'certificate', tells: ['certificate.ready', 'certificate.declined', 'certificate.revoked'] }),
      F('Certificates are asked for an event’s children, through the school’s certificate steps', ['certificates.read'], ['certificates.read'], { decided: 'certificate' }),
    ],
    blocks: { workflows: ['certificate', 'withdrawal'], templates: ['certificate', 'idCard'], series: ['certificates.number'], entities: [], vocabulary: [] },
    dashboard: [],
  },
  {
    key: 'payroll', state: 'live', addOnPerStudentYear: 40, requires: ['people'], backend: true,
    name: 'Payroll', blurb: 'Each person’s pay by the school’s heads, the deductions the law asks for, the month’s run with unpaid days taken off, approved by a second person; payslips, the bank file and the year’s tax form.',
    features: [{ key: 'payroll.appSlips', name: 'Payslips in the app', state: 'live' }],
    pages: [P('pay', 'Payroll', 'payroll', 'G ;', '/payroll', 'People', ['payroll.read'], {
      tabs: [{ key: 'runs', label: 'Months' }, { key: 'pay', label: 'Staff pay' }],
    })],
    app: [A('quick', 'payslips', 'Payslips', ['teacher', 'driver'], 'payroll.appSlips')],
    settings: ['payroll.heads', 'payroll.rules', 'payroll.dayBasis', 'payroll.secondPerson', 'payroll.bankCodeName', 'payroll.taxFormTitle', 'payroll.taxNumberField'],
    permissions: ['payroll.read', 'payroll.manage'],
    messages: ['payroll.paid'],
    imports: [],
    approvals: ['payroll'],
    flows: [
      F('Each member of staff’s pay is set: an amount for each head, the deductions that are not theirs, and their bank account', ['payroll.manage'], ['payroll.read']),
      F('The month’s pay is worked out from the staff attendance register, a second person approves it, and it is paid by a bank file; each person gets their payslip', ['payroll.manage'], ['payroll.read', 'staff'], { decided: 'payroll', tells: ['payroll.paid'] }),
      F('The year’s pay and tax form is printed for each member of staff', ['payroll.manage'], ['payroll.read']),
    ],
    blocks: { workflows: ['payroll'], templates: ['payslip', 'payTaxForm'], series: [], entities: [], vocabulary: [] },
    dashboard: [],
  },
  // Not built yet (features master): the switch exists so plans and prices can name them; it cannot be turned on until they ship.
  planned('lms', 'Study material and online tests', 'Course material, quizzes and online tests.'),
  planned('helpdesk', 'Helpdesk and grievances', 'Tickets and grievances from families and staff.'),
  planned('surveys', 'Surveys', 'Surveys and feedback forms.'),
  planned('behaviour', 'Behaviour', 'Merits, incidents and follow-up.'),
  planned('hostel', 'Hostel', 'Rooms, allocation, attendance and hostel fees.'),
  planned('alumni', 'Alumni', 'Alumni directory and events.'),
  planned('canteen', 'Canteen wallet', 'Cashless canteen with a prepaid wallet.'),
  planned('assistant', 'AI assistant', 'At-risk alerts, report-card comment drafts and smart reminders.'),
]);

const BY_KEY = new Map(MODULES.map((m) => [m.key, m]));

export function moduleByKey(key: string): ModuleManifest | undefined {
  return BY_KEY.get(key);
}

export const CORE_MODULES = MODULES.filter((m) => m.core).map((m) => m.key);

/** Adds the modules each module needs, drops unknown keys, always keeps the core ones. Keeps manifest order. */
export function closeModules(keys: readonly string[]): string[] {
  const want = new Set<string>();
  const visit = (k: string) => {
    const m = BY_KEY.get(k);
    if (!m || want.has(k)) return;
    want.add(k);
    m.requires.forEach(visit);
  };
  CORE_MODULES.forEach(visit);
  keys.forEach(visit);
  return MODULES.filter((m) => want.has(m.key)).map((m) => m.key);
}

const FEATURES = new Map(MODULES.flatMap((m) => m.features.map((f) => [f.key, localized({ ...f, module: m.key })] as const)));

export function featureByKey(key: string): (FeatureDef & { module: string }) | undefined {
  return FEATURES.get(key);
}

/** Modules the school has today: its entitlement within each module's dates (a trial ends, a module starts later), plus what they need. */
export function activeModules(ent: Pick<EntitlementDoc, 'modules' | 'dates'>, today: string = schoolToday()): string[] {
  const inDates = ent.modules.filter((k) => {
    const d = ent.dates?.[k];
    return !d || ((!d.from || d.from <= today) && (!d.until || today <= d.until));
  });
  return closeModules(inDates);
}

/** Features the school has inside `modules`: built ones are on unless the console switched them off; planned ones never are. */
/** Whether a school has a feature: what Tangent set for it, or the feature's own default (on, unless it is declared off). */
export function featureOn(key: string, features: Record<string, boolean> | undefined): boolean {
  return features?.[key] ?? !MODULES.some((m) => m.features.some((f) => f.key === key && f.off));
}

export function activeFeatures(ent: Pick<EntitlementDoc, 'features'>, modules: readonly string[]): string[] {
  const on = (k: string): boolean => { const f = FEATURES.get(k);
    return f ? modules.includes(f.module) && f.state !== 'planned' && featureOn(k, ent.features) && (!f.needs || on(f.needs)) : modules.includes(k); };
  return [...FEATURES.keys()].filter(on);
}

/** Modules that would stop working if `key` were switched off. */
export function dependents(key: string, enabled: readonly string[]): string[] {
  return enabled.filter((k) => k !== key && (BY_KEY.get(k)?.requires ?? []).includes(key));
}

/** Whether a school with these modules and features has `key` (a module or a feature). */
export const hasKey = (has: { modules: readonly string[]; features: readonly string[] }, key: string | undefined): boolean =>
  !key || has.modules.includes(key) || has.features.includes(key);

const pieces = (slot: AppPiece['slot']) => MODULES.flatMap((m) => m.app.filter((p) => p.slot === slot).map((p) => ({ ...p, module: m.key })));

/** What the app can put in its dock, on its home screen and in its quick buttons, with the module and roles of each: built from MODULES. */
export const APP_CATALOG: Record<AppPiece['slot'], (AppPiece & { module: string })[]> = localized({ dock: pieces('dock'), home: pieces('home'), quick: pieces('quick') });
/** Whether a school that has these modules and features has this piece of the app. */
export const pieceOn = (p: (typeof APP_CATALOG)['dock'][number], has: { modules: readonly string[]; features: readonly string[] }): boolean =>
  has.modules.includes(p.module) && hasKey(has, p.feature) && (!p.any || p.any.some((k) => hasKey(has, k)));

/** The settings each page shows: its own list, or, for a module's first page, what no other page of the module names. */
function pageSettings(m: ModuleManifest, p: AdminPage): string[] {
  if (p.settings) return p.settings;
  if (m.pages[0] !== p) return [];
  const claimed = new Set(m.pages.flatMap((x) => x.settings ?? []));
  return m.settings.filter((k) => !claimed.has(k));
}

/** The Settings tab a page gets when the school owns any of its settings (product map rule 7: a setting is edited where it applies). */
const SETTINGS_TAB: AdminTab = { key: 'settings', label: 'Settings', anyOf: ['settings.read'] };

/** Every admin page with its module, in menu order. */
export const ADMIN_PAGES: (AdminPage & { module: string })[] = localized(ADMIN_GROUPS.flatMap((g) => MODULES.flatMap((m) => m.pages.filter((p) => p.group === g).map((p) => {
  const settings = pageSettings(m, p).filter((k) => k in SETTINGS_META);
  const tabbed = settings.some((k) => settingOwner(k) === 'school') && p.path !== '/profile';
  // A page without tabs gets one for itself first, so its Settings sit beside it.
  // Whoever reads the school's settings sees the tab, and so does the holder of the module's own setup permission (fees.setup).
  const tab = m.setup ? { ...SETTINGS_TAB, anyOf: [...SETTINGS_TAB.anyOf!, m.setup] } : SETTINGS_TAB;
  const tabs = tabbed ? [...(p.tabs?.length ? p.tabs : [{ key: 'main', label: p.label }]), tab] : p.tabs;
  return { ...p, module: m.key, settings, ...(tabs ? { tabs } : {}) };
}))));

/** The admin page a path belongs to: its own, or the closest one above it (`/students/x` is Students). */
export function pageForPath(path: string): (AdminPage & { module: string }) | undefined {
  return ADMIN_PAGES.find((p) => p.path === path) ?? ADMIN_PAGES.filter((p) => p.path !== '/' && path.startsWith(`${p.path}/`)).sort((a, b) => b.path.length - a.path.length)[0];
}

/** Whether a person with `permissions` (null: no check) may see something guarded by `anyOf`. */
const may = (permissions: readonly string[] | null, anyOf: readonly string[] | undefined) => !permissions || !anyOf?.length || anyOf.some((p) => permissions.includes(p));

/** The admin menu for a school: pages whose module (and feature) it has, that the person may open, Moving in only before go-live. */
export function adminMenu(has: { modules: readonly string[]; features: readonly string[] }, permissions: readonly string[] | null, live: boolean):
  { group: AdminGroup; pages: (AdminPage & { module: string })[] }[] {
  const shown = ADMIN_PAGES.filter((p) => has.modules.includes(p.module) && hasKey(has, p.feature) && may(permissions, p.anyOf) && !(p.untilLive && live))
    .map((p) => {
      // A setting that acts on another module or feature is left out without it, and the Settings tab with the last of them.
      const settings = p.settings?.filter((k) => hasKey(has, SETTINGS_META[k as keyof typeof SETTINGS_META]?.with));
      const tabs = p.tabs?.filter((t) => hasKey(has, t.feature) && may(permissions, t.anyOf) && (t.key !== SETTINGS_TAB.key || !p.settings?.length || !!settings?.length));
      return { ...p, settings, tabs: tabs?.length === 1 && tabs[0]!.key === 'main' ? [] : tabs };
    });
  return ADMIN_GROUPS.map((group) => ({ group, pages: shown.filter((p) => p.group === group) })).filter((g) => g.pages.length);
}

/** The dashboard's widgets and "new" shortcuts for a school and a person. */
export function dashboardPieces(has: { modules: readonly string[]; features: readonly string[] }, permissions: readonly string[] | null): (DashboardPiece & { module: string })[] {
  return MODULES.filter((m) => has.modules.includes(m.key)).flatMap((m) => m.dashboard.map((d) => ({ ...d, module: m.key })))
    .filter((d) => hasKey(has, d.feature) && may(permissions, d.anyOf));
}
