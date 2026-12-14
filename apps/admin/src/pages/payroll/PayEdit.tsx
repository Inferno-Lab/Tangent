import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fmtMoney, itemName, schoolToday, tx, workPay, type PayHead, type PayRule, type StaffPay, type StaffRow } from '@tangent/contracts';
import { Checkbox, Dialog, EmptyNote, Field, FormError, NumberField, t, useShake } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { problem, useSetting } from '../../app/kit';

/** The pay dialog opened from a member of staff's record: their pay as payroll keeps it. */
export function StaffPayDialog({ person, onClose, onDone }: { person: StaffRow; onClose: () => void; onDone: (msg: string) => void }) {
  const app = useApp();
  const q = useQuery({ queryKey: ['payroll-pay'], queryFn: () => app.api.payroll.pays() });
  const pay = q.data?.find((p) => p.userId === person.id);
  if (q.isError) return <Dialog title={t('admin.payroll.pay_of', { name: person.name })} onClose={onClose} width={640}><EmptyNote icon="warning" title={t('admin.payroll.did_not_load')} body={(q.error as Error).message} /></Dialog>;
  if (!pay) return null;
  return <PayEdit pay={pay} onClose={onClose} onDone={() => onDone(t('admin.payroll.pay_saved', { name: person.name }))} />;
}

/** A member of staff's pay: an amount for each head, the deductions that are not theirs, and their bank account. */
export function PayEdit({ pay, onClose, onDone }: { pay: StaffPay; onClose: () => void; onDone: () => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const shake = useShake();
  const heads = useSetting<PayHead[]>('payroll.heads', []);
  const rules = useSetting<PayRule[]>('payroll.rules', []);
  const code = useSetting<string>('payroll.bankCodeName', 'Bank code');
  const [amounts, setAmounts] = useState<Record<string, string>>(Object.fromEntries(Object.entries(pay.amounts).map(([k, v]) => [k, String(v)])));
  const [skip, setSkip] = useState<string[]>(pay.skip);
  const [bank, setBank] = useState({ account: pay.account, bankCode: pay.bankCode, bank: pay.bank });
  const [err, setErr] = useState<Record<string, string>>({});
  const nums = Object.fromEntries(Object.entries(amounts).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)]));
  const w = workPay(heads, rules, nums, skip, { base: 30, unpaid: 0 }, Number(schoolToday().slice(5, 7)));
  const save = useMutation({
    mutationFn: () => app.api.payroll.setPay(pay.userId, { amounts: nums, skip, ...bank }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['payroll-pay'] }); onDone(); },
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  // Heads two to a row, so their boxes line up; an odd one out takes its row alone.
  const pairs = heads.reduce<PayHead[][]>((all, h, i) => (i % 2 ? (all[all.length - 1]!.push(h), all) : [...all, [h]]), []);
  return (
    <Dialog title={t('admin.payroll.pay_of', { name: pay.name })} onClose={onClose} width={640} shake={shake.cls}>
      <div className="stack">
        {!heads.length ? <EmptyNote icon="adjust" title={t('admin.payroll.no_heads')} body={t('admin.payroll.no_heads_body')} />
          : pairs.map((p) => <div key={p[0]!.key} className={p.length > 1 ? 'two' : undefined}>{p.map((h) => (
            <NumberField key={h.key} label={h.kind === 'deduction' ? t('admin.payroll.taken_off_head', { name: itemName(h) }) : itemName(h)} min={0} max={10_000_000} decimals value={amounts[h.key] ?? ''}
              onChange={(v) => setAmounts((a) => ({ ...a, [h.key]: v }))} error={err[`amounts.${h.key}`]} />
          ))}</div>)}
        {rules.length > 0 && <div className="tgrow" role="group" aria-label={t('admin.payroll.deductions')}>
          <span className="help" style={{ margin: 0 }}>{t('admin.payroll.deductions_for_them')}</span>
          {rules.map((r) => <Checkbox key={r.key} checked={!skip.includes(r.key)} label={itemName(r)} onChange={(on) => setSkip((s) => (on ? s.filter((k) => k !== r.key) : [...s, r.key]))} />)}
        </div>}
        <div className="two">
          <Field label={t('admin.payroll.account')} placeholder={t('admin.payroll.account_example')} value={bank.account} maxLength={40} onChange={(v) => setBank((b) => ({ ...b, account: v }))} error={err.account} />
          <Field label={tx(code)} placeholder={t('admin.payroll.code_example')} value={bank.bankCode} maxLength={20} onChange={(v) => setBank((b) => ({ ...b, bankCode: v }))} error={err.bankCode} />
        </div>
        <Field label={t('admin.payroll.bank')} placeholder={t('admin.payroll.bank_example')} value={bank.bank} maxLength={60} onChange={(v) => setBank((b) => ({ ...b, bank: v }))} error={err.bank} />
        <p className="help" style={{ margin: 0 }}>{t('admin.payroll.preview', { gross: fmtMoney(w.gross), off: fmtMoney(w.deductions), net: fmtMoney(w.net) })}</p>
        <FormError err={err} />
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>{t('admin.payroll.cancel')}</button>
          <button type="button" className="btn pri" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? t('admin.payroll.saving') : t('admin.payroll.save')}</button>
        </div>
      </div>
    </Dialog>
  );
}
