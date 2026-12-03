import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HttpError } from '@tangent/api-client';
import { COUNTRIES, DEAL_STAGES, DEAL_STAGE_LABELS, countryName, fmtMoney, type DealInput, type DealRow, type DealStage, type RenewalRow } from '@tangent/contracts';
import { MODULES, PRICE_CURRENCY } from '@tangent/config-engine';
import { AreaField, Checkbox, DateField, Dialog, EmptyCard, EmptyNote, EmptyState, Field, Icon, NumberField, Select, SelectField, Skeleton, busyFor, confirmFirst, t, useShake } from '@tangent/web-ui';
import { Card, Page, Tiles, useToast } from '../../app/Page';
import { useApp } from '../../app/context';
import { ago } from '../../app/format';
import { usePageTabs } from '../../app/tabs';

const STAGE_TONE: Record<DealStage, string> = { contact: 'n', demo: 'v', proposal: 'v', agreed: 'g', lost: 'c' };
const RENEW_TONE: Record<RenewalRow['state'], string> = { none: 'n', ok: 'g', soon: 'a', notice: 'c', ended: 'c' };
const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const today = () => new Date().toISOString().slice(0, 10);

/** The sales tracker: schools being talked to and their next step, a proposal from the price list, and every contract's renewal. */
export function SalesPage() {
  const app = useApp();
  const qc = useQueryClient();
  const { tab, tabs } = usePageTabs('/sales');
  const { toast, say } = useToast();
  const [editing, setEditing] = useState<DealRow | 'new' | null>(null);
  const [stage, setStage] = useState('');
  const deals = useQuery({ queryKey: ['deals'], queryFn: app.api.sales.deals, enabled: app.can('billing.read') });
  const renewals = useQuery({ queryKey: ['renewals'], queryFn: app.api.sales.renewals, enabled: app.can('billing.read') && tab === 'renewals' });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['deals'] });
  const setUp = useMutation({ mutationFn: (d: DealRow) => app.api.sales.setUp(d.id), onSuccess: (r) => { refresh(); app.go(`/onboarding/new/${r.draftId}`); }, onError: (e) => say((e as Error).message, 'bad') });
  const remove = useMutation({ mutationFn: (d: DealRow) => app.api.sales.remove(d.id), onSuccess: () => { refresh(); say(t('console.sales_page.deal_removed')); }, onError: (e) => say((e as Error).message, 'bad') });
  const canWrite = app.can('billing.write');
  if (!app.can('billing.read')) {
    return (
      <Page title={t('console.sales_page.sales')} sub={t('console.sales_page.sub')}>
        <div><EmptyCard title={t('console.sales_page.sales')} chip={{ text: t('console.sales_page.not_for_your_role'), tone: 'a' }} icon="lock" heading={t('console.sales_page.for_founders_and_finance')} body={t('console.sales_page.ask_a_super_admin')} /></div>
      </Page>
    );
  }
  const all = deals.data ?? [];
  const rows = all.filter((d) => !stage || d.stage === stage);
  const open = all.filter((d) => d.stage !== 'lost' && d.stage !== 'agreed');
  const m = (n: number) => fmtMoney(n, PRICE_CURRENCY);
  return (
    <Page title={t('console.sales_page.sales')} sub={t('console.sales_page.sub')} toast={toast} tabs={tabs} loading={deals.isLoading}
      error={deals.isError ? { message: (deals.error as Error).message, retry: () => void deals.refetch() } : renewals.isError ? { message: (renewals.error as Error).message, retry: () => void renewals.refetch() } : null}
      actions={canWrite && tab === 'deals' ? <button className="btn pri" onClick={() => setEditing('new')}><Icon name="plus" />{t('console.sales_page.add_a_deal')}</button> : undefined}
      overlays={editing && <DealDialog deal={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={(msg) => { setEditing(null); refresh(); say(msg); }} />}>
      {tab === 'deals' && (all.length === 0 ? <div><EmptyState scene="deals" onAction={canWrite ? () => setEditing('new') : undefined} /></div> : <>
        <Tiles items={[
          { label: t('console.sales_page.open_deals'), value: open.length, note: t('console.sales_page.worth_a_year', { amount: m(open.reduce((a, d) => a + d.yearly, 0)) }), tone: 'v' },
          { label: t('console.sales_page.agreed'), value: all.filter((d) => d.stage === 'agreed').length, note: t('console.sales_page.worth_a_year', { amount: m(all.filter((d) => d.stage === 'agreed').reduce((a, d) => a + d.yearly, 0)) }), tone: 'g' },
          { label: t('console.sales_page.next_step_due'), value: open.filter((d) => d.nextOn && d.nextOn <= today()).length, note: t('console.sales_page.today_or_late'), tone: 'a' },
        ]} />
        <Card title={t('console.sales_page.deals')} chip={<span className="chip">{rows.length}</span>} style={{ padding: 0 }}>
          <div className="tgrow" style={{ padding: '0 20px 12px' }}>
            <Select compact aria-label={t('console.sales_page.stage')} value={stage} onChange={setStage} options={[{ value: '', label: t('console.sales_page.every_stage') }, ...DEAL_STAGES.map((s) => ({ value: s, label: DEAL_STAGE_LABELS[s] }))]} />
          </div>
          {rows.length === 0 ? <div style={{ padding: '0 20px 20px' }}><EmptyNote icon="search" title={t('console.sales_page.nothing_at_this_stage')} body={t('console.sales_page.nothing_at_this_stage_body')} /></div> : (
            <div className="lscroll">
              {rows.map((d) => (
                <div key={d.id} className="rw" style={{ display: 'flex', gap: 12, padding: '12px 20px', height: 'auto', minHeight: 64, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ flex: '1 1 260px', minWidth: 0 }}>
                    <b style={{ display: 'block', overflowWrap: 'anywhere' }}>{d.schoolName}{d.students ? ` · ${t('console.sales_page.n_students', { n: d.students })}` : ''}</b>
                    <small style={{ display: 'block', color: 'var(--ink3)', overflowWrap: 'anywhere' }}>{[d.contactName, d.contactEmail, d.country && countryName(d.country), d.source].filter(Boolean).join(' · ')}</small>
                    {d.stage === 'lost' ? <small style={{ display: 'block', color: 'var(--ink2)' }}>{t('console.sales_page.lost_because', { why: d.lostReason })}</small>
                      : d.nextStep && <small style={{ display: 'block', color: d.nextOn && d.nextOn < today() ? 'var(--cD)' : 'var(--ink2)' }}>{t('console.sales_page.next', { step: d.nextStep })}{d.nextOn ? ` · ${d.nextOn}` : ''}</small>}
                  </span>
                  <span className="tgrow" style={{ gap: 6 }}>
                    <span className={`st ${STAGE_TONE[d.stage]}`}><i></i>{DEAL_STAGE_LABELS[d.stage]}</span>
                    {d.yearly > 0 && <b className="num" data-tip={t('console.sales_page.a_month', { amount: m(d.monthly) })}>{t('console.sales_page.a_year', { amount: m(d.yearly) })}</b>}
                    {d.plan && <button className="btn sm" onClick={() => printProposal(d)}><Icon name="print" />{t('console.sales_page.proposal')}</button>}
                    {canWrite && d.stage === 'agreed' && app.can('schools.write') && <button className="btn sm pri" disabled={busyFor(setUp, d)} onClick={() => setUp.mutate(d)}>{d.draftId ? t('console.sales_page.open_the_set_up') : t('console.sales_page.set_it_up')}</button>}
                    {canWrite && <button className="btn sm" onClick={() => setEditing(d)}>{t('console.sales_page.change')}</button>}
                    {canWrite && <button className="btn sm dng" disabled={busyFor(remove, d)} onClick={() => confirmFirst({ title: t('console.sales_page.remove_q'), body: t('console.sales_page.remove_q_body'), yes: t('console.sales_page.remove_q_yes') }, () => remove.mutate(d))}>{t('console.sales_page.remove')}</button>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </>)}
      {tab === 'renewals' && (renewals.isLoading ? <Skeleton kind="rows" rows={4} /> : renewals.isError ? null : !(renewals.data ?? []).length ? <div><EmptyState scene="renewals" onAction={() => app.go('/onboarding/new')} /></div> : (
        <Card title={t('console.sales_page.renewals')} chip={<span className="chip">{t('console.sales_page.n_coming_up', { n: (renewals.data ?? []).filter((r) => r.state === 'soon' || r.state === 'notice').length })}</span>} style={{ padding: 0 }}>
          <div className="help" style={{ padding: '0 20px', margin: '0 0 12px' }}>{t('console.sales_page.renewals_help')}</div>
          <div className="lscroll">
            {renewals.data!.map((r) => (
              <div key={r.schoolId} className="rw" style={{ display: 'flex', gap: 12, padding: '12px 20px', height: 'auto', minHeight: 64, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ flex: '1 1 240px', minWidth: 0 }}>
                  <b style={{ display: 'block', overflowWrap: 'anywhere' }}>{r.name}</b>
                  <small style={{ color: 'var(--ink3)' }}>{r.endsOn ? t('console.sales_page.ends_notice', { ends: r.endsOn, notice: r.noticeBy }) : t('console.sales_page.no_end_date')}</small>
                </span>
                <span className="tgrow" style={{ gap: 6 }}>
                  <span className={`st ${RENEW_TONE[r.state]}`}><i></i>{({ none: t('console.sales_page.no_end_date_set'), ok: t('console.sales_page.days_left', { n: r.daysLeft }), soon: t('console.sales_page.days_left', { n: r.daysLeft }), notice: t('console.sales_page.notice_passed'), ended: t('console.sales_page.ended') } as const)[r.state]}</span>
                  <b className="num">{t('console.sales_page.a_month', { amount: fmtMoney(r.monthly, r.currency) })}</b>
                  <button className="btn sm" onClick={() => app.go(`/schools/${r.schoolId}`)}>{r.endsOn ? t('console.sales_page.open') : t('console.sales_page.set_the_end_date')}</button>
                </span>
              </div>
            ))}
          </div>
        </Card>
      ))}
    </Page>
  );
}

/** The proposal as a plain page in a new tab, to print or save as a PDF from the browser. */
function printProposal(d: DealRow) {
  const w = window.open('', '_blank');
  if (!w) return;
  const m = (n: number) => fmtMoney(n, PRICE_CURRENCY);
  const mods = d.modules.map((k) => MODULES.find((x) => x.key === k)?.name ?? k);
  w.document.write(`<!doctype html><meta charset="utf-8"><title>Proposal · ${esc(d.schoolName)}</title><body style="font:15px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px">
    <h1 style="font-size:22px">Tangent proposal</h1><p>For ${esc(d.schoolName)}${d.contactName ? `<br>Attention: ${esc(d.contactName)}` : ''}<br>Date: ${today()}</p>
    <table style="width:100%;border-collapse:collapse">
      <tr><td style="padding:6px 0;border-bottom:1px solid color-mix(in srgb,currentColor 20%,transparent)">Plan</td><td style="text-align:right;border-bottom:1px solid color-mix(in srgb,currentColor 20%,transparent)">${esc(d.plan)}</td></tr>
      <tr><td style="padding:6px 0;border-bottom:1px solid color-mix(in srgb,currentColor 20%,transparent)">Students</td><td style="text-align:right;border-bottom:1px solid color-mix(in srgb,currentColor 20%,transparent)">${d.students}</td></tr>
      ${mods.length ? `<tr><td style="padding:6px 0;border-bottom:1px solid color-mix(in srgb,currentColor 20%,transparent)">Modules</td><td style="text-align:right;border-bottom:1px solid color-mix(in srgb,currentColor 20%,transparent)">${mods.map(esc).join(', ')}</td></tr>` : ''}
      ${d.discountPct ? `<tr><td style="padding:6px 0;border-bottom:1px solid color-mix(in srgb,currentColor 20%,transparent)">Discount</td><td style="text-align:right;border-bottom:1px solid color-mix(in srgb,currentColor 20%,transparent)">${d.discountPct}%</td></tr>` : ''}
      <tr><td style="padding:10px 0"><b>A year</b></td><td style="text-align:right"><b>${m(d.yearly)}</b></td></tr>
      <tr><td style="padding:4px 0">A month</td><td style="text-align:right">${m(d.monthly)}</td></tr>
    </table><p style="margin-top:24px">Prices are per student for the year, billed monthly by the number of students.</p></body>`);
  w.document.close();
  w.focus();
  w.print();
}

function DealDialog({ deal, onClose, onDone }: { deal: DealRow | null; onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const shake = useShake();
  const plans = useQuery({ queryKey: ['plans'], queryFn: app.api.plans });
  const [f, setF] = useState({
    schoolName: deal?.schoolName ?? '', contactName: deal?.contactName ?? '', contactEmail: deal?.contactEmail ?? '', contactPhone: deal?.contactPhone ?? '', country: deal?.country ?? '', source: deal?.source ?? '',
    students: deal?.students ? String(deal.students) : '', stage: (deal?.stage ?? 'contact') as DealStage, nextStep: deal?.nextStep ?? '', nextOn: deal?.nextOn ?? '', plan: deal?.plan ?? '',
    modules: deal?.modules ?? [] as string[], discountPct: deal?.discountPct ? String(deal.discountPct) : '', notes: deal?.notes ?? '', lostReason: deal?.lostReason ?? '',
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const [twin, setTwin] = useState('');
  const set = (patch: Partial<typeof f>) => { setF((x) => ({ ...x, ...patch })); setErr({}); setTwin(''); };
  const body = (force: boolean): DealInput => ({ ...f, students: Number(f.students || 0), discountPct: Number(f.discountPct || 0), nextOn: f.nextOn || null, force });
  const save = useMutation({
    mutationFn: (force: boolean) => (deal ? app.api.sales.save(deal.id, body(force)) : app.api.sales.create(body(force))),
    onSuccess: () => onDone(deal ? t('console.sales_page.deal_saved') : t('console.sales_page.deal_added')),
    onError: (e) => {
      if (e instanceof HttpError && e.code === 'conflict') { setTwin(e.message); return; }
      setErr(e instanceof HttpError && Object.keys(e.fields).length ? e.fields : { _: (e as Error).message }); shake.hit();
    },
  });
  const plan = plans.data?.find((p) => p.key === f.plan);
  return (
    <Dialog title={deal ? deal.schoolName : t('console.sales_page.add_a_deal')} onClose={onClose} width={640} shake={shake.cls}>
      <div className="stack">
        <div className="two">
          <Field label={t('console.sales_page.school')} value={f.schoolName} onChange={(schoolName) => set({ schoolName })} error={err.schoolName} maxLength={120} placeholder={t('console.sales_page.school_example')} />
          <SelectField label={t('console.sales_page.stage')} value={f.stage} onChange={(s) => set({ stage: s as DealStage })} options={DEAL_STAGES.map((s) => ({ value: s, label: DEAL_STAGE_LABELS[s] }))} />
        </div>
        {f.stage === 'lost' && <AreaField rows={2} label={t('console.sales_page.why_lost')} value={f.lostReason} onChange={(lostReason) => set({ lostReason })} error={err.lostReason} maxLength={300} placeholder={t('console.sales_page.why_lost_example')} />}
        <div className="two">
          <Field label={t('console.sales_page.contact')} value={f.contactName} onChange={(contactName) => set({ contactName })} maxLength={80} placeholder={t('console.sales_page.contact_example')} />
          <Field type="email" label={t('console.sales_page.email')} value={f.contactEmail} onChange={(contactEmail) => set({ contactEmail })} error={err.contactEmail} maxLength={160} placeholder={t('console.sales_page.email_example')} />
        </div>
        <div className="two">
          <Field type="tel" label={t('console.sales_page.phone')} value={f.contactPhone} onChange={(contactPhone) => set({ contactPhone })} maxLength={24} placeholder={t('console.sales_page.phone_example')} />
          <SelectField label={t('console.sales_page.country')} value={f.country} onChange={(country) => set({ country })} options={[{ value: '', label: t('console.sales_page.not_known_yet') }, ...COUNTRIES.map((c) => ({ value: c, label: countryName(c) })).sort((a, b) => a.label.localeCompare(b.label))]} />
        </div>
        <div className="two">
          <Field label={t('console.sales_page.where_from')} value={f.source} onChange={(source) => set({ source })} maxLength={60} placeholder={t('console.sales_page.where_from_example')} />
          <NumberField label={t('console.sales_page.students')} value={f.students} onChange={(students) => set({ students })} min={0} max={100000} error={err.students} />
        </div>
        <div className="two">
          <Field label={t('console.sales_page.next_step')} value={f.nextStep} onChange={(nextStep) => set({ nextStep })} maxLength={200} placeholder={t('console.sales_page.next_step_example')} />
          <DateField label={t('console.sales_page.by_when')} value={f.nextOn} onChange={(nextOn) => set({ nextOn })} error={err.nextOn} />
        </div>
        <div className="lbl" style={{ margin: '4px 0 0' }}>{t('console.sales_page.proposal')}</div>
        <div className="two">
          <SelectField label={t('console.sales_page.plan')} value={f.plan} onChange={(p) => set({ plan: p })} options={[{ value: '', label: t('console.sales_page.no_plan_yet') }, ...(plans.data ?? []).map((p) => ({ value: p.key, label: p.name }))]} />
          <NumberField label={t('console.sales_page.discount')} value={f.discountPct} onChange={(discountPct) => set({ discountPct })} min={0} max={100} decimals error={err.discountPct} />
        </div>
        {plan && (
          <div className="tgrow" role="group" aria-label={t('console.sales_page.modules_on_top')}>
            {MODULES.filter((x) => !x.core && x.state !== 'planned' && !plan.modules.includes(x.key)).map((x) => <Checkbox key={x.key} checked={f.modules.includes(x.key)} onChange={(on) => set({ modules: on ? [...f.modules, x.key] : f.modules.filter((k) => k !== x.key) })} label={x.name} />)}
          </div>
        )}
        <AreaField label={t('console.sales_page.notes')} value={f.notes} onChange={(notes) => set({ notes })} rows={3} maxLength={5000} placeholder={t('console.sales_page.notes_example')} />
        {deal && <div className="help">{t('console.sales_page.added_by', { by: deal.createdBy, ago: ago(deal.createdAt) })}</div>}
        {twin && <div className="emsg" role="alert">{twin}</div>}
        {err._ && <div className="emsg" role="alert">{err._}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn" onClick={onClose}>{t('console.sales_page.cancel')}</button>
          {twin ? <button className="btn pri" disabled={save.isPending} onClick={() => save.mutate(true)}>{t('console.sales_page.save_anyway')}</button>
            : <button className="btn pri" disabled={save.isPending} onClick={() => save.mutate(false)}>{t('console.sales_page.save')}</button>}
        </div>
      </div>
    </Dialog>
  );
}
