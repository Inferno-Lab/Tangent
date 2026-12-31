import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PRICE_CURRENCY, addedModules, priceMonth } from '@tangent/config-engine';
import { fmtMoney, schoolToday, type SchoolDetail, type SchoolPrice } from '@tangent/contracts';
import { Field, FormError, NumberField, problem, t, useUnsaved } from '@tangent/web-ui';
import { Card } from '../../app/Page';
import { useApp } from '../../app/context';
import { count } from '../../app/format';

const text = (n: number | null | undefined) => (n == null ? '' : String(n));
const num = (v: string) => (v.trim() === '' ? null : Number(v));

/**
 * What this school pays: the price list, or its own price for the plan and for each module added on top. The month is worked out
 * by the same priceMonth as its invoice. Only the next invoice made changes; those already made stay as they are.
 */
export function PriceCard({ d, say }: { d: SchoolDetail; say: (text: string) => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const can = app.can('billing.write');
  const plans = useQuery({ queryKey: ['plans'], queryFn: app.api.plans, staleTime: 10 * 60_000 });
  const c = d.contract;
  const saved = { currency: c.currency, rate: text(c.rate), plan: text(c.perStudentYear), modules: Object.fromEntries(Object.entries(c.modules).map(([k, v]) => [k, String(v)])) as Record<string, string> };
  const [f, setF] = useState(saved);
  const [err, setErr] = useState<Record<string, string>>({});
  const change = (p: Partial<typeof f>) => { setF((x) => ({ ...x, ...p })); setErr({}); };
  const body: SchoolPrice = { currency: f.currency.trim(), rate: num(f.rate), perStudentYear: num(f.plan), modules: Object.fromEntries(Object.entries(f.modules).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, Number(v)])) };
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const listPrice: SchoolPrice = { currency: '', rate: null, perStudentYear: null, modules: {} };
  const dirty = !same(body, { currency: c.currency, rate: c.rate, perStudentYear: c.perStudentYear, modules: c.modules });
  useUnsaved(dirty);
  const save = useMutation({
    mutationFn: (b: SchoolPrice) => app.api.setPrice(d.id, b),
    onSuccess: async (_, b) => {
      await qc.invalidateQueries({ queryKey: ['school', d.id] });
      if (same(b, listPrice)) setF({ currency: '', rate: '', plan: '', modules: {} });
      say(t('console.price_card.saved'));
    },
    onError: (e) => setErr(problem(e)),
  });
  const plan = plans.data?.find((p) => p.key === d.plan);
  if (!plan) return null;
  const today = schoolToday();
  const of = (contract: SchoolPrice) => ({ id: d.id, name: d.name, country: d.country, plan: d.plan, students_count: d.students, per: plan.perStudentYear, plan_name: plan.name, plan_modules: plan.modules, entitlement: d.entitlement, contract });
  const month = priceMonth(of(body), today);
  const list = priceMonth(of(listPrice), today)!;
  const foreign = !!body.currency && body.currency !== PRICE_CURRENCY;
  const money = (n: number) => fmtMoney(n, body.currency || PRICE_CURRENCY);
  const line = (key: string) => month?.lines.find((l) => l.key === key)?.amount;
  const off = month?.base == null ? 0 : list.total - month.base;
  const row = (key: string, name: string, listed: number, value: string, onChange: (v: string) => void) => (
    <div key={key} className="prw">
      <div><b>{name}</b><small>{t('console.price_card.list_price', { amount: fmtMoney(listed, PRICE_CURRENCY) })}</small></div>
      <NumberField label={t('console.price_card.own_price')} decimals min={0} value={value} onChange={onChange} disabled={!can} placeholder={String(foreign ? Math.round(listed * (body.rate ?? 0) * 100) / 100 || '' : listed)} />
      <b className="num">{line(key) === undefined ? '–' : t('console.price_card.a_month', { amount: money(line(key)!) })}</b>
    </div>
  );
  return (
    <Card title={t('console.price_card.price')} span="s12" chip={<span className={`chip ${same(body, listPrice) ? '' : 'ok'}`}>{same(body, listPrice) ? t('console.price_card.price_list') : t('console.price_card.own')}</span>}>
      <div className="help" style={{ margin: '0 0 14px' }}>{t('console.price_card.help')}</div>
      {row(`plan:${d.plan}`, t('console.price_card.plan', { name: plan.name }), plan.perStudentYear, f.plan, (v) => change({ plan: v }))}
      {addedModules({ plan_modules: plan.modules, entitlement: d.entitlement, contract: body }, today).map((m) =>
        row(`module:${m.key}`, m.name, m.addOnPerStudentYear, f.modules[m.key] ?? '', (v) => change({ modules: { ...f.modules, [m.key]: v } })))}
      <div className="prw">
        <div><b>{t('console.price_card.currency')}</b><small>{t('console.price_card.currency_help', { list: PRICE_CURRENCY })}</small></div>
        <Field label={t('console.price_card.billed_in')} value={f.currency} onChange={(v) => change({ currency: v.toUpperCase().slice(0, 3) })} error={err.currency} placeholder={PRICE_CURRENCY} disabled={!can} />
        {foreign && <NumberField label={t('console.price_card.rate', { list: PRICE_CURRENCY })} decimals min={0} placeholder="0.012" value={f.rate} onChange={(v) => change({ rate: v })} error={err.rate} disabled={!can} />}
      </div>
      <FormError err={err} />
      <div className="prsum">
        <div>
          <b className="num">{month ? t('console.price_card.total', { month: money(month.total), year: money(month.total * 12) }) : t('console.price_card.no_rate')}</b>
          <small>{t('console.price_card.n_students', { n: d.students, count: count(d.students) })}{Math.round(off) !== 0 && ` · ${t(off > 0 ? 'console.price_card.less' : 'console.price_card.more', { amount: fmtMoney(Math.abs(Math.round(off)), PRICE_CURRENCY) })}`}</small>
        </div>
        {can && (
          <span className="tgrow">
            {!same(body, listPrice) && <button className="btn" disabled={save.isPending} onClick={() => save.mutate(listPrice)}>{t('console.price_card.use_the_list')}</button>}
            <button className="btn pri" disabled={!dirty || save.isPending} onClick={() => save.mutate(body)}>{t('console.price_card.save')}</button>
          </span>
        )}
      </div>
    </Card>
  );
}
