import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { amountText, currencySymbol, fmtMoney, readAmount, schoolToday, taxYearOf, taxYearSpan, type ConcessionRow, type FeeCredit, type InvoiceRow } from '@tangent/contracts';
import { EmptyNote, FormError, NumberField, SelectField, Skeleton, t } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { AreaField, dateLabel, openPdf, problem } from '../../app/kit';
import { useShellChrome } from '../../app/Layout';

const TONE: Record<InvoiceRow['status'], string> = { paid: 'g', partial: 'a', due: '', overdue: 'c' };

/** A student's bills, and the concessions the school gives them by hand. Shown in the student's drawer to people who may see fees. */
export function StudentFees({ id, say }: { id: string; say: (m: string, tone?: 'bad') => void }) {
  const app = useApp();
  const { shell } = useShellChrome();
  const sees = app.user.permissions.includes('fees.read') && !!shell?.modules.includes('fees');
  const q = useQuery({ queryKey: ['invoices', 'student', id], queryFn: () => app.api.fees.invoices(id), enabled: sees });
  const given = useQuery({ queryKey: ['concessions', id], queryFn: () => app.api.fees.concessions(id), enabled: sees && !!shell?.features.includes('fees.concessions') });
  const credit = useQuery({ queryKey: ['invoices', 'credit', id], queryFn: () => app.api.fees.credit(id), enabled: sees });
  if (!sees) return null;
  const status = { paid: t('admin.student_fees.paid'), partial: t('admin.student_fees.partial'), due: t('admin.student_fees.due'), overdue: t('admin.student_fees.overdue') };
  return (
    <div style={{ marginTop: 16 }}>
      <h3>{t('admin.student_fees.fees')}</h3>
      {q.isLoading ? <Skeleton kind="rows" rows={3} /> : !q.data?.length ? <EmptyNote icon="fees" title={t('admin.student_fees.no_bills')} body={t('admin.student_fees.no_bills_body')} /> : (
        <div className="lscroll" style={{ maxHeight: 280 }}>
          {q.data.map((i) => (
            <div className="kv" key={i.id}>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{i.title}<small style={{ display: 'block' }}>{dateLabel(i.dueOn)}{i.full !== null && <> · {t('admin.student_fees.was', { full: fmtMoney(i.full), concession: i.concession })}</>}</small></span>
              <b className="num" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{fmtMoney(i.amount)}<span className={`chip ${TONE[i.status]}`}>{status[i.status]}</span></b>
            </div>
          ))}
        </div>
      )}
      {!!q.data?.length && shell?.features.includes('fees.taxStatement') && <TaxStatement studentId={id} starts={shell.school.taxYearStarts} say={say} />}
      {(credit.data?.balance ?? 0) > 0 && <Credit credit={credit.data!} studentId={id} say={say} may={app.user.permissions.includes('fees.refund')} />}
      {given.data?.map((c) => <Concession key={c.key} c={c} studentId={id} say={say} may={app.user.permissions.includes('fees.waive')} />)}
    </div>
  );
}

/** What the student has in credit (paid ahead, or a leaver's deposit back), and paying it back at the desk for someone who may refund. */
function Credit({ credit, studentId, say, may }: { credit: FeeCredit; studentId: string; say: (m: string) => void; may: boolean }) {
  const app = useApp();
  const qc = useQueryClient();
  const methods = useShellChrome().shell?.school.paymentMethods ?? [];
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(amountText(credit.balance));
  const [method, setMethod] = useState(methods[0]?.key ?? 'cash');
  const [err, setErr] = useState<Record<string, string>>({});
  const deposit = credit.moves.some((m) => m.note === 'deposit');
  const save = useMutation({
    mutationFn: () => app.api.fees.payBack(studentId, { amount: readAmount(amount) ?? 0, method }),
    onSuccess: (c) => { qc.setQueryData(['invoices', 'credit', studentId], c); setOpen(false); setErr({}); say(t('admin.student_fees.paid_back', { amount: fmtMoney(readAmount(amount) ?? 0) })); },
    onError: (e) => setErr(problem(e)),
  });
  return (
    <div style={{ marginTop: 8 }}>
      <div className="kv"><span>{t('admin.student_fees.credit')}<small style={{ display: 'block' }}>{t(deposit ? 'admin.student_fees.credit_deposit' : 'admin.student_fees.credit_body')}</small></span>
        <b className="num">{fmtMoney(credit.balance)}</b></div>
      {may && !open && <div className="tgrow" style={{ justifyContent: 'flex-end' }}><button className="btn sm" onClick={() => { setAmount(amountText(credit.balance)); setOpen(true); }}>{t('admin.student_fees.pay_back')}</button></div>}
      {open && (
        <div className="stack" style={{ marginTop: 8 }}>
          <div className="two">
            <NumberField label={t('admin.student_fees.amount', { currencySymbol: currencySymbol() })} placeholder={amountText(credit.balance)} value={amount} onChange={(x) => { setAmount(x); setErr({}); }} error={err.amount} min={0} decimals />
            <SelectField label={t('admin.student_fees.paid_back_by')} value={method} onChange={(x) => { setMethod(x); setErr({}); }} error={err.method} options={methods.map((m) => ({ value: m.key, label: m.name }))} />
          </div>
          <FormError err={err} />
          <div className="tgrow"><button className="btn" onClick={() => { setOpen(false); setErr({}); }}>{t('admin.student_account.cancel')}</button>
            <button className="btn pri" disabled={save.isPending || !(readAmount(amount) ?? 0)} onClick={() => save.mutate()}>{t('admin.student_fees.pay_back')}</button></div>
        </div>
      )}
    </div>
  );
}

/** The fee certificate for tax for one of the last three tax years (the country's year, from its pack). */
function TaxStatement({ studentId, starts, say }: { studentId: string; starts: string; say: (m: string, tone?: 'bad') => void }) {
  const app = useApp();
  const now = taxYearOf(schoolToday(), starts);
  const [year, setYear] = useState(String(now));
  return (
    <div className="fend" style={{ gap: 10, marginTop: 12 }}>
      <div style={{ flex: 1, minWidth: 0 }}><SelectField label={t('admin.student_fees.tax_year')} value={year} onChange={setYear} options={[0, 1, 2].map((n) => ({ value: String(now - n), label: taxYearSpan(now - n, starts).label }))} /></div>
      <button className="btn" onClick={() => void openPdf(app.api.fees.taxStatement(studentId, Number(year))).catch((e: Error) => say(e.message, 'bad'))}>{t('admin.student_fees.tax_statement')}</button>
    </div>
  );
}

function Concession({ c, studentId, say, may }: { c: ConcessionRow; studentId: string; say: (m: string) => void; may: boolean }) {
  const app = useApp();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => app.api.fees.giveConcession({ studentId, concession: c.key, given: !c.given, reason: reason.trim() }),
    onSuccess: (rows) => { qc.setQueryData(['concessions', studentId], rows); void qc.invalidateQueries({ queryKey: ['invoices'] }); setOpen(false); setReason(''); setErr({}); say(t(c.given ? 'admin.student_fees.taken_back' : 'admin.student_fees.was_given', { name: c.name })); },
    onError: (e) => setErr(problem(e)),
  });
  if (!may && !c.given) return null;
  return (
    <div style={{ marginTop: 8 }}>
      <div className="kv"><span style={{ minWidth: 0 }}>{c.name}{c.given && <small style={{ display: 'block', overflowWrap: 'anywhere' }}>{c.reason}</small>}</span>
        {may && !open && <button className="btn sm" disabled={save.isPending} onClick={() => (c.given ? save.mutate() : setOpen(true))}>{t(c.given ? 'admin.student_fees.take_back' : 'admin.student_fees.give')}</button>}</div>
      {open && (
        <div className="stack" style={{ marginTop: 8 }}>
          <AreaField label={t('admin.student_fees.why')} value={reason} onChange={(x) => { setReason(x); setErr({}); }} error={err.reason} rows={2} maxLength={300} placeholder={t('admin.student_fees.why_example')} />
          <div className="tgrow"><button className="btn" onClick={() => { setOpen(false); setErr({}); }}>{t('admin.student_account.cancel')}</button>
            <button className="btn pri" disabled={save.isPending} onClick={() => save.mutate()}>{t('admin.student_fees.give')}</button></div>
        </div>
      )}
      <FormError err={err} />
    </div>
  );
}
