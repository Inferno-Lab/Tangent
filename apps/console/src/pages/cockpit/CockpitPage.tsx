import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PRICE_CURRENCY } from '@tangent/config-engine';
import { fmtDate, fmtMoney, fmtNumber, type CostSettings, type CostsView, type OwedView, type RevenueView, type SchoolHealthRow, type Split, type WeeklySummary } from '@tangent/contracts';
import { EmptyCard, EmptyNote, EmptyState, Field, Icon, MonthField, NumberField, Select, Skeleton, t, useShake, useUnsaved, problem, FormError } from '@tangent/web-ui';
import { Card, Page, Tiles, useToast } from '../../app/Page';
import { useApp } from '../../app/context';
import { count, when } from '../../app/format';
import { url } from '../../app/base';
import { usePageTabs } from '../../app/tabs';

type Say = (text: string, tone?: 'ok' | 'bad') => void;
const bytes = (n: number) => (n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : n < 1024 ** 3 ? `${Math.round(n / 1024 ** 2)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);
const money = (l: { currency: string; amount: number }[]) => (l.length ? l.map((x) => fmtMoney(x.amount, x.currency)).join(' + ') : '–');

/**
 * The founders' cockpit: money coming in and owed, what each school costs and how each one uses Tangent, and the weekly
 * summary. Totals are in Tangent's price-list currency at each contract's rate; a school without a rate is shown apart.
 */
export function CockpitPage() {
  const app = useApp();
  const can = app.can('billing.read');
  const owed = useQuery({ queryKey: ['cockpit-owed'], queryFn: app.api.cockpit.owed, enabled: can });
  const health = useQuery({ queryKey: ['cockpit-health', false], queryFn: () => app.api.cockpit.health(false), enabled: can });
  const { tab, tabs } = usePageTabs('/cockpit', { owed: owed.data?.rows.length, health: health.data?.filter((r) => r.state === 'risk' || r.state === 'watch').length });
  const { toast, say } = useToast();
  const send = useMutation({ mutationFn: app.api.cockpit.sendSummary, onSuccess: (r) => say(t('console.cockpit_page.summary_sent', { to: r.to.join(', ') })), onError: (e) => say((e as Error).message, 'bad') });
  if (!can) {
    return (
      <Page title={t('console.cockpit_page.cockpit')} sub={t('console.cockpit_page.sub', { currency: new Intl.DisplayNames(undefined, { type: 'currency' }).of(PRICE_CURRENCY) ?? PRICE_CURRENCY })}>
        <div><EmptyCard title={t('console.cockpit_page.cockpit')} chip={{ text: t('console.cockpit_page.not_for_your_role'), tone: 'a' }} icon="lock" heading={t('console.cockpit_page.for_founders_and_finance')} body={t('console.cockpit_page.ask_a_super_admin')} /></div>
      </Page>
    );
  }
  return (
    <Page title={t('console.cockpit_page.cockpit')} sub={t('console.cockpit_page.sub', { currency: new Intl.DisplayNames(undefined, { type: 'currency' }).of(PRICE_CURRENCY) ?? PRICE_CURRENCY })} toast={toast} tabs={tabs}
      actions={<>
        {/* On Costs the prices open from its own card: there this would only change the address. */}
        {app.can('billing.write') && tab !== 'costs' && <button className="btn" onClick={() => app.go('/cockpit/costs?prices=1')}><Icon name="adjust" />{t('console.cockpit_page.prices_and_budget')}</button>}
        <button className="btn pri" disabled={send.isPending} onClick={() => send.mutate()}><Icon name="mail" />{t('console.cockpit_page.email_it_to_me')}</button>
      </>}>
      {tab === 'revenue' && <Revenue />}
      {tab === 'owed' && <Owed say={say} />}
      {tab === 'costs' && <Costs say={say} />}
      {tab === 'health' && <SchoolHealth />}
      {tab === 'summary' && <Summary />}
    </Page>
  );
}

function Loading({ q }: { q: { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown } }) {
  if (q.isLoading) return <Skeleton kind="rows" rows={5} />;
  if (q.isError) return <EmptyCard error title={t('console.cockpit_page.cockpit')} chip={{ text: t('console.cockpit_page.couldn_t_load'), tone: 'c' }} icon="warning" heading={t('console.cockpit_page.that_didn_t_load')} body={(q.error as Error).message} actions={<button className="btn pri" onClick={() => void q.refetch()}>{t('console.cockpit_page.try_again')}</button>} />;
  return null;
}

const monthName = (period: string, month: 'long' | 'short' = 'long') => new Intl.DateTimeFormat(undefined, { month, timeZone: 'UTC' }).format(new Date(`${period}-01T00:00:00Z`));
/** Up to two names, then how many more. */
const few = (l: string[]) => (l.length <= 2 ? l.join(', ') : t('console.cockpit_page.names_and_more', { names: l.slice(0, 2).join(', '), n: l.length - 2 }));
const sign = (n: number, m: (n: number) => string) => `${n >= 0 ? '+' : '−'}${m(Math.abs(n))}`;

/** What schools paid each month, as a line ending on the latest month. */
function Spark({ points, label }: { points: { period: string; amount: number }[]; label: string }) {
  const lo = Math.min(...points.map((p) => p.amount)), hi = Math.max(...points.map((p) => p.amount));
  const xy = points.map((p, i) => [Math.round((i / (points.length - 1)) * 476 * 10) / 10, hi === lo ? 61 : Math.round((104 - ((p.amount - lo) / (hi - lo)) * 85.5) * 10) / 10] as const);
  const [lx, ly] = xy[xy.length - 1]!;
  const mid = points[Math.floor((points.length - 1) / 2)]!;
  return (
    <svg viewBox="0 0 480 132" style={{ width: '100%', height: 132, display: 'block' }} role="img" aria-label={label}>
      <g stroke="var(--deep3)" strokeWidth="1"><line x1="0" x2="480" y1="18.5" y2="18.5" strokeDasharray="3 5"></line><line x1="0" x2="480" y1="110" y2="110"></line></g>
      <path d={xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ')} fill="none" stroke="var(--bright)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"></path>
      <circle cx={lx} cy={ly} r="6" fill="var(--bright)"></circle><circle cx={lx} cy={ly} r="11" fill="none" stroke="var(--bright)" strokeOpacity=".35" strokeWidth="2"></circle>
      <g fontSize="11" fontWeight="600" fill="var(--on-deep2)" fontFamily="var(--fb)"><text x="0" y="128">{monthName(points[0]!.period, 'short')}</text><text x="218" y="128">{monthName(mid.period, 'short')}</text><text x="476" y="128" textAnchor="end">{monthName(points[points.length - 1]!.period, 'short')}</text></g>
    </svg>
  );
}

/** A measured split: label and its schools, a share of the largest, the amount. */
function Shares({ head, rows, cur, cols }: { head: string; rows: Split[]; cur: string; cols: string }) {
  const max = Math.max(1, ...rows.map((r) => r.amount)), total = rows.reduce((a, r) => a + r.amount, 0) || 1;
  if (!rows.length) return <EmptyNote icon="info" title={t('console.cockpit_page.nothing_to_split')} body={t('console.cockpit_page.nothing_to_split_body')} />;
  return (
    <div className="vc" style={{ '--mc': cols } as React.CSSProperties}>
      <div className="mrow" style={{ minHeight: 28, border: 0, font: '600 12px/16px var(--fb)', color: 'var(--ink3)' }}><span>{head}</span><span>{t('console.cockpit_page.share')}</span><span className="r">{t('console.cockpit_page.a_month')}</span></div>
      {rows.map((r) => (
        <div key={r.key} className="mrow" data-tip={t('console.cockpit_page.share_tip', { p: Math.round((r.amount / total) * 100) })}>
          <span><b className="cut">{r.label}</b><small>{t('console.cockpit_page.n_schools', { n: r.schools })}</small></span>
          <span className="track"><i style={{ width: `${Math.max(2, (r.amount / max) * 100)}%` }}></i></span><span className="r num">{fmtMoney(r.amount, cur)}</span>
        </div>
      ))}
    </div>
  );
}

function Revenue() {
  const app = useApp();
  const q = useQuery({ queryKey: ['cockpit-revenue'], queryFn: app.api.cockpit.revenue });
  const owed = useQuery({ queryKey: ['cockpit-owed'], queryFn: app.api.cockpit.owed });
  const month = new Date().toISOString().slice(0, 7);
  const costs = useQuery({ queryKey: ['cockpit-costs', month], queryFn: () => app.api.cockpit.costs(month) });
  const v: RevenueView | undefined = q.data;
  if (!v) return <Loading q={q} />;
  const m = (n: number) => fmtMoney(n, v.currency);
  if (!v.paying && !v.trials.length && !v.apart.length) return <div><EmptyState scene="revenue" onAction={() => app.go('/onboarding/new')} /></div>;
  const c = v.change;
  const due = owed.data ? [...owed.data.buckets].sort((a, b) => b.total - a.total)[0] : undefined;
  const late30 = owed.data?.rows.filter((r) => r.late > 30 && r.currency === due?.currency).length ?? 0;
  const cost = costs.data;
  const margin = cost && cost.revenue ? Math.round(((cost.revenue - cost.total) / cost.revenue) * 100) : null;
  const causes = c ? ([
    ['added', t('console.cockpit_page.new_schools'), c.added, 1], ['modules', t('console.cockpit_page.modules_added'), c.modules, 1], ['grew', t('console.cockpit_page.schools_that_grew'), c.grew, 1],
    ['shrank', t('console.cockpit_page.schools_that_shrank'), c.shrank, -1], ['left', t('console.cockpit_page.schools_that_left'), c.left, -1],
  ] as const).filter(([, , n]) => n > 0) : [];
  const widest = Math.max(1, ...causes.map(([, , n]) => n));
  const goSales = (e: React.MouseEvent, to: string) => { e.preventDefault(); app.go(to); };
  return (
    <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section className="card deep g" style={{ gridTemplateColumns: 'minmax(0,1.25fr) minmax(0,1fr)', gap: 40, padding: 28 }}>
        <div className="vc" style={{ gap: 18 }}>
          <div className="vc" style={{ gap: 8 }}>
            <span className="lbl">{t('console.cockpit_page.schools_pay_a_month')}</span>
            <div className="fig" style={{ fontSize: 72 }}>{m(v.mrr)}</div>
            <span className="note">{c && <><span className={c.net >= 0 ? 'up' : 'down'}>{sign(c.net, m)}</span> {t('console.cockpit_page.since_month', { month: monthName(c.previous) })} · </>}<b className="num" style={{ color: 'var(--on-deep)' }}>{m(v.arr)}</b> {t('console.cockpit_page.a_year_at_todays_prices')}{v.apart.length > 0 && <> · <span data-tip={v.apart.map((x) => x.name).join(', ')}>{t('console.cockpit_page.apart_n', { n: v.apart.length })}</span></>}</span>
          </div>
          {v.history.length >= 2
            ? <Spark points={v.history} label={t('console.cockpit_page.spark_label', { from: m(v.history[0]!.amount), first: monthName(v.history[0]!.period), to: m(v.history[v.history.length - 1]!.amount), last: monthName(v.history[v.history.length - 1]!.period) })} />
            : <span className="note">{t('console.cockpit_page.spark_needs_two')}</span>}
        </div>
        <div className="vc" style={{ gap: 0, justifyContent: 'space-between' }}>
          <div className="fx" style={{ gap: 14, padding: '4px 0 18px', borderBottom: '1px solid var(--deep3)' }}><span className="vc grow"><span className="lbl">{t('console.cockpit_page.paying_schools_label')}</span><span className="kpi" style={{ padding: 0 }}><b className="num">{v.paying}</b></span></span><span className="note" style={{ textAlign: 'end' }}>{v.trials.length ? t('console.cockpit_page.in_their_trial_n', { n: v.trials.length }) : t('console.cockpit_page.none_in_trial')}<br />{v.liveThisMonth ? t('console.cockpit_page.went_live_this_month', { n: v.liveThisMonth }) : t('console.cockpit_page.none_went_live')}</span></div>
          <div className="fx" style={{ gap: 14, padding: '18px 0', borderBottom: '1px solid var(--deep3)' }}><span className="vc grow"><span className="lbl">{t('console.cockpit_page.still_to_pay')}</span><span className="kpi" style={{ padding: 0 }}><b className="num">{due ? fmtMoney(due.total, due.currency) : owed.data ? m(0) : '–'}</b></span></span><span className="note" style={{ textAlign: 'end' }}>{owed.data && <>{t('console.cockpit_page.invoices_n_late', { n: owed.data.rows.filter((r) => r.currency === due?.currency).length, late: late30 })}<br /></>}<a href={url('/cockpit/owed')} onClick={(e) => goSales(e, '/cockpit/owed')} style={{ color: 'var(--bright)', fontWeight: 700 }}>{t('console.cockpit_page.see_money_owed')}</a></span></div>
          <div className="fx" style={{ gap: 14, padding: '18px 0 4px' }}><span className="vc grow"><span className="lbl">{t('console.cockpit_page.margin_this_month')}</span><span className="kpi" style={{ padding: 0 }}><b className="num">{margin === null ? '–' : `${margin}%`}</b></span></span><span className="note" style={{ textAlign: 'end' }}>{cost && (cost.settings.budget !== null
            ? <>{t('console.cockpit_page.costs_of_budget', { costs: fmtMoney(cost.total, cost.currency), budget: fmtMoney(cost.settings.budget, cost.currency) })}<br />{t('console.cockpit_page.budget_used', { p: cost.settings.budget ? Math.round((cost.total / cost.settings.budget) * 100) : 0 })}</>
            : <>{t('console.cockpit_page.costs_n', { costs: fmtMoney(cost.total, cost.currency) })}<br />{t('console.cockpit_page.no_budget_set')}</>)}</span></div>
        </div>
      </section>

      <div className="g" style={{ gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1fr)' }} data-even>
        <section className="card">
          <div className="ch"><h2>{t('console.cockpit_page.what_changed_this_month')}</h2>{c && <small>{t('console.cockpit_page.month_against', { month: monthName(c.period), previous: monthName(c.previous) })}</small>}</div>
          {!c ? <EmptyNote icon="info" title={t('console.cockpit_page.two_months_needed')} body={t('console.cockpit_page.two_months_needed_body')} />
            : !causes.length ? <EmptyNote icon="info" title={t('console.cockpit_page.nothing_changed')} body={t('console.cockpit_page.nothing_changed_body')} />
            : <div className="vc" style={{ '--mc': 'minmax(0,190px) minmax(0,1fr) 92px' } as React.CSSProperties}>
              <div className="mrow" style={{ minHeight: 32, border: 0, font: '600 12px/16px var(--fb)', color: 'var(--ink3)' }}><span>{t('console.cockpit_page.why')}</span><span style={{ textAlign: 'center' }}>{t('console.cockpit_page.less_more')}</span><span className="r">{t('console.cockpit_page.a_month')}</span></div>
              {causes.map(([k, label, n, dir]) => (
                <div key={k} className="mrow"><span><b>{label}</b><small>{few(c.who[k])}</small></span><span className="wf"><i style={{ ...(dir > 0 ? { insetInlineStart: '50%', background: 'var(--ok)' } : { insetInlineEnd: '50%', background: 'var(--bad)' }), width: `${Math.max(1.5, (n / widest) * 40)}%` }}></i></span><span className={`r num ${dir > 0 ? 'up' : 'down'}`}>{sign(n * dir, m)}</span></div>
              ))}
              <div className="mrow" style={{ borderTop: '1.5px solid var(--line2)' }}><b>{t('console.cockpit_page.net')}</b><span></span><b className="r num">{sign(c.net, m)}</b></div>
            </div>}
        </section>
        <section className="card">
          <div className="ch"><h2>{t('console.cockpit_page.next_three_months')}</h2><small>{t('console.cockpit_page.contracts_as_they_stand')}</small></div>
          <div className="kpis">
            {v.forecast.map((f) => (
              <div key={f.month} className="kpi"><span className="lbl">{monthName(f.month)}</span><b className="num">{m(f.steady)}</b>
                <small className={f.ending.length ? 'down' : undefined}>{f.ending.length ? t('console.cockpit_page.contracts_end', { n: f.ending.length }) : f.live.length ? t('console.cockpit_page.goes_live', { names: few(f.live) }) : t('console.cockpit_page.no_change_due')}</small></div>
            ))}
          </div>
          {v.ending.length > 0 && <div className="rows" style={{ marginTop: 4 }}>
            {v.ending.map((e) => (
              <div key={e.schoolId} className="row"><span className="ht warn"><Icon name="calendarEnd" /></span><span className="grow"><b>{t('console.cockpit_page.ends_on', { name: e.name, day: fmtDate(e.endsOn, 'long') })}</b><small>{m(e.amount)} {t('console.cockpit_page.a_month_lower')} · {e.dealId ? (e.nextOn ? t('console.cockpit_page.renewal_call_on', { day: fmtDate(e.nextOn, 'long') }) : t('console.cockpit_page.renewal_deal_open')) : t('console.cockpit_page.no_renewal_deal')}</small></span>
                {app.can('billing.read') && <button className="btn sm" onClick={() => app.go(e.dealId ? `/sales?deal=${e.dealId}` : `/sales?renew=${e.schoolId}`)}>{e.dealId ? t('console.cockpit_page.open_deal') : t('console.cockpit_page.add_a_deal')}</button>}</div>
            ))}
          </div>}
        </section>
      </div>

      <div className="g" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }} data-even>
        <section className="card"><div className="ch"><h2>{t('console.cockpit_page.by_plan')}</h2></div><Shares head={t('console.cockpit_page.plan')} rows={v.byPlan} cur={v.currency} cols="76px minmax(0,1fr) 84px" /></section>
        <section className="card"><div className="ch"><h2>{t('console.cockpit_page.by_country')}</h2></div><Shares head={t('console.cockpit_page.country')} rows={v.byCountry.map((r) => ({ ...r, label: r.key === '–' ? r.label : new Intl.DisplayNames(undefined, { type: 'region' }).of(r.key) ?? r.label }))} cur={v.currency} cols="96px minmax(0,1fr) 84px" /></section>
        <section className="card">
          <div className="ch"><h2>{t('console.cockpit_page.largest_schools')}</h2></div>
          {!v.top.length ? <EmptyNote icon="info" title={t('console.cockpit_page.no_paying_school')} body={t('console.cockpit_page.no_paying_school_body')} />
            : <div className="vc" style={{ '--mc': 'minmax(0,1fr) 56px 76px' } as React.CSSProperties}>
              <div className="mrow" style={{ minHeight: 28, border: 0, font: '600 12px/16px var(--fb)', color: 'var(--ink3)' }}><span>{t('console.cockpit_page.school')}</span><span className="r">{t('console.cockpit_page.students')}</span><span className="r">{t('console.cockpit_page.a_month')}</span></div>
              {v.top.slice(0, 3).map((s) => <div key={s.schoolId} className="mrow"><a className="cut" href={url(`/schools/${s.schoolId}`)} onClick={(e) => goSales(e, `/schools/${s.schoolId}`)} style={{ fontWeight: 650 }}>{s.name}</a><span className="r num">{fmtNumber(s.students)}</span><span className="r num">{m(s.amount)}</span></div>)}
            </div>}
        </section>
      </div>
    </div>
  );
}

function Owed({ say }: { say: Say }) {
  const app = useApp();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['cockpit-owed'], queryFn: app.api.cockpit.owed });
  const [school, setSchool] = useState('');
  const [age, setAge] = useState('');
  const [cur, setCur] = useState('');
  const [open, setOpen] = useState('');
  const remind = useMutation({ mutationFn: app.api.cockpit.remind, onSuccess: (r) => { say(t('console.cockpit_page.reminder_sent', { to: r.to })); void qc.invalidateQueries({ queryKey: ['cockpit-owed'] }); }, onError: (e) => say((e as Error).message, 'bad') });
  const v: OwedView | undefined = q.data;
  if (!v) return <Loading q={q} />;
  if (!v.rows.length && !v.credits.length && !v.paidWeek.length) return <div><EmptyState scene="owed" onAction={() => app.go('/billing')} /></div>;
  // Amounts in one currency at a time: the one most is owed in, unless another is picked.
  const currencies = [...v.buckets].sort((a, b) => b.total - a.total).map((b) => b.currency);
  const currency = cur || currencies[0] || v.paidWeek[0]?.currency || '';
  const mm = (n: number) => fmtMoney(n, currency);
  const inCur = v.rows.filter((r) => r.currency === currency);
  const b = v.buckets.find((x) => x.currency === currency) ?? { notDue: 0, upTo30: 0, upTo60: 0, over60: 0, total: 0 };
  const over30 = b.upTo60 + b.over60;
  const band = (r: OwedView['rows'][number]) => (r.late <= 0 ? 'due' : r.late <= 30 ? 'late' : 'over');
  const rows = inCur.filter((r) => (!school || r.schoolId === school) && (!age || band(r) === age)).sort((x, y) => x.dueOn.localeCompare(y.dueOn));
  const sel = rows.find((r) => r.invoiceId === open) ?? rows.find((r) => r.late > 0) ?? rows[0];
  const week = v.paidWeek.filter((p) => p.currency === currency);
  const write = app.can('billing.write');
  const n = (k: string) => inCur.filter((r) => band(r) === k).length;
  const lastReminded = (r: OwedView['rows'][number]) => r.reminders.map((x) => x.at).sort().pop();
  const noteOf = (r: OwedView['rows'][number]) => [monthName(r.period) + ' ' + r.period.slice(0, 4),
    r.paid ? t('console.cockpit_page.n_paid', { amount: mm(r.paid) }) : lastReminded(r) ? t('console.cockpit_page.reminded_on', { day: fmtDate(lastReminded(r)!, 'day') }) : ''].filter(Boolean).join(' · ');
  return (
    <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section className="card deep" style={{ gap: 22, padding: 28 }}>
        <div className="fx" style={{ gap: '24px 40px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div className="vc" style={{ gap: 8 }}><span className="lbl">{t('console.cockpit_page.still_to_pay')}</span><div className="fig" style={{ fontSize: 64 }}>{mm(b.total)}</div>
            <span className="note">{t('console.cockpit_page.invoices_from_schools', { n: inCur.length, schools: new Set(inCur.map((r) => r.schoolId)).size })} · <b style={{ color: 'var(--on-deep)' }} className="num">{mm(week.reduce((a, p) => a + p.amount, 0))}</b> {t('console.cockpit_page.paid_this_week_lower')}</span></div>
          <div className="kpis" style={{ minWidth: 'min(560px,100%)', marginInlineStart: 'auto' }}>
            <div className="kpi"><span className="lbl">{t('console.cockpit_page.not_due_yet')}</span><b className="num">{mm(b.notDue)}</b><small>{t('console.cockpit_page.n_invoices', { n: n('due') })}</small></div>
            <div className="kpi"><span className="lbl">{t('console.cockpit_page.late_1_30')}</span><b className="num">{mm(b.upTo30)}</b><small>{t('console.cockpit_page.n_invoices', { n: n('late') })}</small></div>
            <div className="kpi"><span className="lbl">{t('console.cockpit_page.over_30_days')}</span><b className={`num ${over30 ? 'down' : ''}`}>{mm(over30)}</b><small>{t('console.cockpit_page.n_invoices', { n: n('over') })}{inCur.some((r) => r.dispute) ? ` · ${t('console.cockpit_page.n_disputed', { n: inCur.filter((r) => r.dispute).length })}` : ''}</small></div>
          </div>
        </div>
        {b.total > 0 && <div className="vc" style={{ gap: 10 }}>
          <div className="bar" style={{ height: 14, borderRadius: 7 }}><i style={{ flex: b.notDue, background: 'var(--deep3)' }}></i><i style={{ flex: b.upTo30, background: 'var(--warn-d)' }}></i><i style={{ flex: over30, background: 'var(--bad-d)' }}></i></div>
        </div>}
      </section>

      <div className="g" style={{ gridTemplateColumns: 'minmax(0,1fr) 300px' }}>
        <section className="card flush" style={{ '--cols': 'minmax(0,1fr) 72px 84px 92px 100px 104px' } as React.CSSProperties}>
          <div className="ch" style={{ padding: '22px 24px 10px' }}><h2>{t('console.cockpit_page.invoices_not_paid')}</h2><small>{t('console.cockpit_page.the_oldest_first')}</small>
            <span className="sp"></span>
            <div className="fbar">
              {currencies.length > 1 && <Select style={{ width: 110 }} aria-label={t('console.cockpit_page.currency')} value={currency} onChange={setCur} options={currencies.map((c) => ({ value: c, label: c }))} />}
              <Select style={{ width: 170 }} aria-label={t('console.cockpit_page.school')} value={school} onChange={setSchool} options={[{ value: '', label: t('console.cockpit_page.every_school') }, ...[...new Map(inCur.map((r) => [r.schoolId, r.schoolName])).entries()].map(([value, label]) => ({ value, label }))]} />
              <Select style={{ width: 150 }} aria-label={t('console.cockpit_page.age')} value={age} onChange={setAge} options={[{ value: '', label: t('console.cockpit_page.any_age') }, { value: 'due', label: t('console.cockpit_page.not_due_yet') }, { value: 'late', label: t('console.cockpit_page.late_1_30') }, { value: 'over', label: t('console.cockpit_page.over_30_days') }]} />
            </div>
          </div>
          {!rows.length ? <div style={{ padding: '0 24px 24px' }}><EmptyNote icon="checkCircle" title={t('console.cockpit_page.nothing_owed')} body={t('console.cockpit_page.nothing_owed_body')} /></div> : <div className="tscroll" style={{ flex: 1, display: 'flex' }}><div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div className="trow h"><span>{t('console.cockpit_page.school')}</span><span>{t('console.cockpit_page.due')}</span><span className="r">{t('console.cockpit_page.days_late_head')}</span><span className="r">{t('console.cockpit_page.amount')}</span><span className="r">{t('console.cockpit_page.still_to_pay')}</span><span></span></div>
            <div className="lscroll">
              {rows.map((r) => (
                <div key={r.invoiceId} className={`trow ${sel?.invoiceId === r.invoiceId ? 'sel' : ''}`} role="button" tabIndex={0} aria-pressed={sel?.invoiceId === r.invoiceId} onClick={() => setOpen(r.invoiceId)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(r.invoiceId); } }} style={{ cursor: 'pointer' }}>
                  <span className="vc"><b className="cut">{r.schoolName}</b><small>{noteOf(r)}</small></span>
                  <span className="num">{fmtDate(r.dueOn, 'day')}</span>
                  <span className="r">{r.late > 0 ? <span className={`tag ${r.late > 30 ? 'bad' : 'warn'} xs num`}>{r.late}</span> : <span className="t3">{r.late === 0 ? t('console.cockpit_page.today') : t('console.cockpit_page.in_n_days', { n: -r.late })}</span>}</span>
                  <span className="r num">{mm(r.amount)}</span><span className="r num"><b>{mm(r.left)}</b></span>
                  <span className="r">{r.dispute ? <span className="tag warn xs" data-tip={r.dispute}>{t('console.cockpit_page.disputed')}</span>
                    : r.late > 0 && write ? <button className="btn sm" disabled={remind.isPending} onClick={(e) => { e.stopPropagation(); remind.mutate(r.invoiceId); }}>{t('console.cockpit_page.remind')}</button>
                    : r.late <= 0 ? <span className="t3" style={{ fontSize: 13 }}>{t('console.cockpit_page.not_due')}</span> : null}</span>
                </div>
              ))}
            </div>
            <div className="trow" style={{ minHeight: 56, borderTop: '1.5px solid var(--line2)', marginTop: 'auto' }}><b>{t('console.cockpit_page.n_invoices', { n: rows.length })}</b><span></span><span></span><span className="r num">{mm(rows.reduce((a, r) => a + r.amount, 0))}</span><span className="r num"><b>{mm(rows.reduce((a, r) => a + r.left, 0))}</b></span><span></span></div>
          </div></div>}
        </section>
        <div className="vc" style={{ gap: 20 }}>
          {sel && <section className="card">
            <div className="ch"><h2 className="cut">{sel.schoolName}</h2><span className={`tag ${sel.late > 30 ? 'bad' : sel.late > 0 ? 'warn' : ''}`}>{sel.late > 0 ? t('console.cockpit_page.days_late', { n: sel.late }) : sel.late === 0 ? t('console.cockpit_page.due_today') : t('console.cockpit_page.due_in', { n: -sel.late })}</span></div>
            <div className="vc">
              <div className="kv"><span className="t2">{t('console.cockpit_page.invoice')}</span><b className="num">{mm(sel.amount)}</b></div>
              {sel.payments.map((p, i) => <div key={i} className="kv"><span className="t2">{t('console.cockpit_page.paid_on', { day: fmtDate(p.paidOn, 'day') })}</span><b className="num up">−{mm(p.amount)}</b></div>)}
              <div className="kv"><span className="t2">{t('console.cockpit_page.still_to_pay')}</span><b className="num">{mm(sel.left)}</b></div>
              <div className="kv"><span className="t2">{t('console.cockpit_page.last_reminded')}</span><b>{lastReminded(sel) ? fmtDate(lastReminded(sel)!, 'day') : t('console.cockpit_page.never')}</b></div>
              {sel.dispute && <div className="kv"><span className="t2">{t('console.cockpit_page.disputed')}</span><b className="cut">{sel.dispute}</b></div>}
            </div>
            <div className="fx" style={{ gap: 8, flexWrap: 'wrap' }}>
              {write && !sel.dispute && <button className="btn pri" disabled={remind.isPending} onClick={() => remind.mutate(sel.invoiceId)}>{t('console.cockpit_page.remind_the_school')}</button>}
              <button className="btn" onClick={() => app.go(`/billing?school=${sel.schoolId}`)}>{t('console.cockpit_page.open_invoice')}</button>
            </div>
          </section>}
          <section className="card">
            <div className="ch"><h2>{t('console.cockpit_page.paid_this_week')}</h2><small className="num">{mm(week.reduce((a, p) => a + p.amount, 0))}</small></div>
            {!week.length ? <EmptyNote icon="info" title={t('console.cockpit_page.nothing_paid_this_week')} body={t('console.cockpit_page.nothing_paid_this_week_body')} />
              : <div className="rows">{week.map((p, i) => <div key={i} className="row"><span className="grow"><b className="cut">{p.name}</b><small>{fmtDate(p.paidOn, 'day')}{p.reference ? ` · ${p.reference}` : ''}</small></span><b className="num">{mm(p.amount)}</b></div>)}</div>}
          </section>
          {v.credits.length > 0 && <section className="card">
            <div className="ch"><h2>{t('console.cockpit_page.paid_more_than_invoiced')}</h2></div>
            <p className="note">{t('console.cockpit_page.credit_help')}</p>
            <div className="rows">{v.credits.map((c) => <div key={`${c.schoolId}${c.currency}`} className="row"><span className="grow"><b className="cut">{c.name}</b></span><b className="num">{fmtMoney(c.amount, c.currency)}</b></div>)}</div>
          </section>}
        </div>
      </div>
    </div>
  );
}

function Costs({ say }: { say: Say }) {
  const app = useApp();
  const qc = useQueryClient();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const q = useQuery({ queryKey: ['cockpit-costs', month], queryFn: () => app.api.cockpit.costs(month) });
  const v: CostsView | undefined = q.data;
  const [editing, setEditing] = useState(() => new URLSearchParams(location.search).has('prices'));
  if (!v) return <Loading q={q} />;
  const m = (n: number) => fmtMoney(n, v.currency);
  const over = v.settings.budget !== null && v.total > v.settings.budget;
  return (
    <>
      <div className="tgrow" style={{ justifyContent: 'space-between' }}>
        <MonthField compact label={t('console.cockpit_page.month')} value={month} onChange={setMonth} />
        {app.can('billing.write') && <button className="btn" onClick={() => setEditing(!editing)}><Icon name="edit" />{editing ? t('console.cockpit_page.close_prices') : t('console.cockpit_page.prices_and_budget')}</button>}
      </div>
      {editing && <CostEditor settings={v.settings} currency={v.currency} onSaved={() => { setEditing(false); void qc.invalidateQueries({ queryKey: ['cockpit-costs'] }); say(t('console.cockpit_page.prices_saved')); }} />}
      <Tiles items={[
        { label: t('console.cockpit_page.costs_this_month'), value: m(v.total), note: v.settings.budget !== null ? t('console.cockpit_page.of_budget', { budget: m(v.settings.budget) }) : t('console.cockpit_page.no_budget_set'), tone: over ? 'a' : 'v' },
        { label: t('console.cockpit_page.schools_pay'), value: m(v.revenue), note: t('console.cockpit_page.this_month'), tone: 'g' },
        { label: t('console.cockpit_page.margin'), value: m(v.revenue - v.total), note: t('console.cockpit_page.margin_note'), tone: 'i' },
      ]} />
      {v.unread.length > 0 && <div className="help">{t('console.cockpit_page.unread', { list: v.unread.join(', ') })}</div>}
      {!v.rows.length ? <div><EmptyState scene="costs" onAction={() => app.go('/onboarding/new')} /></div> : (
        <Card title={t('console.cockpit_page.each_school')} chip={<span className="chip">{v.rows.length}</span>} style={{ padding: 0 }}>
          <div className="tbl scroll-x"><div style={{ minWidth: 760 }}>
            <div className="grd th" style={{ '--cols': 'minmax(0,2fr) 120px 120px 120px 110px 110px' } as React.CSSProperties}><span>{t('console.cockpit_page.school')}</span><span>{t('console.cockpit_page.messages')}</span><span>{t('console.cockpit_page.storage')}</span><span>{t('console.cockpit_page.database')}</span><span>{t('console.cockpit_page.pays')}</span><span>{t('console.cockpit_page.margin')}</span></div>
            <div className="lscroll">
              {v.rows.map((r) => (
                <div key={r.schoolId} className="grd rw" style={{ '--cols': 'minmax(0,2fr) 120px 120px 120px 110px 110px' } as React.CSSProperties}>
                  <b style={{ overflowWrap: 'anywhere' }}>{r.name}</b>
                  <span className="num" data-tip={t('console.cockpit_page.n_messages', { n: count(r.messageCount) })}>{m(r.messages)}</span>
                  <span className="num" data-tip={bytes(r.storageBytes)}>{v.settings.storagePerGb ? m(r.storage) : bytes(r.storageBytes)}</span>
                  <span className="num" data-tip={bytes(r.databaseBytes)}>{v.settings.databasePerGb ? m(r.database) : bytes(r.databaseBytes)}</span>
                  <span className="num">{m(r.revenue)}</span>
                  <b className="num" style={{ color: r.margin < 0 ? 'var(--bad-i)' : undefined }}>{m(r.margin)}</b>
                </div>
              ))}
            </div>
          </div></div>
        </Card>
      )}
      {v.platform.length > 0 && (
        <Card title={t('console.cockpit_page.for_every_school')}>
          {v.platform.map((p, i) => <div key={i} className="kv"><span style={{ overflowWrap: 'anywhere' }}>{p.label}</span><b className="num">{m(p.amount)}</b></div>)}
        </Card>
      )}
    </>
  );
}

function CostEditor({ settings, currency, onSaved }: { settings: CostSettings; currency: string; onSaved: () => void }) {
  const app = useApp();
  const shake = useShake();
  const [f, setF] = useState({ budget: settings.budget === null ? '' : String(settings.budget), storage: String(settings.storagePerGb), database: String(settings.databasePerGb), platform: settings.platform.map((p) => ({ label: p.label, amount: String(p.amount) })) });
  const [err, setErr] = useState<Record<string, string>>({});
  useUnsaved(JSON.stringify(f) !== JSON.stringify({ budget: settings.budget === null ? '' : String(settings.budget), storage: String(settings.storagePerGb), database: String(settings.databasePerGb), platform: settings.platform.map((p) => ({ label: p.label, amount: String(p.amount) })) }));
  const save = useMutation({
    mutationFn: () => app.api.cockpit.setCosts({ budget: f.budget === '' ? null : Number(f.budget), storagePerGb: Number(f.storage || 0), databasePerGb: Number(f.database || 0), platform: f.platform.filter((p) => p.label.trim()).map((p) => ({ label: p.label.trim(), amount: Number(p.amount || 0) })) }),
    onSuccess: onSaved,
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  // Rows with no name are left out of what is sent, so a row's place there is its place among the named ones.
  const rowErr = (i: number, k: string) => (f.platform[i]!.label.trim() ? err[`platform.${f.platform.slice(0, i).filter((p) => p.label.trim()).length}.${k}`] : undefined);
  return (
    <div className={`card s12 rise ${shake.cls}`}>
      <div className="ch"><h2>{t('console.cockpit_page.prices_and_budget')}</h2><span className="chip">{currency}</span></div>
      <div className="help" style={{ marginTop: 0 }}>{t('console.cockpit_page.prices_help')}</div>
      <div className="two">
        <NumberField label={t('console.cockpit_page.storage_per_gb')} value={f.storage} error={err.storagePerGb} onChange={(storage) => setF({ ...f, storage })} min={0} decimals placeholder={t('console.cockpit_page.per_gb_example')} />
        <NumberField label={t('console.cockpit_page.database_per_gb')} value={f.database} error={err.databasePerGb} onChange={(database) => setF({ ...f, database })} min={0} decimals placeholder={t('console.cockpit_page.per_gb_example')} />
      </div>
      <NumberField label={t('console.cockpit_page.monthly_budget')} value={f.budget} error={err.budget} onChange={(budget) => setF({ ...f, budget })} min={0} decimals placeholder={t('console.cockpit_page.amount_example')} hint={t('console.cockpit_page.monthly_budget_hint')} />
      <div className="lbl" style={{ margin: '8px 0' }}>{t('console.cockpit_page.for_every_school')}</div>
      {f.platform.map((p, i) => (
        <div key={i} className="frow" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr) auto', marginBottom: 12 }}>
          <Field label={t('console.cockpit_page.what')} value={p.label} error={rowErr(i, 'label')} onChange={(label) => setF({ ...f, platform: f.platform.map((x, j) => (j === i ? { ...x, label } : x)) })} maxLength={60} placeholder={t('console.cockpit_page.what_example')} />
          <NumberField label={t('console.cockpit_page.a_month')} value={p.amount} error={rowErr(i, 'amount')} onChange={(amount) => setF({ ...f, platform: f.platform.map((x, j) => (j === i ? { ...x, amount } : x)) })} min={0} decimals placeholder={t('console.cockpit_page.amount_example')} />
          <button className="btn" onClick={() => setF({ ...f, platform: f.platform.filter((_, j) => j !== i) })}>{t('console.cockpit_page.take_off')}</button>
        </div>
      ))}
      <div className="tgrow" style={{ marginTop: 8 }}>
        {f.platform.length < 30 && <button className="btn sm" onClick={() => setF({ ...f, platform: [...f.platform, { label: '', amount: '' }] })}><Icon name="plus" />{t('console.cockpit_page.add_a_cost')}</button>}
      </div>
      <FormError err={err} />
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}><button className="btn pri" disabled={save.isPending} onClick={() => save.mutate()}>{t('console.cockpit_page.save')}</button></div>
    </div>
  );
}

const STATE_TONE: Record<SchoolHealthRow['state'], string> = { good: 'g', watch: 'a', risk: 'c', settling: 'v', paused: 'n', unreadable: 'n' };
function SchoolHealth() {
  const app = useApp();
  const [fresh, setFresh] = useState(false);
  const q = useQuery({ queryKey: ['cockpit-health', fresh], queryFn: () => app.api.cockpit.health(fresh) });
  useEffect(() => { if (fresh && q.data) setFresh(false); }, [fresh, q.data]);
  const rows = q.data;
  if (!rows) return <Loading q={q} />;
  if (!rows.length) return <div><EmptyState scene="schoolhealth" onAction={() => app.go('/onboarding/new')} /></div>;
  const WORD: Record<SchoolHealthRow['state'], string> = { good: t('console.cockpit_page.good'), watch: t('console.cockpit_page.watch'), risk: t('console.cockpit_page.at_risk'), settling: t('console.cockpit_page.settling_in'), paused: t('console.cockpit_page.paused'), unreadable: t('console.cockpit_page.not_answering') };
  return (
    <>
      <Tiles items={[
        { label: t('console.cockpit_page.at_risk'), value: rows.filter((r) => r.state === 'risk').length, note: t('console.cockpit_page.below_45'), tone: 'a' },
        { label: t('console.cockpit_page.watch'), value: rows.filter((r) => r.state === 'watch').length, note: t('console.cockpit_page.45_to_69'), tone: 'v' },
        { label: t('console.cockpit_page.good'), value: rows.filter((r) => r.state === 'good').length, note: t('console.cockpit_page.70_and_over'), tone: 'g' },
      ]} />
      <Card title={t('console.cockpit_page.each_school')} chip={<span className="chip">{rows.length}</span>} style={{ padding: 0 }}>
        <div className="tgrow" style={{ padding: '0 20px 12px', justifyContent: 'space-between' }}>
          <span className="help" style={{ margin: 0 }}>{t('console.cockpit_page.health_help')}</span>
          <button className="btn sm" disabled={q.isFetching} onClick={() => setFresh(true)}><Icon name="refresh" />{t('console.cockpit_page.check_again')}</button>
        </div>
        <div className="lscroll">
          {rows.map((r) => (
            <div key={r.schoolId} className="rw" style={{ display: 'flex', gap: 12, padding: '12px 20px', height: 'auto', minHeight: 64, alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <span style={{ flex: '1 1 260px', minWidth: 0 }}>
                <b style={{ display: 'block', overflowWrap: 'anywhere' }}>{r.name}</b>
                {r.reasons.map((x, i) => <small key={i} style={{ display: 'block', color: 'var(--ink2)' }}>{x}</small>)}
                {r.todo.map((x, i) => <small key={`t${i}`} style={{ display: 'block', color: 'var(--ink3)' }}>→ {x}</small>)}
              </span>
              <span className="tgrow" style={{ gap: 6 }}>
                <span className={`st ${STATE_TONE[r.state]}`}><i></i>{WORD[r.state]}</span>
                {r.score !== null && <b className="num" style={{ font: '700 22px var(--fd)', minWidth: 44, textAlign: 'end' }}>{r.score}</b>}
                <button className="btn sm" onClick={() => app.go(`/schools/${r.schoolId}`)}>{t('console.cockpit_page.open')}</button>
              </span>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

function Summary() {
  const app = useApp();
  const q = useQuery({ queryKey: ['cockpit-summary'], queryFn: app.api.cockpit.summary });
  const s: WeeklySummary | undefined = q.data;
  if (!s) return <Loading q={q} />;
  const m = (n: number) => fmtMoney(n, s.currency);
  const list = (l: string[]) => (l.length ? l.join(', ') : t('console.cockpit_page.none'));
  return (
    <>
      <div className="tgrow" style={{ justifyContent: 'space-between' }}>
        <span className="help" style={{ margin: 0 }}>{t('console.cockpit_page.summary_help', { when: when(s.at) })}</span>
      </div>
      <Tiles items={[
        { label: t('console.cockpit_page.recurring_a_month'), value: m(s.mrr), note: s.mrrBefore === null ? t('console.cockpit_page.first_summary') : t('console.cockpit_page.since_last', { change: `${s.mrr >= s.mrrBefore ? '+' : '−'}${m(Math.abs(s.mrr - s.mrrBefore))}` }), tone: 'v' },
        { label: t('console.cockpit_page.paid_this_week'), value: money(s.paidThisWeek), note: t('console.cockpit_page.owed', { owed: money(s.owed) }), tone: 'g' },
        { label: t('console.cockpit_page.waiting_for_a_founder'), value: s.approvals + s.requests, note: t('console.cockpit_page.approvals_requests', { a: s.approvals, r: s.requests }), tone: 'i' },
      ]} />
      <section className="grid cards">
        <Card title={t('console.cockpit_page.schools_this_week')} span="s6">
          <div className="kv"><span>{t('console.cockpit_page.added')}</span><b style={{ overflowWrap: 'anywhere', textAlign: 'end' }}>{list(s.schools.added)}</b></div>
          <div className="kv"><span>{t('console.cockpit_page.went_live')}</span><b style={{ overflowWrap: 'anywhere', textAlign: 'end' }}>{list(s.schools.wentLive)}</b></div>
          <div className="kv"><span>{t('console.cockpit_page.paused')}</span><b style={{ overflowWrap: 'anywhere', textAlign: 'end' }}>{list(s.schools.paused)}</b></div>
          <div className="kv"><span>{t('console.cockpit_page.left')}</span><b style={{ overflowWrap: 'anywhere', textAlign: 'end' }}>{list(s.schools.left)}</b></div>
        </Card>
        <Card title={t('console.cockpit_page.lowest_health')} span="s6">
          {!s.lowest.length ? <EmptyNote icon="info" title={t('console.cockpit_page.none_scored')} body={t('console.cockpit_page.none_scored_body')} />
            : s.lowest.map((l) => <div key={l.name} className="kv"><span style={{ overflowWrap: 'anywhere' }}>{l.name}<br /><small style={{ color: 'var(--ink3)' }}>{l.reason}</small></span><b className="num">{l.score}</b></div>)}
        </Card>
        <Card title={t('console.cockpit_page.the_platform')} span="s6">
          <div className="kv"><span>{t('console.cockpit_page.incidents')}</span><b className="num">{s.incidents}</b></div>
          <div className="kv"><span>{t('console.cockpit_page.new_errors')}</span><b className="num">{s.errors}</b></div>
          <div className="kv"><span>{t('console.cockpit_page.missed_backups')}</span><b className="num" style={{ color: s.missedBackups ? 'var(--bad-i)' : undefined }}>{s.missedBackups}</b></div>
          <div className="kv"><span>{t('console.cockpit_page.failed_drills')}</span><b className="num" style={{ color: s.failedDrills ? 'var(--bad-i)' : undefined }}>{s.failedDrills}</b></div>
        </Card>
        <Card title={t('console.cockpit_page.next_30_days')} span="s6">
          {s.renewals.map((r) => <div key={r.name} className="kv"><span style={{ overflowWrap: 'anywhere' }}>{t('console.cockpit_page.contract_ends', { name: r.name })}</span><b>{r.endsOn}</b></div>)}
          <div className="kv"><span>{t('console.cockpit_page.vault_due')}</span><b className="num">{s.vaultDue}</b></div>
          {s.renewals.length === 0 && <EmptyNote icon="calendar" title={t('console.cockpit_page.no_contract_ends')} />}
        </Card>
      </section>
      <div className="help">{t('console.cockpit_page.weekly_email')}</div>
    </>
  );
}
