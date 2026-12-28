import { z } from 'zod';
import { localized } from './i18n.js';

/**
 * Every action a role can be allowed to do. The admin hides UI and the API refuses requests from this one list.
 * `settings.manage` lets a person change the school's own settings, for the modules they may also change (Library settings
 * need `library.write` too); Tangent's own settings and locks stay with the console.
 */
export const PERMISSIONS = [
  'students.read',
  'students.write',
  'students.contacts',
  'attendance.read',
  'attendance.mark',
  'fees.read',
  'fees.collect',
  'fees.waive',
  'fees.setup',
  'notices.read',
  'notices.write',
  'notices.publish',
  'notices.pin',
  'approvals.read',
  'approvals.decide',
  'timetable.read',
  'timetable.edit',
  'timetable.publish',
  'settings.read',
  'settings.manage',
  'privacy.manage',
  'staff.read',
  'staff.write',
  'classes.all',
  'audit.read',
  'reports.read',
  'homework.read',
  'homework.write',
  'exams.read',
  'exams.write',
  'exams.publish',
  'admissions.read',
  'admissions.write',
  'messages.read',
  'messages.write',
  'events.read',
  'events.write',
  'setup.write',
  'fees.refund',
  'library.read',
  'library.write',
  'transport.read',
  'transport.write',
  'gallery.read',
  'gallery.write',
  'gallery.publish',
  'year.manage',
  'forms.read',
  'forms.manage',
  'staffAttendance.read',
  'staffAttendance.manage',
  'diary.read',
  'diary.write',
  'syllabus.read',
  'syllabus.write',
  'syllabus.mark',
  'daily.read',
  'daily.write',
  'progress.read',
  'progress.write',
  'progress.send',
  'health.read',
  'health.write',
  'daycare.read',
  'daycare.mark',
  'daycare.manage',
  'menu.write',
  'stock.read',
  'stock.manage',
  'inspection.read',
  'inspection.manage',
  'concerns.manage',
  'visitors.handover',
  'campuses.read',
  'meetings.read',
  'meetings.manage',
  'visitors.read',
  'visitors.manage',
  'certificates.read',
  'certificates.issue',
  'payroll.read',
  'payroll.manage',
  'web.use',
] as const;
export const Permission = z.enum(PERMISSIONS);
export type Permission = z.infer<typeof Permission>;

export interface PermissionInfo {
  key: Permission;
  area: string;
  label: string;
  /** Needs a second person to approve when the school turns approvals on. */
  sensitive?: boolean;
}

/** The module (or feature) a permission belongs to. A school without it never sees the permission in a role. The rest are core. */
export const PERMISSION_NEEDS: Partial<Record<Permission, string>> = {
  'attendance.read': 'attendance', 'attendance.mark': 'attendance',
  'fees.read': 'fees', 'fees.collect': 'fees', 'fees.waive': 'fees', 'fees.setup': 'fees',
  'notices.read': 'notices', 'notices.write': 'notices', 'notices.publish': 'notices', 'notices.pin': 'notices',
  'timetable.read': 'timetable', 'timetable.edit': 'timetable', 'timetable.publish': 'timetable',
  'homework.read': 'homework', 'homework.write': 'homework',
  'exams.read': 'exams', 'exams.write': 'exams', 'exams.publish': 'exams',
  'admissions.read': 'people.admissions', 'admissions.write': 'people.admissions',
  'messages.read': 'chat', 'messages.write': 'chat',
  'events.read': 'events', 'events.write': 'events',
  'fees.refund': 'fees.refunds',
  'library.read': 'library', 'library.write': 'library',
  'transport.read': 'transport', 'transport.write': 'transport',
  'gallery.read': 'gallery', 'gallery.write': 'gallery', 'gallery.publish': 'gallery',
  'staffAttendance.read': 'staffAttendance', 'staffAttendance.manage': 'staffAttendance', 'diary.read': 'diary', 'diary.write': 'diary',
  'syllabus.read': 'syllabus', 'syllabus.write': 'syllabus', 'syllabus.mark': 'syllabus',
  'daily.read': 'daily', 'daily.write': 'daily', 'progress.read': 'progress', 'progress.write': 'progress', 'progress.send': 'progress', 'health.read': 'health', 'health.write': 'health', 'daycare.read': 'daycare', 'daycare.mark': 'daycare', 'daycare.manage': 'daycare', 'menu.write': 'menu', 'stock.read': 'inventory', 'stock.manage': 'inventory', 'inspection.read': 'inspection', 'inspection.manage': 'inspection', 'concerns.manage': 'inspection', 'visitors.handover': 'visitors.handover', 'campuses.read': 'campuses',
  'meetings.read': 'ptm', 'meetings.manage': 'ptm', 'visitors.read': 'visitors', 'visitors.manage': 'visitors', 'certificates.read': 'certificates', 'certificates.issue': 'certificates',
  'payroll.read': 'payroll', 'payroll.manage': 'payroll',
};

/** Whether a school with these modules and features can use the permission. */
export function permissionAvailable(p: string, has: { modules: readonly string[]; features: readonly string[] }): boolean {
  const need = PERMISSION_NEEDS[p as Permission];
  return !need || has.modules.includes(need) || has.features.includes(need);
}

export const PERMISSION_CATALOG: PermissionInfo[] = localized([
  { key: 'students.read', area: 'People', label: 'See students and guardians' },
  { key: 'students.write', area: 'People', label: 'Add and edit students' },
  { key: 'students.contacts', area: 'People', label: 'See families’ phone numbers, email and address', sensitive: true },
  { key: 'staff.read', area: 'People', label: 'See staff' },
  { key: 'staff.write', area: 'People', label: 'Add and edit staff', sensitive: true },
  { key: 'classes.all', area: 'People', label: 'See and work with every class (students, attendance, homework, marks, diary, family messages), not only the ones they teach', sensitive: true },
  { key: 'attendance.read', area: 'Attendance', label: 'See attendance' },
  { key: 'attendance.mark', area: 'Attendance', label: 'Mark attendance' },
  { key: 'fees.read', area: 'Fees', label: 'See fees and payments' },
  { key: 'fees.collect', area: 'Fees', label: 'Record payments' },
  { key: 'fees.waive', area: 'Fees', label: 'Waive or reduce fees', sensitive: true },
  { key: 'fees.setup', area: 'Fees', label: 'Set the kinds of fee, fee structures and how fees work', sensitive: true },
  { key: 'notices.read', area: 'Notices', label: 'See notices' },
  { key: 'notices.write', area: 'Notices', label: 'Write notices' },
  { key: 'notices.publish', area: 'Notices', label: 'Publish notices to families and to the whole school' },
  { key: 'notices.pin', area: 'Notices', label: 'Pin notices to the top' },
  { key: 'approvals.read', area: 'Approvals', label: 'See the approvals queue' },
  { key: 'approvals.decide', area: 'Approvals', label: 'Approve or decline requests' },
  { key: 'timetable.read', area: 'Timetable', label: 'See the timetable' },
  { key: 'timetable.edit', area: 'Timetable', label: 'Edit periods and cover' },
  { key: 'timetable.publish', area: 'Timetable', label: 'Publish the timetable' },
  { key: 'settings.read', area: 'Settings', label: 'See the school’s settings' },
  { key: 'settings.manage', area: 'Settings', label: 'Change the school’s settings (each module’s with its own write permission)', sensitive: true },
  { key: 'privacy.manage', area: 'Settings', label: 'Log and answer families’ data requests', sensitive: true },
  { key: 'audit.read', area: 'Settings', label: 'Read the audit log' },
  { key: 'reports.read', area: 'Reports', label: 'See reports' },
  { key: 'homework.read', area: 'Homework', label: 'See homework' },
  { key: 'homework.write', area: 'Homework', label: 'Set homework and record hand-ins' },
  { key: 'exams.read', area: 'Exams', label: 'See exams and results' },
  { key: 'exams.write', area: 'Exams', label: 'Create exams and enter marks' },
  { key: 'exams.publish', area: 'Exams', label: 'Publish results to families', sensitive: true },
  { key: 'admissions.read', area: 'Admissions', label: 'See enquiries and applications' },
  { key: 'admissions.write', area: 'Admissions', label: 'Move applications and enrol students' },
  { key: 'messages.read', area: 'Messages', label: 'See family messages' },
  { key: 'messages.write', area: 'Messages', label: 'Write to families' },
  { key: 'events.read', area: 'Events', label: 'See the calendar' },
  { key: 'events.write', area: 'Events', label: 'Add and change events' },
  { key: 'fees.refund', area: 'Fees', label: 'Refund online payments', sensitive: true },
  { key: 'library.read', area: 'Library', label: 'See the catalogue and loans' },
  { key: 'library.write', area: 'Library', label: 'Add books, issue and take back' },
  { key: 'transport.read', area: 'Transport', label: 'See routes, stops and the bus' },
  { key: 'transport.write', area: 'Transport', label: 'Change routes and who rides them' },
  { key: 'gallery.read', area: 'Gallery', label: 'See albums' },
  { key: 'gallery.write', area: 'Gallery', label: 'Add albums, photos and videos (for the classes they work with)' },
  { key: 'gallery.publish', area: 'Gallery', label: 'Share albums with families, or hide them' },
  { key: 'year.manage', area: 'School setup', label: 'Promote students, start a new year and record leavers', sensitive: true },
  { key: 'forms.read', area: 'Forms', label: 'See forms and their answers' },
  { key: 'forms.manage', area: 'Forms', label: 'Make forms and read their answers' },
  { key: 'staffAttendance.read', area: 'Staff attendance', label: 'See staff attendance, leave and balances' },
  { key: 'staffAttendance.manage', area: 'Staff attendance', label: 'Mark staff attendance, record leave and change balances', sensitive: true },
  { key: 'payroll.read', area: 'Payroll', label: 'See everyone’s pay, payslips and the month’s payroll', sensitive: true },
  { key: 'payroll.manage', area: 'Payroll', label: 'Set staff pay and run the month’s payroll', sensitive: true },
  { key: 'diary.read', area: 'Diary', label: 'Read every class’s diary' },
  { key: 'diary.write', area: 'Diary', label: 'Write in the diary of classes they teach' },
  { key: 'syllabus.read', area: 'Syllabus', label: 'See the syllabus and how far each class is' },
  { key: 'syllabus.write', area: 'Syllabus', label: 'Plan the syllabus of classes they work with' },
  { key: 'syllabus.mark', area: 'Syllabus', label: 'Mark topics as taught in classes they work with' },
  { key: 'daily.read', area: 'Daily report', label: 'See the daily reports' },
  { key: 'daily.write', area: 'Daily report', label: 'Fill and send the daily report of classes they work with' },
  { key: 'progress.read', area: 'Progress cards', label: 'See progress cards and teachers’ notes' },
  { key: 'progress.write', area: 'Progress cards', label: 'Fill progress cards and write notes for classes they work with' },
  { key: 'progress.send', area: 'Progress cards', label: 'Send progress cards to families' },
  { key: 'health.read', area: 'Health', label: 'See health notes, medicine, accidents and check-ups' },
  { key: 'health.write', area: 'Health', label: 'Write health notes, give medicine and record accidents and check-ups' },
  { key: 'daycare.read', area: 'Daycare', label: 'See who is in daycare' },
  { key: 'daycare.mark', area: 'Daycare', label: 'Mark children in and out of daycare' },
  { key: 'daycare.manage', area: 'Daycare', label: 'Book daycare, answer requests and bill it' },
  { key: 'menu.write', area: 'Menu', label: 'Write the week’s menu' },
  { key: 'stock.read', area: 'Stock', label: 'See the stock and who was given what' },
  { key: 'stock.manage', area: 'Stock', label: 'Add stock and give it out' },
  { key: 'inspection.read', area: 'Inspection folder', label: 'See the inspection folder' },
  { key: 'inspection.manage', area: 'Inspection folder', label: 'Keep the school’s papers and download the registers' },
  { key: 'concerns.manage', area: 'Inspection folder', label: 'Read and write concerns about a child’s safety; every reading is logged', sensitive: true },
  { key: 'visitors.handover', area: 'Visitors', label: 'Hand children over at the gate, in the app' },
  { key: 'campuses.read', area: 'Branches', label: 'See the other branches of the group', sensitive: true },
  { key: 'meetings.read', area: 'Meetings', label: 'See parent-teacher meetings and bookings' },
  { key: 'meetings.manage', area: 'Meetings', label: 'Set up parent-teacher meetings and change bookings' },
  { key: 'visitors.read', area: 'Visitors', label: 'See visitors, gate passes and pick-ups' },
  { key: 'visitors.manage', area: 'Visitors', label: 'Sign visitors in and out, let students leave and record pick-ups' },
  { key: 'certificates.read', area: 'Certificates', label: 'See certificates and the issue register' },
  { key: 'certificates.issue', area: 'Certificates', label: 'Issue, cancel and revoke certificates; print ID cards', sensitive: true },
  { key: 'web.use', area: 'Signing in', label: 'Use this admin on the web (without it, they work in the app only)' },
  { key: 'setup.write', area: 'School setup', label: 'Edit classes, subjects, periods, terms, holidays and fee structures (where Tangent allows)' },
]);

export interface RoleTemplate {
  key: string;
  name: string;
  description: string;
  permissions: Permission[];
}

/** The starting roles as the console saves them: the built-in ones stay (they can be renamed and changed), more can be added. */
export const RoleTemplatesPut = z.array(z.object({
  key: z.string().trim().regex(/^[a-z][a-z0-9_]{1,23}$/, 'Use 2 to 24 lowercase letters, numbers or _'),
  name: z.string().trim().min(2, 'Name the role').max(40),
  description: z.string().trim().max(160).default(''),
  permissions: z.array(z.enum(PERMISSIONS)),
})).min(1).max(30);
/** Every starting role of a school works on the web as well as in the app. */
const onTheWeb = (roles: RoleTemplate[]): RoleTemplate[] => roles.map((r) => (r.permissions.includes('web.use') ? r : { ...r, permissions: ['web.use', ...r.permissions] }));

/** Work that spans the whole school: a role holding any of these sees every class (classes.all) when a school is set up. */
export const WHOLE_SCHOOL_PERMISSIONS: readonly Permission[] = ['students.write', 'settings.manage', 'fees.read', 'fees.collect', 'fees.refund', 'admissions.read', 'admissions.write', 'staff.write', 'reports.read',
  'transport.read', 'transport.write', 'library.read', 'library.write', 'visitors.read', 'visitors.manage', 'certificates.read', 'certificates.issue', 'staffAttendance.manage', 'privacy.manage'];
/** A starting role's permissions with classes.all added where its work spans the whole school (school migrations 0073 and 0075 do the same for existing schools). */
export const withWholeSchool = (perms: readonly Permission[]): Permission[] => (perms.some((x) => WHOLE_SCHOOL_PERMISSIONS.includes(x)) && !perms.includes('classes.all') ? [...perms, 'classes.all'] : [...perms]);

/**
 * What the role a school is set up with (the principal's, `locked`) always keeps, whatever else the school changes about it:
 * the keys to the school, so nobody can take away the last way to change roles, settings and staff.
 */
export const KEYS_TO_THE_SCHOOL: readonly Permission[] = ['web.use', 'settings.read', 'settings.manage', 'staff.read', 'staff.write', 'approvals.read', 'approvals.decide', 'audit.read'];

/** Everything a head reads across the school; doing the work stays with the people whose job it is. */
const READ_ALL: Permission[] = ['students.read', 'staff.read', 'attendance.read', 'timetable.read', 'homework.read', 'exams.read', 'diary.read', 'syllabus.read', 'notices.read', 'events.read',
  'messages.read', 'gallery.read', 'library.read', 'transport.read', 'staffAttendance.read', 'meetings.read', 'visitors.read', 'certificates.read', 'admissions.read', 'fees.read',
  'reports.read', 'settings.read', 'forms.read', 'payroll.read', 'daily.read', 'progress.read', 'health.read', 'daycare.read', 'stock.read', 'inspection.read', 'campuses.read'];

/**
 * The starting roles (product map D6): what the console's Blueprints → Starting roles begins with, never what a school is stuck
 * with. Each is a job, not a level: the head oversees and decides, the people who do a piece of work hold it. Which classes a
 * teacher's work covers (those they are class teacher of, every class they teach, the ones they look after) is each module's
 * setting and the staff record, never the role. A school renames, splits or merges them, and a person may hold several.
 */
export const ROLE_TEMPLATES: RoleTemplate[] = onTheWeb([
  {
    key: 'principal', name: 'Principal', description: 'Sees the whole school, decides what is escalated or needs the head’s signature, and runs the school’s settings.',
    permissions: [...READ_ALL, 'classes.all', 'students.contacts', ...KEYS_TO_THE_SCHOOL.filter((p) => !READ_ALL.includes(p)), 'privacy.manage', 'year.manage', 'setup.write', 'fees.waive', 'exams.publish',
      'notices.write', 'notices.publish', 'notices.pin', 'timetable.publish', 'certificates.issue', 'progress.send', 'concerns.manage'],
  },
  {
    key: 'vice_principal', name: 'Vice principal', description: 'Runs the academic day: cover, notices, events and the requests escalated to them.',
    permissions: ['students.read', 'students.contacts', 'staff.read', 'classes.all', 'attendance.read', 'timetable.read', 'timetable.edit', 'timetable.publish', 'homework.read', 'exams.read', 'diary.read', 'syllabus.read',
      'notices.read', 'notices.write', 'notices.publish', 'events.read', 'events.write', 'messages.read', 'staffAttendance.read', 'meetings.read', 'meetings.manage', 'approvals.read',
      'approvals.decide', 'reports.read', 'daily.read', 'progress.read', 'progress.send', 'health.read', 'concerns.manage'],
  },
  {
    key: 'coordinator', name: 'Coordinator', description: 'Looks after some classes or a stage: their timetable, exams, homework and notices.',
    permissions: ['students.read', 'students.contacts', 'attendance.read', 'timetable.read', 'timetable.edit', 'homework.read', 'exams.read', 'exams.write', 'diary.read', 'syllabus.read', 'syllabus.write', 'notices.read',
      'notices.write', 'events.read', 'messages.read', 'messages.write', 'meetings.read', 'meetings.manage', 'approvals.read', 'daily.read', 'progress.read', 'progress.write', 'progress.send', 'health.read'],
  },
  {
    key: 'exams_officer', name: 'Exams officer', description: 'The exam timetable, marks being entered, and results ready for the head to publish.',
    permissions: ['students.read', 'staff.read', 'classes.all', 'exams.read', 'exams.write', 'timetable.read', 'events.read', 'events.write', 'notices.read', 'notices.write', 'approvals.read', 'reports.read'],
  },
  {
    key: 'admissions', name: 'Admissions officer', description: 'Enquiries, applications and enrolment.',
    permissions: ['admissions.read', 'admissions.write', 'students.read', 'students.write', 'students.contacts', 'classes.all', 'events.read', 'notices.read', 'approvals.read', 'reports.read'],
  },
  {
    key: 'front_desk', name: 'Front desk', description: 'Visitors, gate passes, pick-ups, late arrivals and certificate requests.',
    permissions: ['visitors.read', 'visitors.manage', 'students.read', 'students.contacts', 'classes.all', 'attendance.read', 'certificates.read', 'events.read', 'notices.read', 'staff.read', 'approvals.read', 'health.read', 'daycare.read', 'daycare.mark', 'visitors.handover'],
  },
  {
    key: 'accountant', name: 'Accountant', description: 'Fee structures, billing, collection, refunds and money reports; staff pay and the month’s payroll; asks for waivers.',
    permissions: ['fees.read', 'fees.collect', 'fees.refund', 'fees.setup', 'payroll.read', 'payroll.manage', 'daycare.read', 'daycare.manage', 'stock.read', 'stock.manage', 'transport.read', 'students.read', 'students.contacts', 'classes.all', 'reports.read', 'approvals.read', 'events.read', 'notices.read'],
  },
  {
    key: 'librarian', name: 'Librarian', description: 'The catalogue, loans, fines and reservations.',
    permissions: ['library.read', 'library.write', 'students.read', 'staff.read', 'classes.all', 'events.read', 'notices.read'],
  },
  {
    key: 'transport', name: 'Transport manager', description: 'Routes, stops, riders, drivers and the bus.',
    permissions: ['transport.read', 'transport.write', 'students.read', 'students.contacts', 'staff.read', 'classes.all', 'events.read', 'notices.read'],
  },
  {
    key: 'office', name: 'Office manager', description: 'Staff records, staff attendance and leave, the calendar and classes, forms and the gallery.',
    permissions: ['staff.read', 'staff.write', 'staffAttendance.read', 'staffAttendance.manage', 'students.read', 'students.write', 'students.contacts', 'classes.all', 'setup.write', 'events.read',
      'events.write', 'notices.read', 'notices.write', 'forms.read', 'forms.manage', 'gallery.read', 'gallery.write', 'gallery.publish', 'approvals.read', 'timetable.read', 'health.read', 'health.write', 'daycare.read', 'daycare.mark', 'daycare.manage', 'menu.write', 'stock.read', 'stock.manage', 'inspection.read', 'inspection.manage'],
  },
  {
    key: 'teacher', name: 'Teacher', description: 'Their classes: attendance, homework, marks, the diary, families and the requests that come to them.',
    permissions: ['students.read', 'students.contacts', 'attendance.read', 'attendance.mark', 'notices.read', 'notices.write', 'timetable.read', 'homework.read', 'homework.write', 'exams.read',
      'exams.write', 'messages.read', 'messages.write', 'events.read', 'diary.write', 'syllabus.read', 'syllabus.write', 'syllabus.mark', 'daily.read', 'daily.write', 'progress.read', 'progress.write', 'health.read', 'health.write', 'daycare.read', 'daycare.mark', 'visitors.handover', 'meetings.read', 'approvals.read'],
  },
]);

