import { customText, dateInWords, fmtDate, fmtMoney, fmtNumber, joinAddress, listLabel, ordinalInWords, placeholdersIn, presentSql, attendancePct, schoolLocale, schoolToday,
  shownFields, titleCase, tx, wordStyle, DEFAULT_ADDRESS_FORMAT, docKeys, type AddressFormat, type Block, type CustomFieldsSetting, type CustomValues, type ListItem, type YearOutcome } from '@tangent/contracts';
import { schoolContext } from '@tangent/tenancy';

/** The year's outcome in words (one home: the year's results, its sheet and every document read it). */
export const outcomes = (): Record<YearOutcome, string> => ({ passed: tx('Passed'), grace: tx('Passed with grace marks'), retake: tx('To retake the subjects not passed'), repeat: tx('To repeat the year'), incomplete: tx('Not complete yet') });
/** An outcome in the reader's language: the school's own word for it (from its structure, kept with the result), or the usual one. */
export const outcomeName = (o: YearOutcome, word?: string | null): string => (word && o !== 'incomplete' ? tx(word) : outcomes()[o] ?? '');

type Db = { query: <R>(sql: string, params?: unknown[]) => Promise<{ rows: R[] }> };
const long = (d: string | null | undefined) => (d ? fmtDate(d, 'long') : '');

/** The placeholders a document's blocks use, in every language they are written in. */
export const blocksUse = (blocks: readonly Block[]): Set<string> =>
  new Set(blocks.flatMap((b) => [b.text, b.value, b.when, ...Object.values(b.names ?? {}).flatMap((n) => [n?.text, n?.value])].flatMap((x) => (x ? placeholdersIn(x.includes('{') ? x : `{${x}}`) : []))));

/**
 * What any document about a student can print (module plan gap C), worked out only for the placeholders it uses: the record,
 * the school's own fields and numbers, attendance, dues, subjects and results, the parents by relation, and values in words.
 * A value the school has not kept is left out, so the document prints a line to fill by hand (withBlanks).
 */
export async function studentValues(db: Db, settings: Record<string, unknown>, studentId: string, need: Set<string>): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const lang = schoolContext.getStore()?.lang ?? 'en';
  const words = wordStyle(schoolLocale());
  const s = (await db.query<{ name: string; given_name: string | null; family_name: string | null; name_local: string | null; admission_no: string; roll_no: string; dob: string | null;
    gender: string | null; blood_group: string | null; house: string | null; address: string | null; address_parts: Record<string, string> | null; admitted_on: string | null; left_on: string | null;
    leaving_reason: string | null; transfer_to: string | null; custom: CustomValues | null; class: string | null; grade: number | null; section: string | null; year_id: string | null }>(
    `select s.name, s.given_name, s.family_name, s.name_local, s.admission_no, s.roll_no, s.dob::text dob, s.gender, s.blood_group, s.house, s.address, s.address_parts,
       s.admitted_on::text admitted_on, s.left_on::text left_on, s.leaving_reason, s.transfer_to, s.custom, c.name class, c.grade, c.section, c.year_id
     from students s left join classes c on c.id = s.class_id where s.id = $1`, [studentId])).rows[0];
  if (!s) return out;
  const list = (k: string) => (settings[k] ?? []) as ListItem[];
  const houses = (settings['people.houses'] ?? []) as { key: string; name: string }[];
  Object.assign(out, {
    student: s.name, givenName: s.given_name ?? '', familyName: s.family_name ?? '', nameLocal: s.name_local ?? '', admissionNo: s.admission_no, rollNo: s.roll_no,
    class: s.class ?? '', classInWords: s.grade != null && s.grade > 0 ? titleCase(`${ordinalInWords(s.grade, words)}${s.section ? ` ${s.section}` : ''}`) : s.class ?? '',
    dob: long(s.dob), dobInWords: s.dob ? dateInWords(s.dob, words) : '', gender: s.gender ? listLabel(list('lists.genders'), s.gender) : '', bloodGroup: s.blood_group ?? '',
    house: houses.find((h) => h.key === s.house)?.name ?? s.house ?? '',
    address: s.address_parts && Object.keys(s.address_parts).length ? joinAddress((settings['people.addressFormat'] as AddressFormat | undefined) ?? DEFAULT_ADDRESS_FORMAT, s.address_parts) : s.address ?? '',
    admittedOn: long(s.admitted_on), leftOn: long(s.left_on), leavingReason: s.leaving_reason ?? '', transferTo: s.transfer_to ?? '',
    school: String(settings['school.name'] ?? ''), schoolAddress: [settings['school.address'], settings['school.place']].filter(Boolean).map(String).join(', '),
    date: long(schoolToday()), dateInWords: dateInWords(schoolToday(), words),
  });
  // The school's own fields and numbers, written as the record shows them.
  const defs = (settings['fields.custom'] ?? {}) as CustomFieldsSetting;
  const own = (prefix: string, fields: CustomFieldsSetting['student'], values: CustomValues) => {
    for (const f of shownFields(fields ?? [])) {
      out[`${prefix}.${f.key}`] = customText(f, values[f.key], lang);
      if (f.document) { const k = docKeys(f.key); out[`${prefix}.${k.by}`] = String(values[k.by] ?? ''); out[`${prefix}.${k.until}`] = long(values[k.until] as string | undefined); }
    }
  };
  own('custom', defs.student, s.custom ?? {});
  own('school', defs.school, (settings['school.numbers'] ?? {}) as CustomValues);

  if (['guardian', 'father', 'mother'].some((k) => need.has(k))) {
    const gs = (await db.query<{ name: string; relation: string }>(
      'select g.name, g.relation from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = $1 order by sg.is_primary desc, g.name', [studentId])).rows;
    out.guardian = gs[0]?.name ?? '';
    out.father = gs.find((g) => g.relation === 'father')?.name ?? '';
    out.mother = gs.find((g) => g.relation === 'mother')?.name ?? '';
  }
  const year = s.year_id ? (await db.query<{ starts_on: string; ends_on: string }>('select starts_on::text, ends_on::text from academic_years where id = $1', [s.year_id])).rows[0] : undefined;
  if (year && ['workingDays', 'daysPresent', 'attendancePct'].some((k) => need.has(k))) {
    // Days the class's roll was taken and the days the student was there, this year up to the day they left.
    const a = (await db.query<{ n: string; here: string }>(
      `select count(*) n, count(*) filter (where ${presentSql('m.status')}) here from attendance_marks m join attendance_sessions x on x.id = m.session_id
       where m.student_id = $1 and x.date between $2 and least($3::date, coalesce($4::date, $3::date))`, [studentId, year.starts_on, year.ends_on, s.left_on])).rows[0];
    out.workingDays = a ? String(Number(a.n)) : ''; out.daysPresent = a ? String(Number(a.here)) : '';
    const pct = a ? attendancePct(Number(a.here), Number(a.n)) : null;
    out.attendancePct = pct === null ? '' : `${fmtNumber(pct)}%`;
  }
  if (['dues', 'feesPaidUpTo', 'concession'].some((k) => need.has(k))) {
    const f = (await db.query<{ dues: string; paid_to: string | null; concession: string | null }>(
      `select coalesce(sum(invoice_owed(i)), 0) dues,
         (select max(p.due_on)::text from fee_invoices p where p.student_id = $1 and invoice_owed(p) = 0
            and p.due_on < coalesce((select min(o.due_on) from fee_invoices o where o.student_id = $1 and invoice_owed(o) > 0), 'infinity'::date)) paid_to,
         string_agg(distinct nullif(i.concession, ''), ', ') concession
       from fee_invoices i where i.student_id = $1`, [studentId])).rows[0];
    out.dues = fmtMoney(Number(f?.dues ?? 0)); out.feesPaidUpTo = long(f?.paid_to); out.concession = f?.concession ?? '';
  }
  if (need.has('subjects')) {
    out.subjects = (await db.query<{ name: string }>('select s.name from student_takes st join subjects s on s.id = st.subject_id where st.student_id = $1 order by s.name', [studentId])).rows.map((r) => r.name).join(', ');
  }
  if (need.has('lastExam')) {
    out.lastExam = (await db.query<{ name: string; starts_on: string }>(
      `select e.name, e.starts_on::text starts_on from exam_marks m join exams e on e.id = m.exam_id and e.status = 'published' where m.student_id = $1 order by e.starts_on desc limit 1`, [studentId])).rows
      .map((e) => tx('{exam}, {day}', { exam: e.name, day: long(e.starts_on) }))[0] ?? '';
  }
  if (['yearResult', 'promoted', 'lastResult', 'results'].some((k) => need.has(k))) {
    // The results the school released, as they went out, the last first: the last decides promotion; all of them are a transcript.
    const rs = (await db.query<{ outcome: YearOutcome; result: { pct?: number | null; grade?: string; className?: string; subjects?: { name: string; grade?: string }[] }; label: string }>(
      'select r.outcome, r.result, y.label from year_results r join academic_years y on y.id = r.year_id where r.student_id = $1 order by y.starts_on desc', [studentId])).rows;
    const pct = (x: { pct?: number | null }) => (x.pct == null ? '' : `${fmtNumber(Number(x.pct))}%`);
    const r = rs[0];
    out.yearResult = r ? outcomeName(r.outcome, (r.result as { outcomeWord?: string }).outcomeWord) : '';
    out.promoted = r ? (r.outcome === 'passed' || r.outcome === 'grace' ? tx('Yes') : tx('No')) : '';
    out.lastResult = r ? [r.label, pct(r.result), r.result.grade ?? ''].filter(Boolean).join(' · ') : '';
    out.results = rs.slice().reverse().map((x) => tx('{year}, {class}: {subjects}. {result}', {
      year: x.label, class: x.result.className ?? '', subjects: (x.result.subjects ?? []).map((sub) => `${sub.name} ${sub.grade ?? ''}`.trim()).join(', '),
      result: [pct(x.result), x.result.grade ?? '', outcomeName(x.outcome, (x.result as { outcomeWord?: string }).outcomeWord)].filter(Boolean).join(' · '),
    })).join('\n');
  }
  return out;
}
