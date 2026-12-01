import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HttpError } from '@tangent/api-client';
import { fmtMoney, type CostSettings, type CostsView, type OwedView, type RevenueView, type SchoolHealthRow, type Split, type WeeklySummary } from '@tangent/contracts';
import { EmptyCard, EmptyNote, EmptyState, Field, Icon, MonthField, NumberField, Skeleton, t, useShake, useUnsaved } from '@tangent/web-ui';
import { Card, Page, Tiles, useToast } from '../../app/Page';
import { useApp } from '../../app/context';
import { count, when } from '../../app/format';
import { url } from '../../app/base';
import { usePageTabs } from '../../app/tabs';

type Say = (text: string, tone?: 'ok' | 'bad') => void;
const pct = (n: number) => `${Math.round(n * 10) / 10}%`;
const bytes = (n: number) => (n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : n < 1024 ** 3 ? `${Math.round(n / 1024 ** 2)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);
const money = (l: { currency: string; amount: number }[]) => (l.length ? l.map((x) => fmtMoney(x.amount, x.currency)).join(' + ') : '–');

/**
 * The founders' cockpit: money coming in and owed, what each school costs and how each one uses Tangent, and the weekly
 * summary. Totals are in Tangent's price-list currency at each contract's rate; a school without a rate is shown apart.
 */
export function CockpitPage() {
  const app = useApp();
  const { tab, tabs } = usePageTabs('/cockpit');
  const { toast, say } = useToast();
  if (!app.can('billing.read')) {
    return (
      <Page title={t('console.cockpit_page.cockpit')} sub={t('console.cockpit_page.sub')}>
        <div><EmptyCard title={t('console.cockpit_page.cockpit')} chip={{ text: t('console.cockpit_page.not_for_your_role'), tone: 'a' }} icon="lock" heading={t('console.cockpit_page.for_founders_and_finance')} body={t('console.cockpit_page.ask_a_super_admin')} /></div>
      </Page>
    );
  }
  return (
    <Page title={t('console.cockpit_page.cockpit')} sub={t('console.cockpit_page.sub')} toast={toast} tabs={tabs}>
      {tab === 'revenue' && <Revenue />}
      {tab === 'owed' && <Owed />}
      {tab === 'costs' && <Costs say={say} />}
      {tab === 'health' && <SchoolHealth />}
      {tab === 'summary' && <Summary say={say} />}
    </Page>
  );
}

function Loading({ q }: { q: { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown } }) {
  if (q.isLoading) return <Skeleton kind="rows" rows={5} />;
  if (q.isError) return <EmptyCard error title={t('console.cockpit_page.cockpit')} chip={{ text: t('console.cockpit_page.couldn_t_load'), tone: 'c' }} icon="warning" heading={t('console.cockpit_page.that_didn_t_load')} body={(q.error as Error).message} actions={<button className="btn pri" onClick={() => void q.refetch()}>{t('console.cockpit_page.try_again')}</button>} />;
  return null;
}

function Bars({ rows, cur, empty }: { rows: Split[]; cur: string; empty?: [string, string] }) {
  const max = Math.max(1, ...rows.map((r) => r.amount));
  if (!rows.length) return <EmptyNote icon="info" title={empty?.[0] ?? t('console.cockpit_page.nothing_to_split')} body={empty?.[1] ?? t('console.cockpit_page.nothing_to_split_body')} />;
  return <>{rows.map((r) => (
    <div key={r.key} data-tip={`${r.label}\n${fmtMoney(r.amount, cur)} · ${t('console.cockpit_page.n_schools', { n: r.schools })}`}>
      <div className="kv" style={{ border: 0, padding: '6px 0 0', marginBottom: 6 }}><span style={{ overflowWrap: 'anywhere' }}>{r.label}</span><b className="num">{fmtMoney(r.amount, cur)}</b></div>
      <div className="bar"><i style={{ width: `${Math.max(2, (r.amount / max) * 100)}%` }}></i></div>
    </div>
  ))}</>;
}

function Revenue() {
  const app = useApp();
  const q = useQuery({ queryKey: ['cockpit-revenue'], queryFn: app.api.cockpit.revenue });
  const v: RevenueView | undefined = q.data;
  if (!v) return <Loading q={q} />;
  const m = (n: number) => fmtMoney(n, v.currency);
  if (!v.paying && !v.trials.length && !v.apart.length) return <div><EmptyState scene="revenue" onAction={() => app.go('/onboarding/new')} /></div>;
  const c = v.change;
  return (
    <>
      <Tiles items={[
        { label: t('console.cockpit_page.recurring_a_month'), value: m(v.mrr), note: t('console.cockpit_page.paying_schools', { n: v.paying }), tone: 'v' },
        { label: t('console.cockpit_page.a_year'), value: m(v.arr), note: t('console.cockpit_page.at_todays_numbers'), tone: 'g' },
        { label: t('console.cockpit_page.kept'), value: v.kept === null ? '–' : pct(v.kept), note: v.kept === null ? t('console.cockpit_page.kept_needs_a_year') : t('console.cockpit_page.kept_note'), tone: 'i' },
      ]} />
      <section className="grid cards">
        <Card title={t('console.cockpit_page.what_changed')} chip={c ? <span className="chip">{c.previous} → {c.period}</span> : undefined} span="s6">
          {!c ? <EmptyNote icon="info" title={t('console.cockpit_page.two_months_needed')} body={t('console.cockpit_page.two_months_needed_body')} /> : <>
            <div className="kv">{t('console.cockpit_page.new_schools')}<b className="num" style={{ color: 'var(--g)' }}>+{m(c.added)}</b></div>
            <div className="kv">{t('console.cockpit_page.schools_that_grew')}<b className="num" style={{ color: 'var(--g)' }}>+{m(c.grew)}</b></div>
            <div className="kv">{t('console.cockpit_page.schools_that_shrank')}<b className="num" style={{ color: 'var(--cD)' }}>−{m(c.shrank)}</b></div>
            <div className="kv">{t('console.cockpit_page.schools_that_left')}<b className="num" style={{ color: 'var(--cD)' }}>−{m(c.left)}</b></div>
            <div className="kv"><b style={{ color: 'var(--ink)' }}>{t('console.cockpit_page.net')}</b><b className="num">{c.net >= 0 ? '+' : '−'}{m(Math.abs(c.net))}</b></div>
          </>}
        </Card>
        <Card title={t('console.cockpit_page.next_three_months')} span="s6">
          {v.forecast.map((f) => <div key={f.month} className="kv"><span>{f.month}</span><span style={{ textAlign: 'end' }}><b className="num">{m(f.steady)}</b>{f.withTrials !== f.steady && <><br /><small style={{ color: 'var(--ink3)' }}>{t('console.cockpit_page.with_trials', { amount: m(f.withTrials) })}</small></>}</span></div>)}
          <div className="help">{t('console.cockpit_page.forecast_help')}</div>
        </Card>
        <Card title={t('console.cockpit_page.by_plan')} span="s6"><Bars rows={v.byPlan} cur={v.currency} /></Card>
        <Card title={t('console.cockpit_page.modules_added')} span="s6"><Bars rows={v.byModule} cur={v.currency} empty={[t('console.cockpit_page.nothing_added_on_top'), t('console.cockpit_page.nothing_added_on_top_body')]} /></Card>
        <Card title={t('console.cockpit_page.by_country')} span="s6"><Bars rows={v.byCountry} cur={v.currency} /></Card>
        <Card title={t('console.cockpit_page.largest_schools')} span="s6">
          {!v.top.length ? <EmptyNote icon="info" title={t('console.cockpit_page.no_paying_school')} body={t('console.cockpit_page.no_paying_school_body')} />
            : v.top.map((s) => <div key={s.schoolId} className="kv"><a href={url(`/schools/${s.schoolId}`)} onClick={(e) => { e.preventDefault(); app.go(`/schools/${s.schoolId}`); }} style={{ color: 'inherit', fontWeight: 700, overflowWrap: 'anywhere' }}>{s.name}</a><b className="num">{m(s.amount)}</b></div>)}
        </Card>
        <Card title={t('console.cockpit_page.in_their_trial')} chip={<span className="chip">{v.trials.length}</span>} span="s6">
          {!v.trials.length ? <EmptyNote icon="info" title={t('console.cockpit_page.no_trial')} body={t('console.cockpit_page.no_trial_body')} />
            : v.trials.map((s) => <div key={s.schoolId} className="kv"><span style={{ overflowWrap: 'anywhere' }}>{s.name}<br /><small style={{ color: 'var(--ink3)' }}>{t('console.cockpit_page.until', { day: s.until })}</small></span><b className="num">{m(s.wouldPay)}</b></div>)}
        </Card>
        <Card title={t('console.cockpit_page.by_currency')} span="s6">
          {v.byCurrency.map((x) => <div key={x.currency} className="kv"><span>{x.currency} · {t('console.cockpit_page.n_schools', { n: x.schools })}</span><b className="num">{fmtMoney(x.amount, x.currency)}</b></div>)}
          {v.apart.length > 0 && <><div className="help">{t('console.cockpit_page.apart_help')}</div>{v.apart.map((x) => <div key={x.schoolId} className="kv"><span style={{ overflowWrap: 'anywhere' }}>{x.name}</span><b className="num">{x.amount ? fmtMoney(x.amount, x.currency) : t('console.cockpit_page.not_priced')}</b></div>)}</>}
          {!v.byCurrency.length && !v.apart.length && <EmptyNote icon="info" title={t('console.cockpit_page.no_paying_school')} body={t('console.cockpit_page.no_paying_school_body')} />}
        </Card>
      </section>
    </>
  );
}

function Owed() {
  const app = useApp();
  const q = useQuery({ queryKey: ['cockpit-owed'], queryFn: app.api.cockpit.owed });
  const v: OwedView | undefined = q.data;
  if (!v) return <Loading q={q} />;
  if (!v.rows.length && !v.credits.length) return <div><EmptyState scene="owed" onAction={() => app.go('/billing')} /></div>;
  const STAGE: Record<string, string> = { before3: t('console.cockpit_page.stage_before'), after3: t('console.cockpit_page.stage_after3'), after10: t('console.cockpit_page.stage_after10'), call20: t('console.cockpit_page.stage_call') };
  return (
    <>
      {v.buckets.map((b) => (
        <section key={b.currency} className="grid">
          {[[t('console.cockpit_page.not_due_yet'), b.notDue, 'v'], [t('console.cockpit_page.up_to_30_days_late'), b.upTo30, 'a'], [t('console.cockpit_page.31_to_60_days_late'), b.upTo60, 'a'], [t('console.cockpit_page.over_60_days_late'), b.over60, 'i']].map(([label, amount, tone]) => (
            <div key={String(label)} className={`tile t-${tone} s3 rise`}><span className="lbl">{label}</span><div className="fd" style={{ fontSize: 28, letterSpacing: '-.04em', marginTop: 8 }}>{fmtMoney(Number(amount), b.currency)}</div><div style={{ opacity: .75, font: '600 13px var(--fb)' }}>{b.currency}</div></div>
          ))}
        </section>
      ))}
      <Card title={t('console.cockpit_page.still_to_pay')} chip={<span className="chip">{v.rows.length}</span>} style={{ padding: 0 }}>
        {!v.rows.length ? <div style={{ padding: '0 20px 20px' }}><EmptyNote icon="checkCircle" title={t('console.cockpit_page.nothing_owed')} body={t('console.cockpit_page.nothing_owed_body')} /></div> : (
          <div className="lscroll">
            {v.rows.map((r) => (
              <div key={r.invoiceId} className="rw" style={{ display: 'flex', gap: 12, padding: '10px 20px', height: 'auto', minHeight: 64, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ flex: '1 1 220px', minWidth: 0 }}><b style={{ display: 'block', overflowWrap: 'anywhere' }}>{r.schoolName} · {r.period}</b>
                  <small style={{ color: 'var(--ink3)' }}>{[r.paid ? t('console.cockpit_page.paid_of', { paid: fmtMoney(r.paid, r.currency), amount: fmtMoney(r.amount, r.currency) }) : '', r.reminders.length ? t('console.cockpit_page.reminded', { list: r.reminders.map((x) => STAGE[x.stage] ?? x.stage).join(', ') }) : ''].filter(Boolean).join(' · ') || t('console.cockpit_page.due_on', { day: r.dueOn })}</small></span>
                <span className="tgrow" style={{ gap: 6 }}>
                  {r.dispute && <span className="chip a" data-tip={r.dispute}>{t('console.cockpit_page.disputed')}</span>}
                  <span className={`chip ${r.late > 30 ? 'c' : r.late > 0 ? 'a' : 'v'}`}>{r.late > 0 ? t('console.cockpit_page.days_late', { n: r.late }) : r.late === 0 ? t('console.cockpit_page.due_today') : t('console.cockpit_page.due_in', { n: -r.late })}</span>
                  <b className="num" style={{ minWidth: 100, textAlign: 'end' }}>{fmtMoney(r.left, r.currency)}</b>
                  <button className="btn sm" onClick={() => app.go(`/billing?school=${r.schoolId}`)}>{t('console.cockpit_page.open')}</button>
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
      {v.credits.length > 0 && (
        <Card title={t('console.cockpit_page.paid_more_than_invoiced')} chip={<span className="chip a">{v.credits.length}</span>}>
          <div className="help" style={{ marginTop: 0 }}>{t('console.cockpit_page.credit_help')}</div>
          {v.credits.map((c) => <div key={`${c.schoolId}${c.currency}`} className="kv"><span style={{ overflowWrap: 'anywhere' }}>{c.name}</span><b className="num">{fmtMoney(c.amount, c.currency)}</b></div>)}
        </Card>
      )}
    </>
  );
}

function Costs({ say }: { say: Say }) {
  const app = useApp();
  const qc = useQueryClient();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const q = useQuery({ queryKey: ['cockpit-costs', month], queryFn: () => app.api.cockpit.costs(month) });
  const v: CostsView | undefined = q.data;
  const [editing, setEditing] = useState(false);
  if (!v) return <Loading q={q} />;
  const m = (n: number) => fmtMoney(n, v.currency);
  const over = v.settings.budget !== null && v.total > v.settings.budget;
  return (
    <>
      <div className="tgrow" style={{ justifyContent: 'space-between' }}>
        <MonthField label={t('console.cockpit_page.month')} value={month} onChange={setMonth} />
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
                  <b className="num" style={{ color: r.margin < 0 ? 'var(--cD)' : undefined }}>{m(r.margin)}</b>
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
  const [err, setErr] = useState('');
  useUnsaved(JSON.stringify(f) !== JSON.stringify({ budget: settings.budget === null ? '' : String(settings.budget), storage: String(settings.storagePerGb), database: String(settings.databasePerGb), platform: settings.platform.map((p) => ({ label: p.label, amount: String(p.amount) })) }));
  const save = useMutation({
    mutationFn: () => app.api.cockpit.setCosts({ budget: f.budget === '' ? null : Number(f.budget), storagePerGb: Number(f.storage || 0), databasePerGb: Number(f.database || 0), platform: f.platform.filter((p) => p.label.trim()).map((p) => ({ label: p.label.trim(), amount: Number(p.amount || 0) })) }),
    onSuccess: onSaved,
    onError: (e) => { setErr(e instanceof HttpError && Object.keys(e.fields).length ? Object.values(e.fields)[0]! : (e as Error).message); shake.hit(); },
  });
  return (
    <div className={`card s12 rise ${shake.cls}`}>
      <div className="ch"><h2>{t('console.cockpit_page.prices_and_budget')}</h2><span className="chip">{currency}</span></div>
      <div className="help" style={{ marginTop: 0 }}>{t('console.cockpit_page.prices_help')}</div>
      <div className="two">
        <NumberField label={t('console.cockpit_page.storage_per_gb')} value={f.storage} onChange={(storage) => setF({ ...f, storage })} min={0} decimals placeholder={t('console.cockpit_page.per_gb_example')} />
        <NumberField label={t('console.cockpit_page.database_per_gb')} value={f.database} onChange={(database) => setF({ ...f, database })} min={0} decimals placeholder={t('console.cockpit_page.per_gb_example')} />
      </div>
      <NumberField label={t('console.cockpit_page.monthly_budget')} value={f.budget} onChange={(budget) => setF({ ...f, budget })} min={0} decimals placeholder={t('console.cockpit_page.amount_example')} hint={t('console.cockpit_page.monthly_budget_hint')} />
      <div className="lbl" style={{ margin: '8px 0' }}>{t('console.cockpit_page.for_every_school')}</div>
      {f.platform.map((p, i) => (
        <div key={i} className="two" style={{ alignItems: 'end' }}>
          <Field label={t('console.cockpit_page.what')} value={p.label} onChange={(label) => setF({ ...f, platform: f.platform.map((x, j) => (j === i ? { ...x, label } : x)) })} maxLength={60} placeholder={t('console.cockpit_page.what_example')} />
          <span className="tgrow" style={{ alignItems: 'flex-end' }}><span style={{ flex: 1 }}><NumberField label={t('console.cockpit_page.a_month')} value={p.amount} onChange={(amount) => setF({ ...f, platform: f.platform.map((x, j) => (j === i ? { ...x, amount } : x)) })} min={0} decimals placeholder={t('console.cockpit_page.amount_example')} /></span>
            <button className="btn" onClick={() => setF({ ...f, platform: f.platform.filter((_, j) => j !== i) })}>{t('console.cockpit_page.take_off')}</button></span>
        </div>
      ))}
      <div className="tgrow" style={{ marginTop: 8 }}>
        {f.platform.length < 30 && <button className="btn sm" onClick={() => setF({ ...f, platform: [...f.platform, { label: '', amount: '' }] })}><Icon name="plus" />{t('console.cockpit_page.add_a_cost')}</button>}
      </div>
      {err && <div className="emsg" role="alert">{err}</div>}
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

function Summary({ say }: { say: Say }) {
  const app = useApp();
  const q = useQuery({ queryKey: ['cockpit-summary'], queryFn: app.api.cockpit.summary });
  const send = useMutation({ mutationFn: app.api.cockpit.sendSummary, onSuccess: (r) => say(t('console.cockpit_page.summary_sent', { to: r.to.join(', ') })), onError: (e) => say((e as Error).message, 'bad') });
  const s: WeeklySummary | undefined = q.data;
  if (!s) return <Loading q={q} />;
  const m = (n: number) => fmtMoney(n, s.currency);
  const list = (l: string[]) => (l.length ? l.join(', ') : t('console.cockpit_page.none'));
  return (
    <>
      <div className="tgrow" style={{ justifyContent: 'space-between' }}>
        <span className="help" style={{ margin: 0 }}>{t('console.cockpit_page.summary_help', { when: when(s.at) })}</span>
        <button className="btn" disabled={send.isPending} onClick={() => send.mutate()}><Icon name="mail" />{t('console.cockpit_page.email_it_to_me')}</button>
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
          <div className="kv"><span>{t('console.cockpit_page.missed_backups')}</span><b className="num" style={{ color: s.missedBackups ? 'var(--cD)' : undefined }}>{s.missedBackups}</b></div>
          <div className="kv"><span>{t('console.cockpit_page.failed_drills')}</span><b className="num" style={{ color: s.failedDrills ? 'var(--cD)' : undefined }}>{s.failedDrills}</b></div>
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
