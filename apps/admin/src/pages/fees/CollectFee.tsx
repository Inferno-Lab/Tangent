import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { amountText, currencySymbol, fmtDate, fmtMoney, readAmount, roundMoney, schoolToday, type InvoiceRow, type StudentDetail } from '@tangent/contracts';
import { Checkbox, Dialog, EmptyNote, Field, SelectField, useShake, t, Skeleton, FormError } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { DialogActions as Actions, problem, useSetting } from '../../app/kit';
import { useShellChrome } from '../../app/Layout';

type Bill = InvoiceRow & { owed: number; who: string };

/**
 * Takes one payment at the desk for any of a family's open bills (this student's, and their brothers' and sisters'), on one
 * receipt. The amount goes to the ticked bills oldest first; what is left over is kept as credit where the school allows it.
 */
export function CollectFeeDialog({ student, onClose, onDone }: { student: StudentDetail; onClose: () => void; onDone: (message: string) => void }) {
  const { api } = useApp();
  const shake = useShake();
  const fam = useQuery({ queryKey: ['invoices', 'family', student.id], queryFn: () => api.fees.family(student.id) });
  const credit = useQuery({ queryKey: ['invoices', 'credit', student.id], queryFn: () => api.fees.credit(student.id) });
  const advances = useSetting<boolean>('fees.advances', true);
  const bills: Bill[] = useMemo(() => (fam.data ?? []).flatMap((k) => k.bills.map((b) => ({ ...b, owed: roundMoney(b.amount - b.paid), who: k.name })))
    .filter((b) => b.owed > 0).sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.title.localeCompare(b.title)), [fam.data]);
  // Named per bill only when a brother or sister has something open too.
  const several = new Set(bills.map((b) => b.studentId)).size > 1;
  // The ways the school takes money, by the names it uses, and the student's credit when there is some.
  const all = useShellChrome().shell?.school.paymentMethods ?? [];
  const have = credit.data?.balance ?? 0;
  const methods = [...all.map((m) => ({ value: m.key, label: m.name })), ...(have > 0 ? [{ value: 'credit', label: t('admin.collect_fee.from_credit', { amount: fmtMoney(have) }) }] : [])];
  const [method, setMethod] = useState(all[0]?.key ?? 'cash');
  const cheque = all.find((m) => m.key === method)?.kind === 'cheque';
  // This student's bills due by today are ticked to start with (or the next one, when none is due yet); a later bill, or a
  // brother's or sister's, is added by ticking it.
  const [on, setOn] = useState<Set<string> | null>(null);
  const own = bills.filter((b) => b.studentId === student.id);
  const ticked = on ?? new Set((own.some((b) => b.dueOn <= schoolToday()) ? own.filter((b) => b.dueOn <= schoolToday()) : own.slice(0, 1)).map((b) => b.id));
  const due = roundMoney(bills.filter((b) => ticked.has(b.id)).reduce((a, b) => a + b.owed, 0));
  const [amount, setAmount] = useState('');
  useEffect(() => { setAmount(due ? amountText(due) : ''); }, [due]);
  const [ref, setRef] = useState('');
  const [bank, setBank] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const n = readAmount(amount);
  // Oldest first: each ticked bill takes what it owes until the money runs out.
  let left = n > 0 ? n : 0;
  const lines = bills.filter((b) => ticked.has(b.id)).map((b) => { const a = roundMoney(Math.min(b.owed, left)); left = roundMoney(left - a); return { invoiceId: b.id, amount: a }; }).filter((l) => l.amount > 0);
  const extra = method === 'credit' ? 0 : left;
  const toggle = (id: string) => { const s = new Set(ticked); if (s.has(id)) s.delete(id); else s.add(id); setOn(s); setErr({}); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const p: Record<string, string> = {};
    if (!(n > 0)) p.amount = t('admin.collect_fee.enter_an_amount');
    else if (extra > 0 && !advances) p.amount = t('admin.collect_fee.at_most_due', { amount: fmtMoney(due) });
    else if (method === 'credit' && n > have) p.amount = t('admin.collect_fee.at_most_credit', { amount: fmtMoney(have) });
    else if (!lines.length && extra <= 0) p.amount = t('admin.collect_fee.tick_a_bill');
    if (cheque && !ref.trim()) p.reference = t('admin.collect_fee.cheque_number_needed');
    setErr(p);
    if (Object.keys(p).length) { shake.hit(); return; }
    setBusy(true);
    try {
      const r = await api.fees.receipt({ studentId: student.id, lines, toCredit: extra, method, reference: ref.trim() || undefined, bank: cheque ? bank.trim() || undefined : undefined });
      onDone(t(r.pending ? 'admin.collect_fee.receipt_pending' : 'admin.collect_fee.receipt_recorded_for', { receiptNo: r.receiptNo, fmtMoney: fmtMoney(r.total) }));
    } catch (x) { setBusy(false); const f = problem(x); setErr({ ...f, amount: f.amount ?? f.toCredit ?? Object.entries(f).find(([k]) => k.startsWith('lines.'))?.[1] ?? '' }); shake.hit(); }
  };
  return (
    <Dialog title={t('admin.collect_fee.collect_a_fee_from', { name: student.name })} onClose={onClose} shake={shake.cls} width={600}>
      {fam.isLoading ? <Skeleton kind="rows" rows={3} /> : (
        <form onSubmit={submit} noValidate className="stack">
          {bills.length === 0 ? <EmptyNote icon="fees" title={t('admin.collect_fee.nothing_is_due', { name: student.name })} body={advances ? t('admin.collect_fee.nothing_due_credit') : t('admin.collect_fee.nothing_due_body')} /> : (
            <div>
              <div className="lbl" style={{ marginBottom: 6 }}>{several ? t('admin.collect_fee.family_bills') : t('admin.collect_fee.bills')}</div>
              <div className="lscroll" style={{ maxHeight: 260 }}>
                {bills.map((b) => {
                  const l = lines.find((x) => x.invoiceId === b.id);
                  return (
                    <div className="kv" key={b.id} style={{ alignItems: 'center' }}>
                      <Checkbox checked={ticked.has(b.id)} onChange={() => toggle(b.id)} label={<span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{b.title}<small style={{ display: 'block' }}>{several ? `${b.who} · ` : ''}{t('admin.collect_fee.due_on', { day: fmtDate(b.dueOn, 'day') })}</small></span>} />
                      <b className="num">{l && l.amount < b.owed ? t('admin.collect_fee.part_of', { part: fmtMoney(l.amount), whole: fmtMoney(b.owed) }) : fmtMoney(b.owed)}</b>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <div className="two">
            <Field placeholder={t('admin.collect_fee.amount_example')} label={t('admin.collect_fee.amount', { currencySymbol: currencySymbol() })} value={amount} onChange={(v) => { setAmount(v); setErr({}); }} error={err.amount} inputMode="decimal" />
            <SelectField label={t('admin.collect_fee.paid_by')} value={method} onChange={(m) => { setMethod(m); setErr({}); }} options={methods} error={err.method} />
          </div>
          {method !== 'cash' && method !== 'credit' && (
            <div className="two">
              <Field placeholder={t('admin.collect_fee.reference_optional_example')} label={cheque ? t('admin.collect_fee.cheque_number') : t('admin.collect_fee.reference_optional')} value={ref} onChange={(v) => { setRef(v); setErr({}); }} error={err.reference} maxLength={60} />
              {cheque && <Field placeholder={t('admin.collect_fee.bank_example')} label={t('admin.collect_fee.bank')} value={bank} onChange={setBank} maxLength={60} />}
            </div>
          )}
          {extra > 0 && advances && <p className="help" style={{ margin: 0 }}>{t('admin.collect_fee.kept_as_credit', { amount: fmtMoney(extra) })}</p>}
          {cheque && <p className="help" style={{ margin: 0 }}>{t('admin.collect_fee.cheque_waits')}</p>}
          <FormError err={Object.fromEntries(Object.entries(err).filter(([k]) => k !== 'amount' && k !== 'reference' && k !== 'method' && !k.startsWith('lines.')))} />
          <Actions onClose={onClose} busy={busy} label={t('admin.collect_fee.record_payment')} />
        </form>
      )}
    </Dialog>
  );
}
