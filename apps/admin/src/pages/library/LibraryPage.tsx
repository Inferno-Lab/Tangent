import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { COPY_CONDITIONS, listLabel, listOptions, type BookRow, type CopyRow, type ListItem, type LoanRow, type ReservationRow } from '@tangent/contracts';
import { DateField, Dialog, Field, NumberField, Segmented, SelectField, useShake, EmptyCard, EmptyState, EmptyNote, currentLanguage, t as tr, busyFor, FormError } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { Card, Page, useToast } from '../../app/Page';
import { AddBtn, AreaField, SEARCH, StudentPick, dateLabel, problem, stamp, useSetting } from '../../app/kit';
import { useShellChrome } from '../../app/Layout';
import { useHas } from '../../app/parts';
import { usePageTabs } from '../../app/tabs';
import { fmtMoney } from '@tangent/contracts';

type Tab = 'books' | 'loans' | 'waiting';
const BOOK_COLS = 'minmax(0,2.4fr) minmax(0,1fr) 90px 110px 340px';

export function LibraryPage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const { tab: at, tabs } = usePageTabs('/library');
  const tab = (at || 'books') as Tab;
  const reserves = useHas()('library.reservations');
  const [q, setQ] = useState('');
  const [dlg, setDlg] = useState<{ kind: 'book'; book: BookRow | null } | { kind: 'issue'; book: BookRow; to?: { id: string; name: string; className: string }; copy?: { id: string; accession: string } } | { kind: 'return'; loan: LoanRow } | { kind: 'history'; book: BookRow } | { kind: 'copies'; book: BookRow } | null>(null);
  // Loans: who has a book now, or every loan the library has made (returned ones too).
  const [lview, setLview] = useState<'out' | 'history'>('out');
  const past = useQuery({ queryKey: ['library', 'history'], queryFn: () => app.api.library.history(), enabled: tab === 'loans' && lview === 'history' });
  const view = useQuery({ queryKey: ['library'], queryFn: app.api.library.view });
  const canWrite = app.user.permissions.includes('library.write');
  const refresh = () => void qc.invalidateQueries({ queryKey: ['library'] });
  const done = (m: string) => { setDlg(null); refresh(); say(m); };
  const [cancelling, setCancelling] = useState<ReservationRow | null>(null);
  const [lq, setLq] = useState('');
  const [page, setPage] = useState(1);
  const [scanning, setScanning] = useState(false);
  const types = useSetting<ListItem[]>('library.itemTypes', [{ key: 'book', name: 'Book' }]);
  const lostTimes = useSetting<number>('library.lostTimes', 1);
  // A scanned or typed code opens its title: lending it if a copy is in, else editing it.
  const found = useMutation({ mutationFn: (code: string) => app.api.library.scan(code), onSuccess: (b) => { setScanning(false); setQ(''); if (canWrite) setDlg(b.copies - b.out > 0 ? { kind: 'issue', book: b, copy: b.copyId ? { id: b.copyId, accession: b.accession } : undefined } : { kind: 'book', book: b }); else setQ(b.title); },
    onError: (e) => { setScanning(false); say((e as Error).message, 'bad'); } });
  const cancel = useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => app.api.library.cancel(id, reason), onSuccess: () => { setCancelling(null); refresh(); say(tr('admin.library_page.reservation_cancelled_the_family_is')); }, onError: (e) => say((e as Error).message, 'bad') });
  const renew = useMutation({ mutationFn: app.api.library.renew, onSuccess: (l) => { refresh(); say(tr('admin.library_page.is_renewed_until', { title: l.title, dateLabel: dateLabel(l.dueOn) })); }, onError: (e) => say((e as Error).message, 'bad') });
  const v = view.data;
  const loans = (v?.loans ?? []).filter((l) => !lq.trim() || `${l.title} ${l.student} ${l.className}`.toLowerCase().includes(lq.trim().toLowerCase()));
  const books = useMemo(() => (v?.books ?? []).filter((b) => !q.trim() || `${b.title} ${b.author} ${b.isbn} ${b.barcode} ${b.category}`.toLowerCase().includes(q.trim().toLowerCase())), [v, q]);
  const overdue = (v?.loans ?? []).filter((l) => l.overdueDays > 0);
  return (
    <Page title={tr('admin.library_page.library')} sub={tr('admin.library_page.the_catalogue_who_has_which')} toast={toast} loading={view.isLoading && !v}
      error={view.isError && !v ? { message: (view.error as Error).message, retry: () => void view.refetch() } : null}
      tabs={tabs} actions={<>{canWrite && <AddBtn onClick={() => setDlg({ kind: 'book', book: null })}>{tr('admin.library_page.add_a_book')}</AddBtn>}</>}
      overlays={<>
        {dlg?.kind === 'book' && <BookDialog book={dlg.book} types={types} categories={[...new Set((v?.books ?? []).map((b) => b.category).filter(Boolean))].sort()} onClose={() => setDlg(null)} onDone={done} />}
        {scanning && <ScanDialog busy={found.isPending} onClose={() => setScanning(false)} onCode={(c) => found.mutate(c)} />}
        {dlg?.kind === 'copies' && <CopiesDialog book={dlg.book} canWrite={canWrite} onClose={() => setDlg(null)} onChanged={(m) => { refresh(); say(m); }} />}
        {dlg?.kind === 'issue' && <IssueDialog book={dlg.book} to={dlg.to} copy={dlg.copy} held={(v?.reservations ?? []).filter((r) => r.bookId === dlg.book.id)} loanDays={v?.rules.loanDays ?? 14} onClose={() => setDlg(null)} onDone={done} />}
        {dlg?.kind === 'history' && <HistoryDialog book={dlg.book} onClose={() => setDlg(null)} />}
        {dlg?.kind === 'return' && <ReturnDialog loan={dlg.loan} finesTo={v?.rules.finesTo ?? 'fees'} lostTimes={lostTimes} onClose={() => setDlg(null)} onDone={done} />}
        {cancelling && <CancelDialog title={cancelling.title} busy={cancel.isPending} onClose={() => setCancelling(null)} onSend={(reason) => cancel.mutate({ id: cancelling.id, reason })} />}
      </>}>
      {v && (v.books.length === 0 && v.loans.length === 0 ? (
        tab === 'loans' || tab === 'waiting' ? <div><EmptyState scene={tab} onAction={canWrite ? () => setDlg({ kind: 'book', book: null }) : undefined} /></div>
        : <div><EmptyState scene="library" onAction={canWrite ? () => setDlg({ kind: 'book', book: null }) : undefined} /></div>
      ) : <>
        <section className="grid">
          {[
            { label: tr('admin.library_page.titles'), value: v.books.length, note: tr('admin.library_page.copies', { p0: v.books.reduce((n, b) => n + b.copies, 0) }), tone: 'v' },
            { label: tr('admin.library_page.out_on_loan'), value: v.loans.length, note: reserves ? tr('admin.library_page.waiting_for_a_copy', { length: v.reservations.length }) : '', tone: 'i' },
            { label: tr('admin.library_page.overdue'), value: overdue.length, note: overdue.length ? tr('admin.library_page.in_fines_so_far', { amount: fmtMoney(overdue.reduce((n, l) => n + l.fine, 0)) }) : tr('admin.library_page.fine_a_day', { amount: fmtMoney(v.rules.finePerDay) }), tone: overdue.length ? 'a' : 'g' },
          ].map((t, i) => (
            <div key={t.label} className={`tile t-${t.tone} s4 rise`} style={{ '--d': `${i * 0.05}s` } as React.CSSProperties}>
              <span className="lbl">{t.label}</span>
              <div className="fd" style={{ fontSize: 30, letterSpacing: '-.04em', marginTop: 8 }}>{t.value}</div>
              <div style={{ opacity: 0.75, font: '600 13px var(--fb)' }}>{t.note}</div>
            </div>
          ))}
        </section>
        {/* A hand scanner types the code and presses Enter: Enter on a search that matches no title looks the code up. */}
        {tab === 'books' && v.books.length > 0 && <div className="rise fend">
          <div style={{ width: 360, maxWidth: '100%' }} onKeyDown={(e) => { if (e.key !== 'Enter' || !q.trim()) return; const one = books.length === 1 ? books[0]! : null; if (one && canWrite && one.copies - one.out > 0 && `${one.title} ${one.author}`.toLowerCase().includes(q.trim().toLowerCase())) setDlg({ kind: 'issue', book: one }); else if (books.length <= 1) found.mutate(q.trim()); }}>
            <Field label={tr('admin.library_page.search_the_catalogue')} value={q} onChange={(x) => { setQ(x); setPage(1); }} icon={SEARCH} placeholder={tr('admin.library_page.title_author_isbn_or_barcode')} />
          </div>
          {canScan() && <button className="btn" onClick={() => setScanning(true)}>{tr('admin.library_page.scan')}</button>}
        </div>}
        {tab === 'loans' && <div className="rise fend" style={{ gap: 12 }}>
          <Segmented label={tr('admin.library_page.show')} value={lview} onChange={setLview} options={[{ value: 'out', label: tr('admin.library_page.out_now') }, { value: 'history', label: tr('admin.library_page.history') }]} />
          <div style={{ width: 360, maxWidth: '100%' }}><Field label={tr('admin.library_page.search_loans')} value={lq} onChange={setLq} icon={SEARCH} placeholder={tr('admin.library_page.book_or_borrower')} /></div>
        </div>}
        {tab === 'books' && (
          <Card style={{ padding: 0 }}>
            {!books.length ? <div style={{ padding: 20 }}>{q.trim()
              ? <EmptyNote icon="search" title={tr('admin.library_page.no_book_matches', { p0: q.trim() })} body={tr('admin.library_page.search_by_title_author_or')} />
              : <EmptyNote icon="library" title={tr('admin.library_page.no_books_in_the_catalogue')} body={tr('admin.library_page.books_on_loan_from_the')}
                  action={canWrite ? <button className="btn sm" onClick={() => setDlg({ kind: 'book', book: null })}>{tr('admin.library_page.add_a_book')}</button> : undefined} />}</div> : (
              <div className="tbl scroll-x"><div style={{ minWidth: 1040 }} className="lscroll">
                <div className="grd th" style={{ '--cols': BOOK_COLS } as React.CSSProperties}><span>{tr('admin.library_page.book')}</span><span>{tr('admin.library_page.category')}</span><span>{tr('admin.library_page.shelf')}</span><span>{tr('admin.library_page.on_the_shelf')}</span><span></span></div>
                {books.slice((page - 1) * 50, page * 50).map((b) => (
                  <div key={b.id} className="grd rw" style={{ '--cols': BOOK_COLS, height: 'auto', minHeight: 56, paddingBlock: 8 } as React.CSSProperties}>
                    <span style={{ minWidth: 0 }}><b style={{ font: '700 14px/1.3 var(--fb)', overflowWrap: 'anywhere' }} data-tip={b.title}>{b.title}</b><small className="help">{types.length > 1 && b.itemType !== 'book' ? `${listLabel(types, b.itemType, currentLanguage())} · ` : ''}{b.author || tr('admin.library_page.author_not_given')}{b.classNo ? ` · ${b.classNo}` : ''}{b.isbn ? ` · ${b.isbn}` : ''}{b.barcode ? ` · ${b.barcode}` : ''}</small></span>
                    <span className="help" style={{ margin: 0 }}>{b.category}</span>
                    <span className="help" style={{ margin: 0 }}>{b.shelf || '–'}</span>
                    <span className="tgrow" style={{ gap: 4 }}><span className={`chip ${b.copies - b.out > 0 ? 'g' : 'a'}`}>{b.copies - b.out} {tr('admin.library_page.of')}{' '}{b.copies}</span>{b.waiting > 0 && <span className="chip v" data-tip={tr('admin.library_page.families_waiting')}>{b.waiting} {tr('admin.library_page.waiting')}</span>}</span>
                    <span style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      {canWrite && <button className="btn sm" disabled={b.copies - b.out <= 0} onClick={() => setDlg({ kind: 'issue', book: b })}>{tr('admin.library_page.issue')}</button>}
                      <button className="btn sm" onClick={() => setDlg({ kind: 'copies', book: b })}>{tr('admin.library_page.copies_btn')}</button>
                      <button className="btn sm" onClick={() => setDlg({ kind: 'history', book: b })}>{tr('admin.library_page.history')}</button>
                      {canWrite && <button className="btn sm" onClick={() => setDlg({ kind: 'book', book: b })}>{tr('admin.library_page.edit')}</button>}
                    </span>
                  </div>
                ))}
              </div></div>
            )}
            {books.length > 50 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 20px 16px', borderTop: '1px solid var(--line)', flexWrap: 'wrap' }}>
                <span className="help">{tr('admin.library_page.range_of_titles', { from: (page - 1) * 50 + 1, to: Math.min(page * 50, books.length), total: books.length })}</span>
                <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><button className="btn sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{tr('admin.library_page.previous')}</button><button className="btn sm" disabled={page * 50 >= books.length} onClick={() => setPage(page + 1)}>{tr('admin.library_page.next')}</button></span>
              </div>
            )}
          </Card>
        )}
        {tab === 'loans' && lview === 'history' && <LoanHistory rows={past.data} loading={past.isLoading} error={past.isError ? (past.error as Error).message : ''} q={lq} />}
        {tab === 'loans' && lview === 'out' && (!v.loans.length ? <EmptyCard title={tr('admin.library_page.out_now')} icon="library" heading={tr('admin.library_page.no_book_is_out')} body={tr('admin.library_page.books_issued_from_the_catalogue')} /> : (
          <Card style={{ padding: 0 }}>
              <div className="tbl scroll-x"><div style={{ minWidth: 880 }} className="lscroll">
                <div className="grd th" style={{ '--cols': 'minmax(0,2fr) minmax(0,1.4fr) 110px 150px 190px' } as React.CSSProperties}><span>{tr('admin.library_page.book')}</span><span>{tr('admin.library_page.borrower')}</span><span>{tr('admin.library_page.due')}</span><span>{tr('admin.library_page.status')}</span><span></span></div>
                {!loans.length && <div style={{ padding: '4px 20px 20px' }}><EmptyNote icon="search" title={tr('admin.library_page.no_loan_matches', { p0: lq.trim() })} body={tr('admin.library_page.search_by_the_book_or')} /></div>}
                {loans.map((l) => (
                  <div key={l.id} className="grd rw" style={{ '--cols': 'minmax(0,2fr) minmax(0,1.4fr) 110px 150px 190px', height: 'auto', minHeight: 56, paddingBlock: 8 } as React.CSSProperties}>
                    <span style={{ minWidth: 0 }}><b style={{ font: '700 14px/1.3 var(--fb)', overflowWrap: 'anywhere' }}>{l.title}</b>{l.accession && <small className="help" style={{ display: 'block' }}>{tr('admin.library_page.copy_no', { accession: l.accession })}</small>}</span>
                    <span style={{ minWidth: 0 }}><b style={{ font: '600 13px var(--fb)' }}>{l.student}</b><small className="help" style={{ display: 'block' }}>{l.className}</small></span>
                    <span className="num">{dateLabel(l.dueOn)}</span>
                    <span>{l.overdueDays > 0 ? <span className="chip c" data-tip={tr('admin.library_page.days_late', { overdueDays: l.overdueDays })}>{tr('admin.library_page.late')}{' '}{fmtMoney(l.fine)}</span> : <span className="chip g">{tr('admin.library_page.on_time')}</span>}</span>
                    <span style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>{canWrite && <><button className="btn sm" disabled={busyFor(renew, l.id)} onClick={() => renew.mutate(l.id)}>{tr('admin.library_page.renew')}</button><button className="btn sm" onClick={() => setDlg({ kind: 'return', loan: l })}>{tr('admin.library_page.take_back')}</button></>}</span>
                  </div>
                ))}
              </div></div>
          </Card>
        ))}
        {tab === 'waiting' && (!v.reservations.length ? <EmptyCard title={tr('admin.library_page.waiting_2')} icon="waiting" heading={tr('admin.library_page.nobody_is_waiting')} body={tr('admin.library_page.families_reserve_books_from_the')} /> : (
          <Card style={{ padding: 0 }}>
              {v.reservations.map((r) => (
                <div key={r.id} className="rw" style={{ display: 'flex', gap: 10, alignItems: 'center', height: 'auto', minHeight: 52, padding: '10px 20px', flexWrap: 'wrap' }}>
                  <span className={`chip ${r.status === 'ready' ? 'g' : 'v'}`}>{r.status === 'ready' ? tr('admin.library_page.ready_at_the_desk') : tr('admin.library_page.waiting_2')}</span>
                  <b style={{ flex: 1, minWidth: 160, font: '700 13px/1.35 var(--fb)' }}>{r.title}</b>
                  <span className="help" style={{ margin: 0 }}>{tr('admin.library_page.waiting_since', { student: r.student, when: stamp(r.createdAt) })}</span>
                  {canWrite && r.status === 'ready' && (() => { const b = v.books.find((x) => x.id === r.bookId); return b && b.copies - b.out > 0
                    ? <button className="btn sm pri" onClick={() => setDlg({ kind: 'issue', book: b, to: { id: r.studentId, name: r.student, className: '' } })}>{tr('admin.library_page.lend_it')}</button> : null; })()}
                  {canWrite && <button className="btn sm" onClick={() => setCancelling(r)}>{tr('admin.library_page.cancel')}</button>}
                </div>
              ))}
          </Card>
        ))}
      </>)}
    </Page>
  );
}

function BookDialog({ book, types, categories, onClose, onDone }: { book: BookRow | null; types: ListItem[]; categories: string[]; onClose: () => void; onDone: (m: string) => void }) { const app = useApp();
  const shake = useShake();
  const [confirm, setConfirm] = useState(false);
  const [newCat, setNewCat] = useState(false);
  const [f, setF] = useState({ title: book?.title ?? '', author: book?.author ?? '', isbn: book?.isbn ?? '', category: book?.category ?? tr('admin.library_page.general'), shelf: book?.shelf ?? '', copies: String(book?.copies ?? 1),
    itemType: book?.itemType ?? listOptions(types)[0]?.key ?? 'book', barcode: book?.barcode ?? '', publisher: book?.publisher ?? '', edition: book?.edition ?? '', year: book?.year ? String(book.year) : '',
    pages: book?.pages ? String(book.pages) : '', language: book?.language ?? '', classNo: book?.classNo ?? '', price: book?.price ? String(book.price) : '', source: book?.source ?? 'bought', billNo: book?.billNo ?? '' });
  const ddc = useSetting<string>('library.classification', 'own') === 'ddc';
  const [err, setErr] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (x: string) => { setF((o) => ({ ...o, [k]: x })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const body = () => ({ title: f.title.trim(), author: f.author.trim(), isbn: f.isbn.trim(), category: f.category.trim() || tr('admin.library_page.general'), shelf: f.shelf.trim(), copies: Number(f.copies || 0), itemType: f.itemType, barcode: f.barcode.trim(),
    publisher: f.publisher.trim(), edition: f.edition.trim(), year: f.year ? Number(f.year) : null, pages: f.pages ? Number(f.pages) : null, language: f.language.trim(), classNo: f.classNo.trim(),
    price: Number(f.price || 0), source: f.source as 'bought' | 'donated', billNo: f.billNo.trim() });
  const save = useMutation({ mutationFn: () => (book ? app.api.library.save(book.id, body()) : app.api.library.add(body())), onSuccess: (b) => onDone(`${b.title} ${book ? tr('admin.library_page.was_saved') : tr('admin.library_page.is_in_the_catalogue')}.`), onError: (e) => { setErr(problem(e)); shake.hit(); } });
  const del = useMutation({ mutationFn: () => app.api.library.remove(book!.id), onSuccess: () => onDone(tr('admin.library_page.was_taken_out_of_the', { title: book!.title })), onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={book ? tr('admin.library_page.edit_book') : tr('admin.library_page.add_a_book')} onClose={onClose} width={520} shake={shake.cls}>
      <div className="stack">
        <Field label={tr('admin.library_page.title')} value={f.title} onChange={set('title')} error={err.title} placeholder={tr('admin.library_page.wings_of_fire')} />
        <div className="two"><Field label={tr('admin.library_page.author')} value={f.author} onChange={set('author')} placeholder={tr('admin.library_page.a_p_j_abdul_kalam')} /><Field label="ISBN" value={f.isbn} onChange={set('isbn')} placeholder="9788173711466" /></div>
        {/* Categories come from those already in use, so "Fiction" and "fiction" stay one; a new one is added on purpose. */}
        <div className="two">
          {newCat || !categories.length
            ? <Field label={tr('admin.library_page.new_category')} value={f.category} onChange={set('category')} placeholder={tr('admin.library_page.biography')} hint={categories.length ? undefined : tr('admin.library_page.the_first_category_of_the')} />
            : <SelectField label={tr('admin.library_page.category')} value={f.category} onChange={(v) => (v === '__new' ? (setNewCat(true), set('category')('')) : set('category')(v))} options={[...categories.map((c) => ({ value: c, label: c })), { value: '__new', label: tr('admin.library_page.add_a_category') }]} />}
          <Field label={tr('admin.library_page.shelf')} value={f.shelf} onChange={set('shelf')} placeholder="B-3" />
        </div>
        <div className="two">
          {listOptions(types, book?.itemType).length > 1
            ? <SelectField label={tr('admin.library_page.item_type')} value={f.itemType} onChange={set('itemType')} error={err.itemType} options={listOptions(types, book?.itemType).map((i) => ({ value: i.key, label: listLabel(types, i.key, currentLanguage()) }))} />
            : <NumberField label={tr('admin.library_page.copies_2')} value={f.copies} onChange={set('copies')} min={0} max={500} error={err.copies} />}
          <Field placeholder={tr('admin.library_page.barcode_optional_example')} label={tr('admin.library_page.barcode_optional')} value={f.barcode} onChange={set('barcode')} error={err.barcode} maxLength={40} />
        </div>
        {listOptions(types, book?.itemType).length > 1 && <NumberField label={tr('admin.library_page.copies_2')} value={f.copies} onChange={set('copies')} min={0} max={500} error={err.copies} />}
        {book && Number(f.copies || 0) < book.copies && <p className="help" style={{ margin: 0 }}>{tr('admin.library_page.fewer_copies')}</p>}
        <div className="two"><Field label={tr('admin.library_page.publisher')} value={f.publisher} onChange={set('publisher')} maxLength={120} placeholder={tr('admin.library_page.publisher_example')} /><Field label={tr('admin.library_page.edition')} value={f.edition} onChange={set('edition')} maxLength={40} placeholder={tr('admin.library_page.edition_example')} /></div>
        <div className="two"><Field label={tr('admin.library_page.year')} value={f.year} onChange={(x) => set('year')(x.replace(/\D/g, '').slice(0, 4))} error={err.year} maxLength={4} placeholder={tr('admin.library_page.year_example')} /><NumberField label={tr('admin.library_page.pages')} value={f.pages} onChange={set('pages')} min={1} max={20000} error={err.pages} /></div>
        <div className="two"><Field label={tr('admin.library_page.language')} value={f.language} onChange={set('language')} maxLength={40} placeholder={tr('admin.library_page.language_example')} />
          <Field label={ddc ? tr('admin.library_page.ddc_number') : tr('admin.library_page.class_number')} value={f.classNo} onChange={set('classNo')} error={err.classNo} maxLength={40} placeholder={tr('admin.library_page.class_no_example')} /></div>
        {/* What each copy added now cost and came from: copies already in keep their own. */}
        <div className="two"><NumberField label={tr('admin.library_page.price')} value={f.price} onChange={set('price')} min={0} max={1000000} decimals error={err.price} />
          <SelectField label={tr('admin.library_page.source')} value={f.source} onChange={set('source')} options={[{ value: 'bought', label: tr('admin.library_page.bought') }, { value: 'donated', label: tr('admin.library_page.donated') }]} /></div>
        {f.source === 'bought' && <Field label={tr('admin.library_page.bill_no')} value={f.billNo} onChange={set('billNo')} maxLength={40} placeholder={tr('admin.library_page.bill_no_example')} error={err.billNo} />}
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        {book && (confirm
          ? <span style={{ marginInlineEnd: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}><span className="help">{book.out ? tr('admin.library_page.out_take_them_back_first', { out: book.out }) : tr('admin.library_page.take_it_out_of_the')}</span>{!book.out && <button className="btn sm dngf" disabled={del.isPending} onClick={() => del.mutate()}>{tr('admin.library_page.yes_remove')}</button>}<button className="btn sm" onClick={() => setConfirm(false)}>{tr('admin.library_page.keep')}</button></span>
          : <button className="btn dng" style={{ marginInlineEnd: 'auto' }} onClick={() => setConfirm(true)}>{tr('admin.library_page.remove_from_catalogue')}</button>)}
        <button className="btn" onClick={onClose}>{tr('admin.library_page.cancel')}</button>
        <button className="btn pri" disabled={save.isPending || !f.title.trim()} onClick={() => save.mutate()}>{save.isPending ? tr('admin.library_page.saving') : book ? tr('admin.library_page.save') : tr('admin.library_page.add_book')}</button>
      </div>
    </Dialog>
  );
}

function IssueDialog({ book, to: preset, copy, held, loanDays, onClose, onDone }: { book: BookRow; to?: { id: string; name: string; className: string }; copy?: { id: string; accession: string }; held: ReservationRow[]; loanDays: number; onClose: () => void; onDone: (m: string) => void }) { const app = useApp();
  const shake = useShake();
  const [to, setTo] = useState<'student' | 'staff'>('student');
  const [student, setStudent] = useState<{ id: string; name: string; className: string } | null>(preset ?? null);
  const [staffId, setStaffId] = useState('');
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => app.api.staff.list(), enabled: to === 'staff' });
  const [due, setDue] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const issue = useMutation({ mutationFn: () => app.api.library.issue({ bookId: book.id, studentId: to === 'student' ? student!.id : null, staffUserId: to === 'staff' ? staffId : null, dueOn: due || undefined, copyId: copy?.id ?? null }),
    onSuccess: (l) => onDone(tr('admin.library_page.is_with_until', { title: book.title, student: l.student, dateLabel: dateLabel(l.dueOn) })), onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={tr('admin.library_page.issue_2', { title: book.title })} onClose={onClose} width={500} shake={shake.cls}>
      <div className="stack">
        <Segmented label={tr('admin.library_page.who_is_borrowing')} value={to} onChange={(v) => { setTo(v); setErr({}); }} options={[{ value: 'student', label: tr('admin.library_page.a_student') }, { value: 'staff', label: tr('admin.library_page.staff') }]} />
        {to === 'student'
          ? <StudentPick label={tr('admin.library_page.to')} value={student} onChange={(s) => { setStudent(s); setErr({}); }} error={err.studentId} />
          : <SelectField label={tr('admin.library_page.to')} value={staffId} onChange={setStaffId} error={err.staffUserId} options={[{ value: '', label: tr('admin.library_page.choose_a_member_of_staff') }, ...(staff.data ?? []).filter((p) => p.status === 'active').map((p) => ({ value: p.id, label: p.name }))]} />}
        {copy && <p className="help" style={{ margin: 0 }}>{tr('admin.library_page.lending_copy', { accession: copy.accession })}</p>}
        {held.length > 0 && <p className="help" style={{ margin: 0 }}>{tr('admin.library_page.held_for', { names: held.map((r) => r.student).join(', ') })}</p>}
        <DateField label={tr('admin.library_page.due_back_blank_in_days', { loanDays })} value={due} onChange={setDue} />
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{tr('admin.library_page.cancel')}</button>
        <button className="btn pri" disabled={issue.isPending || (to === 'student' ? !student : !staffId)} onClick={() => issue.mutate()}>{issue.isPending ? tr('admin.library_page.issuing') : tr('admin.library_page.issue')}</button>
      </div>
    </Dialog>
  );
}

/** Taking a book back: how it came back, a charge for a lost or damaged one, and what happens to the fine. */
function ReturnDialog({ loan, finesTo, lostTimes, onClose, onDone }: { loan: LoanRow; finesTo: 'fees' | 'desk'; lostTimes: number; onClose: () => void; onDone: (m: string) => void }) { const app = useApp();
  const shake = useShake();
  const { shell } = useShellChrome();
  const fees = !!shell?.modules.includes('fees') && !!loan.studentId;
  const [outcome, setOutcome] = useState<'returned' | 'lost' | 'damaged'>('returned');
  const [charge, setCharge] = useState('');
  const [fine, setFine] = useState<'bill' | 'waive' | 'paid'>(fees && finesTo === 'fees' ? 'bill' : 'paid');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const owed = loan.fine + (outcome === 'returned' ? 0 : Number(charge || 0));
  const back = useMutation({ mutationFn: () => app.api.library.giveBack(loan.id, { outcome, charge: Number(charge || 0), fine, reason: reason.trim() }),
    onSuccess: (r) => onDone(`${loan.title} ${outcome === 'lost' ? tr('admin.library_page.is_marked_lost') : tr('admin.library_page.is_back')}.${r.fine ? (r.billed ? tr('admin.library_page.was_added_to_the_family', { amount: fmtMoney(r.fine) }) : fine === 'waive' ? tr('admin.library_page.the_was_waived', { amount: fmtMoney(r.fine) }) : tr('admin.library_page.paid_at_the_desk', { amount: fmtMoney(r.fine) })) : ''}`),
    onError: (e) => { setErr(problem(e)); shake.hit(); } });
  const go = () => { if (owed > 0 && fine === 'waive' && reason.trim().length < 3) { setErr({ reason: tr('admin.library_page.say_why_the_fine_is') }); shake.hit(); } else back.mutate(); };
  return (
    <Dialog title={tr('admin.library_page.take_back_2', { title: loan.title })} onClose={onClose} width={500} shake={shake.cls}>
      <div className="stack">
        <p className="help" style={{ margin: 0 }}>{tr('admin.library_page.from_borrower', { student: loan.student, className: loan.className })} {loan.overdueDays > 0 ? tr('admin.library_page.it_is_days_late_the', { overdueDays: loan.overdueDays, amount: fmtMoney(loan.fine) }) : tr('admin.library_page.it_is_on_time')}</p>
        <Segmented label={tr('admin.library_page.how_it_came_back')} value={outcome} onChange={(o) => { setOutcome(o); setErr({}); if (o === 'lost' && !charge && loan.price > 0) setCharge(String(Math.round(loan.price * lostTimes * 100) / 100)); }} options={[{ value: 'returned', label: tr('admin.library_page.returned') }, { value: 'damaged', label: tr('admin.library_page.damaged') }, { value: 'lost', label: tr('admin.library_page.lost') }]} />
        {outcome !== 'returned' && <NumberField label={outcome === 'lost' ? tr('admin.library_page.what_it_costs_to_replace') : tr('admin.library_page.what_the_damage_costs')} value={charge} onChange={setCharge} min={0} max={100000} decimals
          hint={outcome === 'lost' && loan.price > 0 ? tr('admin.library_page.lost_suggested', { price: fmtMoney(loan.price), times: lostTimes }) : undefined} />}
        {outcome === 'lost' && <p className="help" style={{ margin: 0 }}>{tr('admin.library_page.one_copy_fewer_is_on')}</p>}
        {owed > 0 && <>
          <Segmented label={tr('admin.library_page.the_fine')} value={fine} onChange={(v) => { setFine(v); setErr({}); }} options={[...(fees ? [{ value: 'bill' as const, label: tr('admin.library_page.add_to_fees') }] : []), { value: 'paid', label: tr('admin.library_page.paid_at_the_desk_2') }, { value: 'waive', label: tr('admin.library_page.waive_it') }]} />
          {fine === 'waive' && <AreaField placeholder={tr('admin.library_page.why_example')} label={tr('admin.library_page.why')} value={reason} onChange={(v) => { setReason(v); setErr({}); }} error={err.reason} rows={2} maxLength={200} />}
          <p className="help" style={{ margin: 0 }}>{fmtMoney(owed)} {tr('admin.library_page.in_all')}{fine === 'bill' ? tr('admin.library_page.as_a_library_fee_due') : '.'}</p>
        </>}
        <FormError err={err} />
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>{tr('admin.library_page.cancel')}</button>
          <button className="btn pri" disabled={back.isPending} onClick={go}>{back.isPending ? tr('admin.library_page.saving') : outcome === 'lost' ? tr('admin.library_page.mark_lost') : tr('admin.library_page.take_back')}</button>
        </div>
      </div>
    </Dialog>
  );
}

/** A title's copies, each with its accession number, label and condition: who has one out, and which were withdrawn or lost. */
function CopiesDialog({ book, canWrite, onClose, onChanged }: { book: BookRow; canWrite: boolean; onClose: () => void; onChanged: (m: string) => void }) { const app = useApp();
  const list = useQuery({ queryKey: ['library', 'copies', book.id], queryFn: () => app.api.library.copies(book.id) });
  const [edit, setEdit] = useState<CopyRow | null>(null);
  const rows = list.data ?? [];
  const cond = (c: CopyRow['condition']) => tr(`admin.library_page.cond_${c}`);
  return (
    <Dialog title={tr('admin.library_page.copies_of', { title: book.title })} onClose={onClose} width={760}>
      {edit ? <CopyEdit copy={edit} onBack={() => setEdit(null)} onDone={(m) => { setEdit(null); void list.refetch(); onChanged(m); }} /> : <div className="stack">
        <p className="help" style={{ margin: 0 }}>{tr('admin.library_page.copies_help')}</p>
        {list.isError ? <EmptyNote icon="warning" title={tr('admin.library_page.copies_did_not_load')} body={(list.error as Error).message} />
          : list.isLoading ? <p className="help" style={{ margin: 0 }}>{tr('admin.library_page.loading_copies')}</p>
          : !rows.length ? <EmptyNote icon="library" title={tr('admin.library_page.no_copies')} body={tr('admin.library_page.no_copies_body')} />
          : <div className="tbl scroll-x"><div style={{ minWidth: 640 }} className="lscroll">
            <div className="grd th" style={{ '--cols': COPY_COLS } as React.CSSProperties}><span>{tr('admin.library_page.accession')}</span><span>{tr('admin.library_page.condition')}</span><span>{tr('admin.library_page.where_it_is')}</span><span></span></div>
            {rows.map((c) => (
              <div key={c.id} className="grd rw" style={{ '--cols': COPY_COLS, height: 'auto', minHeight: 56, paddingBlock: 8 } as React.CSSProperties}>
                <span style={{ minWidth: 0 }}><b className="num">{c.accession}</b><small className="help" style={{ display: 'block' }}>{[c.barcode, dateLabel(c.addedOn), c.source === 'donated' ? tr('admin.library_page.donated') : c.price ? fmtMoney(c.price) : ''].filter(Boolean).join(' · ')}</small></span>
                <span><span className={`chip ${c.condition === 'damaged' ? 'c' : c.condition === 'worn' ? 'a' : ''}`}>{cond(c.condition)}</span></span>
                <span style={{ minWidth: 0 }}>{c.status !== 'shelf'
                  ? <><span className="chip c">{c.status === 'lost' ? tr('admin.library_page.lost') : tr('admin.library_page.withdrawn')}</span><small className="help" style={{ display: 'block', overflowWrap: 'anywhere' }}>{[c.withdrawnOn ? dateLabel(c.withdrawnOn) : '', c.withdrawnWhy].filter(Boolean).join(' · ')}</small></>
                  : c.loan ? <><span className="chip v">{tr('admin.library_page.out_with', { name: c.loan.student })}</span><small className="help" style={{ display: 'block' }}>{tr('admin.library_page.due_on', { date: dateLabel(c.loan.dueOn) })}</small></>
                  : <span className="chip g">{tr('admin.library_page.in_the_library')}</span>}</span>
                <span style={{ display: 'flex', justifyContent: 'flex-end' }}>{canWrite && <button className="btn sm" onClick={() => setEdit(c)}>{tr('admin.library_page.edit')}</button>}</span>
              </div>
            ))}
          </div></div>}
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>{tr('admin.library_page.close')}</button></div>
      </div>}
    </Dialog>
  );
}
const COPY_COLS = 'minmax(0,1.3fr) 120px minmax(0,1.6fr) 90px';

/** One copy's label and condition, or withdrawing it (saying why), or putting a withdrawn or lost one back. */
function CopyEdit({ copy, onBack, onDone }: { copy: CopyRow; onBack: () => void; onDone: (m: string) => void }) { const app = useApp();
  const shake = useShake();
  const [f, setF] = useState({ barcode: copy.barcode, condition: copy.condition, status: copy.status as CopyRow['status'], why: copy.status === 'withdrawn' ? copy.withdrawnWhy : '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const save = useMutation({ mutationFn: () => app.api.library.putCopy(copy.id, { ...f, barcode: f.barcode.trim(), why: f.why.trim() }),
    onSuccess: (c) => onDone(c.status === 'shelf' ? tr('admin.library_page.copy_saved', { accession: c.accession }) : tr('admin.library_page.copy_withdrawn', { accession: c.accession })),
    onError: (e) => { setErr(problem(e)); shake.hit(); } });
  const go = () => (f.status === 'withdrawn' && f.why.trim().length < 3 ? (setErr({ why: tr('admin.library_page.say_why') }), shake.hit()) : save.mutate());
  return (
    <div className={`stack ${shake.cls}`}>
      <p className="help" style={{ margin: 0 }}>{tr('admin.library_page.copy_no', { accession: copy.accession })}</p>
      <div className="two">
        <Field label={tr('admin.library_page.copy_label')} value={f.barcode} onChange={(v) => { setF({ ...f, barcode: v }); setErr({}); }} maxLength={40} error={err.barcode} placeholder={copy.accession} />
        <SelectField label={tr('admin.library_page.condition')} value={f.condition} onChange={(v) => setF({ ...f, condition: v as CopyRow['condition'] })} options={COPY_CONDITIONS.map((c) => ({ value: c, label: tr(`admin.library_page.cond_${c}`) }))} />
      </div>
      {!copy.loan && <Segmented label={tr('admin.library_page.where_it_is')} value={f.status} onChange={(v) => { setF({ ...f, status: v }); setErr({}); }}
        options={copy.status === 'lost' ? [{ value: 'lost', label: tr('admin.library_page.still_lost') }, { value: 'shelf', label: tr('admin.library_page.found_it') }]
          : [{ value: 'shelf', label: tr('admin.library_page.in_the_library') }, { value: 'withdrawn', label: tr('admin.library_page.withdrawn') }]} />}
      {f.status === 'withdrawn' && <AreaField label={tr('admin.library_page.why')} value={f.why} onChange={(v) => { setF({ ...f, why: v }); setErr({}); }} error={err.why} rows={2} maxLength={200} placeholder={tr('admin.library_page.withdraw_example')} />}
      <FormError err={err} />
      <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" onClick={onBack}>{tr('admin.library_page.back')}</button>
        <button className="btn pri" disabled={save.isPending} onClick={go}>{save.isPending ? tr('admin.library_page.saving') : tr('admin.library_page.save')}</button>
      </div>
    </div>
  );
}

/** The browser reads barcodes from the camera itself (BarcodeDetector, Chrome and Edge on Android and desktop); elsewhere a hand scanner or typing. */
const canScan = () => typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
function ScanDialog({ busy, onClose, onCode }: { busy: boolean; onClose: () => void; onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  // Kept in a ref so a new callback each render does not restart the camera.
  const cb = useRef(onCode);
  cb.current = onCode;
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let done = false;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (done) return stream.getTracks().forEach((tk) => tk.stop());
        video.current!.srcObject = stream;
        await video.current!.play();
        const Ctor = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
        const det = new Ctor({ formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'qr_code', 'upc_a'] });
        // A few looks a second until a code is read; the camera stops when the dialog closes.
        const look = async () => {
          if (done) return;
          const hit = (await det.detect(video.current!).catch(() => []))[0]?.rawValue;
          if (hit) { done = true; cb.current(hit); } else timer = window.setTimeout(() => void look(), 250);
        };
        void look();
      } catch {
        setErr(tr('admin.library_page.the_camera_could_not_open'));
      }
    })();
    return () => { done = true; window.clearTimeout(timer); stream?.getTracks().forEach((tk) => tk.stop()); };
  }, []);
  return (
    <Dialog title={tr('admin.library_page.scan_a_code')} onClose={onClose} width={460}>
      <div className="stack">
        {err ? <div className="emsg" role="alert">{err}</div> : <video ref={video} muted playsInline style={{ width: '100%', borderRadius: 16, background: 'var(--ink)', aspectRatio: '4 / 3', objectFit: 'cover' }} />}
        <p className="help" style={{ margin: 0 }}>{busy ? tr('admin.library_page.looking_it_up') : tr('admin.library_page.hold_the_barcode_or_isbn')}</p>
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>{tr('admin.library_page.cancel')}</button></div>
      </div>
    </Dialog>
  );
}

/** Cancels a family's reservation, saying why: the family is told. */
function CancelDialog({ title, onClose, onSend, busy }: { title: string; onClose: () => void; onSend: (reason: string) => void; busy: boolean }) { const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  return (
    <Dialog title={tr('admin.library_page.cancel_the_reservation_of', { title })} onClose={onClose} width={460}>
      <div className="stack">
        <AreaField label={tr('admin.library_page.why_the_family_is_told')} value={reason} onChange={(v) => { setReason(v); setErr(''); }} error={err} rows={2} maxLength={200} placeholder={tr('admin.library_page.the_book_was_lost')} />
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>{tr('admin.library_page.keep_it')}</button>
          <button className="btn pri" disabled={busy} onClick={() => (reason.trim().length < 3 ? setErr(tr('admin.library_page.say_why')) : onSend(reason.trim()))}>{tr('admin.library_page.cancel_reservation')}</button>
        </div>
      </div>
    </Dialog>
  );
}

/** Every loan the library has made, newest first: who had which book, when it went out and came back, and any fine. */
function LoanHistory({ rows, loading, error, q }: { rows?: LoanRow[]; loading: boolean; error: string; q: string }) {
  const needle = q.trim().toLowerCase();
  const list = (rows ?? []).filter((l) => !needle || `${l.title} ${l.student} ${l.className}`.toLowerCase().includes(needle));
  return (
    <Card style={{ padding: 0 }}>
      {error ? <div style={{ padding: 20 }}><EmptyNote icon="warning" title={tr('admin.library_page.history_did_not_load')} body={error} /></div>
        : loading && !rows ? <div style={{ padding: 20 }}><p className="help" style={{ margin: 0 }}>{tr('admin.library_page.loading_history')}</p></div>
        : !list.length ? <div style={{ padding: 20 }}>{needle
          ? <EmptyNote icon="search" title={tr('admin.library_page.no_loan_matches', { p0: q.trim() })} body={tr('admin.library_page.search_by_the_book_or')} />
          : <EmptyNote icon="library" title={tr('admin.library_page.no_loans_yet')} body={tr('admin.library_page.every_loan_shows_here')} />}</div>
        : <div className="tbl scroll-x"><div style={{ minWidth: 880 }} className="lscroll"><LoanRows rows={list} /></div></div>}
    </Card>
  );
}

/** Loans as rows: the book, who had it, out and back (or still out, by when), and how it came back. */
function LoanRows({ rows, withTitle = true }: { rows: LoanRow[]; withTitle?: boolean }) {
  const cols = withTitle ? 'minmax(0,2fr) minmax(0,1.4fr) minmax(0,1.3fr) minmax(0,1.2fr)' : 'minmax(0,1.4fr) minmax(0,1.3fr) minmax(0,1.2fr)';
  return <>
    <div className="grd th" style={{ '--cols': cols } as React.CSSProperties}>{withTitle && <span>{tr('admin.library_page.book')}</span>}<span>{tr('admin.library_page.borrower')}</span><span>{tr('admin.library_page.out_and_back')}</span><span>{tr('admin.library_page.how_it_ended')}</span></div>
    {rows.map((l) => (
      <div key={l.id} className="grd rw" style={{ '--cols': cols, height: 'auto', minHeight: 56, paddingBlock: 8 } as React.CSSProperties}>
        {withTitle && <span style={{ minWidth: 0 }}><b style={{ font: '700 14px/1.3 var(--fb)', overflowWrap: 'anywhere' }}>{l.title}</b>{l.accession && <small className="help" style={{ display: 'block' }}>{tr('admin.library_page.copy_no', { accession: l.accession })}</small>}</span>}
        <span style={{ minWidth: 0 }}><b style={{ font: '600 13px var(--fb)' }}>{l.student}</b><small className="help" style={{ display: 'block' }}>{l.className}{!withTitle && l.accession ? ` · ${tr('admin.library_page.copy_no', { accession: l.accession })}` : ''}</small></span>
        <span className="help" style={{ margin: 0 }}>{l.issuedOn ? dateLabel(l.issuedOn) : tr('admin.library_page.moved_in')} → {l.returnedOn ? dateLabel(l.returnedOn) : tr('admin.library_page.due_on', { date: dateLabel(l.dueOn) })}</span>
        <span>{!l.returnedOn
          ? (l.overdueDays > 0 ? <span className="chip c">{tr('admin.library_page.late')}{' '}{fmtMoney(l.fine)}</span> : <span className="chip v">{tr('admin.library_page.still_out')}</span>)
          : <><span className={`chip ${l.outcome === 'returned' ? 'g' : 'a'}`}>{l.outcome === 'lost' ? tr('admin.library_page.lost') : l.outcome === 'damaged' ? tr('admin.library_page.damaged') : tr('admin.library_page.returned')}</span>
            {l.fine > 0 && <small className="help" style={{ display: 'block' }}>{fmtMoney(l.fine)}{l.fineNote ? ` · ${l.fineNote}` : ''}</small>}</>}</span>
      </div>
    ))}
  </>;
}

/** One title's loans: who has a copy now, and everyone who had one before. */
function HistoryDialog({ book, onClose }: { book: BookRow; onClose: () => void }) { const app = useApp();
  const h = useQuery({ queryKey: ['library', 'history', book.id], queryFn: () => app.api.library.history(book.id) });
  const rows = h.data ?? [];
  return (
    <Dialog title={tr('admin.library_page.history_of', { title: book.title })} onClose={onClose} width={720}>
      <div className="stack">
        <p className="help" style={{ margin: 0 }}>{tr('admin.library_page.copies_out_now', { out: book.out, copies: book.copies })}</p>
        {h.isError ? <EmptyNote icon="warning" title={tr('admin.library_page.history_did_not_load')} body={(h.error as Error).message} />
          : h.isLoading ? <p className="help" style={{ margin: 0 }}>{tr('admin.library_page.loading_history')}</p>
          : !rows.length ? <EmptyNote icon="library" title={tr('admin.library_page.never_borrowed')} body={tr('admin.library_page.never_borrowed_body')} />
          : <div className="tbl scroll-x"><div style={{ minWidth: 560 }} className="lscroll"><LoanRows rows={rows} withTitle={false} /></div></div>}
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>{tr('admin.library_page.close')}</button></div>
      </div>
    </Dialog>
  );
}
