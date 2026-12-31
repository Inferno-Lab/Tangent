import { Injectable } from '@nestjs/common';
import { ApiError, notFound } from '@tangent/nest-kit';
import type { TenantCtx } from '../tenancy/tenant.js';
import { feeTitle, said } from './approval-text.js';
import { FilesService } from './files.service.js';
import { LearningService } from './learning.service.js';
import { pdf, type PdfLine } from './pdf.js';
import { SettingsService } from './support.js';
import { withBlanks, listLabel, DEFAULT_TEMPLATES, gradeIn, pctOfGrade, schoolToday, fmtDate, fmtMoney, fmtNumber, readReceiptTax, ownText, taxYearOf, taxYearSpan, tx, type Block, type DocKind, type DocTemplate, type DocTemplates, type SeatingInput, type SeatingOptions } from '@tangent/contracts';
import { schoolContext } from '@tangent/tenancy';
import { blocksUse, studentValues } from './student-values.js';
import { seat } from './seating.js';

const groupBy = <T>(xs: T[], key: (x: T) => string): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return m;
};

// The head's place to sign in a signatures block, in the school's words for the head.
const HEAD = /\{@Principal\}/;
// A receipt or report card is written in the school's own way: its currency, its dates.
const date = (d: string) => fmtDate(d, 'long');

/** Printable receipts and report cards, made on request (nothing to keep in sync): the school's header, then the facts. */
@Injectable()
export class DocumentsService {
  constructor(
    private readonly settings: SettingsService,
    private readonly learning: LearningService,
    private readonly files: FilesService,
  ) {}

  private async header(t: TenantCtx): Promise<PdfLine[]> {
    const v = (await this.settings.doc(t)).values;
    const address = [v['school.address'], v['school.place']].filter(Boolean).map(String).join(', ');
    return [
      { as: 'head', text: String(v['school.name'] ?? t.info.name), size: 18, bold: true },
      ...[address, [v['school.phone'], v['school.email']].filter(Boolean).join(' · '), ...String(v['fees.receiptNote'] ?? '').split('\n')].filter(Boolean).map((text) => ({ as: 'head' as const, text, size: 10 })),
    ];
  }

  /** A document with no template of its own: these lines under the school's heading. */
  async print(t: TenantCtx, name: string, lines: (header: PdfLine[]) => PdfLine[]): Promise<{ name: string; data: Buffer }> {
    return { name: `${name}.pdf`, data: await pdf(lines(await this.header(t)), { logo: await this.files.logoBytes(t), ...(await this.settings.look(t)) }) };
  }

  /**
   * A document from its template (§3.6.2): the school's own for this kind, or `draft` (a preview of one being edited), else
   * the starter layout. Words of the starter layout come from the catalogue; the school's own come in the reader's language
   * where it wrote them. `items` is the document's own lines.
   */
  async render(t: TenantCtx, kind: DocKind, fill: Record<string, string>, items: PdfLine[], draft?: DocTemplate, extra: { photo?: Buffer | null; qr?: string } = {}, student?: string): Promise<{ data: Buffer }> {
    return this.renderAll(t, kind, [{ fill, items, extra, student }], draft);
  }

  /** Several of one kind in one file, each starting a page (a class's report cards). */
  async renderAll(t: TenantCtx, kind: DocKind, pages: { fill: Record<string, string>; items: PdfLine[]; extra?: { photo?: Buffer | null; qr?: string }; student?: string }[], draft?: DocTemplate): Promise<{ data: Buffer }> {
    const own = draft ?? (await this.settings.value<DocTemplates>(t, 'documents.templates', {}))[kind];
    const tpl = own ?? DEFAULT_TEMPLATES[kind];
    // A document about a student prints anything the student's record holds, besides the document's own values.
    const need = blocksUse(tpl.blocks);
    const settings = await this.settings.settingsOf(t);
    for (const p of pages) if (p.student) p.fill = { ...(await studentValues(t.pool, settings, p.student, need)), ...Object.fromEntries(Object.entries(p.fill).filter(([, v]) => v !== '')) };
    const header = tpl.blocks.some((b) => b.kind === 'school') ? await this.header(t) : [];
    // The wings each student's grade is in, where a block prints for some wings only.
    const wings = tpl.blocks.some((b) => b.wings?.length) ? await this.settings.value<{ key: string; grades: number[] }[]>(t, 'classes.wings', []) : [];
    const grades = wings.length ? new Map((await t.pool.query<{ id: string; grade: number }>('select s.id, c.grade from students s join classes c on c.id = s.class_id where s.id = any($1)',
      [pages.flatMap((p) => (p.student ? [p.student] : []))])).rows.map((r) => [r.id, r.grade])) : new Map<string, number>();
    const inWings = (student?: string) => { const g = student ? grades.get(student) : undefined; return g === undefined ? null : wings.filter((w) => w.grades.includes(g)).map((w) => w.key); };
    // The head's signature, where the document has the head's line and the school keeps one.
    const sign = tpl.blocks.some((b) => b.kind === 'signatures' && HEAD.test(`${b.value ?? ''}${JSON.stringify(b.names ?? {})}`)) ? await this.files.logoBytes(t, 'documents.signatureFileId') : null;
    const lines = pages.flatMap((p, i) => [...(i ? [{ text: '', page: true } as PdfLine] : []), ...this.lines(tpl, p.fill, p.items, p.extra ?? {}, header, inWings(p.student), sign)]);
    return { data: await pdf(lines, { logo: await this.files.logoBytes(t), size: tpl.size, ...(await this.settings.look(t)) }) };
  }

  /** `wings`: the student's wings; null (a preview, a document of no student) prints every block. */
  private lines(tpl: DocTemplate, fill: Record<string, string>, items: PdfLine[], extra: { photo?: Buffer | null; qr?: string }, header: PdfLine[], wings: string[] | null = null, sign: Buffer | null = null): PdfLine[] {
    const lang = schoolContext.getStore()?.lang ?? 'en';
    // A value the document does not have prints as a line to fill by hand, never as {placeholder}.
    const blanks = withBlanks(fill);
    const say = (b: Block, field: 'text' | 'value') => tx(b.names?.[lang]?.[field] || b[field] || '', blanks);
    const lines: PdfLine[] = [];
    for (const b of tpl.blocks) {
      if (b.when && ['', '0', 'none'].includes(fill[b.when] ?? '')) continue;
      if (b.wings?.length && wings && !b.wings.some((w) => wings.includes(w))) continue;
      const style = { size: b.size, bold: b.bold, align: b.align };
      if (b.kind === 'school') lines.push(...header);
      else if (b.kind === 'heading') lines.push({ as: 'title', text: say(b, 'text'), size: b.size ?? 18, bold: b.bold ?? true, gap: tpl.size === 'Card' ? undefined : 34, align: b.align });
      // A text keeps its own lines (a transcript's years, a leaving certificate's facts one under another).
      else if (b.kind === 'text') for (const para of say(b, 'text').split('\n')) lines.push({ text: para, ...style });
      else if (b.kind === 'fact') lines.push({ as: 'fact', text: say(b, 'text'), right: say(b, 'value'), ...style });
      else if (b.kind === 'items') lines.push(...items);
      else if (b.kind === 'rule') lines.push({ text: '', rule: true, gap: 18 });
      else if (b.kind === 'gap') lines.push({ text: '', gap: (b.size ?? 12) * 2 });
      else if (b.kind === 'pageBreak') lines.push({ text: '', page: true });
      else if (b.kind === 'photo') { if (extra.photo) lines.push({ text: '', image: extra.photo }); }
      else if (b.kind === 'qr') { if (extra.qr) lines.push({ text: '', qr: extra.qr }); }
      else if (b.kind === 'signatures') {
        // Two places to sign a row, under room to sign.
        const names = say(b, 'value').split('\n').map((x) => x.trim()).filter(Boolean);
        const head = (b.names?.[lang]?.value || b.value || '').split('\n').map((x) => x.trim()).filter(Boolean).map((x) => HEAD.test(x));
        const signs = (i: number): [Buffer | null, Buffer | null] | undefined => (sign && (head[i] || head[i + 1]) ? [head[i] ? sign : null, head[i + 1] ? sign : null] : undefined);
        for (let i = 0; i < names.length; i += 2) lines.push({ as: 'sign', text: names[i]!, right: names[i + 1], gap: 64, signs: signs(i), ...style });
      }
    }
    return lines;
  }

  /** A receipt: every line under the payment's number, with any credit it kept; `students` limits it to a family's own children. */
  async receipt(t: TenantCtx, paymentId: string, students: string[] | null, draft?: DocTemplate): Promise<{ name: string; data: Buffer }> {
    const all = (await t.pool.query<{ receipt_no: string; amount: number; refunded: number; method: string; reference: string | null; bank: string; status: string; paid_on: string; title: string; student: string; student_id: string; admission_no: string; class: string; tax: Record<string, any> | null; cancelled_at: Date | null; cancel_reason: string }>(
      `select p.receipt_no, p.amount::float8 amount, p.refunded::float8 refunded, p.method, p.reference, p.bank, p.status, p.paid_on::text, i.title, s.name student, s.id student_id, s.admission_no, c.name class, p.tax, p.cancelled_at, p.cancel_reason
       from payments p join fee_invoices i on i.id = p.invoice_id join students s on s.id = i.student_id join classes c on c.id = s.class_id
       where p.receipt_no = (select receipt_no from payments where id = $1) and ($2::text[] is null or s.id = any($2)) order by s.name, p.id`, [paymentId, students])).rows;
    // A family reads the lines for its own children: a bill of a child it does not look after is left off.
    const p = all[0];
    if (!p) throw notFound('That receipt');
    const kids = [...new Set(all.map((x) => x.student))];
    const credit = Number((await t.pool.query<{ n: string }>("select coalesce(sum(amount), 0) n from fee_credits where receipt_no = $1 and note = 'paid' and student_id = any($2)", [p.receipt_no, [...new Set(all.map((x) => x.student_id))]])).rows[0]!.n);
    const lines: PdfLine[] = [{ as: 'th', text: tx('Fee'), right: tx('Amount'), bold: true }];
    for (const x of all) lines.push({ as: 'row', text: kids.length > 1 ? `${feeTitle(x.title)} · ${x.student}` : feeTitle(x.title), right: fmtMoney(x.amount), bold: true, size: 12 });
    if (credit > 0) lines.push({ as: 'row', text: tx('Kept as credit for the next bills'), right: fmtMoney(credit), size: 12 });
    const total = all.reduce((a, x) => a + x.amount, 0) + credit;
    if (all.length > 1 || credit > 0) lines.push({ as: 'row', text: tx('Total'), right: fmtMoney(total), bold: true, size: 12 });
    const methods = await this.settings.value<{ key: string; name: string }[]>(t, 'fees.paymentMethods', []);
    for (const x of all) {
      const tax = readReceiptTax(x.tax);
      if (!tax) continue;
      lines.push({ as: 'row', text: tax.code ? tx('Taxable value ({codeLabel} {code})', { codeLabel: tax.codeLabel, code: tax.code }) : tx('Taxable value'), right: fmtMoney(tax.taxable), size: 10 });
      for (const part of tax.parts) lines.push({ as: 'row', text: `${part.name} ${fmtNumber(part.pct)}%`, right: fmtMoney(part.amount), size: 10 });
      lines.push({ text: `${tax.numberLabel} ${tax.number}`, size: 10 });
    }
    const refunded = all.reduce((a, x) => a + x.refunded, 0);
    if (p.cancelled_at) lines.push({ text: tx(p.status === 'bounced' ? 'The cheque was returned on {day}: {reason}' : 'Cancelled on {day}: {reason}', { day: date(p.cancelled_at.toISOString().slice(0, 10)), reason: said(p.cancel_reason) }), bold: true, size: 10 });
    else if (refunded) lines.push({ as: 'row', text: tx('Refunded'), right: `- ${fmtMoney(refunded)}`, size: 10 });
    if (p.status === 'pending') lines.push({ text: tx('Valid once the cheque clears.'), bold: true, size: 10 });
    const method = [listLabel(methods, p.method) || (p.method === 'credit' ? tx('Credit') : p.method), p.reference, p.bank].filter(Boolean).join(' · ');
    const fill = { school: String((await this.settings.doc(t)).values['school.name'] ?? t.info.name), student: kids.join(', '), class: [...new Set(all.map((x) => x.class))].join(', '), admissionNo: [...new Set(all.map((x) => x.admission_no))].join(', '),
      receiptNo: p.receipt_no, date: date(p.paid_on), title: all.length === 1 ? feeTitle(p.title) : tx('{n, plural, one {# fee} other {# fees}}', { n: all.length }), amount: fmtMoney(total), method, reference: p.reference ?? '',
      taxName: readReceiptTax(p.tax)?.name ?? 'none', taxNumber: readReceiptTax(p.tax)?.number ?? '' };
    return { name: `${p.receipt_no}.pdf`, ...(await this.render(t, 'receipt', fill, lines, draft, {}, p.student_id)) };
  }

  /**
   * The fee certificate for tax (feature fees.taxStatement): what was paid for one student in one tax year (the pack's year and
   * heads), every cleared payment less what was refunded (with no heads named: all but fines and deposits); `students` limits it to a family's own children.
   */
  async feeStatement(t: TenantCtx, studentId: string, year: number, students: string[] | null, draft?: DocTemplate): Promise<{ name: string; data: Buffer }> {
    if (students && !students.includes(studentId)) throw notFound('That student');
    const s = (await t.pool.query<{ name: string; admission_no: string; class: string; guardian: string | null }>(
      `select s.name, s.admission_no, c.name class, (select g.name from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = s.id order by sg.is_primary desc limit 1) guardian
       from students s join classes c on c.id = s.class_id where s.id = $1`, [studentId])).rows[0];
    if (!s) throw notFound('That student');
    const v = await this.settings.settingsOf(t);
    const span = taxYearSpan(year, String(v['tax.yearStarts'] ?? '01-01'));
    const heads = (v['fees.taxStatementHeads'] as string[] | undefined) ?? [];
    const paid = (await t.pool.query<{ paid_on: string; receipt_no: string; title: string; amount: number }>(
      `select p.paid_on::text, p.receipt_no, i.title, (p.amount - p.refunded)::float8 amount from payments p join fee_invoices i on i.id = p.invoice_id
       where i.student_id = $1 and p.paid_on between $2 and $3 and p.cancelled_at is null and p.status = 'cleared' and p.amount > p.refunded
         and (case when cardinality($4::text[]) = 0 then i.head <> 'fine' and not exists (select 1 from fee_heads h where h.key = i.head and h.refundable) else i.head = any($4) end) order by p.paid_on, p.receipt_no`, [studentId, span.from, span.to, heads])).rows;
    const lines: PdfLine[] = [{ as: 'th', text: tx('Fee'), right: tx('Amount'), bold: true }];
    for (const p of paid) lines.push({ as: 'row', text: `${date(p.paid_on)} · ${p.receipt_no} · ${feeTitle(p.title)}`, right: fmtMoney(p.amount), size: 11 });
    if (!paid.length) lines.push({ text: tx('Nothing was paid in this year.'), size: 11 });
    const total = paid.reduce((a, p) => a + p.amount, 0);
    const fill = { school: String(v['school.name'] ?? t.info.name), title: ownText(String(v['fees.taxStatementTitle'] ?? 'Fees paid in the year')), student: s.name, admissionNo: s.admission_no, class: s.class,
      guardian: s.guardian ?? '', from: date(span.from), to: date(span.to), year: span.label, amount: fmtMoney(total), note: ownText(String(v['fees.taxStatementNote'] ?? '')) };
    return { name: `${s.admission_no.replace(/[^\w-]+/g, '-')}-${span.label}.pdf`, ...(await this.render(t, 'feeStatement', fill, lines, draft, {}, studentId)) };
  }

  /**
   * A template being edited, printed with the school's latest receipt or published result, or with sample values while it has
   * none, so the school sees its layout before it saves it.
   */
  async preview(t: TenantCtx, kind: DocKind, draft: DocTemplate): Promise<{ name: string; data: Buffer }> {
    if (kind === 'receipt') {
      const id = (await t.pool.query<{ id: string }>('select id from payments order by created_at desc limit 1')).rows[0]?.id;
      if (id) return this.receipt(t, id, null, draft);
    } else if (kind === 'feeStatement') {
      const r = (await t.pool.query<{ student_id: string; paid_on: string }>("select i.student_id, p.paid_on::text from payments p join fee_invoices i on i.id = p.invoice_id where p.cancelled_at is null order by p.created_at desc limit 1")).rows[0];
      if (r) return this.feeStatement(t, r.student_id, taxYearOf(r.paid_on, await this.settings.value<string>(t, 'tax.yearStarts', '01-01')), null, draft);
    } else if (kind === 'admitCard') {
      const r = (await t.pool.query<{ exam: string; student: string }>(
        "select e.id exam, s.id student from exams e join students s on s.class_id = e.class_id and s.status = 'active' order by e.starts_on desc, s.roll_no limit 1")).rows[0];
      if (r) return this.admitCards(t, r.exam, r.student, null, draft);
    } else if (kind === 'reportCard') {
      const r = (await t.pool.query<{ exam: string; student: string }>(
        "select e.id exam, m.student_id student from exams e join exam_marks m on m.exam_id = e.id where e.status = 'published' order by e.published_at desc nulls last, m.student_id limit 1")).rows[0];
      if (r) return this.reportCard(t, r.exam, r.student, null, draft);
    }
    const school = String((await this.settings.doc(t)).values['school.name'] ?? t.info.name);
    const fill: Record<string, string> = {
      school, student: 'Alex Morgan', class: (await t.pool.query<{ name: string }>('select name from classes order by grade desc, name limit 1')).rows[0]?.name ?? '5 A', admissionNo: '2026/0001', rollNo: '12', receiptNo: 'RCPT-2026-00001', date: date(schoolToday()), title: tx('Tuition, first term'),
      amount: fmtMoney(1000), method: tx('Cash'), reference: '', taxName: 'none', taxNumber: '', exam: tx('Mid-term exams'), percent: '82', grade: 'A', gpa: '', result: tx('Passed'), rank: '', classSize: '30', remark: tx('Works carefully and asks good questions.'),
      ...(kind === 'certificate' ? { title: tx('Enrolment certificate') } : {}), ...(kind === 'feeStatement' ? { title: tx('Fees paid in the year'), guardian: 'Sam Morgan', from: date('2026-04-01'), to: date('2027-03-31'), year: '2026-27', note: '' } : {}), number: 'CERT-2026-0001', body: tx('This is to certify that Alex Morgan, admission number 2026/0001, is a student of 5 A this year.'),
      name: 'Alex Morgan', role: tx('Student'), bloodGroup: 'O+', phone: '', validUntil: date(schoolToday()), purpose: tx('Meeting a member of staff'), host: 'Sam Lee', time: '10:30',
      reason: tx('Unwell'), collector: tx('Mother'), approvedBy: tx('Class teacher'),
      // A payslip and the year's pay and tax form, for a teacher on a full month.
      ...(kind === 'payslip' || kind === 'payTaxForm' ? { name: 'Sam Lee', designation: tx('Teacher'), month: fmtDate(`${schoolToday().slice(0, 7)}-01`, 'month'), days: '30', paidDays: '30',
        gross: fmtMoney(40000), deductions: fmtMoney(1800), net: fmtMoney(38200), netInWords: '', account: '•••• 4471', tax: fmtMoney(0), taxNumber: '',
        year: String(taxYearOf(schoolToday(), '01-01')), from: date(schoolToday().slice(0, 4) + '-01-01'), to: date(schoolToday().slice(0, 4) + '-12-31') } : {}),
      ...(kind === 'payTaxForm' ? { title: tx('Pay and tax for the year'), gross: fmtMoney(480000), net: fmtMoney(458400) } : {}),
    };
    const items: PdfLine[] = kind === 'receipt' ? [{ as: 'th', text: tx('Fee'), right: tx('Amount'), bold: true }, { as: 'row', text: fill.title!, right: fill.amount, bold: true, size: 12 }]
      : kind === 'payslip' ? [{ as: 'th', text: tx('Head'), right: tx('Amount'), bold: true }, { as: 'row', text: tx('Basic pay'), right: fill.gross!, size: 11 },
        { as: 'row', text: tx('{name} (taken off)', { name: tx('Provident fund') }), right: fill.deductions!, size: 11 }]
      : kind === 'payTaxForm' ? [{ as: 'th', text: tx('Month'), right: tx('Earned · tax taken off'), bold: true }, { as: 'row', text: fill.month!, right: `${fmtMoney(40000)} · ${fmtMoney(0)}`, size: 11 }]
      : kind === 'reportCard' ? [{ as: 'th', text: tx('Subject'), right: tx('Marks · grade'), bold: true }, { as: 'row', text: tx('Mathematics'), right: '82 / 100 · A' }, { as: 'row', text: tx('Science'), right: '78 / 100 · B' }] : [];
    return { name: 'preview.pdf', ...(await this.render(t, kind, fill, items, draft, { qr: 'https://example.org/verify' })) };
  }

  /**
   * Admit cards for an exam, each starting a page: every student of its class (or the one asked for, within `kids` for a
   * family), with the days, times and rooms of the papers that student sits, and their photo.
   */
  async admitCards(t: TenantCtx, examId: string, studentId?: string, kids: string[] | null = null, draft?: DocTemplate): Promise<{ name: string; data: Buffer }> {
    const v = await this.learning.marksView(t, examId);
    const some = v.students.filter((s) => (!studentId || s.studentId === studentId) && (!kids || kids.includes(s.studentId)));
    if (!some.length) throw notFound(tx('That admit card'));
    const ids = new Map((await t.pool.query<{ id: string; admission_no: string }>('select id, admission_no from students where id = any($1)', [some.map((s) => s.studentId)])).rows.map((r) => [r.id, r.admission_no]));
    const school = String((await this.settings.doc(t)).values['school.name'] ?? t.info.name);
    const when = (p: (typeof v.exam.subjects)[number]) => [p.onDate ? fmtDate(p.onDate) : '', p.startsAt && p.endsAt ? `${p.startsAt}–${p.endsAt}` : '', p.room].filter(Boolean).join(' · ') || tx('Day to come');
    const pages = [];
    for (const s of some) pages.push({
      student: s.studentId, extra: { photo: await this.files.photoOf(t, 'student_photo', s.studentId) },
      fill: { school, student: s.name, class: v.exam.className, admissionNo: ids.get(s.studentId) ?? '', rollNo: s.rollNo || '-', exam: v.exam.name, from: fmtDate(v.exam.startsOn), to: fmtDate(v.exam.endsOn) },
      items: [{ as: 'th', text: tx('Subject'), right: tx('Day, time and room'), bold: true } as PdfLine,
        ...v.exam.subjects.filter((p) => !s.skips.includes(p.subjectId)).map((p): PdfLine => ({ as: 'row', text: p.name, right: when(p) }))],
    });
    return { name: `${(studentId ? some[0]!.name : v.exam.className)}-${v.exam.name}`.replace(/[^\p{L}\p{N}-]+/gu, '_') + '.pdf', ...(await this.renderAll(t, 'admitCard', pages, draft)) };
  }

  /** A report card for one student in one published exam. */
  async reportCard(t: TenantCtx, examId: string, studentId: string, students: string[] | null, draft?: DocTemplate): Promise<{ name: string; data: Buffer }> {
    if (students && !students.includes(studentId)) throw notFound('That report card');
    const res = await this.learning.results(t, examId);
    const row = res.rows.find((r) => r.studentId === studentId);
    if (!row || (students && res.exam.status !== 'published')) throw notFound('That report card');
    const s = (await t.pool.query<{ name: string; admission_no: string; class: string; roll_no: string; grade: number }>(
      'select s.name, s.admission_no, c.name class, s.roll_no, c.grade from students s join classes c on c.id = s.class_id where s.id = $1', [studentId])).rows[0]!;
    // Each subject in its own scheme where the school grades it differently (§3.6.6).
    const grading = await this.settings.grading(t, { grade: s.grade });
    // A family sees the class rank only when the console says so (results.showRank); the office always does.
    const showRank = !students || (await this.settings.value<boolean>(t, 'results.showRank', false));
    const marks = (await t.pool.query<{ subject: string; subject_id: string; score: string | null; absent: boolean; max_marks: number; grade: string | null }>(
      `select coalesce(sub.name, m.subject_id) subject, m.subject_id, m.score, m.absent, x.max_marks, m.grade from exam_marks m join exam_subjects x on x.exam_id = m.exam_id and x.subject_id = m.subject_id
       left join subjects sub on sub.id = m.subject_id where m.exam_id = $1 and m.student_id = $2 order by subject`, [examId, studentId])).rows;
    const lines: PdfLine[] = [
      { as: 'th', text: tx('Subject'), right: tx('Marks · grade'), bold: true },
      ...marks.map((m): PdfLine => {
        // A grade given straight away stands as it is (with its descriptor); marks show as the school writes numbers, halves included.
        const scheme = grading.schemeOf(m.subject_id);
        const g = m.grade ? gradeIn(scheme, pctOfGrade(scheme, m.grade) ?? 0) : grading.of(Math.round((Number(m.score ?? 0) / m.max_marks) * 100), m.subject_id);
        const desc = g.descriptor ? ` (${g.descriptor})` : '';
        return { as: 'row', text: m.subject, right: m.absent ? tx('Absent') : m.grade ? `${m.grade}${desc}` : `${fmtNumber(Number(m.score ?? 0))} / ${m.max_marks} · ${g.grade}${desc}` };
      }),
    ];
    const fill = {
      school: String((await this.settings.doc(t)).values['school.name'] ?? t.info.name), student: s.name, class: s.class, admissionNo: s.admission_no, rollNo: s.roll_no || '-',
      exam: res.exam.name, percent: fmtNumber(row.pct), grade: row.grade, gpa: row.gpa !== null ? fmtNumber(row.gpa) : '', result: row.pct >= grading.pass ? tx('Passed') : tx('Needs support'),
      rank: showRank ? String(row.rank) : '', classSize: String(res.rows.length),
      remark: (await t.pool.query<{ remark: string }>('select remark from exam_remarks where exam_id = $1 and student_id = $2', [examId, studentId])).rows[0]?.remark ?? '',
    };
    return { name: `${s.admission_no}-${res.exam.name.replace(/[^\w-]+/g, '_')}.pdf`, ...(await this.render(t, 'reportCard', fill, lines, draft, {}, studentId)) };
  }

  /** The sittings still to come (each day and start time with papers, every class's together), and the rooms and their seats. */
  async seatingOptions(t: TenantCtx): Promise<SeatingOptions> {
    const sittings = (await t.pool.query<{ date: string; starts_at: string; ends_at: string | null; classes: string[]; students: string; rooms: string[] | null }>(
      `select x.on_date::text date, x.starts_at, max(x.ends_at) ends_at, array_agg(distinct c.name order by c.name) classes, count(distinct s.id) students,
              array_agg(distinct x.room) filter (where x.room <> '') rooms
         from exam_subjects x join exams e on e.id = x.exam_id join classes c on c.id = e.class_id
         join students s on s.class_id = e.class_id and s.status = 'active' and not exists (select 1 from student_skips k where k.student_id = s.id and k.subject_id = x.subject_id)
        where x.on_date >= $1 and x.starts_at is not null group by x.on_date, x.starts_at order by x.on_date, x.starts_at limit 60`, [schoolToday()])).rows;
    const rooms = (await t.pool.query<{ id: string; name: string; capacity: number | null }>('select id, name, capacity from rooms order by lower(name)')).rows;
    return { sittings: sittings.map((r) => ({ date: r.date, startsAt: r.starts_at, endsAt: r.ends_at, classes: r.classes, students: Number(r.students), rooms: r.rooms ?? [] })), rooms };
  }

  /**
   * A sitting's seating plan: first who goes to which room (for the doors), then a page a room with each seat, who sits it
   * and the paper they sit.
   */
  async seatingPlan(t: TenantCtx, b: SeatingInput): Promise<{ name: string; data: Buffer }> {
    const who = (await t.pool.query<{ id: string; name: string; roll_no: string; class_id: string; class: string; subject: string }>(
      `select distinct on (s.id) s.id, s.name, s.roll_no, c.id class_id, c.name class, coalesce(sub.name, x.subject_id) subject
         from exam_subjects x join exams e on e.id = x.exam_id join classes c on c.id = e.class_id left join subjects sub on sub.id = x.subject_id
         join students s on s.class_id = e.class_id and s.status = 'active' and not exists (select 1 from student_skips k where k.student_id = s.id and k.subject_id = x.subject_id)
        where x.on_date = $1 and x.starts_at = $2 order by s.id, sub.name`, [b.date, b.startsAt])).rows;
    if (!who.length) throw new ApiError('validation', tx('Nobody sits a paper then.'));
    const found = new Map((await t.pool.query<{ id: string; name: string; capacity: number | null }>('select id, name, capacity from rooms where id = any($1)', [b.roomIds])).rows.map((r) => [r.id, r]));
    const rooms = b.roomIds.map((id) => found.get(id)).filter((r) => r !== undefined);
    const bare = rooms.find((r) => !r.capacity);
    if (bare) throw new ApiError('validation', tx('{room} has no number of seats.', { room: bare.name }), { fields: { roomIds: tx('Say how many {room} seats in Timetable → Rooms.', { room: bare.name }) } });
    // Classes in the order the school lists them, and each class in roll order (roll 2 before roll 10).
    const byRoll = (a: { roll_no: string; name: string }, z: { roll_no: string; name: string }) => (a.roll_no || '').localeCompare(z.roll_no || '', undefined, { numeric: true }) || a.name.localeCompare(z.name);
    const classes = [...groupBy(who, (s) => s.class_id).values()].sort((a, z) => a[0]!.class.localeCompare(z[0]!.class, undefined, { numeric: true })).map((c) => c.sort(byRoll));
    const seats = rooms.reduce((n, r) => n + r.capacity!, 0);
    const plan = seat(classes, rooms.map((r) => ({ id: r.id, capacity: r.capacity! })), b.mix);
    if (!plan) throw new ApiError('validation', tx('These rooms seat {seats}; {n, plural, one {# student sits} other {# students sit}} then.', { seats, n: who.length }), { fields: { roomIds: tx('Pick rooms for {n} more.', { n: who.length - seats }) } });
    const header = await this.header(t);
    const when = `${date(b.date)} · ${b.startsAt}`;
    const lines: PdfLine[] = [...header, { as: 'title', text: tx('Seating plan'), size: 18, bold: true }, { as: 'fact', text: tx('Sitting'), right: when }, { as: 'th', text: tx('Room'), right: tx('Who sits there'), bold: true }];
    for (const r of rooms) {
      const here = plan.filter((p) => p.roomId === r.id);
      if (!here.length) continue;
      const ranges = [...groupBy(here, (p) => p.student.class).entries()].map(([cls, ps]) => tx('{class}: roll {from} to {to}', { class: cls, from: ps[0]!.student.roll_no || '-', to: ps.at(-1)!.student.roll_no || '-' }));
      lines.push({ as: 'row', text: r.name, right: ranges.join(', ') });
    }
    for (const r of rooms) {
      const here = plan.filter((p) => p.roomId === r.id);
      if (!here.length) continue;
      lines.push({ text: '', page: true }, ...header, { as: 'title', text: tx('Seating plan: {room}', { room: r.name }), size: 18, bold: true }, { as: 'fact', text: tx('Sitting'), right: when },
        { as: 'th', text: tx('Seat · student'), right: tx('Class · roll · paper'), bold: true },
        ...here.map((p): PdfLine => ({ as: 'row', text: `${p.seat}. ${p.student.name}`, right: `${p.student.class} · ${p.student.roll_no || '-'} · ${p.student.subject}` })));
    }
    return { name: `${tx('Seating plan')} ${b.date} ${b.startsAt.replace(':', '')}.pdf`, data: await pdf(lines, { logo: await this.files.logoBytes(t), size: 'A4', ...(await this.settings.look(t)) }) };
  }
}
