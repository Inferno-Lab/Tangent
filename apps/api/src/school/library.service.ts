import { Injectable, type OnModuleInit } from '@nestjs/common';
import { DDC_NUMBER, addDays, codeForms, fmtMoney, listKey, schoolToday, type ListItem, type LibraryMember, type LibraryTypeRule, type BookInput, type BookRow, type CopyPut, type CopyRow, type GiveBack, type IssueInput, type LibraryView, type LoanRow, type ReservationRow, type ScannedBook, tx } from '@tangent/contracts';
import { newId, type Job } from '@tangent/db';
import { ApiError, notFound } from '@tangent/nest-kit';
import { TenantService, type TenantCtx } from '../tenancy/tenant.js';
import { HubService } from './hub.service.js';
import { ownHead } from './billing.js';
import { AuditService, Messenger, SettingsService } from './support.js';

type User = { id: string; name: string };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
type Rules = Awaited<ReturnType<LibraryService['rules']>>;
/** One loan's rules: its borrower's member type (staff, or a student's year group), then its item type's own. */
export function loanRules(r: Rules, who: { staff: boolean; grade: number | null }, itemType: string | null) {
  const m = r.memberTypes.find((x) => x.staff === who.staff && (who.staff || !x.grades.length || (who.grade !== null && x.grades.includes(who.grade))));
  const it = r.typeRules[itemType ?? ''] ?? {};
  return {
    loanDays: it.loanDays ?? m?.loanDays ?? r.loanDays,
    maxLoans: m?.maxLoans ?? (who.staff ? r.staffMaxLoans : r.maxLoans),
    finePerDay: it.finePerDay ?? r.finePerDay,
    maxRenewals: it.maxRenewals ?? r.maxRenewals,
  };
}
/** The late fine for so many late days: the grace days free, then by the day, never above the cap (0: none). */
export function lateFine(r: Rules, days: number, perDay: number): number {
  const f = Math.max(0, days - r.fineGraceDays) * perDay;
  return r.fineCap > 0 ? Math.min(f, r.fineCap) : f;
}

/** The library: a catalogue with copies, issue and return with due dates and fines, and a queue of reservations per book. */
@Injectable()
export class LibraryService implements OnModuleInit {
  constructor(
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly messenger: Messenger,
    private readonly hubs: HubService,
    private readonly tenants: TenantService,
  ) {}

  onModuleInit(): void {
    this.hubs.handle('library.overdue', async (job: Job) => {
      const s = await this.hubs.schoolPool(job.schoolId ?? '');
      return s ? this.remindOverdue(await this.tenants.resolve(s.slug)) : 'School not found.';
    });
  }

  async rules(t: TenantCtx) {
    return {
      loanDays: await this.settings.value<number>(t, 'library.loanDays', 14),
      finePerDay: await this.settings.value<number>(t, 'library.finePerDay', 1),
      maxRenewals: await this.settings.value<number>(t, 'library.maxRenewals', 1),
      maxLoans: await this.settings.value<number>(t, 'library.maxLoans', 3),
      staffMaxLoans: await this.settings.value<number>(t, 'library.staffMaxLoans', 5),
      itemTypes: await this.settings.value<ListItem[]>(t, 'library.itemTypes', [{ key: 'book', name: 'Book' }]),
      typeRules: await this.settings.value<Record<string, LibraryTypeRule>>(t, 'library.typeRules', {}),
      memberTypes: await this.settings.value<LibraryMember[]>(t, 'library.memberTypes', []),
      fineGraceDays: await this.settings.value<number>(t, 'library.fineGraceDays', 0),
      fineCap: await this.settings.value<number>(t, 'library.fineCap', 0),
      finesTo: await this.settings.value<'fees' | 'desk'>(t, 'library.finesTo', 'fees'),
    };
  }

  /** Who borrows (a student's year group, or staff) and the item's type, for one loan's rules. */
  private async rulesFor(t: TenantCtx, studentId: string | null, bookId: string | null) {
    const rules = await this.rules(t);
    const grade = studentId ? (await t.pool.query<{ grade: number }>('select c.grade from students s join classes c on c.id = s.class_id where s.id = $1', [studentId])).rows[0]?.grade ?? null : null;
    const type = bookId ? (await t.pool.query<{ item_type: string }>('select item_type from library_books where id = $1', [bookId])).rows[0]?.item_type ?? null : null;
    return { rules, ...loanRules(rules, { staff: !studentId, grade }, type) };
  }

  async view(t: TenantCtx): Promise<LibraryView> {
    const [books, loans, res, r] = await Promise.all([this.books(t), this.loans(t), this.reservations(t), this.rules(t)]);
    return { books, loans, reservations: res, rules: { loanDays: r.loanDays, finePerDay: r.finePerDay, maxRenewals: r.maxRenewals, maxLoans: r.maxLoans, staffMaxLoans: r.staffMaxLoans, finesTo: r.finesTo } };
  }

  /** The catalogue, or the titles a search finds: by title or author, or by ISBN or barcode in any of their written forms. */
  async books(t: TenantCtx, q = '', ids?: string[]): Promise<BookRow[]> {
    const s = q.trim();
    const { rows } = await t.pool.query(
      `select b.*, (select count(*) from library_loans l where l.book_id = b.id and l.returned_on is null)::int out,
         (select count(*) from library_reservations r where r.book_id = b.id and r.status in ('waiting','ready'))::int waiting
       from library_books b where ($3::text[] is not null and b.id = any($3)) or $3::text[] is null and ($1 = '' or b.title ilike '%' || $1 || '%' or b.author ilike '%' || $1 || '%'
         or upper(regexp_replace(b.isbn, '[\s-]', '', 'g')) = any($2) or (b.barcode <> '' and upper(regexp_replace(b.barcode, '[\s-]', '', 'g')) = any($2))
         or exists (select 1 from library_copies c where c.book_id = b.id and (upper(c.accession) = any($2) or (c.barcode <> '' and upper(regexp_replace(c.barcode, '[\s-]', '', 'g')) = any($2)))))
       order by b.title limit 500`, [s, s ? codeForms(s) : [], ids ?? null]);
    return rows.map((b) => ({ id: b.id, title: b.title, author: b.author, isbn: b.isbn, category: b.category, shelf: b.shelf, copies: b.copies, itemType: b.item_type, barcode: b.barcode, out: b.out, waiting: b.waiting,
      publisher: b.publisher, edition: b.edition, year: b.year, pages: b.pages, language: b.language, classNo: b.class_no, price: Number(b.price), source: b.source, billNo: b.bill_no }));
  }

  /** The one title a scanned code is on: a copy's label or accession number first (and that copy), then a title's barcode, then its ISBN. */
  async byCode(t: TenantCtx, code: string): Promise<ScannedBook> {
    const forms = codeForms(code);
    if (!forms[0]) throw new ApiError('validation', tx('Scan or type a code.'));
    const copy = (await t.pool.query<{ id: string; book_id: string; accession: string; status: string }>(
      `select id, book_id, accession, status from library_copies where upper(accession) = any($1) or (barcode <> '' and upper(regexp_replace(barcode, '[\s-]', '', 'g')) = any($1))
       order by status = 'shelf' desc limit 1`, [forms])).rows[0];
    if (copy && copy.status !== 'shelf') throw new ApiError('conflict', tx('Copy {accession} is no longer in the library.', { accession: copy.accession }));
    const id = copy?.book_id ?? (await t.pool.query<{ id: string }>(
      `select id from library_books where (barcode <> '' and upper(regexp_replace(barcode, '[\s-]', '', 'g')) = any($1)) or upper(regexp_replace(isbn, '[\s-]', '', 'g')) = any($1)
       order by (barcode <> '' and upper(regexp_replace(barcode, '[\s-]', '', 'g')) = any($1)) desc limit 1`, [forms])).rows[0]?.id;
    if (!id) throw notFound(tx('A title with that code'));
    return { ...(await this.books(t, '', [id]))[0]!, copyId: copy?.id ?? null, accession: copy?.accession ?? '' };
  }

  /** A title's copies, every one it ever had: on the shelf (or out, and with whom), withdrawn or lost. */
  async copies(t: TenantCtx, bookId: string): Promise<CopyRow[]> {
    const { rows } = await t.pool.query(
      `select c.*, c.added_on::text added, c.withdrawn_on::text withdrawn, l.due_on::text due, coalesce(s.name, u.name) who,
         (select coalesce(s2.name, u2.name) from library_loans l2 left join students s2 on s2.id = l2.student_id left join users u2 on u2.id = l2.staff_user_id
          where l2.copy_id = c.id and l2.outcome = 'lost' order by l2.returned_on desc limit 1) lost_by from library_copies c
         left join library_loans l on l.copy_id = c.id and l.returned_on is null left join students s on s.id = l.student_id left join users u on u.id = l.staff_user_id
       where c.book_id = $1 order by c.status = 'shelf' desc, c.added_on, c.accession`, [bookId]);
    return rows.map((c) => ({ id: c.id, accession: c.accession, barcode: c.barcode, condition: c.condition, status: c.status, addedOn: c.added, price: Number(c.price), source: c.source, billNo: c.bill_no,
      // Said in the reader's language: what Tangent wrote is kept as a marker, what the desk wrote as written.
      withdrawnOn: c.withdrawn, withdrawnWhy: c.status === 'lost' ? (c.lost_by ? tx('Lost by {name}', { name: c.lost_by }) : tx('Lost')) : c.withdrawn_why === 'Fewer copies counted' ? tx('Fewer copies counted') : c.withdrawn_why, loan: c.due ? { student: c.who, dueOn: c.due } : null }));
  }

  /** Changes a copy's label or condition, or withdraws it (worn out, given away) or puts it back: the title's count follows. */
  async putCopy(t: TenantCtx, user: User, id: string, b: CopyPut): Promise<CopyRow> {
    const c = (await t.pool.query<{ book_id: string; status: string; accession: string; out: boolean }>(
      'select book_id, status, accession, exists (select 1 from library_loans l where l.copy_id = c.id and l.returned_on is null) "out" from library_copies c where id = $1', [id])).rows[0];
    if (!c) throw notFound(tx('That copy'));
    if (b.status === 'lost' && c.status !== 'lost') throw new ApiError('validation', tx('A copy is marked lost when its loan is taken back as lost.'), { fields: { status: tx('Choose in the library or withdrawn.') } });
    if (b.status === 'withdrawn' && c.out) throw new ApiError('conflict', tx('Copy {accession} is out on loan. Take it back first.', { accession: c.accession }));
    if (b.barcode && (await t.pool.query('select 1 from library_copies where id <> $1 and (upper(barcode) = upper($2) or upper(accession) = upper($2))', [id, b.barcode])).rowCount) {
      throw new ApiError('validation', tx('Another copy has this code.'), { fields: { barcode: tx('Already on another copy.') } });
    }
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      await client.query(`update library_copies set barcode = $2, condition = $3, status = $4, withdrawn_on = case when $4 = 'shelf' then null when status = 'shelf' then $5::date else withdrawn_on end,
        withdrawn_why = case when $4 = 'shelf' then '' when $4 = 'lost' then withdrawn_why else $6 end where id = $1`, [id, b.barcode, b.condition, b.status, schoolToday(), b.why]);
      // The title counts the copies in the library; library_keep_copies then finds nothing to add or take.
      await client.query("update library_books set copies = (select count(*) from library_copies where book_id = $1 and status = 'shelf') where id = $1", [c.book_id]);
      await client.query('commit');
    } catch (e) { await client.query('rollback'); throw e; } finally { client.release(); }
    if (b.status === 'withdrawn' && c.status === 'shelf' && !Number((await t.pool.query<{ copies: number }>('select copies from library_books where id = $1', [c.book_id])).rows[0]?.copies)) {
      await this.dropQueue(t, c.book_id, tx('The library no longer has a copy.'));
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'library.copy', entity: 'book', entityId: c.book_id, detail: { accession: c.accession, condition: b.condition, status: b.status, why: b.why } });
    return (await this.copies(t, c.book_id)).find((x) => x.id === id)!;
  }

  /** Open loans (the desk), or every loan of some students or one member of staff (the app's shelf and history). */
  async loans(t: TenantCtx, studentIds?: string[], staffUserId?: string): Promise<LoanRow[]> {
    const all = !studentIds && !staffUserId;
    return this.loanRows(t, `($1 and l.returned_on is null) or l.student_id = any($2) or l.staff_user_id = $3 order by l.returned_on desc nulls first, l.due_on limit 1000`,
      [all, studentIds ?? [], staffUserId ?? '']);
  }

  /** Every loan, returned ones too, newest first: the whole library's, or one title's (who has it now and who had it before). */
  async history(t: TenantCtx, bookId?: string): Promise<LoanRow[]> {
    return this.loanRows(t, `$1::text is null or l.book_id = $1 order by l.returned_on is not null, coalesce(l.returned_on, l.issued_on, l.due_on) desc, l.id limit 500`, [bookId ?? null]);
  }

  private async loanRows(t: TenantCtx, where: string, params: unknown[]): Promise<LoanRow[]> {
    const rules = await this.rules(t);
    const today = schoolToday();
    const { rows } = await t.pool.query(
      `select l.*, l.due_on::text due, l.issued_on::text issued, l.returned_on::text returned, coalesce(s.name, u.name) student, coalesce(c.name, 'Staff') class_name, c.grade, b.item_type,
         coalesce(cp.accession, '') accession, coalesce(nullif(cp.price, 0), b.price, 0) price
       from library_loans l left join students s on s.id = l.student_id left join classes c on c.id = s.class_id left join users u on u.id = l.staff_user_id
       left join library_books b on b.id = l.book_id left join library_copies cp on cp.id = l.copy_id
       where ${where}`, params);
    return rows.map((l) => {
      const late = l.returned ? 0 : Math.max(0, daysBetween(l.due, today));
      const own = loanRules(rules, { staff: !l.student_id, grade: l.grade ?? null }, l.item_type ?? null);
      const fine = lateFine(rules, late, own.finePerDay);
      return { id: l.id, bookId: l.book_id, title: l.title, studentId: l.student_id, staffUserId: l.staff_user_id, student: l.student, className: l.class_name, issuedOn: l.issued, dueOn: l.due, returnedOn: l.returned,
        fine: l.returned ? Number(l.fine) : fine, overdueDays: late, maxRenewals: own.maxRenewals, renewals: l.renewals ?? 0, outcome: l.outcome ?? 'returned', fineNote: l.fine_note ?? '', billed: !!l.fine_invoice_id,
        copyId: l.copy_id ?? null, accession: l.accession, price: Number(l.price) };
    });
  }

  async reservations(t: TenantCtx, studentIds?: string[]): Promise<ReservationRow[]> {
    const { rows } = await t.pool.query(
      `select r.*, b.title, s.name student from library_reservations r join library_books b on b.id = r.book_id join students s on s.id = r.student_id
       where r.status in ('waiting','ready') and ($1::text[] is null or r.student_id = any($1)) order by r.created_at`, [studentIds ?? null]);
    return rows.map((r) => ({ id: r.id, bookId: r.book_id, title: r.title, studentId: r.student_id, student: r.student, status: r.status, createdAt: r.created_at.toISOString() }));
  }

  async saveBook(t: TenantCtx, user: User, b: BookInput, id?: string): Promise<BookRow> {
    const type = listKey((await this.rules(t)).itemTypes, b.itemType);
    if (!type) throw new ApiError('validation', tx('Choose one of the library’s item types.'), { fields: { itemType: tx('Choose from the list.') } });
    b = { ...b, itemType: type };
    if (b.classNo && (await this.settings.value<string>(t, 'library.classification', 'own')) === 'ddc' && !DDC_NUMBER.test(b.classNo)) {
      throw new ApiError('validation', tx('A Dewey class number starts with three digits, like 823.914 ROW.'), { fields: { classNo: tx('Three digits first, like 823.914.') } });
    }
    // A barcode is one title's: two titles with the same label would lend the wrong one.
    if (b.barcode && (await t.pool.query('select 1 from library_books where upper(barcode) = upper($1) and id <> $2', [b.barcode, id ?? ''])).rowCount) {
      throw new ApiError('validation', tx('Another title has this barcode.'), { fields: { barcode: tx('Already on another title.') } });
    }
    if (id) {
      const out = Number((await t.pool.query<{ n: string }>('select count(*) n from library_loans where book_id = $1 and returned_on is null', [id])).rows[0]!.n);
      if (b.copies < out) throw new ApiError('validation', tx('{out, plural, one {# copy} other {# copies}} are out on loan, so there must be at least {out1}.', { out, out1: out }), { fields: { copies: tx('At least {out}.', { out }) } });
      // The details first, so copies added by a higher count take this price and source.
      const r = await t.pool.query(`update library_books set title = $2, author = $3, isbn = $4, category = $5, shelf = $6, item_type = $7, barcode = $8, publisher = $9, edition = $10, year = $11,
        pages = $12, language = $13, class_no = $14, price = $15, source = $16, bill_no = $17 where id = $1`, [id, b.title, b.author, b.isbn, b.category, b.shelf, b.itemType, b.barcode, ...this.details(b)]);
      if (!r.rowCount) throw notFound('That book');
      await t.pool.query('update library_books set copies = $2 where id = $1 and copies <> $2', [id, b.copies]);
    } else {
      id = newId('bok');
      // The title's own barcode labels its first copy.
      await t.pool.query(`insert into library_books (id, title, author, isbn, category, shelf, copies, item_type, barcode, publisher, edition, year, pages, language, class_no, price, source, bill_no, copy_codes)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`, [id, b.title, b.author, b.isbn, b.category, b.shelf, b.copies, b.itemType, b.barcode, ...this.details(b), JSON.stringify(b.barcode ? [b.barcode] : [])]);
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'library.book.saved', entity: 'book', entityId: id, detail: { title: b.title, copies: b.copies } });
    return (await this.books(t, '', [id]))[0]!;
  }

  private details(b: BookInput) {
    return [b.publisher, b.edition, b.year, b.pages, b.language, b.classNo, b.price, b.source, b.source === 'bought' ? b.billNo : ''];
  }

  async deleteBook(t: TenantCtx, user: User, id: string): Promise<void> {
    if ((await t.pool.query('select 1 from library_loans where book_id = $1 and returned_on is null', [id])).rowCount) throw new ApiError('conflict', 'Copies of this book are out. Take them back first.');
    await this.dropQueue(t, id, tx('The book was taken out of the library.'));
    await t.pool.query('update library_loans set book_id = null where book_id = $1', [id]);
    const r = await t.pool.query('delete from library_books where id = $1 returning title', [id]);
    if (!r.rowCount) throw notFound('That book');
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'library.book.deleted', entity: 'book', entityId: id, detail: { title: r.rows[0].title } });
  }

  /** Lends a copy. A reserved book goes first to whoever has been waiting longest. */
  async issue(t: TenantCtx, user: User, b: IssueInput): Promise<LoanRow> {
    const book = (await t.pool.query<{ title: string; copies: number; out: number }>(
      'select title, copies, (select count(*) from library_loans where book_id = b.id and returned_on is null)::int out from library_books b where id = $1', [b.bookId])).rows[0];
    if (!book) throw notFound('That book');
    if (book.out >= book.copies) throw new ApiError('conflict', tx('All {copies, plural, one {# copy} other {# copies}} of {title} are out.', { copies: book.copies, title: book.title }));
    const first = (await t.pool.query<{ student_id: string }>("select student_id from library_reservations where book_id = $1 and status in ('waiting','ready') order by created_at limit 1", [b.bookId])).rows[0];
    if (first && first.student_id !== b.studentId && book.copies - book.out <= 1) throw new ApiError('conflict', 'The last copy is reserved for someone else.');
    if (b.studentId) {
      if ((await t.pool.query("select 1 from students where id = $1 and status = 'active'", [b.studentId])).rowCount === 0) throw notFound('That student');
    } else if (!(await t.pool.query("select 1 from users where id = $1 and kind = 'staff'", [b.staffUserId])).rowCount) throw notFound('That member of staff');
    // How many items one person may have out (Library → Settings, by member type).
    const rules = await this.rulesFor(t, b.studentId, b.bookId);
    const out = Number((await t.pool.query<{ n: string }>('select count(*) n from library_loans where returned_on is null and (student_id = $1 or staff_user_id = $2)', [b.studentId ?? '', b.staffUserId ?? ''])).rows[0]!.n);
    const most = rules.maxLoans;
    if (out >= most) throw new ApiError('conflict', tx('They already have {out, plural, one {# book} other {# books}} out, the most the school allows. A book must come back first.', { out }));
    const today = schoolToday();
    if (b.dueOn && b.dueOn < today) throw new ApiError('validation', tx('The due date cannot be in the past.'), { fields: { dueOn: tx('Pick today or later.') } });
    const due = b.dueOn ?? addDays(today, rules.loanDays);
    // The copy whose label was scanned, else the first in the library by accession number.
    const free = `select c.id, c.accession from library_copies c where c.book_id = $1 and c.status = 'shelf' and not exists (select 1 from library_loans l where l.copy_id = c.id and l.returned_on is null)`;
    const copy = (await t.pool.query<{ id: string; accession: string }>(`${free} and ($2::text is null or c.id = $2) order by c.added_on, c.accession limit 1`, [b.bookId, b.copyId])).rows[0];
    if (b.copyId && !copy) throw new ApiError('conflict', tx('That copy is not free to lend: it is out, or no longer in the library.'));
    const id = newId('lon');
    await t.pool.query('insert into library_loans (id, student_id, staff_user_id, title, due_on, book_id, issued_on, copy_id) values ($1,$2,$3,$4,$5,$6,$7,$8)', [id, b.studentId, b.staffUserId, book.title, due, b.bookId, today, copy?.id ?? null]);
    if (b.studentId) await t.pool.query("update library_reservations set status = 'done' where book_id = $1 and student_id = $2 and status in ('waiting','ready')", [b.bookId, b.studentId]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'library.issued', entity: 'book', entityId: b.bookId, detail: { studentId: b.studentId, staffUserId: b.staffUserId, due, accession: copy?.accession ?? '' } });
    return (await this.loans(t, b.studentId ? [b.studentId] : undefined, b.staffUserId ?? undefined)).find((l) => l.id === id)!;
  }

  /** Takes a book back, fixes its fine, and tells the next family waiting that it is ready. */
  async giveBack(t: TenantCtx, user: User, loanId: string, b: GiveBack = { outcome: 'returned', charge: 0, fine: 'bill', reason: '' }): Promise<{ fine: number; billed: boolean }> {
    const l = (await t.pool.query<{ book_id: string | null; due: string; student_id: string | null; title: string; copy_id: string | null }>(
      'select book_id, due_on::text due, student_id, title, copy_id from library_loans where id = $1 and returned_on is null', [loanId])).rows[0];
    if (!l) throw notFound('That loan');
    const today = schoolToday();
    // A late fine by the item's and borrower's rules, plus what a lost or damaged item costs the school.
    const r = await this.rulesFor(t, l.student_id, l.book_id);
    const fine = lateFine(r.rules, Math.max(0, daysBetween(l.due, today)), r.finePerDay) + (b.outcome === 'returned' ? 0 : b.charge);
    let invoiceId: string | null = null;
    // A student's fine goes on their family's fees (a "Library" fee head is added the first time); staff settle at the desk.
    if (fine > 0 && b.fine === 'bill' && l.student_id && (await this.settings.effective(t)).modules.includes('fees')) {
      await ownHead(t.pool, 'library');
      invoiceId = newId('inv');
      await t.pool.query('insert into fee_invoices (id, student_id, head, title, amount, due_on) values ($1,$2,$3,$4,$5,$6)',
        [invoiceId, l.student_id, 'library', (b.outcome === 'lost' ? tx('Lost book: {title}', { title: l.title }) : b.outcome === 'damaged' ? tx('Damaged book: {title}', { title: l.title }) : tx('Library fine: {title}', { title: l.title })).slice(0, 80), await this.settings.billed(t, 'library', fine), addDays(today, 14)]);
    }
    const note = fine === 0 ? '' : b.fine === 'waive' ? tx('Waived: {reason}', { reason: b.reason ?? '' }) : b.fine === 'paid' || !invoiceId ? tx('Paid at the desk') : tx('Added to the fees');
    await t.pool.query('update library_loans set returned_on = $2, fine = $3, outcome = $4, fine_note = $5, fine_invoice_id = $6 where id = $1', [loanId, today, fine, b.outcome, note, invoiceId]);
    // A damaged copy says so; a lost one is out of the library, one copy fewer on the shelf.
    if (l.copy_id && b.outcome !== 'returned') {
      await t.pool.query(`update library_copies set condition = case when $2 = 'damaged' then 'damaged' else condition end, status = case when $2 = 'lost' then 'lost' else status end,
        withdrawn_on = case when $2 = 'lost' then $3::date else withdrawn_on end where id = $1`, [l.copy_id, b.outcome, today]);
    }
    if (b.outcome === 'lost' && l.book_id) {
      const left = (await t.pool.query<{ copies: number }>('update library_books set copies = greatest(copies - 1, 0) where id = $1 returning copies', [l.book_id])).rows[0];
      // The last copy gone: nobody in its queue will ever get one, so they are told now.
      if (left && left.copies === 0) await this.dropQueue(t, l.book_id, tx('The library no longer has a copy.'));
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: `library.${b.outcome}`, entity: 'loan', entityId: loanId, detail: { fine, note } });
    if (l.book_id && b.outcome !== 'lost') {
      const next = (await t.pool.query<{ id: string; student_id: string; student: string; title: string }>(
        `select r.id, s.id student_id, s.name student, b.title from library_reservations r join students s on s.id = r.student_id join library_books b on b.id = r.book_id
         where r.book_id = $1 and r.status = 'waiting' order by r.created_at limit 1`, [l.book_id])).rows[0];
      if (next) {
        await t.pool.query("update library_reservations set status = 'ready' where id = $1", [next.id]);
        const fams = (await t.pool.query<{ phone: string | null; email: string | null }>('select g.phone, g.email from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = $1 and sg.gets_messages', [next.student_id])).rows;
        await this.messenger.notify(t, 'library.ready', fams.filter((f) => f.phone || f.email).map((f) => ({ to: f.phone ?? '', email: f.email, vars: { student: next.student, title: next.title } })));
      }
    }
    return { fine, billed: !!invoiceId };
  }

  /** The desk renews a loan by the loan period (the family's own renewals are counted the same way). */
  async renewAtDesk(t: TenantCtx, user: User, loanId: string): Promise<LoanRow> {
    const l = (await t.pool.query<{ student_id: string | null; staff_user_id: string | null; book_id: string | null; due: string }>('select student_id, staff_user_id, book_id, due_on::text due from library_loans where id = $1 and returned_on is null', [loanId])).rows[0];
    if (!l) throw notFound('That loan');
    const rules = await this.rulesFor(t, l.student_id, l.book_id);
    if (l.book_id && (await t.pool.query("select 1 from library_reservations where book_id = $1 and status = 'waiting'", [l.book_id])).rowCount) throw new ApiError('conflict', 'Someone is waiting for this book, so it cannot be renewed.');
    const due = addDays(l.due < schoolToday() ? schoolToday() : l.due, rules.loanDays);
    await t.pool.query('update library_loans set due_on = $2, renewals = renewals + 1 where id = $1', [loanId, due]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'library.renewed', entity: 'loan', entityId: loanId, detail: { due } });
    return (await this.loans(t, l.student_id ? [l.student_id] : undefined, l.staff_user_id ?? undefined)).find((x) => x.id === loanId)!;
  }

  /**
   * Daily: families of children with a book overdue hear about it on its first late day and then once a week, with the fine so
   * far. Staff settle at the desk, so they are not messaged.
   */
  async remindOverdue(t: TenantCtx): Promise<string> {
    const late = (await this.loans(t)).filter((l) => l.studentId && l.overdueDays > 0 && (l.overdueDays - 1) % 7 === 0);
    if (!late.length) return 'no overdue books today';
    const fams = (await t.pool.query<{ student_id: string; phone: string | null; email: string | null }>(
      'select sg.student_id, g.phone, g.email from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.gets_messages and sg.student_id = any($1)', [late.map((l) => l.studentId)])).rows;
    const sent = await this.messenger.notify(t, 'library.overdue', late.flatMap((l) => fams.filter((f) => f.student_id === l.studentId && (f.phone || f.email)).map((f) => ({
      to: f.phone ?? '', email: f.email, vars: { student: l.student, title: l.title, days: () => tx('{n, plural, one {# day} other {# days}}', { n: l.overdueDays }), fine: () => l.fine > 0 ? tx('Fine so far: {amount}.', { amount: fmtMoney(l.fine) }) : '' },
    }))));
    return `${late.length} overdue, ${sent} told`;
  }

  /** A family reserves a book for their child: a place in the queue for the next copy. */
  async reserve(t: TenantCtx, bookId: string, studentId: string): Promise<ReservationRow> {
    // A copy nobody has and nobody is holding is set aside at the desk now; otherwise the child joins the queue for the next one back.
    const book = (await t.pool.query<{ title: string; free: number }>(
      `select b.title, b.copies - (select count(*) from library_loans l where l.book_id = b.id and l.returned_on is null)
         - (select count(*) from library_reservations r where r.book_id = b.id and r.status = 'ready') free from library_books b where b.id = $1`, [bookId])).rows[0];
    if (!book) throw notFound('That book');
    if ((await t.pool.query('select 1 from library_loans where book_id = $1 and student_id = $2 and returned_on is null', [bookId, studentId])).rowCount) throw new ApiError('conflict', 'Your child already has this book.');
    const id = newId('rsv');
    const added = await t.pool.query('insert into library_reservations (id, book_id, student_id, status) values ($1,$2,$3,$4) on conflict do nothing', [id, bookId, studentId, book.free > 0 ? 'ready' : 'waiting']);
    if (added.rowCount && book.free > 0) {
      const fams = (await t.pool.query<{ phone: string | null; email: string | null; name: string }>(
        'select g.phone, g.email, s.name from students s join student_guardians sg on sg.student_id = s.id and sg.gets_messages join guardians g on g.id = sg.guardian_id where s.id = $1', [studentId])).rows;
      await this.messenger.notify(t, 'library.ready', fams.filter((f) => f.phone || f.email).map((f) => ({ to: f.phone ?? '', email: f.email, vars: { student: f.name, title: book.title } })));
    }
    return (await this.reservations(t, [studentId])).find((r) => r.bookId === bookId)!;
  }

  /** A family cancels their own reservation, or the desk cancels one saying why (the family is told). */
  async cancelReservation(t: TenantCtx, id: string, studentIds: string[] | null, reason = ''): Promise<void> {
    const r = await t.pool.query<{ student_id: string; book_id: string }>("update library_reservations set status = 'cancelled', cancel_reason = $3 where id = $1 and status in ('waiting','ready') and ($2::text[] is null or student_id = any($2)) returning student_id, book_id", [id, studentIds, reason]);
    if (!r.rowCount) throw notFound('That reservation');
    if (!studentIds && reason) {
      const who = (await t.pool.query<{ phone: string | null; email: string | null; student: string; title: string }>(
        `select g.phone, g.email, s.name student, b.title from students s join library_books b on b.id = $2 join student_guardians sg on sg.student_id = s.id and sg.gets_messages
         join guardians g on g.id = sg.guardian_id where s.id = $1`, [r.rows[0]!.student_id, r.rows[0]!.book_id])).rows;
      await this.messenger.notify(t, 'library.cancelled', who.filter((w) => w.phone || w.email).map((w) => ({ to: w.phone ?? '', email: w.email, vars: { student: w.student, title: w.title, reason } })));
    }
  }

  /** Cancels every open reservation of a title, telling each family why. */
  private async dropQueue(t: TenantCtx, bookId: string, reason: string): Promise<void> {
    const open = (await t.pool.query<{ id: string }>("select id from library_reservations where book_id = $1 and status in ('waiting','ready')", [bookId])).rows;
    for (const r of open) await this.cancelReservation(t, r.id, null, reason);
  }

  /** A family renews a loan once more, by the loan period, if nobody is waiting for the book. */
  async renew(t: TenantCtx, loanId: string, studentIds: string[], staffUserId?: string): Promise<LoanRow> {
    const l = (await t.pool.query<{ student_id: string | null; staff_user_id: string | null; book_id: string | null; renewals: number; due: string }>(
      'select student_id, staff_user_id, book_id, renewals, due_on::text due from library_loans where id = $1 and returned_on is null and (student_id = any($2) or staff_user_id = $3)', [loanId, studentIds, staffUserId ?? ''])).rows[0];
    if (!l) throw notFound('That book');
    const rules = await this.rulesFor(t, l.student_id, l.book_id);
    if (l.renewals >= rules.maxRenewals) throw new ApiError('conflict', rules.maxRenewals ? tx('This can be renewed {n, plural, one {# time} other {# times}}. Please return it to the library.', { n: rules.maxRenewals }) : tx('This cannot be renewed from the app. Ask at the library desk.'));
    if (l.book_id && (await t.pool.query("select 1 from library_reservations where book_id = $1 and status = 'waiting'", [l.book_id])).rowCount) throw new ApiError('conflict', 'Someone is waiting for this book, so it cannot be renewed.');
    const due = addDays(l.due < schoolToday() ? schoolToday() : l.due, rules.loanDays);
    await t.pool.query('update library_loans set due_on = $2, renewals = renewals + 1 where id = $1', [loanId, due]);
    return (await this.loans(t, l.student_id ? [l.student_id] : undefined, l.staff_user_id ?? undefined)).find((x) => x.id === loanId)!;
  }
}
