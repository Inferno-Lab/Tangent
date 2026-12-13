import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fmtMoney, type ConcessionRow, type InvoiceRow } from '@tangent/contracts';
import { EmptyNote, FormError, Skeleton, t } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { AreaField, dateLabel, problem } from '../../app/kit';
import { useShellChrome } from '../../app/Layout';

const TONE: Record<InvoiceRow['status'], string> = { paid: 'g', partial: 'a', due: '', overdue: 'c' };

/** A student's bills, and the concessions the school gives them by hand. Shown in the student's drawer to people who may see fees. */
export function StudentFees({ id, say }: { id: string; say: (m: string) => void }) {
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
              <b style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{fmtMoney(i.amount)}<span className={`chip ${TONE[i.status]}`}>{status[i.status]}</span></b>
            </div>
          ))}
        </div>
      )}
      {(credit.data?.balance ?? 0) > 0 && <div className="kv"><span>{t('admin.student_fees.credit')}<small style={{ display: 'block' }}>{t('admin.student_fees.credit_body')}</small></span><b className="num">{fmtMoney(credit.data!.balance)}</b></div>}
      {given.data?.map((c) => <Concession key={c.key} c={c} studentId={id} say={say} may={app.user.permissions.includes('fees.waive')} />)}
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
