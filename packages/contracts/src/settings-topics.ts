import { localized } from './i18n.js';
import { SETTINGS_META } from './settings-meta.js';
import type { SettingKey } from './config.js';

/** A part of a module's settings, named for what someone at the school comes to change ("How families pay"), with a line on what it decides. */
export interface SettingTopic {
  key: string;
  title: string;
  help: string;
  keys: SettingKey[];
}

/**
 * The settings of each group (a module, or a school-wide area) in the parts a school thinks in. A settings page shows each part
 * as a card that reads its settings in words and changes them together; a group with a handful of settings is one part. Every
 * setting of a group listed here is in exactly one of its parts (settings-topics.test.ts).
 */
export const SETTING_TOPICS: Record<string, SettingTopic[]> = localized({
  'School identity': [
    { key: 'name', title: 'Name and contact', help: 'How the school is named and reached, on the app, receipts and report cards.', keys: ['school.name', 'school.shortName', 'school.tagline', 'school.place', 'school.phone', 'school.email', 'school.address', 'brand.logoText', 'brand.logoFileId', 'documents.signatureFileId'] },
    { key: 'numbers', title: 'Registration numbers', help: 'The numbers the board and the government know the school by, printed on certificates and returns.', keys: ['school.numbers'] },
    { key: 'region', title: 'Language, time and money', help: 'The school’s language, its clock and how dates, numbers and money are written.', keys: ['school.language', 'school.country', 'school.timezone', 'school.locale', 'school.currency'] },
    { key: 'documents', title: 'Printed documents', help: 'The layout and wording of receipts and report cards.', keys: ['documents.templates'] },
  ],
  Privacy: [
    { key: 'notice', title: 'The privacy notice', help: 'What families read about what the school keeps, and who to ask.', keys: ['privacy.notice', 'privacy.officerName', 'privacy.officerEmail', 'privacy.officerPhone'] },
    { key: 'consent', title: 'Consent', help: 'Who agrees to the notice, and from what age a student agrees for themselves.', keys: ['privacy.consentRequired', 'privacy.photoConsent', 'privacy.consentAge'] },
    { key: 'keeping', title: 'Keeping records', help: 'How long the records of students who left are kept.', keys: ['privacy.retentionMonths'] },
  ],
  Messaging: [
    { key: 'where', title: 'What is sent and how', help: 'Which message goes by app, text or email, and its wording.', keys: ['notify.rules', 'templates.messages'] },
    { key: 'quiet', title: 'Quiet hours', help: 'When only urgent messages go out.', keys: ['notify.quietFrom', 'notify.quietTo'] },
  ],
  school: [
    { key: 'week', title: 'The school week', help: 'When the school is closed: every week, in some weeks of the month, and the days students stay home; and the day a week starts.', keys: ['calendar.weeklyOff', 'calendar.weeksOffDay', 'calendar.weeksOff', 'calendar.studentsAway', 'calendar.weekStarts'] },
    { key: 'mediums', title: 'Mediums', help: 'The languages the school teaches in, where it has more than one. Each class is taught in one.', keys: ['classes.mediums'] },
    { key: 'grouping', title: 'Wings and kinds of subject', help: 'How grades are grouped under a head, and how subjects are sorted.', keys: ['classes.wings', 'classes.subjectKinds'] },
    { key: 'yearEnd', title: 'Year-end', help: 'What changes as students move up to the next year.', keys: ['year.rollOrder'] },
    { key: 'requests', title: 'Requests and who decides them', help: 'The steps each request goes through, and whether staff answer them in the app.', keys: ['workflows.steps', 'approvals.alone', 'approvals.inApp'] },
    { key: 'reports', title: 'Registers and reports', help: 'The registers the school keeps and its own reports, on the Reports page.', keys: ['reports.registers'] },
    { key: 'dashboard', title: 'The dashboard', help: 'What the dashboard shows the office.', keys: ['dashboard.rollClasses'] },
    { key: 'tangent', title: 'What the school changes itself', help: 'Parts of the school’s data that Tangent keeps for it, or lets it change.', keys: ['roles.schoolEdits', 'classes.schoolEdits', 'calendar.schoolEdits'] },
  ],
  people: [
    { key: 'record', title: 'What you keep about each student', help: 'What the office must fill in, the school’s own fields, and how names and addresses are written.', keys: ['students.required', 'students.off', 'students.documents', 'fields.custom', 'people.nameOrder', 'people.addressFormat', 'students.correctable'] },
    { key: 'choices', title: 'Choices on a student’s record', help: 'The lists the office picks from: genders, how guardians are related, blood groups and houses.', keys: ['lists.genders', 'lists.relationships', 'lists.bloodGroups', 'people.houses'] },
    { key: 'numbers', title: 'Admission numbers', help: 'How a new student’s number is made when none is typed in.', keys: ['people.admissionNumber', 'people.admissionStart'] },
    { key: 'serviceBook', title: 'Service book', help: 'The qualifications and documents recorded for each member of staff.', keys: ['staff.qualifications', 'staff.documents'] },
    { key: 'words', title: 'Words and letters', help: 'What the school calls things, and the letters it prints about the app.', keys: ['vocab.words', 'letters.family', 'letters.student'] },
    { key: 'admissions', title: 'Enquiries and admission', help: 'Where enquiries come from, the steps to enrolment and applying online.', keys: ['admissions.sources', 'admissions.stages', 'admissions.onlineForm', 'admissions.applicationFee', 'admissions.acceptDays'] },
    { key: 'followups', title: 'Following up enquiries', help: 'What the office plans next with a family, and why some say no.', keys: ['admissions.followupKinds', 'admissions.declineReasons'] },
    { key: 'admissionRules', title: 'Who gets a seat', help: 'The age each grade asks for, the seats each grade has, seats kept for categories, and points that rank applications.',
      keys: ['admissions.ageCutoff', 'admissions.ageRules', 'admissions.seats', 'admissions.categories', 'admissions.points'] },
  ],
  attendance: [
    { key: 'roll', title: 'Taking the roll', help: 'Who takes it, how often a day, when the reminder goes and how long it stays open to change.', keys: ['attendance.rollBy', 'attendance.registers', 'attendance.pmFrom', 'attendance.remindAt', 'attendance.changeSaved', 'attendance.lockAfterDays'] },
    { key: 'marks', title: 'Marks and reasons', help: 'The marks a teacher gives and the reasons families give for an absence.', keys: ['attendance.statuses', 'leave.reasons'] },
    { key: 'families', title: 'Telling families', help: 'Whether a family hears the moment their child is marked absent.', keys: ['attendance.notifyParents'] },
    { key: 'goals', title: 'Goals and warnings', help: 'The attendance the school aims for, and when a student is flagged.', keys: ['attendance.goalPct', 'attendance.persistentPct'] },
  ],
  exams: [
    { key: 'kinds', title: 'Exams and their weight', help: 'The kinds of exam, how much each counts, and the usual marks and notice.', keys: ['exams.types', 'exams.weights', 'exams.bestOf', 'exams.defaultMaxMarks', 'exams.leadDays'] },
    { key: 'grading', title: 'Grades and passing', help: 'The grades marks turn into, and the mark that passes.', keys: ['grading.scale', 'grading.passPct', 'grading.schemes'] },
    { key: 'year', title: 'The year’s result', help: 'The parts of a subject, what passes, marks that may be added, and what follows.', keys: ['exams.structures'] },
    { key: 'card', title: 'The year’s report card', help: 'The areas rated beside the marks, and what the card shows.', keys: ['results.areas', 'results.card'] },
    { key: 'results', title: 'How results are worked out', help: 'Rounding, decimals and ranks on results and report cards.', keys: ['results.rounding', 'results.decimals', 'results.rankWithin', 'results.showRank'] },
    { key: 'entry', title: 'Entering marks', help: 'Who enters each subject’s marks, and whether results are checked before they go out.', keys: ['exams.marksBy', 'approvals.results'] },
    { key: 'recheck', title: 'Rechecks', help: 'Whether families may ask for a subject’s marks to be checked again, for how long and at what fee.', keys: ['exams.recheckDays', 'exams.recheckFee', 'exams.reevaluation', 'exams.reevaluationFee'] },
    { key: 'remarks', title: 'Remarks', help: 'The remarks teachers pick from on a report card.', keys: ['exams.remarks'] },
  ],
  fees: [
    { key: 'paying', title: 'How families pay', help: 'The ways the office takes money, and the fee categories families are in.', keys: ['fees.paymentMethods', 'fees.categories', 'fees.advances', 'fees.anyAmount', 'fees.bounceCharge'] },
    { key: 'plans', title: 'Parts and concessions', help: 'How a fee is paid in parts over the year, and what is taken off it for whom.', keys: ['fees.plans', 'fees.concessions', 'fees.concessionsAddUp'] },
    { key: 'late', title: 'Reminders and late fees', help: 'When families are reminded, and what is added when a fee is late.', keys: ['fees.remindDaysBefore', 'fees.reminderDays', 'fees.lateFeePct', 'fees.lateRule'] },
    { key: 'receipts', title: 'Receipts', help: 'How receipts are numbered and what they say at the bottom.', keys: ['fees.receiptPrefix', 'fees.receiptStart', 'fees.receiptNote'] },
    { key: 'tax', title: 'Tax', help: 'The tax on fees, how it is shown, and the school’s tax number.', keys: ['tax.name', 'tax.number', 'tax.numberLabel', 'tax.code', 'tax.codeLabel', 'tax.ratePct', 'tax.inclusive', 'tax.split', 'tax.heads', 'tax.headRates'] },
    { key: 'taxStatement', title: 'Fee certificate for tax', help: 'The certificate families show the tax office: the country’s tax year, the heads it counts and what it says.', keys: ['tax.yearStarts', 'fees.taxStatementHeads', 'fees.taxStatementTitle', 'fees.taxStatementNote'] },
    { key: 'office', title: 'Refunds and the day’s target', help: 'When a refund needs a second person, and what the office aims to collect a day.', keys: ['fees.refundApprovalAbove', 'fees.dailyTarget', 'feeStructures.schoolEdits'] },
  ],
  homework: [
    { key: 'setting', title: 'Setting homework', help: 'Who sets it, when it is due, whether it is marked, and who records that it was handed in.', keys: ['homework.setBy', 'homework.defaultDueDays', 'homework.busyDay', 'homework.marked', 'homework.defaultMarks', 'homework.handedInBy', 'homework.handInWith'] },
    { key: 'progress', title: 'Progress', help: 'The hand-in rate the school aims for, and whether families see the class’s.', keys: ['homework.goalPct', 'homework.showClassProgress'] },
  ],
  library: [
    { key: 'loans', title: 'Loans', help: 'How long a loan lasts, how many at a time and how often it can be renewed.', keys: ['library.loanDays', 'library.maxLoans', 'library.staffMaxLoans', 'library.maxRenewals'] },
    { key: 'fines', title: 'Fines', help: 'What a late return costs, from when, up to what, where fines are paid, and what a lost item costs.', keys: ['library.finePerDay', 'library.fineGraceDays', 'library.fineCap', 'library.finesTo', 'library.lostTimes'] },
    { key: 'catalogue', title: 'Catalogue', help: 'How copies are numbered and books are classed.', keys: ['library.accessionPrefix', 'library.classification'] },
    { key: 'items', title: 'Items and members', help: 'The kinds of item and of member, each with its own rules.', keys: ['library.itemTypes', 'library.typeRules', 'library.memberTypes'] },
  ],
  payroll: [
    { key: 'pay', title: 'What pay is made of', help: 'The heads each month’s pay is set out in, and how an unpaid day comes off it.', keys: ['payroll.heads', 'payroll.dayBasis'] },
    { key: 'law', title: 'Deductions the law asks for', help: 'The country’s deductions and their rates: check them as each tax year starts.', keys: ['payroll.rules'] },
    { key: 'run', title: 'Approving and paying', help: 'Who approves the month’s pay, and the bank file and tax form it makes.', keys: ['payroll.secondPerson', 'payroll.bankCodeName', 'payroll.taxFormTitle', 'payroll.taxNumberField'] },
  ],
  staffAttendance: [
    { key: 'how', title: 'How staff mark their day', help: 'Through the school’s attendance machine, by checking in on the app, or by the office.', keys: ['staffAttendance.checkIn'] },
    { key: 'in', title: 'Checking in', help: 'When checking in opens, when it is late, and when it closes.', keys: ['staffAttendance.from', 'staffAttendance.lateAfter', 'staffAttendance.until'] },
    { key: 'out', title: 'Checking out', help: 'Whether staff check out, when leaving is early, and until when they can.', keys: ['staffAttendance.checkOut', 'staffAttendance.earlyBefore', 'staffAttendance.outUntil'] },
    { key: 'where', title: 'At school', help: 'Where the school is, and how close staff are to check in and out on the app.', keys: ['staffAttendance.place', 'staffAttendance.radius', 'staffAttendance.accuracy', 'staffAttendance.outAtSchool'] },
    { key: 'marks', title: 'Marks', help: 'The marks the office gives a day.', keys: ['staffAttendance.marks'] },
    { key: 'leave', title: 'Leave', help: 'The kinds of leave, how many days each, and when the leave year starts.', keys: ['staffLeave.types', 'staffLeave.year'] },
  ],
  visitors: [
    { key: 'visits', title: 'Visits', help: 'Why people visit, the ID they show, their badge numbers and invitations.', keys: ['visitors.purposes', 'visitors.idTypes', 'visitors.badgeNumber', 'visitors.invitesNeedApproval', 'visitors.require'] },
    { key: 'passes', title: 'Gate passes and pick-up', help: 'Leaving early, the family’s say in it, and the code at pick-up.', keys: ['visitors.gatePassNumber', 'visitors.passConsent', 'visitors.pickupCode', 'visitors.pickupNamedOnly', 'visitors.pickupPhoto'] },
  ],
  chat: [
    { key: 'who', title: 'Who can write to whom', help: 'Which staff families and students can start a conversation with.', keys: ['chat.familiesWriteTo', 'chat.studentsWriteTo'] },
    { key: 'hours', title: 'Office hours and quick replies', help: 'When staff are told they are being written to, and the replies they send in a tap.', keys: ['chat.officeHours', 'chat.quickReplies'] },
  ],
});

/**
 * The parts a page's settings fall in, in the order the parts are listed; settings no part names (a group with a handful of
 * them) make one part named `fallback`.
 */
export function topicsFor(keys: readonly string[], fallback: string): SettingTopic[] {
  const groups = [...new Set(keys.map((k) => (SETTINGS_META as Record<string, { group: string } | undefined>)[k]?.group).filter((g): g is string => !!g))];
  const parts = groups.flatMap((g) => SETTING_TOPICS[g] ?? []).map((p) => ({ ...p, keys: p.keys.filter((k) => keys.includes(k)) })).filter((p) => p.keys.length);
  const rest = keys.filter((k) => !parts.some((p) => p.keys.includes(k as SettingKey))) as SettingKey[];
  return rest.length ? [...parts, { key: 'rest', title: fallback, help: '', keys: rest }] : parts;
}
