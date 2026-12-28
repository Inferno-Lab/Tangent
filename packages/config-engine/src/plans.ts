import type { PlanRow } from '@tangent/contracts';

/** Platform plans (section 12.3). The console stores a copy in the registry so prices can change without a release. */
export const DEFAULT_PLANS: PlanRow[] = [
  {
    key: 'starter',
    name: 'Starter',
    perStudentYear: 300,
    modules: ['people', 'attendance', 'notices', 'timetable'],
    limits: { students: 500, storageGb: 5, smsPerMonth: 1000 },
  },
  {
    key: 'standard',
    name: 'Standard',
    perStudentYear: 450,
    modules: ['people', 'attendance', 'fees', 'notices', 'timetable', 'homework', 'events', 'exams'],
    limits: { students: 1500, storageGb: 25, smsPerMonth: 5000 },
  },
  {
    // Priced as Standard until the owner sets its price (console, Plans).
    key: 'preschool',
    name: 'Preschool',
    perStudentYear: 450,
    modules: ['people', 'attendance', 'fees', 'notices', 'events', 'gallery', 'diary', 'syllabus', 'daily', 'progress', 'health', 'daycare', 'menu', 'inventory', 'inspection', 'campuses', 'transport', 'visitors', 'ptm', 'certificates', 'staffAttendance', 'payroll', 'chat', 'homework'],
    limits: { students: 500, storageGb: 50, smsPerMonth: 3000 },
  },
  {
    key: 'premium',
    name: 'Premium',
    perStudentYear: 650,
    modules: ['people', 'attendance', 'fees', 'notices', 'timetable', 'homework', 'events', 'exams', 'chat', 'transport', 'library', 'gallery', 'staffAttendance', 'diary', 'syllabus', 'daily', 'progress', 'health', 'daycare', 'menu', 'inventory', 'inspection', 'campuses', 'ptm', 'visitors', 'certificates', 'payroll'],
    limits: { students: 5000, storageGb: 100, smsPerMonth: 20000 },
  },
];
