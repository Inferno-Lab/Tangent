import { Injectable } from '@nestjs/common';
import { fileName, newId, xlsx, type XlsxSheet } from '@tangent/db';
import { REPORT_SOURCES, usesMark, type CustomFieldsSetting, customText, gradeChoices, itemName, type AttendanceMarkDef, type ListItem, type PaymentMethod, type ReportSourceKey, ReportDefs, ownText, type ReportDef, type ReportSource, localized, bestOf, structureFor, type AssessmentStructure, type YearStudent, roundPct, tx, fmtNumber, fmtMoney, fmtDate, addDays, dayMonth, schoolToday, type DataRequestCreate, type DataRequestDecision, type DataRequestRow, type EventReply, type EventRow, type EventSave, type FeeStatus, type InvoiceListQuery, type InvoiceListRow, type InvoiceListSummary, type Paged, type ReceiptRow, type ReportData, type ReportInfo, type ReportQuery, type ThreadCreate, type ThreadDetail, type ThreadPatch, type ThreadReply, type ThreadRow, presentSql } from '@tangent/contracts';
import { schoolContext } from '@tangent/tenancy';
import { runReport, type ReportWords } from './report-engine.js';
import { ApiError, notFound } from '@tangent/nest-kit';
import { maskPhone } from '@tangent/security';
import type { TenantCtx } from '../tenancy/tenant.js';
import { approvalText, feeTitle, said } from './approval-text.js';
import { AuditService, Messenger, SettingsService, type MessageVars } from './support.js';
import { YearResultsService, outcomes } from './year-results.service.js';
import { LearningService } from './learning.service.js';
import { ChatService } from './chat.service.js';

type User = { id: string; name: string };
const esc = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);
const money = (n: number) => fmtMoney(n);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

const REPORTS: ReportInfo[] = localized([
  { id: 'attendance-class', title: 'Attendance by class', blurb: 'How each class’s register read over a period (the last six weeks unless chosen): the share of its days under each of the school’s marks.', area: 'Attendance', filters: ['dates', 'class'], needs: 'attendance', see: 'attendance.read' },
  { id: 'attendance-low', title: 'Low attendance', blurb: 'Students present on fewer days than the school’s attendance goal over a period (this month unless chosen).', area: 'Attendance', filters: ['dates', 'class'], needs: 'attendance', see: 'attendance.read' },
  { id: 'attendance-persistent', title: 'Persistent absence', blurb: 'Students who missed more than the school’s limit of the year so far (Attendance → Settings), leave included, counted in registers.', area: 'Attendance', filters: ['class'], needs: 'attendance', see: 'attendance.read' },
  { id: 'fees-collection', title: 'Fees by type', blurb: 'What was billed, collected and is still due for each kind of fee (fees due in the period, if one is chosen).', area: 'Fees', filters: ['dates', 'class'], needs: 'fees', see: 'fees.read' },
  { id: 'fees-defaulters', title: 'Overdue fees', blurb: 'Students with an unpaid fee past its due date, largest first, with the guardian to call.', area: 'Fees', filters: ['class'], needs: 'fees', see: 'fees.read' },
  { id: 'strength', title: 'Class strength', blurb: 'Students in every class, with the class teacher.', area: 'People', filters: [], needs: null, see: 'students.read' },
  { id: 'results', title: 'Exam results by class', blurb: 'Average and pass rate of every published exam.', area: 'Learning', filters: ['class'], needs: 'exams', see: 'exams.read' },
  { id: 'results-year', title: 'Year result', blurb: 'Each student’s result for the year so far: every published exam, each kind counting as much as Exams → Settings says.', area: 'Learning', filters: ['class'], needs: 'exams', see: 'exams.read' },
  { id: 'homework', title: 'Homework hand-in', blurb: 'How much homework was set and how much came in on time, by class (homework set in the period, if one is chosen).', area: 'Learning', filters: ['dates', 'class'], needs: 'homework', see: 'homework.read' },
]);

/** The office side of the school: invoices and receipts, reports, the family inbox, the calendar and data requests. */
@Injectable()
export class OfficeService {
  constructor(
    private readonly audit: AuditService,
    private readonly messenger: Messenger,
    private readonly settings: SettingsService,
    private readonly chat: ChatService,
    private readonly learning: LearningService,
    private readonly yearResults: YearResultsService,
  ) {}

  // Invoices and receipts

  private invoiceBase(): string {
    return `with inv as (
        select i.id, i.student_id, s.name student_name, c.name class_name, i.head, i.title, i.amount, i.waived_amount waived, invoice_paid(i) paid, i.due_on::text due_on, i.due_on d,
          invoice_owed(i) outstanding,
          case when invoice_owed(i) <= 0 then 'paid' when i.due_on < $1::date then 'overdue' when invoice_paid(i) > 0 then 'partial' else 'due' end status
        from fee_invoices i join students s on s.id = i.student_id join classes c on c.id = s.class_id)`;
  }

  async invoiceList(t: TenantCtx, q: InvoiceListQuery): Promise<Paged<InvoiceListRow> & { summary: InvoiceListSummary }> {
    const params: unknown[] = [schoolToday()];
    const where: string[] = [];
    if (q.status) { params.push(q.status); where.push(`status = $${params.length}`); }
    if (q.head) { params.push(q.head); where.push(`head = $${params.length}`); }
    if (q.query) { params.push(`%${esc(q.query)}%`); where.push(`(student_name ilike $${params.length} or title ilike $${params.length})`); }
    const cond = where.length ? `where ${where.join(' and ')}` : '';
    const [page, sum] = await Promise.all([
      t.pool.query<{ id: string; student_id: string; student_name: string; class_name: string; head: string; title: string; amount: number; waived: number; paid: number; outstanding: number; due_on: string; status: FeeStatus }>(
        `${this.invoiceBase()} select * from inv ${cond} order by d desc, student_name limit ${q.limit} offset ${(q.page - 1) * q.limit}`, params),
      t.pool.query<{ n: string; billed: string; collected: string; outstanding: string }>(
        `${this.invoiceBase()} select count(*) n, coalesce(sum(amount - waived), 0) billed, coalesce(sum(paid), 0) collected, coalesce(sum(outstanding), 0) outstanding from inv ${cond}`, params),
    ]);
    const s = sum.rows[0]!;
    return {
      items: page.rows.map((r) => ({ id: r.id, studentId: r.student_id, studentName: r.student_name, className: r.class_name, head: r.head, title: feeTitle(r.title), amount: r.amount, waived: r.waived, paid: r.paid, outstanding: r.outstanding, dueOn: r.due_on, status: r.status })),
      total: Number(s.n), page: q.page, limit: q.limit,
      summary: { count: Number(s.n), billed: Number(s.billed), collected: Number(s.collected), outstanding: Number(s.outstanding) },
    };
  }

  async receipts(t: TenantCtx, query?: string, page = 1, limit = 25): Promise<Paged<ReceiptRow>> {
    const params = [query ? `%${esc(query)}%` : null];
    const where = `where ($1::text is null or s.name ilike $1 or p.receipt_no ilike $1)`;
    const from = 'from payments p join fee_invoices i on i.id = p.invoice_id join students s on s.id = i.student_id join classes c on c.id = s.class_id left join users u on u.id = p.recorded_by';
    // One row per receipt: a receipt that paid several bills (a family's, at the desk or online) lists them under one number.
    const [{ rows }, total] = await Promise.all([
      t.pool.query<{ id: string; receipt_no: string; student_id: string | null; name: string; class_name: string; title: string; lines: number; amount: number; method: string; reference: string | null; paid_on: string; by: string | null; invoice_id: string; cancelled_at: Date | null; cancel_reason: string; status: 'cleared' | 'pending' | 'bounced'; bank: string }>(
        `select (array_agg(p.id order by p.id))[1] id, p.receipt_no, case when count(distinct s.id) = 1 then min(s.id) end student_id, string_agg(distinct s.name, ', ') "name", string_agg(distinct c.name, ', ') class_name,
           min(i.title) title, count(*)::int lines, sum(p.amount)::float8 amount, min(p.method) method, min(p.reference) reference, min(p.paid_on)::text paid_on,
           min(u.name) "by", (array_agg(p.invoice_id order by p.id))[1] invoice_id, max(p.cancelled_at) cancelled_at, min(p.cancel_reason) cancel_reason, min(p.status) status, min(p.bank) bank
         ${from} ${where} group by p.receipt_no order by min(p.paid_on) desc, p.receipt_no desc limit ${limit} offset ${(page - 1) * limit}`, params),
      t.pool.query<{ n: string }>(`select count(distinct p.receipt_no) n ${from} ${where}`, params),
    ]);
    return {
      items: rows.map((r) => ({ id: r.id, receiptNo: r.receipt_no, studentId: r.student_id, studentName: r.name, className: r.class_name, title: r.lines > 1 ? tx('{n, plural, one {# fee} other {# fees}}', { n: r.lines }) : feeTitle(r.title), amount: r.amount, method: r.method, reference: r.reference, paidOn: r.paid_on, recordedBy: r.by ?? tx('Online'), invoiceId: r.invoice_id, cancelled: !!r.cancelled_at, cancelReason: said(r.cancel_reason ?? ''), status: r.status, bank: r.bank })),
      total: Number(total.rows[0]!.n), page, limit,
    };
  }

  // Reports

  /** The reports the school's modules can fill and this person may read (each report names what reading it needs). */
  async reportList(t: TenantCtx, perms: readonly string[]): Promise<ReportInfo[]> {
    const { modules, features } = await this.settings.effective(t);
    // Reports count the whole school, so they are for people who see every class (a role kept to some classes reads its own pages).
    // shortcut: no report narrowed to a person's own classes; add one with classScope if a school asks for it.
    if (!perms.includes('classes.all')) return [];
    // What a dated report covers when no dates are chosen, as its own query reads it.
    const period: Record<string, string> = { 'attendance-class': tx('Last six weeks'), 'attendance-low': tx('This month'), 'fees-collection': tx('Every due date'), homework: tx('Any time') };
    const fixed = REPORTS.filter((r) => (!r.needs || modules.includes(r.needs)) && perms.includes(r.see)).map((r) => (period[r.id] ? { ...r, period: period[r.id] } : r));
    return [...fixed, ...(await this.registers(t)).filter((d) => !fixed.some((r) => r.id === d.key)).flatMap((d): ReportInfo[] => {
      const src = REPORT_SOURCES[d.source] as ReportSource;
      if ((src.needs && !modules.includes(src.needs) && !features.includes(src.needs)) || !perms.includes(src.see)) return [];
      const covers = { all: src.dated ? tx('Any dates') : undefined, today: tx('Today'), month: tx('This month'), year: tx('This year') }[d.period];
      return [{ id: d.key, title: ownText(d.title), blurb: ownText(d.blurb), area: d.area, filters: [...(src.dated ? ['dates' as const] : []), ...(src.classed ? ['class' as const] : [])], needs: src.needs, see: src.see, ...(covers ? { period: covers } : {}) }];
    })];
  }

  /** How each field's stored keys read in a register: the school's own lists and marks, and fixed words for the rest. */
  private async reportWords(t: TenantCtx, source: ReportSourceKey): Promise<ReportWords> {
    const v = <T>(key: string) => this.settings.value<T>(t, key, [] as T);
    const named = (list: { key: string; name: string }[]) => (k: string) => { const x = list.find((i) => i.key === k); return x ? itemName(x) : k; };
    const fixed = (m: Record<string, string>) => (k: string) => m[k] ?? k;
    const letter = (marks: AttendanceMarkDef[]) => (k: string) => {
      // A mark is kept by its key, or by what it means where the school's own mark was not recorded.
      const m = marks.find((x) => x.key === k) ?? marks.find((x) => x.meaning === k);
      return m ? m.code || itemName(m) : k;
    };
    const yesNo = fixed({ yes: tx('Yes'), no: tx('No') });
    const category = named(await v<ListItem[]>('fees.categories'));
    const words: ReportWords = { fee: feeTitle, fineNote: said, typeName: (v) => tx(v), category, gender: named(await v<ListItem[]>('lists.genders')), overdue: yesNo, absent: yesNo, late: yesNo, read: yesNo };
    if (source === 'students') { const grades = gradeChoices((await t.pool.query<{ grade: number; name: string; section: string }>('select grade, name, section from classes order by grade, name')).rows); words.grade = (g) => grades.find((x) => String(x.value) === g)?.name ?? g; }
    if (source === 'students') words.status = fixed({ active: tx('At school'), left: tx('Left') });
    if (source === 'payments') { words.method = named(await v<PaymentMethod[]>('fees.paymentMethods')); words.status = fixed({ cleared: tx('Cleared'), pending: tx('Waiting'), bounced: tx('Bounced') }); }
    if (source === 'certificates') words.state = fixed({ issued: tx('Issued'), pending: tx('Waiting'), cancelled: tx('Cancelled'), revoked: tx('Revoked'), rejected: tx('Rejected') });
    if (source === 'attendance') words.mark = letter(await v<AttendanceMarkDef[]>('attendance.statuses'));
    if (source === 'syllabus') { words.state = named(await v<ListItem[]>('syllabus.states')); words.done = yesNo; }
    if (source === 'daycare') words.plan = named(await v<ListItem[]>('daycare.plans'));
    if (source === 'copies') {
      words.condition = fixed({ new: tx('New'), good: tx('Good'), worn: tx('Worn'), damaged: tx('Damaged') });
      words.status = fixed({ shelf: tx('In the library'), lost: tx('Lost'), withdrawn: tx('Withdrawn') });
      words.source = fixed({ bought: tx('Bought'), donated: tx('Donated') });
      words.why = fixed({ lost: tx('Lost'), fewer: tx('Fewer copies counted') });
    }
    if (source === 'loans') { words.outcome = fixed({ out: tx('Still out'), returned: tx('Returned'), lost: tx('Lost'), damaged: tx('Damaged') }); words.class = fixed({ '~staff': tx('Staff') }); }
    if (source === 'riders') words.rides = fixed({ both: tx('Both ways'), to: tx('Only to school'), from: tx('Only home') });
    if (source === 'staffAttendance') words.status = letter(await v<AttendanceMarkDef[]>('staffAttendance.marks'));
    if (source === 'visitors') { words.purpose = named(await v<ListItem[]>('visitors.purposes')); words.idType = named(await v<ListItem[]>('visitors.idTypes')); words.photo = yesNo; }
    if (source === 'gatePasses') {
      words.returns = yesNo;
      words.state = fixed({ consent: tx('Waiting for the family'), pending: tx('Waiting'), approved: tx('Approved'), rejected: tx('Rejected'), left: tx('Left'), cancelled: tx('Cancelled') });
    }
    if (source === 'pickups') { words.byCode = yesNo; words.relation = named(await v<ListItem[]>('lists.relationships')); }
    return words;
  }

  /** The registers the school keeps and its own reports (setting reports.registers, preset by the country's pack). */
  private async registers(t: TenantCtx): Promise<ReportDef[]> {
    return ReportDefs.safeParse(await this.settings.value<unknown>(t, 'reports.registers', [])).data ?? [];
  }

  async reportPeriods(t: TenantCtx): Promise<{ name: string; from: string; to: string; kind: 'term' | 'period' }[]> {
    const { rows } = await t.pool.query<{ name: string; from: string; to: string; kind: 'term' | 'period' }>(
      `select name, starts_on::text "from", ends_on::text "to", 'term' kind from terms where year_id = (select id from academic_years where current limit 1)
       union all select name, starts_on::text, ends_on::text, 'period' from reporting_periods where year_id = (select id from academic_years where current limit 1)
       order by 2, 4`);
    return rows;
  }

  async report(t: TenantCtx, id: string, q: ReportQuery, perms: readonly string[]): Promise<ReportData> {
    if (id === 'results' || id === 'results-year') await this.learning.keepMissing(t);
    const info = (await this.reportList(t, perms)).find((r) => r.id === id);
    if (!info) throw notFound('That report');
    if (!REPORTS.some((r) => r.id === id)) {
      const def = (await this.registers(t)).find((d) => d.key === id)!;
      // The school's own fields: named, and their choices written, in the reader's language (as family.service does).
      const own = (await this.settings.value<CustomFieldsSetting>(t, 'fields.custom', {})).student ?? [];
      const lang = schoolContext.getStore()?.lang ?? 'en';
      const words = await this.reportWords(t, def.source);
      // `->>` gives a list as JSON text and a yes/no as 'true'/'false'.
      for (const f of own) words[`custom.${f.key}`] = (v) => customText(f, f.kind === 'multi' ? (JSON.parse(v) as string[]) : f.kind === 'yesno' ? v === 'true' : v, lang);
      return runReport(t, def, q, words, Object.fromEntries(own.map((f) => [`custom.${f.key}`, f.names?.[lang] || tx(f.label)])));
    }
    const today = schoolToday();
    const { last } = await this.settings.openDays(t);
    const cls = q.classId ? (await t.pool.query<{ name: string }>('select name from classes where id = $1', [q.classId])).rows[0]?.name ?? null : null;
    if (q.classId && !cls) throw notFound('That class');
    const dated = !!(q.from || q.to);
    const period = (dflt: [string, string]): [string, string] => [q.from ?? dflt[0], q.to ?? dflt[1]];
    const scope = (p?: [string, string]) => [cls ?? tx('Whole school'), p ? tx('{from} to {to}', { from: dayMonth(p[0]), to: dayMonth(p[1]) }) : ''].filter(Boolean).join(', ');
    const base = { id, title: info.title };
    const between = (x: [string, string]) => tx('{from} to {to}', { from: dayMonth(x[0]), to: dayMonth(x[1]) });
    const fig = (label: string, value: string, note?: string | null, bad?: boolean) => ({ label, value, ...(note ? { note } : {}), ...(bad ? { tone: 'bad' as const } : {}) });
    const lowest = <R>(rows: R[], rate: (r: R) => number) => rows.reduce<R | null>((a, r) => (!a || rate(r) < rate(a) ? r : a), null);
    if (id === 'attendance-class') {
      const p = period([addDays(last, -42), last]);
      const goal = await this.settings.value<number>(t, 'attendance.goalPct', 95);
      const used = await this.settings.value<AttendanceMarkDef[]>(t, 'attendance.statuses', []);
      // Each mark is one student on one day, so the marks are shown as shares of the class's marks, never beside the head count.
      const { rows } = await t.pool.query<{ name: string; students: string; days: string; p: string; l: string; a: string; v: string }>(
        `select c.name, count(distinct s.id) students, count(distinct x.date) filter (where m.status is not null) days, count(*) filter (where m.status in ('present','half_day')) p, count(*) filter (where m.status = 'late') l, count(*) filter (where m.status = 'absent') a, count(*) filter (where m.status = 'leave') v
         from classes c join students s on s.class_id = c.id and s.status = 'active' left join attendance_sessions x on x.class_id = c.id and x.date between $1 and $2 left join attendance_marks m on m.session_id = x.id and m.student_id = s.id
         where ($3::text is null or c.id = $3) group by c.id, c.name, c.grade, c.section order by c.grade, c.section`, [p[0], p[1], q.classId ?? null]);
      const marks = (r: (typeof rows)[number]) => Number(r.p) + Number(r.l) + Number(r.a) + Number(r.v);
      const rate = (r: (typeof rows)[number]) => pct(Number(r.p) + Number(r.l), marks(r));
      const tot = rows.reduce((a, r) => ({ s: a.s + Number(r.students), in: a.in + Number(r.p) + Number(r.l), n: a.n + marks(r) }), { s: 0, in: 0, n: 0 });
      const kept = rows.filter((r) => marks(r) > 0);
      // Only the marks the school uses, and one it has stopped using while the period still holds it.
      const has = (['late', 'leave'] as const).filter((m) => usesMark(used, m) || rows.some((r) => Number(m === 'late' ? r.l : r.v) > 0));
      const late = has.includes('late'), leave = has.includes('leave');
      const inSchool = late ? tx('Present or late') : tx('Present');
      const low = lowest(kept, rate);
      return { ...base, scope: scope(p), rowsAre: 'class',
        summary: [fig(inSchool, `${pct(tot.in, tot.n)}%`, between(p)), fig(tx('Lowest class'), low ? `${rate(low)}%` : '–', low?.name, !!low && rate(low) < goal),
          fig(tx('Classes'), String(kept.length), tx('with a register')), fig(tx('Students'), fmtNumber(tot.s), tx('on the roll'))],
        bar: { label: [tx('Present'), ...(late ? [tx('Late')] : []), tx('Absent'), ...(leave ? [tx('Leave')] : [])].join(' · '),
          keys: [{ key: 'present', tone: 'ok' as const }, ...(late ? [{ key: 'late', tone: 'warn' as const }] : []), { key: 'absent', tone: 'bad' as const }, ...(leave ? [{ key: 'leave', tone: 'info' as const }] : [])] },
        columns: [{ key: 'class', label: tx('Class') }, { key: 'students', label: tx('Students'), align: 'right', screen: false }, { key: 'days', label: tx('Days marked'), align: 'right', screen: false },
          { key: 'present', label: tx('Present'), align: 'right', strong: true, w: 80 }, ...(late ? [{ key: 'late', label: tx('Late'), align: 'right' as const, w: 80 }] : []), { key: 'absent', label: tx('Absent'), align: 'right', w: 80 },
          ...(leave ? [{ key: 'leave', label: tx('Leave'), align: 'right' as const, w: 80 }] : []), ...(late ? [{ key: 'rate', label: inSchool, align: 'right' as const, screen: false as const }] : [])],
        rows: rows.map((r) => {
          const n = marks(r), share = (v: string) => `${pct(Number(v), n)}%`;
          return { _sub: tx('{s, plural, one {# student} other {# students}} · {d, plural, one {# day} other {# days}}', { s: Number(r.students), d: Number(r.days) }),
            class: r.name, students: Number(r.students), days: Number(r.days), present: share(r.p), absent: share(r.a), ...(late ? { late: share(r.l), rate: `${rate(r)}%` } : {}), ...(leave ? { leave: share(r.v) } : {}) };
        }) };
    }
    if (id === 'attendance-low') {
      const p = period([`${last.slice(0, 7)}-01`, last]);
      const goal = await this.settings.value<number>(t, 'attendance.goalPct', 95);
      const { rows } = await t.pool.query<{ id: string; name: string; class_name: string; days: string; present: string; absent: string }>(
        `select s.id, s.name, c.name class_name, count(*) days, count(*) filter (where ${presentSql('m.status')}) present, count(*) filter (where m.status = 'absent') absent
         from attendance_marks m join attendance_sessions x on x.id = m.session_id join students s on s.id = m.student_id and s.status = 'active' join classes c on c.id = s.class_id
         where x.date between $1 and $2 and m.status <> 'leave' and ($4::text is null or c.id = $4) group by s.id, s.name, c.name, c.grade, c.section
         having count(*) filter (where ${presentSql('m.status')})::float / count(*) < $3 order by 4 asc, s.name limit 500`, [p[0], p[1], goal / 100, q.classId ?? null]);
      const rate = (r: (typeof rows)[number]) => pct(Number(r.present), Number(r.days));
      const low = lowest(rows, rate);
      return { ...base, scope: scope(p), rowsAre: 'student',
        summary: [fig(tx('Students below {goal}%', { goal }), String(rows.length), between(p)), fig(tx('Lowest'), low ? `${rate(low)}%` : '–', low && `${low.name}, ${low.class_name}`, !!low),
          fig(tx('Days absent'), fmtNumber(rows.reduce((a, r) => a + Number(r.absent), 0)), tx('between these students'))],
        columns: [{ key: 'student', label: tx('Student') }, { key: 'class', label: tx('Class'), screen: false }, { key: 'days', label: tx('School days'), align: 'right', w: 110 },
          { key: 'absent', label: tx('Absent'), align: 'right', w: 90 }, { key: 'rate', label: tx('Present'), align: 'right', strong: true, w: 90 }],
        rows: rows.map((r) => ({ _student: r.id, _sub: r.class_name, student: r.name, class: r.class_name, days: Number(r.days), absent: Number(r.absent), rate: `${rate(r)}%` })) };
    }
    if (id === 'attendance-persistent') {
      // From the first day of the school year; every register counts (two a day where the school keeps two), leave included.
      const start = (await t.pool.query<{ s: string }>('select starts_on::text s from academic_years where current limit 1')).rows[0]?.s ?? `${last.slice(0, 4)}-01-01`;
      const p = period([start, last]);
      const below = await this.settings.value<number>(t, 'attendance.persistentPct', 90);
      const { rows } = await t.pool.query<{ id: string; name: string; class_name: string; n: string; present: string }>(
        `select s.id, s.name, c.name class_name, count(*) n, count(*) filter (where ${presentSql('m.status')}) present
         from attendance_marks m join attendance_sessions x on x.id = m.session_id join students s on s.id = m.student_id and s.status = 'active' join classes c on c.id = s.class_id
         where x.date between $1 and $2 and ($4::text is null or c.id = $4) group by s.id, s.name, c.name, c.grade, c.section
         having count(*) filter (where ${presentSql('m.status')})::float / count(*) < $3
         order by count(*) filter (where ${presentSql('m.status')})::float / count(*), s.name limit 500`, [p[0], p[1], below / 100, q.classId ?? null]);
      const two = (await this.settings.value<string>(t, 'attendance.registers', 'day')) === 'ampm';
      const rate = (r: (typeof rows)[number]) => pct(Number(r.present), Number(r.n));
      const low = lowest(rows, rate);
      return { ...base, scope: scope(p), rowsAre: 'student',
        summary: [fig(tx('Below {below}%', { below }), String(rows.length), tx('since {day}', { day: dayMonth(p[0]) }), rows.length > 0), fig(tx('Lowest'), low ? `${rate(low)}%` : '–', low && `${low.name}, ${low.class_name}`, !!low),
          fig(two ? tx('Sessions missed') : tx('Days missed'), fmtNumber(rows.reduce((a, r) => a + Number(r.n) - Number(r.present), 0)), tx('between these students'))],
        columns: [{ key: 'student', label: tx('Student') }, { key: 'class', label: tx('Class'), screen: false }, { key: 'n', label: two ? tx('Sessions') : tx('School days'), align: 'right', w: 110 },
          { key: 'missed', label: tx('Missed'), align: 'right', w: 90 }, { key: 'rate', label: tx('Present'), align: 'right', strong: true, w: 90 }],
        rows: rows.map((r) => ({ _student: r.id, _sub: r.class_name, student: r.name, class: r.class_name, n: Number(r.n), missed: Number(r.n) - Number(r.present), rate: `${rate(r)}%` })) };
    }
    if (id === 'fees-collection') {
      const { rows } = await t.pool.query<{ head: string; head_name: string; billed: string; collected: string }>(
        `select i.head, coalesce(h.name, i.head) head_name, sum(i.amount - i.waived_amount) billed, coalesce(sum(invoice_paid(i)), 0) collected from fee_invoices i
           left join fee_heads h on h.key = i.head join students s on s.id = i.student_id
         where ($1::date is null or i.due_on >= $1) and ($2::date is null or i.due_on <= $2) and ($3::text is null or s.class_id = $3)
         group by i.head, h.name, h.sort order by h.sort nulls last, i.head`, [q.from ?? null, q.to ?? null, q.classId ?? null]);
      const billed = rows.reduce((a, r) => a + Number(r.billed), 0);
      const col = rows.reduce((a, r) => a + Number(r.collected), 0);
      return { ...base, scope: scope(dated ? period([q.from ?? q.to!, q.to ?? q.from!]) : undefined), rowsAre: 'fee',
        summary: [fig(tx('Collected'), `${pct(col, billed)}%`, tx('{col} of {billed}', { col: money(col), billed: money(billed) })), fig(tx('Still due'), money(billed - col), tx('billed and not paid yet')),
          fig(tx('Kinds of fee'), String(rows.length))],
        bar: { label: tx('Collected'), keys: [{ key: 'rate', tone: 'ok' }] },
        columns: [{ key: 'head', label: tx('Fee') }, { key: 'billed', label: tx('Billed'), align: 'right', w: 120 }, { key: 'collected', label: tx('Collected'), align: 'right', w: 120 },
          { key: 'due', label: tx('Still due'), align: 'right', w: 120 }, { key: 'rate', label: tx('Share collected'), align: 'right', strong: true, w: 90 }],
        rows: rows.map((r) => ({ head: tx(r.head_name), billed: money(Number(r.billed)), collected: money(Number(r.collected)), due: money(Number(r.billed) - Number(r.collected)),
          '#billed': Number(r.billed), '#collected': Number(r.collected), '#due': Number(r.billed) - Number(r.collected), rate: `${pct(Number(r.collected), Number(r.billed))}%` })) };
    }
    if (id === 'fees-defaulters') {
      const { rows } = await t.pool.query<{ id: string; name: string; class_name: string; guardian: string | null; phone: string | null; amount: string; oldest: string }>(
        `select s.id, s.name, c.name class_name, g.name guardian, g.phone, sum(invoice_owed(i)) amount, min(i.due_on)::text oldest
         from fee_invoices i join students s on s.id = i.student_id join classes c on c.id = s.class_id
           left join student_guardians sg on sg.student_id = s.id and sg.is_primary left join guardians g on g.id = sg.guardian_id
         where i.due_on < $1 and invoice_owed(i) > 0 and s.status = 'active' and ($2::text is null or c.id = $2) group by s.id, s.name, c.name, g.name, g.phone order by 6 desc, s.name limit 1000`, [today, q.classId ?? null]);
      // A family's number only for those who see contacts, and masked as everywhere else: the whole number is one audited reveal away.
      const contacts = perms.includes('students.contacts');
      const total = rows.reduce((a, r) => a + Number(r.amount), 0);
      const first = rows.reduce<(typeof rows)[number] | null>((a, r) => (!a || r.oldest < a.oldest ? r : a), null);
      return { ...base, scope: scope(), rowsAre: 'student',
        summary: [fig(tx('Overdue'), money(total), tx('past their due date'), total > 0), fig(tx('Students'), String(rows.length), tx('with a fee overdue')),
          fig(tx('Oldest due date'), first ? dayMonth(first.oldest) : '–', first && `${first.name}, ${first.class_name}`)],
        columns: [{ key: 'student', label: tx('Student') }, { key: 'class', label: tx('Class'), screen: false }, { key: 'guardian', label: tx('Guardian') },
          ...(contacts ? [{ key: 'phone', label: tx('Phone'), w: 150 }] : []), { key: 'since', label: tx('Oldest due date'), w: 130 }, { key: 'amount', label: tx('Overdue'), align: 'right' as const, w: 110 }],
        rows: rows.map((r) => ({ _student: r.id, _sub: r.class_name, student: r.name, class: r.class_name, guardian: r.guardian ?? '', ...(contacts ? { phone: r.phone ? maskPhone(r.phone) : '' } : {}), since: dayMonth(r.oldest), amount: money(Number(r.amount)), '#since': r.oldest, '#amount': Number(r.amount) })) };
    }
    if (id === 'strength') {
      const { rows } = await t.pool.query<{ name: string; teacher: string | null; n: string }>(
        `select c.name, u.name teacher, count(s.id) n from classes c left join users u on u.id = c.class_teacher_id left join students s on s.class_id = c.id and s.status = 'active' group by c.id, c.name, u.name, c.grade, c.section order by c.grade, c.section`);
      const big = rows.reduce<(typeof rows)[number] | null>((a, r) => (!a || Number(r.n) > Number(a.n) ? r : a), null);
      return { ...base, scope: scope(), rowsAre: 'class',
        summary: [fig(tx('Students'), fmtNumber(rows.reduce((a, r) => a + Number(r.n), 0)), tx('on the roll')), fig(tx('Classes'), String(rows.length)), fig(tx('Largest class'), big ? fmtNumber(Number(big.n)) : '–', big?.name)],
        bar: { label: tx('Students'), keys: [{ key: 'students' }] },
        columns: [{ key: 'class', label: tx('Class') }, { key: 'teacher', label: tx('Class teacher') }, { key: 'students', label: tx('Students'), align: 'right', w: 90 }],
        rows: rows.map((r) => ({ class: r.name, teacher: r.teacher ?? tx('Not assigned'), students: Number(r.n) })) };
    }
    if (id === 'results-year') {
      // Published exams of this school year; each kind of exam counts as its weight (exams.weights), or every exam alike when none are set.
      const weights = await this.settings.value<Record<string, number>>(t, 'exams.weights', {});
      const best = await this.settings.value<Record<string, number>>(t, 'exams.bestOf', {});
      const mode = await this.settings.value<'nearest' | 'up' | 'down'>(t, 'results.rounding', 'nearest');
      const decimals = await this.settings.value<number>(t, 'results.decimals', 0);
      const weighted = Object.keys(weights).length > 0;
      const { rows } = await t.pool.query<{ id: string; name: string; class_id: string; class_name: string; grade: number; kind: string; pct: number }>(
        `select s.id, s.name, c.id class_id, c.name class_name, c.grade, e.kind, r.pct from exams e join classes c on c.id = e.class_id
         join students s on s.class_id = c.id and s.status = 'active' join exam_results r on r.student_id = s.id and (r.exam_id = e.id or (r.exam_id is null and r.exam = e.name))
         where e.status = 'published' and e.starts_on >= coalesce((select starts_on from academic_years where current limit 1), '1900-01-01') and ($1::text is null or c.id = $1)`, [q.classId ?? null]);
      const by = new Map<string, { name: string; cls: string; grade: number; sum: number; w: number; n: number; kinds: Map<string, number[]> }>();
      for (const r of rows) {
        const cur = by.get(r.id) ?? { name: r.name, cls: r.class_name, grade: r.grade, sum: 0, w: 0, n: 0, kinds: new Map() };
        cur.n++;
        cur.kinds.set(r.kind, [...(cur.kinds.get(r.kind) ?? []), Number(r.pct)]);
        by.set(r.id, cur);
      }
      // A year group whose result the school makes by its own structure (exams.structures) reads the same here as on its report cards.
      const structures = (await this.settings.effective(t)).features.includes('exams.reportCards') ? await this.settings.value<AssessmentStructure[]>(t, 'exams.structures', []) : [];
      const made = new Map<string, YearStudent>();
      for (const id of new Set(rows.filter((r) => structureFor(structures, r.grade)).map((r) => r.class_id))) for (const s of (await this.yearResults.ofClass(t, id)).students) made.set(s.studentId, s);
      // Each kind: only its best so many (exams.bestOf), each counting the kind's weight.
      for (const v of by.values()) {
        for (const [kind, pcts] of v.kinds) {
          const w = weighted ? weights[kind] ?? 0 : 1;
          if (w <= 0) continue;
          for (const p of bestOf(pcts, best[kind], (x) => x)) { v.sum += w * p; v.w += w; }
        }
      }
      const out = [];
      let sum = 0, counted = 0;
      for (const [studentId, v] of [...by].sort((a, b) => a[1].cls.localeCompare(b[1].cls) || a[1].name.localeCompare(b[1].name))) {
        const own = made.get(studentId);
        const pct = own ? own.pct : v.w ? roundPct(v.sum / v.w, mode, decimals) : null;
        if (pct !== null) { sum += pct; counted++; }
        out.push({ _student: studentId, _sub: v.cls, student: v.name, class: v.cls, exams: v.n, pct: pct === null ? '–' : `${pct}%`, grade: pct === null ? '–' : own ? own.grade : (await this.settings.grading(t, { grade: v.grade })).grade(pct), ...(made.size ? { follows: own ? outcomes()[own.outcome] : '–' } : {}) });
      }
      return { ...base, scope: scope(), rowsAre: 'student',
        summary: [fig(tx('Students'), fmtNumber(out.length), tx('with a published result')), fig(tx('Average'), counted ? `${roundPct(sum / counted, mode, decimals)}%` : '–'),
          fig(tx('Counted'), made.size === out.length && made.size ? tx('By the school’s own rules') : weighted ? tx('By kind of exam') : tx('Every exam alike'))],
        columns: [{ key: 'student', label: tx('Student') }, { key: 'class', label: tx('Class'), screen: false }, { key: 'exams', label: tx('Exams'), align: 'right', w: 90 },
          { key: 'pct', label: tx('Result'), align: 'right', strong: true, w: 90 }, { key: 'grade', label: tx('Grade'), align: 'right', w: 80 }, ...(made.size ? [{ key: 'follows', label: tx('What follows') }] : [])],
        rows: out };
    }
    if (id === 'results') {
      const grading = await this.settings.grading(t);
      const { rows } = await t.pool.query<{ exam: string; class_name: string; avg: string; pass: string; n: string }>(
        `select e.name exam, c.name class_name, round(avg(r.pct)) avg, round(100.0 * count(*) filter (where r.pct >= ${Number(grading.pass)}) / count(*)) pass, count(*) n
         from exams e join classes c on c.id = e.class_id join students s on s.class_id = c.id join exam_results r on r.student_id = s.id and (r.exam_id = e.id or (r.exam_id is null and r.exam = e.name)) where e.status = 'published' and ($1::text is null or c.id = $1)
         group by e.id, e.name, c.name, c.grade, c.section order by c.grade, c.section`, [q.classId ?? null]);
      // Across every result, so a large class counts as many results as it has.
      const n = rows.reduce((a, r) => a + Number(r.n), 0);
      const across = (k: 'avg' | 'pass') => (n ? `${Math.round(rows.reduce((a, r) => a + Number(r[k]) * Number(r.n), 0) / n)}%` : '–');
      return { ...base, scope: scope(), rowsAre: 'exam',
        summary: [fig(tx('Average'), across('avg'), tx('across {n, plural, one {# published exam} other {# published exams}}', { n: rows.length })),
          fig(tx('Passed'), across('pass'), tx('at {pass}% or more', { pass: Number(grading.pass) })), fig(tx('Published exams'), String(rows.length))],
        bar: { label: tx('Average'), keys: [{ key: 'average' }] },
        columns: [{ key: 'exam', label: tx('Exam') }, { key: 'class', label: tx('Class'), screen: false }, { key: 'students', label: tx('Students'), align: 'right', screen: false },
          { key: 'average', label: tx('Average'), align: 'right', strong: true, w: 90 }, { key: 'grade', label: tx('Grade'), align: 'right', w: 80 }, { key: 'pass', label: tx('Passed'), align: 'right', w: 90 }],
        rows: rows.map((r) => ({ _sub: tx('{cls} · {n, plural, one {# student} other {# students}}', { cls: r.class_name, n: Number(r.n) }), exam: r.exam, class: r.class_name, students: Number(r.n), average: `${r.avg}%`, grade: grading.grade(Number(r.avg)), pass: `${r.pass}%` })) };
    }
    const { rows } = await t.pool.query<{ name: string; set: string; handed: string; ontime: string; total: string }>(
      `select c.name, count(distinct h.id) set, count(*) filter (where s.handed_at is not null) handed, count(*) filter (where s.on_time) ontime, count(s.student_id) total
       from classes c join homework h on h.class_id = c.id and h.status = 'set' and ($1::date is null or h.assigned_on >= $1) and ($2::date is null or h.assigned_on <= $2)
         left join homework_submissions s on s.homework_id = h.id where ($3::text is null or c.id = $3) group by c.id, c.name, c.grade, c.section order by c.grade, c.section`, [q.from ?? null, q.to ?? null, q.classId ?? null]);
    const sum = (k: 'set' | 'handed' | 'ontime' | 'total') => rows.reduce((a, r) => a + Number(r[k]), 0);
    return { ...base, scope: scope(dated ? period([q.from ?? q.to!, q.to ?? q.from!]) : undefined), rowsAre: 'class',
      summary: [fig(tx('On time'), `${pct(sum('ontime'), sum('total'))}%`, tx('of what was due')), fig(tx('Handed in'), `${pct(sum('handed'), sum('total'))}%`, tx('late included')), fig(tx('Homework set'), fmtNumber(sum('set')))],
      bar: { label: tx('On time'), keys: [{ key: 'ontime' }] },
      columns: [{ key: 'class', label: tx('Class') }, { key: 'set', label: tx('Homework set'), align: 'right', w: 120 }, { key: 'handed', label: tx('Handed in'), align: 'right', w: 100 }, { key: 'ontime', label: tx('On time'), align: 'right', strong: true, w: 90 }],
      rows: rows.map((r) => ({ class: r.name, set: Number(r.set), handed: `${pct(Number(r.handed), Number(r.total))}%`, ontime: `${pct(Number(r.ontime), Number(r.total))}%` })) };
  }

  /** A report as a spreadsheet: its headline figures over the table, and amounts and days as real ones (`#billed`), so they add up and sort. */
  async sheet(t: TenantCtx, r: ReportData): Promise<Buffer> {
    const cell = (row: ReportData['rows'][number], key: string) => row[`#${key}`] ?? row[key] ?? '';
    return xlsx([{
      name: r.title, title: r.title, notes: [[r.scope, fmtDate(schoolToday(), 'long')].join(' · '), ...r.summary.map((s) => `${s.label}: ${s.value}${s.note ? ` (${s.note})` : ''}`)],
      rows: [r.columns.map((c) => c.label), ...r.rows.map((row) => r.columns.map((c) => cell(row, c.key)))],
      money: r.columns.flatMap((c, i) => (r.rows.some((row) => typeof row[`#${c.key}`] === 'number') ? [i] : [])),
    }], await this.settings.look(t));
  }

  /** The invoices on screen as a spreadsheet, with what they come to at the end. */
  async invoiceSheet(t: TenantCtx, rows: InvoiceListRow[]): Promise<Buffer> {
    const heads = new Map((await t.pool.query<{ key: string; name: string }>('select key, name from fee_heads')).rows.map((h) => [h.key, tx(h.name)]));
    const status: Record<string, string> = { paid: tx('Paid'), partial: tx('Part paid'), due: tx('Due'), overdue: tx('Overdue') };
    const title = tx('Invoices');
    const sum = (k: 'amount' | 'waived' | 'paid' | 'outstanding') => rows.reduce((a, r) => a + Number(r[k]), 0);
    return xlsx([{
      name: title, title, notes: [tx('{n, plural, one {# invoice} other {# invoices}} on {day}', { n: rows.length, day: fmtDate(schoolToday(), 'long') }),
        `${tx('Amount')}: ${money(sum('amount'))} · ${tx('Paid')}: ${money(sum('paid'))} · ${tx('Outstanding')}: ${money(sum('outstanding'))}`],
      rows: [[tx('Student'), tx('Class'), tx('Kind of fee'), tx('Invoice'), tx('Amount'), tx('Waived'), tx('Paid'), tx('Outstanding'), tx('Due on'), tx('Status')],
        ...rows.map((r) => [r.studentName, r.className, heads.get(r.head) ?? r.head, r.title, Number(r.amount), Number(r.waived), Number(r.paid), Number(r.outstanding), r.dueOn, status[r.status] ?? r.status])],
      money: [4, 5, 6, 7],
    }], await this.settings.look(t));
  }

  // Messages

  private threadSql(where = '', extra = ''): string {
    return `select th.id, th.subject, th.status, th.last_at, coalesce(th.student_user_id, g.id) person_id, g.name guardian, s.name student, c.name class_name, th.assigned_to assigned_id, u.name assigned,
        lm.body last_body, lm.from_kind last_from, (select count(*) from thread_messages m where m.thread_id = th.id and m.from_kind = 'guardian' and m.read_at is null) unread
      from threads th left join guardians g on g.id = th.guardian_id left join students s on s.id = th.student_id left join classes c on c.id = s.class_id left join users u on u.id = th.assigned_to
        left join lateral (select body, from_kind from thread_messages m where m.thread_id = th.id order by m.created_at desc limit 1) lm on true ${where} order by th.last_at desc ${extra}`;
  }

  private threadRow(r: { id: string; subject: string; person_id: string | null; status: 'open' | 'closed'; last_at: Date; guardian: string | null; student: string | null; class_name: string | null; assigned_id: string | null; assigned: string | null; last_body: string | null; last_from: 'staff' | 'guardian' | null; unread: string }): ThreadRow {
    return { id: r.id, subject: said(r.subject), personId: r.person_id, guardianName: r.guardian ?? tx('A family'), studentName: r.student, className: r.class_name, status: r.status, lastAt: r.last_at.toISOString(), lastBody: r.last_body ?? '', lastFrom: r.last_from ?? 'staff', unread: Number(r.unread), assignedToId: r.assigned_id, assignedToName: r.assigned };
  }

  /** `mine`: only the conversations assigned to this person (staff without whole-school access); null: every one. */
  async threads(t: TenantCtx, mine: string | null = null): Promise<ThreadRow[]> {
    const { rows } = await t.pool.query(this.threadSql('where ($1::text is null or th.assigned_to = $1)', 'limit 200'), [mine]);
    return rows.map((r) => this.threadRow(r));
  }

  /** A conversation; opening it marks the family's messages read, unless Tangent's read-only support is the one looking. */
  async thread(t: TenantCtx, id: string, markRead = true, mine: string | null = null): Promise<ThreadDetail> {
    const head = (await t.pool.query(this.threadSql('where th.id = $1 and ($2::text is null or th.assigned_to = $2)'), [id, mine])).rows[0];
    if (!head) throw notFound('That conversation');
    if (markRead) await t.pool.query("update thread_messages set read_at = now() where thread_id = $1 and from_kind = 'guardian' and read_at is null", [id]);
    const msgs = await t.pool.query<{ id: string; from_kind: 'staff' | 'guardian'; sender_name: string; body: string; created_at: Date; deleted_at: Date | null; file_ids: string[] | null }>(
      'select id, from_kind, sender_name, body, created_at, deleted_at, file_ids from thread_messages where thread_id = $1 order by created_at, id', [id]);
    const ids = msgs.rows.flatMap((m) => m.file_ids ?? []);
    const files = ids.length ? (await t.pool.query<{ id: string; name: string; mime: string }>("select id, name, mime from files where id = any($1) and status = 'clean' and deleted_at is null", [ids])).rows : [];
    return {
      ...this.threadRow({ ...head, unread: '0' }),
      messages: msgs.rows.map((m) => ({ id: m.id, from: m.from_kind, sender: m.sender_name, body: m.body, at: m.created_at.toISOString(), deleted: !!m.deleted_at, files: files.filter((f) => (m.file_ids ?? []).includes(f.id)) })),
    };
  }

  async startThread(t: TenantCtx, user: User, body: ThreadCreate): Promise<ThreadDetail> {
    const g = (await t.pool.query<{ guardian_id: string }>('select sg.guardian_id from student_guardians sg where sg.student_id = $1 order by sg.is_primary desc limit 1', [body.studentId])).rows[0];
    if (!g) throw new ApiError('validation', 'That student has no guardian on record to write to.', { fields: { studentId: 'No guardian on record.' } });
    const id = newId('thr');
    await t.pool.query('insert into threads (id, guardian_id, student_id, subject, assigned_to) values ($1,$2,$3,$4,$5)', [id, g.guardian_id, body.studentId, body.subject, user.id]);
    await this.chat.post(t, { id: user.id, name: user.name, kind: 'staff' }, id, body.body);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'message.started', entity: 'thread', entityId: id, detail: { subject: body.subject } });
    return this.thread(t, id);
  }

  async reply(t: TenantCtx, user: User, id: string, body: ThreadReply, mine: string | null = null): Promise<ThreadDetail> {
    const th = (await t.pool.query<{ assigned_to: string | null }>('select assigned_to from threads where id = $1', [id])).rows[0];
    if (!th || (mine && th.assigned_to !== mine)) throw notFound('That conversation');
    await this.chat.post(t, { id: user.id, name: user.name, kind: 'staff' }, id, body.body, body.fileIds);
    return this.thread(t, id);
  }

  async patchThread(t: TenantCtx, user: User, id: string, body: ThreadPatch, mine: string | null = null): Promise<ThreadDetail> {
    if (mine && !(await t.pool.query('select 1 from threads where id = $1 and assigned_to = $2', [id, mine])).rowCount) throw notFound('That conversation');
    // Handing it on: only to a colleague who may write to families.
    if (body.assignTo && !(await t.pool.query("select 1 from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where u.id = $1 and u.status = 'active' and r.permissions ? 'messages.write'", [body.assignTo])).rowCount) {
      throw new ApiError('validation', 'Choose a colleague who may write to families.', { fields: { assignTo: 'Cannot reply to families.' } });
    }
    const to = body.assignTo ?? (body.assignToMe ? user.id : null);
    const r = await t.pool.query('update threads set status = coalesce($2, status), assigned_to = coalesce($3, assigned_to) where id = $1', [id, body.status ?? null, to]);
    if (!r.rowCount) throw notFound('That conversation');
    if (to && to !== user.id) await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'message.handed', entity: 'thread', entityId: id, detail: { to } });
    return this.thread(t, id);
  }

  // Events

  async events(t: TenantCtx, id?: string): Promise<EventRow[]> {
    const { rows } = await t.pool.query<{ id: string; title: string; starts_at: Date; ends_at: Date | null; kind: EventRow['kind']; venue: string; note: string; audience: string; category: string; needs_rsvp: boolean; lat: number | null; lng: number | null; going: string; maybe: string; cant: string; adults: string; class_id: string | null; class_name: string | null; rsvp_by: string | null; max_adults: number | null; capacity: number | null }>(
      `select e.id, e.title, e.starts_at, e.ends_at, e.kind, e.venue, e.note, e.audience, e.category, e.needs_rsvp, e.lat, e.lng, e.class_id, (select name from classes c where c.id = e.class_id) class_name, e.rsvp_by::text, e.max_adults, e.capacity,
         count(r.*) filter (where r.status = 'going') going, count(r.*) filter (where r.status = 'maybe') maybe, count(r.*) filter (where r.status = 'cant') cant,
         coalesce(sum(r.adults) filter (where r.status = 'going'), 0) adults
       from events e left join event_rsvps r on r.event_id = e.id where e.kind not in ('routine','cover') and ($1::text is null or e.id = $1) group by e.id order by e.starts_at desc limit 200`, [id ?? null]);
    return rows.map((r) => ({
      id: r.id, title: r.title, startsAt: r.starts_at.toISOString(), endsAt: r.ends_at?.toISOString() ?? null, kind: r.kind, venue: r.venue, note: r.note, audience: r.audience,
      category: r.category, needsRsvp: r.needs_rsvp, lat: r.lat, lng: r.lng, going: Number(r.going), maybe: Number(r.maybe), cant: Number(r.cant), adults: Number(r.adults),
      rsvpBy: r.rsvp_by, maxAdults: r.max_adults, capacity: r.capacity, classId: r.class_id, className: r.class_name,
    }));
  }

  /** Who answered an event's invitation, family by family. */
  /** `scope`: the classes this person sees (null: every one); another class's families are not listed. */
  async eventReplies(t: TenantCtx, id: string, scope: string[] | null = null): Promise<EventReply[]> {
    const { rows } = await t.pool.query<{ student: string; class_name: string; guardian: string | null; status: EventReply['status']; adults: number }>(
      `select s.name student, c.name class_name, g.name guardian, r.status, r.adults from event_rsvps r join students s on s.id = r.student_id join classes c on c.id = s.class_id
       left join student_guardians sg on sg.student_id = s.id and sg.is_primary left join guardians g on g.id = sg.guardian_id where r.event_id = $1 and ($2::text[] is null or s.class_id = any($2::text[])) order by r.status, c.grade, c.section, s.name`, [id, scope]);
    return rows.map((r) => ({ studentName: r.student, className: r.class_name, guardianName: r.guardian ?? '', status: r.status, adults: r.adults }));
  }

  async saveEvent(t: TenantCtx, user: User, id: string | null, body: EventSave): Promise<EventRow> {
    if (body.endsAt && body.endsAt < body.startsAt) throw new ApiError('validation', 'The event cannot end before it starts.', { fields: { endsAt: 'Pick a time after the start.' } });
    if (body.audience === 'class' && !(body.classId && (await t.pool.query('select 1 from classes where id = $1', [body.classId])).rowCount)) throw new ApiError('validation', 'Choose the class.', { fields: { classId: 'Choose the class.' } });
    const classId = body.audience === 'class' ? body.classId : null;
    // Replies close by the day it starts at the latest; the rules mean nothing on an event that asks for no reply.
    const rsvp = body.needsRsvp ? body : { rsvpBy: null, maxAdults: null, capacity: null };
    if (rsvp.rsvpBy && rsvp.rsvpBy > schoolToday(new Date(body.startsAt))) {
      throw new ApiError('validation', tx('Replies must close by the day the event starts.'), { fields: { rsvpBy: tx('Pick a day up to the event.') } });
    }
    if (id && rsvp.capacity) {
      const going = Number((await t.pool.query<{ n: string }>("select count(*) n from event_rsvps where event_id = $1 and status = 'going'", [id])).rows[0]!.n);
      if (going > rsvp.capacity) throw new ApiError('validation', tx('{n} children are already going; the limit cannot be lower.', { n: going }), { fields: { capacity: tx('At least {n}.', { n: going }) } });
    }
    const was = id ? (await t.pool.query<{ starts_at: Date; venue: string; audience: string; class_id: string | null }>('select starts_at, venue, audience, class_id from events where id = $1', [id])).rows[0] : undefined;
    if (id) {
      const r = await t.pool.query("update events set title = $2, starts_at = $3, ends_at = $4, kind = $5, venue = $6, note = $7, audience = $8, category = $9, needs_rsvp = $10, lat = $11, lng = $12, class_id = $13, rsvp_by = $14, max_adults = $15, capacity = $16 where id = $1 and kind not in ('routine','cover')",
        [id, body.title, body.startsAt, body.endsAt ?? null, body.kind, body.venue, body.note, body.audience, body.category, body.needsRsvp, body.lat, body.lng, classId, rsvp.rsvpBy, rsvp.maxAdults, rsvp.capacity]);
      if (!r.rowCount) throw notFound('That event');
    } else {
      id = newId('evt');
      await t.pool.query('insert into events (id, title, starts_at, ends_at, kind, venue, note, audience, created_by, category, needs_rsvp, lat, lng, class_id, rsvp_by, max_adults, capacity) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',
        [id, body.title, body.startsAt, body.endsAt ?? null, body.kind, body.venue, body.note, body.audience, user.id, body.category, body.needsRsvp, body.lat, body.lng, classId, rsvp.rsvpBy, rsvp.maxAdults, rsvp.capacity]);
      // A holiday says the school is closed; an event says whether a reply is wanted (it used to ask every time).
      const ask = () => (body.kind === 'holiday' ? tx('The school is closed.') : body.needsRsvp ? tx('Tell us if you can come in the {app} app.', { app: t.info.appName }) : tx('Details are in the {app} app.', { app: t.info.appName }));
      if (body.audience !== 'staff') await this.tellEvent(t, classId, 'event.created', { title: body.title, date: () => fmtDate(body.startsAt, 'day'), ask });
    }
    // Moved to another day or time, or another place: the families it is for hear (a change of words or numbers is not news).
    if (was && body.audience !== 'staff' && (new Date(body.startsAt).getTime() !== was.starts_at.getTime() || body.venue.trim() !== was.venue.trim()) && new Date(body.startsAt) >= new Date()) {
      await this.tellEvent(t, classId, 'event.changed', { title: body.title, date: () => fmtDate(body.startsAt, body.kind === 'holiday' ? 'day' : 'stamp'), venue: () => body.venue.trim() ? tx(', at {venue}', { venue: body.venue.trim() }) : '' });
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'event.saved', entity: 'event', entityId: id, detail: { title: body.title } });
    return (await this.events(t, id))[0]!;
  }

  async deleteEvent(t: TenantCtx, user: User, id: string): Promise<void> {
    const r = await t.pool.query<{ title: string; starts_at: Date; audience: string; class_id: string | null }>("delete from events where id = $1 and kind not in ('routine','cover') returning title, starts_at, audience, class_id", [id]);
    if (!r.rowCount) throw notFound('That event');
    // Called off before it happens: the families it was for are told, so nobody turns up.
    const e = r.rows[0]!;
    if (e.audience !== 'staff' && e.starts_at >= new Date()) await this.tellEvent(t, e.class_id, 'event.cancelled', { title: e.title, date: () => fmtDate(e.starts_at, 'day') });
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'event.removed', entity: 'event', entityId: id, detail: { title: e.title } });
  }

  /** The families an event is for (one class's, or the school's), by phone or (without one) email. */
  private async tellEvent(t: TenantCtx, classId: string | null, key: string, vars: MessageVars): Promise<void> {
    const g = await t.pool.query<{ phone: string | null; email: string | null }>(
      `select distinct g.phone, g.email from guardians g join student_guardians sg on sg.guardian_id = g.id join students s on s.id = sg.student_id
       where s.status = 'active' and sg.gets_messages and (g.phone is not null or g.email is not null) and ($1::text is null or s.class_id = $1)`, [classId]);
    await this.messenger.notify(t, key, g.rows.map((x) => ({ to: x.phone ?? '', email: x.email, vars })));
  }

  // Data requests

  private dsr(r: { id: string; kind: DataRequestRow['kind']; subject_name: string; requested_by: string; status: DataRequestRow['status']; note: string; answer: string; user_id: string | null; created_at: Date; resolved_at: Date | null }): DataRequestRow {
    return { id: r.id, kind: r.kind, subjectName: r.subject_name, requestedBy: r.requested_by, status: r.status, note: r.note, answer: r.answer, fromApp: !!r.user_id, createdAt: r.created_at.toISOString(), resolvedAt: r.resolved_at?.toISOString() ?? null };
  }

  /**
   * Everything the school keeps about whoever asked from the app (a family: about each of their children too), as one
   * spreadsheet with a sheet for each kind of record: the copy a data-access request is answered with. Requests logged at the office
   * name a person in words only, so they are answered by hand.
   */
  async dataExport(t: TenantCtx, user: User, id: string): Promise<{ name: string; data: Buffer }> {
    const r = (await t.pool.query<{ user_id: string | null; subject_name: string }>('select user_id, subject_name from data_requests where id = $1', [id])).rows[0];
    if (!r) throw notFound('That request');
    if (!r.user_id) throw new ApiError('validation', tx('This request was logged at the office: gather the records by hand.'));
    const uid = r.user_id;
    const kids = (await t.pool.query<{ id: string }>(
      `select s.id from students s where s.user_id = $1 union select sg.student_id from student_guardians sg join guardians g on g.id = sg.guardian_id where g.user_id = $1`, [uid])).rows.map((x) => x.id);
    const sheets: [string, string][] = [
      [tx('Account'), 'select name, kind, phone, email, status, consented_at, photo_consent, created_at, last_login_at from users where id = $1'],
      [tx('Students'), "select admission_no, name, name_local, (select name from classes c where c.id = s.class_id) class, roll_no, dob, gender, blood_group, house, address, status, admitted_on, left_on, custom from students s where id = any($2)"],
      [tx('Guardians'), 'select distinct g.name, g.relation, g.phone, g.email, g.language from guardians g join student_guardians sg on sg.guardian_id = g.id where sg.student_id = any($2) or g.user_id = $1'],
      [tx('Attendance'), "select st.name student, x.date, x.part, m.status from attendance_marks m join attendance_sessions x on x.id = m.session_id join students st on st.id = m.student_id where m.student_id = any($2) order by x.date"],
      [tx('Marks'), 'select st.name student, e.name exam, sub.name subject, m.score, m.grade, m.absent from exam_marks m join exams e on e.id = m.exam_id join subjects sub on sub.id = m.subject_id join students st on st.id = m.student_id where m.student_id = any($2)'],
      [tx('Fees'), 'select st.name student, i.title, i.amount, i.waived_amount, i.due_on, invoice_paid(i) paid from fee_invoices i join students st on st.id = i.student_id where i.student_id = any($2) order by i.due_on'],
      [tx('Payments'), 'select p.receipt_no, p.amount, p.refunded, p.method, p.paid_on from payments p join fee_invoices i on i.id = p.invoice_id where i.student_id = any($2) order by p.paid_on'],
      [tx('Library'), 'select l.title, l.issued_on, l.due_on, l.returned_on, l.fine from library_loans l where l.student_id = any($2) or l.staff_user_id = $1'],
      [tx('Messages'), "select th.subject, m.sender_name, m.body, m.created_at from thread_messages m join threads th on th.id = m.thread_id where th.guardian_id in (select id from guardians where user_id = $1) or th.student_user_id = $1 order by m.created_at"],
      [tx('Leave'), "select a.title, a.subtitle, a.status, a.payload, a.created_at from approvals a where a.kind = 'leave' and (a.subject_ref = any($2) or a.requested_by = $1)"],
      [tx('Forms'), 'select f.title, r.answers, r.created_at from form_responses r join forms f on f.id = r.form_id where r.user_id = $1'],
    ];
    const label: Record<string, string> = {
      name: tx('Name'), kind: tx('Kind'), phone: tx('Phone'), email: tx('Email'), status: tx('Status'), consented_at: tx('Agreed to the privacy notice'), photo_consent: tx('Photos allowed'), created_at: tx('Added'), last_login_at: tx('Last signed in'),
      admission_no: tx('Admission number'), name_local: tx('Name in a second script'), class: tx('Class'), roll_no: tx('Roll number'), dob: tx('Date of birth'), gender: tx('Gender'), blood_group: tx('Blood group'), house: tx('House'), address: tx('Address'),
      admitted_on: tx('Admitted on'), left_on: tx('Left on'), custom: tx('Other details'), relation: tx('Relation'), language: tx('Language'), student: tx('Student'), date: tx('Date'), part: tx('Part of the day'), exam: tx('Exam'), subject: tx('Subject'),
      score: tx('Marks'), grade: tx('Grade'), absent: tx('Absent'), title: tx('Title'), amount: tx('Amount'), waived_amount: tx('Waived'), due_on: tx('Due on'), paid: tx('Paid'), receipt_no: tx('Receipt number'), refunded: tx('Refunded'), method: tx('Paid by'),
      paid_on: tx('Paid on'), issued_on: tx('Borrowed on'), returned_on: tx('Returned on'), fine: tx('Library fine'), sender_name: tx('From'), body: tx('Message'), subtitle: tx('Details'), payload: tx('Other details'), answers: tx('Answers'),
    };
    const cash = new Set(['amount', 'waived_amount', 'paid', 'refunded', 'fine']);
    // A moment reads as the school's clock shows it; a record kept as a set of details reads "name: value", one a line.
    const cell = (v: unknown, col = ''): string | number => (v === null || v === undefined ? '' : cash.has(col) && !Number.isNaN(Number(v)) ? Number(v) : typeof v === 'boolean' ? (v ? tx('Yes') : tx('No'))
      : v instanceof Date ? fmtDate(v, 'dayYear') : Array.isArray(v) ? v.map((x) => cell(x)).join(', ') : typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}: ${cell(x)}`).join('\n') : String(v));
    const out: XlsxSheet[] = [];
    for (const [name, sql] of sheets) {
      // Each sheet reads the person, their children, or both: both are always given, so each names them both.
      const res = await t.pool.query(`select * from (${sql}) q where $1::text is not null and cardinality($2::text[]) >= 0`, [uid, kids]);
      if (!res.rows.length) continue;
      const cols = Object.keys(res.rows[0]);
      out.push({ name, title: name, notes: [[r.subject_name, fmtDate(schoolToday(), 'long')].filter(Boolean).join(' · ')], money: cols.flatMap((c, i) => (cash.has(c) ? [i] : [])),
        rows: [cols.map((c) => label[c] ?? c), ...res.rows.map((r) => ({ ...r, ...('subtitle' in r ? approvalText({ kind: 'leave', ...r }) : typeof r.title === 'string' ? { title: said(r.title) } : {}) })).map((row) => cols.map((c) => cell(row[c], c)))] });
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'privacy.exported', entity: 'data_request', entityId: id, detail: { files: out.length } });
    const none = tx('The school keeps nothing else about this person.');
    return { name: fileName(r.subject_name || 'data', schoolToday()), data: xlsx(out.length ? out : [{ name: 'Tangent', title: none, rows: [[tx('Details')]] }], await this.settings.look(t)) };
  }

  async dataRequests(t: TenantCtx, id?: string): Promise<DataRequestRow[]> {
    const { rows } = await t.pool.query('select id, kind, subject_name, requested_by, status, note, answer, user_id, created_at, resolved_at from data_requests where $1::text is null or id = $1 order by (status = \'open\') desc, created_at desc limit 100', [id ?? null]);
    return rows.map((r) => this.dsr(r));
  }

  async createDataRequest(t: TenantCtx, user: User, body: DataRequestCreate): Promise<DataRequestRow> {
    const id = newId('dsr');
    await t.pool.query('insert into data_requests (id, kind, subject_name, requested_by, note) values ($1,$2,$3,$4,$5)', [id, body.kind, body.subjectName, body.requestedBy, body.note]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'privacy.request', entity: 'data_request', entityId: id, detail: { kind: body.kind, subject: body.subjectName } });
    return (await this.dataRequests(t, id))[0]!;
  }

  async decideDataRequest(t: TenantCtx, user: User, id: string, body: DataRequestDecision): Promise<DataRequestRow> {
    const r = await t.pool.query("update data_requests set status = $2, answer = $3, resolved_at = now(), resolved_by = $4 where id = $1 and status = 'open'", [id, body.status, body.note, user.id]);
    // A request made from the app: its maker hears the answer there.
    const who = (await t.pool.query<{ phone: string | null; kind: string }>('select u.phone, d.kind from data_requests d join users u on u.id = d.user_id where d.id = $1', [id])).rows[0];
    if (r.rowCount && who?.phone) await this.messenger.notify(t, 'privacy.answered', [{ to: who.phone, vars: { request: () => tx(who.kind === 'access' ? 'a copy of the data' : who.kind === 'erasure' ? 'erasing data' : 'a correction'), status: () => tx(body.status === 'done' ? 'done' : 'declined'), note: body.note } }]);
    if (!r.rowCount) throw new ApiError('conflict', 'That request is not open any more.');
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: `privacy.${body.status}`, entity: 'data_request', entityId: id });
    return (await this.dataRequests(t, id))[0]!;
  }
}
