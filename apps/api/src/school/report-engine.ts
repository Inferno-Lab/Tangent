import { REPORT_SOURCES, fieldLabel, presentSql, fmtDate, fmtMoney, fmtNumber, ownText, schoolToday, schoolZone, tx, type ReportFieldKind, type ReportData, type ReportDef, type ReportFilter, type ReportQuery, type ReportSourceKey, type SourceField } from '@tangent/contracts';
import type { TenantCtx } from '../tenancy/tenant.js';

/**
 * The report engine's queries (report-defs.ts): each source is one select, each field one SQL expression. A report names only
 * fields, so every column it reads is one of these; values reach the query as parameters, never as text.
 */
const STUDENT = { student: 's.name', admissionNo: 's.admission_no', class: 'c.name', rollNo: 's.roll_no' };
const SOURCES: Record<ReportSourceKey, { from: string; fields: Record<string, string>; date?: string; classId?: string; custom?: string }> = {
  students: {
    from: `students s join classes c on c.id = s.class_id
      left join lateral (select g.name, g.phone from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = s.id order by sg.is_primary desc limit 1) g on true
      where s.erased_at is null`,
    fields: {
      ...STUDENT, givenName: 's.given_name', familyName: 's.family_name', grade: 'c.grade', section: 'c.section', gender: 's.gender', dob: 's.dob', category: 's.fee_category',
      age: `extract(year from age((now() at time zone {tz})::date, s.dob))::int`, status: 's.status', admittedOn: 's.admitted_on', leftOn: 's.left_on', leavingReason: 's.leaving_reason',
      transferTo: 's.transfer_to', guardian: 'g.name', phone: 'g.phone', address: 's.address', house: 's.house', bloodGroup: 's.blood_group', medium: 'c.medium',
    },
    date: 's.admitted_on', classId: 's.class_id', custom: 's.custom',
  },
  payments: {
    from: `payments p join fee_invoices i on i.id = p.invoice_id join students s on s.id = i.student_id join classes c on c.id = s.class_id
      left join users u on u.id = p.recorded_by where p.cancelled_at is null`,
    fields: {
      ...STUDENT, paidOn: 'p.paid_on', receiptNo: 'p.receipt_no', head: `coalesce((select h.name from fee_heads h where h.key = i.head), i.head)`, fee: 'i.title', method: 'p.method',
      reference: 'p.reference', bank: 'p.bank', status: 'p.status', clearedOn: 'p.cleared_on', collector: `coalesce(u.name, '')`, amount: '(p.amount - p.refunded)', category: 's.fee_category',
    },
    date: 'p.paid_on', classId: 's.class_id',
  },
  invoices: {
    from: `fee_invoices i join students s on s.id = i.student_id join classes c on c.id = s.class_id where true`,
    fields: {
      ...STUDENT, category: 's.fee_category', head: `coalesce((select h.name from fee_heads h where h.key = i.head), i.head)`, fee: 'i.title', dueOn: 'i.due_on',
      month: `to_char(i.due_on, 'YYYY-MM')`, full: 'coalesce(i.full_amount, i.amount)', concessionAmount: '(coalesce(i.full_amount, i.amount) - i.amount)', concession: `coalesce(i.concession, '')`,
      billed: 'i.amount', waived: 'i.waived_amount', owed: 'invoice_owed(i)', paid: 'invoice_paid(i)',
      overdue: `case when invoice_owed(i) > 0 and i.due_on < (now() at time zone {tz})::date then 'yes' else 'no' end`,
    },
    date: 'i.due_on', classId: 's.class_id',
  },
  certificates: {
    from: `certificates x join students s on s.id = x.student_id join classes c on c.id = s.class_id where true`,
    fields: { ...STUDENT, number: 'x.number', type: 'x.type', typeName: 'x.type_name', state: 'x.state', purpose: 'x.purpose', issuedOn: '(x.issued_at at time zone {tz})::date' },
    date: '(x.issued_at at time zone {tz})::date', classId: 's.class_id',
  },
  attendance: {
    from: `attendance_marks m join attendance_sessions x on x.id = m.session_id join students s on s.id = m.student_id join classes c on c.id = x.class_id where s.erased_at is null`,
    fields: { ...STUDENT, date: 'x.date', day: 'extract(day from x.date)::int', mark: `coalesce(nullif(m.code, ''), m.status)`, present: `case when ${presentSql('m.status')} then 1 else 0 end` },
    date: 'x.date', classId: 'x.class_id',
  },
  syllabus: {
    from: `syllabus_topics x join academic_years y on y.id = x.year_id and y.current join classes c on c.id = x.class_id join subjects sb on sb.id = x.subject_id where true`,
    fields: { class: 'c.name', subject: 'sb.name', unit: 'x.unit', topic: 'x.title', plannedFrom: 'x.planned_from', plannedTo: 'x.planned_to', state: `coalesce(x.state, '')`, done: `case when syllabus_means(x.state) = 'done' then 'yes' else 'no' end`,
      late: `case when x.planned_to < (now() at time zone {tz})::date and syllabus_means(x.state) <> 'done' then 'yes' else 'no' end`, doneOn: 'x.done_on', teacher: 'x.marked_by_name', note: 'x.note', donePct: `case when syllabus_means(x.state) = 'done' then 100 else 0 end` },
    date: 'coalesce(x.done_on, x.planned_to, x.planned_from)', classId: 'x.class_id',
  },
  accidents: {
    from: `health_accidents x join students s on s.id = x.student_id join classes c on c.id = s.class_id where s.erased_at is null`,
    fields: { ...STUDENT, date: '(x.at at time zone {tz})::date', place: 'x.place', what: 'x.what', done: 'x.done', by: 'x.by_name', read: `case when x.read_at is null then 'no' else 'yes' end` },
    date: '(x.at at time zone {tz})::date', classId: 's.class_id',
  },
  daycare: {
    from: `daycare_days x join students s on s.id = x.student_id join classes c on c.id = s.class_id where s.erased_at is null`,
    fields: { ...STUDENT, date: 'x.on_date', plan: 'x.plan', inAt: `coalesce(x.in_at, '')`, outAt: `coalesce(x.out_at, '')`, lateMinutes: 'x.late_minutes', lateCharge: 'x.late_charge' },
    date: 'x.on_date', classId: 's.class_id',
  },
  given: {
    from: `stock_moves x join stock_items i on i.id = x.item_id join students s on s.id = x.student_id join classes c on c.id = s.class_id left join fee_invoices v on v.id = x.invoice_id
      where s.erased_at is null and x.qty < 0 and not exists (select 1 from stock_moves b where b.back_of = x.id)`,
    fields: { ...STUDENT, date: '(x.created_at at time zone {tz})::date', item: 'i.name', qty: '-x.qty', charged: 'coalesce(v.amount - v.waived_amount, 0)', by: 'x.by_name' },
    date: '(x.created_at at time zone {tz})::date', classId: 's.class_id',
  },
  // Every paper as scheduled, published or not: the date sheet and who invigilates.
  papers: {
    from: `exam_subjects x join exams e on e.id = x.exam_id join classes c on c.id = e.class_id join subjects sb on sb.id = x.subject_id left join users u on u.id = x.invigilator_id where true`,
    fields: {
      exam: 'e.name', kind: `coalesce(e.kind, '')`, class: 'c.name', subject: 'sb.name', date: 'coalesce(x.on_date, e.starts_on)', time: `coalesce(x.starts_at || '–' || x.ends_at, x.starts_at, '')`,
      room: 'x.room', invigilator: `coalesce(u.name, '')`, maxMarks: 'x.max_marks',
    },
    date: 'coalesce(x.on_date, e.starts_on)', classId: 'e.class_id',
  },
  marks: {
    from: `exam_marks m join exams e on e.id = m.exam_id join students s on s.id = m.student_id join classes c on c.id = e.class_id join subjects sb on sb.id = m.subject_id
      where e.status = 'published'`,
    fields: {
      ...STUDENT, exam: 'e.name', kind: `coalesce(e.kind, '')`, subject: 'sb.name', score: 'm.score', grade: `coalesce(m.grade, '')`, absent: `case when m.absent then 'yes' else 'no' end`,
      teacher: `coalesce((select u.name from timetable_slots ts join users u on u.id = ts.teacher_id where ts.class_id = e.class_id and ts.subject_id = m.subject_id limit 1), '')`,
    },
    date: 'e.starts_on', classId: 'e.class_id',
  },
  books: {
    from: `library_books b where true`,
    fields: { accession: `coalesce(b.barcode, '')`, title: 'b.title', author: `coalesce(b.author, '')`, isbn: `coalesce(b.isbn, '')`, category: `coalesce(b.category, '')`, shelf: `coalesce(b.shelf, '')`, itemType: `coalesce(b.item_type, '')`, copies: 'b.copies', addedOn: '(b.created_at at time zone {tz})::date' },
    date: '(b.created_at at time zone {tz})::date',
  },
  copies: {
    from: `library_copies cp join library_books b on b.id = cp.book_id where true`,
    fields: { accession: 'cp.accession', addedOn: 'cp.added_on', title: 'b.title', author: 'b.author', edition: 'b.edition', publisher: 'b.publisher', year: 'b.year', pages: 'b.pages', language: 'b.language',
      classNo: 'b.class_no', category: 'b.category', itemType: 'b.item_type', source: 'cp.source', price: 'cp.price', billNo: 'cp.bill_no', barcode: 'cp.barcode', condition: 'cp.condition', status: 'cp.status',
      withdrawnOn: 'cp.withdrawn_on', why: `case when cp.status = 'lost' then 'lost' when cp.withdrawn_why = 'Fewer copies counted' then 'fewer' else cp.withdrawn_why end` },
    date: 'cp.added_on',
  },
  loans: {
    from: `library_loans l left join students s on s.id = l.student_id left join classes c on c.id = s.class_id left join users u on u.id = l.staff_user_id
      left join library_copies cp on cp.id = l.copy_id where true`,
    fields: { issuedOn: 'coalesce(l.issued_on, l.due_on)', accession: `coalesce(cp.accession, '')`, title: 'l.title', borrower: 'coalesce(s.name, u.name)', admissionNo: `coalesce(s.admission_no, '')`,
      class: `coalesce(c.name, '~staff')`, dueOn: 'l.due_on', returnedOn: 'l.returned_on', outcome: `case when l.returned_on is null then 'out' else l.outcome end`, fine: 'l.fine', fineNote: 'l.fine_note' },
    date: 'coalesce(l.issued_on, l.due_on)',
    classId: 's.class_id',
  },
  riders: {
    from: `transport_assignments a join students s on s.id = a.student_id join classes c on c.id = s.class_id left join transport_routes r on r.id = a.route_id
      left join transport_stops st on st.id = a.stop_id left join transport_routes dr on dr.id = a.drop_route_id left join transport_stops ds on ds.id = a.drop_stop_id where s.status = 'active'`,
    // The route and stop that drop a child home: their own unless another is set, and none when they ride only to school.
    fields: { ...STUDENT, route: `coalesce(r.name, a.route, '')`, stop: `coalesce(st.name, '')`, rides: 'a.ways',
      dropRoute: `case when a.ways = 'to' then '' else coalesce(dr.name, r.name, a.route, '') end`, dropStop: `case when a.ways = 'to' then '' else coalesce(ds.name, st.name, '') end`, since: 'a.since' },
    classId: 's.class_id',
  },
  staffAttendance: {
    from: `staff_attendance a join users u on u.id = a.user_id left join staff sf on sf.user_id = a.user_id where true`,
    fields: { name: 'u.name', designation: `coalesce(sf.designation, '')`, department: `coalesce(sf.department, '')`, date: 'a.date', day: 'extract(day from a.date)::int', status: 'a.status', late: `case when a.late then 'yes' else 'no' end` },
    date: 'a.date',
  },
  covers: {
    from: `substitutions x join timetable_slots ts on ts.id = x.slot_id join classes c on c.id = ts.class_id join users uc on uc.id = x.teacher_id
      left join subjects sb on sb.id = coalesce(ts.published_subject_id, ts.subject_id) left join users ut on ut.id = coalesce(ts.published_teacher_id, ts.teacher_id)
      left join users ub on ub.id = x.created_by left join periods p on p.idx = ts.period left join slot_times st on st.slot_id = ts.id where true`,
    fields: { date: 'x.date', period: `coalesce(p.label, ts.period::text)`, time: `coalesce(st.starts_at || '–' || st.ends_at, '')`, class: 'c.name', subject: `coalesce(sb.name, '')`,
      teacher: `coalesce(ut.name, '')`, coveredBy: 'uc.name', givenBy: `coalesce(ub.name, '')` },
    date: 'x.date', classId: 'ts.class_id',
  },
  // {tz}: the school's time zone, bound when the report runs, so a time reads as the school's clock.
  visitors: {
    from: `visitors v left join users h on h.id = v.host_id where v.in_at is not null`,
    fields: { date: '(v.in_at at time zone {tz})::date', name: 'v.name', phone: 'v.phone', purpose: 'v.purpose', host: `coalesce(h.name, '')`, idType: 'v.id_type', idNumber: 'v.id_number',
      photo: `case when v.photo_file_id is null then 'no' else 'yes' end`, vehicle: 'v.vehicle', badgeNo: `coalesce(v.badge_no, '')`,
      inAt: `to_char(v.in_at at time zone {tz}, 'HH24:MI')`, outAt: `coalesce(to_char(v.out_at at time zone {tz}, 'HH24:MI'), '')` },
    date: '(v.in_at at time zone {tz})::date',
  },
  gatePasses: {
    from: `gate_passes g join students s on s.id = g.student_id join classes c on c.id = s.class_id where true`,
    fields: { ...STUDENT, number: `coalesce(g.number, '')`, date: '(g.leave_at at time zone {tz})::date', leaveAt: `to_char(g.leave_at at time zone {tz}, 'HH24:MI')`, reason: 'g.reason',
      collector: 'g.collector', returns: `case when g.returns then 'yes' else 'no' end`, state: 'g.state', outAt: `coalesce(to_char(g.out_at at time zone {tz}, 'HH24:MI'), '')`, askedBy: 'g.requested_by_name' },
    date: '(g.leave_at at time zone {tz})::date', classId: 's.class_id',
  },
  pickups: {
    from: `pickups k join students s on s.id = k.student_id join classes c on c.id = s.class_id left join pickup_people pp on pp.id = k.pickup_id left join users ur on ur.id = k.recorded_by where true`,
    fields: { ...STUDENT, date: '(k.at at time zone {tz})::date', at: `to_char(k.at at time zone {tz}, 'HH24:MI')`, collector: 'k.name', relation: `coalesce(pp.relation, '')`,
      byCode: `case when k.by_code then 'yes' else 'no' end`, recordedBy: `coalesce(ur.name, '')` },
    date: '(k.at at time zone {tz})::date', classId: 's.class_id',
  },
};

const kindOf = (src: ReportSourceKey, key: string): ReportFieldKind => (REPORT_SOURCES[src].fields as Record<string, SourceField>)[key]?.kind ?? 'text';
const show = (kind: ReportFieldKind, v: unknown): string | number => v === null || v === undefined ? '' : kind === 'money' ? fmtMoney(Number(v)) : kind === 'number' ? (Number.isNaN(Number(v)) ? String(v) : fmtNumber(Number(v))) : kind === 'date' ? fmtDate(String(v)) : String(v);
/** A value a spreadsheet keeps as a number or day (`#key`), so it adds up and sorts. */
const raw = (kind: ReportFieldKind, v: unknown): string | number | undefined => v === null || v === undefined ? undefined : kind === 'money' || kind === 'number' ? (Number.isNaN(Number(v)) ? undefined : Number(v)) : kind === 'date' ? String(v) : undefined;

/** The period a report covers: the chosen dates, else its own default. */
function span(def: ReportDef, q: ReportQuery): [string, string] | null {
  if (q.from || q.to) return [q.from ?? '0001-01-01', q.to ?? '9999-12-31'];
  const today = schoolToday();
  if (def.period === 'today') return [today, today];
  if (def.period === 'month') return [`${today.slice(0, 7)}-01`, today];
  if (def.period === 'year') return null; // the academic year: narrowed in SQL below
  return null;
}

/** What one row of a list or a register is, for its count. */
const rowsAre = (s: ReportSourceKey): string => ({
  students: tx('Students'), payments: tx('Receipts'), invoices: tx('Fees'), certificates: tx('Certificates'), attendance: tx('Students'), marks: tx('Students'), papers: tx('Papers'), books: tx('Books'), copies: tx('Copies'), loans: tx('Loans'), riders: tx('Riders'), staffAttendance: tx('Staff'), visitors: tx('Visitors'), gatePasses: tx('Gate passes'), pickups: tx('Children collected'), covers: tx('Lessons'), syllabus: tx('Topics'), accidents: tx('Accidents'), daycare: tx('Days'), given: tx('Items'),
})[s];
/** A class sorts as the school lists them (by grade, then name), not as text ("10 A" before "8 A"). */
const CLASS_ORDER = 'c.grade, c.name';

/** How a stored key reads, by field: a mark as the school's letter, a gender or payment method by the school's own name for it. */
export type ReportWords = Partial<Record<string, (v: string) => string>>;

/** `labels`: the school's own names for its student fields (`custom.<key>`). */
export async function runReport(t: TenantCtx, def: ReportDef, q: ReportQuery, words: ReportWords = {}, labels: Record<string, string> = {}): Promise<ReportData> {
  const src = SOURCES[def.source];
  const values: unknown[] = [];
  const bind = (v: unknown) => { values.push(v); return `$${values.length}`; };
  const expr = (key: string): string => {
    if (key.startsWith('custom.')) { if (!src.custom) throw new Error(`no ${key}`); return `(${src.custom} ->> ${bind(key.slice(7))})`; }
    const e = src.fields[key];
    if (!e) throw new Error(`no ${key}`);
    return e;
  };
  const today = schoolToday();
  const cond = (w: ReportFilter): string => {
    const e = expr(w.field);
    const v = w.value === 'today' ? today : w.value;
    switch (w.op) {
      case 'is': return `${e}::text = ${bind(String(v ?? ''))}`;
      case 'not': return `${e}::text is distinct from ${bind(String(v ?? ''))}`;
      case 'in': return `${e}::text = any(${bind((Array.isArray(v) ? v : [String(v ?? '')]).map(String))}::text[])`;
      case 'notIn': return `not (coalesce(${e}::text, '') = any(${bind((Array.isArray(v) ? v : [String(v ?? '')]).map(String))}::text[]))`;
      case 'above': return kindOf(def.source, w.field) === 'date' ? `${e} > ${bind(v)}::date` : `${e} > ${bind(Number(v))}`;
      case 'below': return kindOf(def.source, w.field) === 'date' ? `${e} < ${bind(v)}::date` : `${e} < ${bind(Number(v))}`;
      case 'empty': return `coalesce(${e}::text, '') = ''`;
      case 'filled': return `coalesce(${e}::text, '') <> ''`;
    }
  };
  const where = def.where.map(cond);
  const p = span(def, q);
  if (src.date && p) where.push(`${src.date} between ${bind(p[0])}::date and ${bind(p[1])}::date`);
  if (src.date && !p && def.period === 'year' && !(q.from || q.to)) where.push(`${src.date} between (select starts_on from academic_years where current limit 1) and (select ends_on from academic_years where current limit 1)`);
  if (src.classId && q.classId) where.push(`${src.classId} = ${bind(q.classId)}`);
  const fieldsUsed = [...new Set([...def.columns, ...(def.group?.sum ?? []), ...(def.group?.avg ?? []), ...(def.group?.countOf ? [def.group.countOf] : []), ...(def.pivot ? [def.pivot.across, def.pivot.value, ...(def.pivot.sumOf ? [def.pivot.sumOf] : [])] : []), ...def.sort.map((s) => s.field)])];
  const select = fieldsUsed.map((k, i) => `${expr(k)} as f${i}`).join(', ');
  const col = (k: string) => `f${fieldsUsed.indexOf(k)}`;
  const by = (k: string, desc = false) => (k === 'class' && src.fields.class === 'c.name' ? CLASS_ORDER.split(', ').map((e) => `${e} ${desc ? 'desc' : 'asc'}`).join(', ') : `${col(k)} ${desc ? 'desc' : 'asc'} nulls last`);
  const order = [...def.sort.map((s) => by(s.field, s.desc)), ...def.columns.map((k) => by(k))].join(', ');
  const sql = `select ${select} from ${src.from}${where.length ? ` and ${where.join(' and ')}` : ''} order by ${order}${def.limit && !def.group && !def.pivot ? ` limit ${def.limit}` : ''}`;
  const tz = sql.includes('{tz}') ? bind(schoolZone()) : '';
  const rows = (await t.pool.query<Record<string, unknown>>(sql.replaceAll('{tz}', tz), values)).rows;
  // Words come after the query: filters and groups work on the keys, the reader sees the names.
  for (const k of fieldsUsed) {
    const w = words[k];
    if (w) for (const r of rows) { const v = r[col(k)]; if (v !== null && v !== undefined && v !== '') r[col(k)] = w(String(v)); }
  }

  const label = (k: string) => labels[k] ?? ownText(fieldLabel(def.source, k));
  const columns: ReportData['columns'] = [];
  const out: ReportData['rows'] = [];
  const keyOf = (r: Record<string, unknown>) => def.columns.map((k) => String(r[col(k)] ?? '')).join('\u0001');
  const put = (row: ReportData['rows'][number], key: string, kind: ReportFieldKind, v: unknown) => { row[key] = show(kind, v); const n = raw(kind, v); if (n !== undefined) row[`#${key}`] = n; };
  for (const k of def.columns) columns.push({ key: k, label: label(k), ...(kindOf(def.source, k) !== 'text' ? { align: 'right' as const } : {}) });
  if (def.group) {
    const groups = new Map<string, { first: Record<string, unknown>; n: number; of: Set<string>; sums: number[]; avgs: number[]; seen: number[] }>();
    for (const r of rows) {
      const g = groups.get(keyOf(r)) ?? { first: r, n: 0, of: new Set(), sums: def.group.sum.map(() => 0), avgs: def.group.avg.map(() => 0), seen: def.group.avg.map(() => 0) };
      g.n++; if (def.group.countOf) g.of.add(String(r[col(def.group.countOf)] ?? ''));
      def.group.sum.forEach((k, i) => { g.sums[i]! += Number(r[col(k)] ?? 0); });
      // An average leaves out rows with no value (an absent student's marks).
      def.group.avg.forEach((k, i) => { const v = r[col(k)]; if (v !== null && v !== undefined) { g.avgs[i]! += Number(v); g.seen[i]!++; } });
      groups.set(keyOf(r), g);
    }
    if (def.group.count) columns.push({ key: '_count', label: ownText(def.group.count), align: 'right', strong: true });
    for (const k of def.group.sum) columns.push({ key: `sum_${k}`, label: label(k), align: 'right', ...(def.group.count ? {} : { strong: true as const }) });
    for (const k of def.group.avg) columns.push({ key: `avg_${k}`, label: tx('Average {name}', { name: label(k) }), align: 'right' });
    for (const g of groups.values()) {
      const row: ReportData['rows'][number] = {};
      for (const k of def.columns) put(row, k, kindOf(def.source, k), g.first[col(k)]);
      if (def.group.count) put(row, '_count', 'number', def.group.countOf ? g.of.size : g.n);
      def.group.sum.forEach((k, i) => put(row, `sum_${k}`, kindOf(def.source, k), g.sums[i]));
      def.group.avg.forEach((k, i) => put(row, `avg_${k}`, kindOf(def.source, k), g.seen[i] ? Math.round((g.avgs[i]! / g.seen[i]!) * 10) / 10 : null));
      out.push(row);
    }
    const sorted = def.sort.length || !def.group.sum.length ? out : out.sort((a, b) => Number(b[`#sum_${def.group!.sum[0]}`] ?? 0) - Number(a[`#sum_${def.group!.sum[0]}`] ?? 0));
    out.splice(0, out.length, ...(def.limit ? sorted.slice(0, def.limit) : sorted));
  } else if (def.pivot) {
    const across = def.pivot.across, value = def.pivot.value, vk = kindOf(def.source, value);
    const heads = [...new Set(rows.map((r) => r[col(across)]).filter((v) => v !== null && v !== undefined).map(String))]
      .sort((a, b) => (kindOf(def.source, across) === 'text' ? a.localeCompare(b) : Number(a) - Number(b)));
    for (const h of heads) columns.push({ key: `x_${h}`, label: kindOf(def.source, across) === 'date' ? fmtDate(h) : h, align: 'right', w: 44 });
    if (def.pivot.total) columns.push({ key: '_total', label: ownText(def.pivot.total), align: 'right', strong: true });
    const lines = new Map<string, { first: Record<string, unknown>; cells: Map<string, unknown>; total: number }>();
    for (const r of rows) {
      const l = lines.get(keyOf(r)) ?? { first: r, cells: new Map(), total: 0 };
      const h = String(r[col(across)] ?? ''), v = r[col(value)];
      // Numbers add up in their cell and the total; a word (a mark) is shown and counted.
      if (vk === 'text') { l.cells.set(h, v); if (!def.pivot.sumOf && v !== null && v !== '') l.total++; } else { l.cells.set(h, Number(l.cells.get(h) ?? 0) + Number(v ?? 0)); if (!def.pivot.sumOf) l.total += Number(v ?? 0); }
      if (def.pivot.sumOf) l.total += Number(r[col(def.pivot.sumOf)] ?? 0);
      lines.set(keyOf(r), l);
    }
    for (const l of lines.values()) {
      const row: ReportData['rows'][number] = {};
      for (const k of def.columns) put(row, k, kindOf(def.source, k), l.first[col(k)]);
      for (const h of heads) put(row, `x_${h}`, vk, l.cells.get(h));
      if (def.pivot.total) put(row, '_total', vk === 'money' ? 'money' : 'number', l.total);
      out.push(row);
    }
  } else {
    for (const r of rows) { const row: ReportData['rows'][number] = {}; for (const k of def.columns) put(row, k, kindOf(def.source, k), r[col(k)]); out.push(row); }
  }
  const money = columns.filter((c) => out.some((r) => typeof r[`#${c.key}`] === 'number') && (c.key.startsWith('sum_') ? kindOf(def.source, c.key.slice(4)) === 'money' : kindOf(def.source, c.key) === 'money'));
  // The headline (the list's figure) is the first amount's total where there is one, else the number of rows.
  const summary: ReportData['summary'] = [...money.slice(0, 3).map((c) => ({ label: c.label, value: fmtMoney(out.reduce((a, r) => a + Number(r[`#${c.key}`] ?? 0), 0)) })),
    { label: def.group ? tx('Rows') : rowsAre(def.source), value: fmtNumber(out.length) }];
  const cls = q.classId ? (await t.pool.query<{ name: string }>('select name from classes where id = $1', [q.classId])).rows[0]?.name : null;
  const scope = [cls ?? tx('Whole school'), p ? tx('{from} to {to}', { from: fmtDate(p[0]), to: fmtDate(p[1]) }) : ''].filter(Boolean).join(', ');
  return { id: def.key, title: ownText(def.title), scope, summary, columns, rows: out, rowsAre: 'row' };
}
