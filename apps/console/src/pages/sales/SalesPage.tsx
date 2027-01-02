import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HttpError } from '@tangent/api-client';
import { COUNTRIES, DEAL_STAGES, DEAL_STAGE_LABELS, countryName, fmtDate, fmtMoney, fmtNumber, schoolToday, type DealInput, type DealRow, type DealStage, type RenewalRow } from '@tangent/contracts';
import { MODULES, PRICE_CURRENCY } from '@tangent/config-engine';
import { AreaField, Board, Checkbox, DateField, Dialog, EmptyCard, EmptyNote, EmptyState, Field, Icon, NotYet, NumberField, Select, SelectField, busyFor, confirmFirst, printDoc, t, useGoing, useShake, FormError, problem } from '@tangent/web-ui';
import { Page, useToast } from '../../app/Page';
import { url } from '../../app/base';
import { useApp } from '../../app/context';
import { ago } from '../../app/format';
import { usePageTabs } from '../../app/tabs';

const daysFrom = (day: string) => Math.round((Date.parse(day) - Date.parse(schoolToday())) / 86_400_000);
/** The stages a deal moves through on the board; a lost deal leaves it. */
const LANES = DEAL_STAGES.filter((s) => s !== 'lost');
/** What a stage is, in a few words under its name. */
const ABOUT = { contact: 'console.sales_page.about_contact', demo: 'console.sales_page.about_demo', proposal: 'console.sales_page.about_proposal', agreed: 'console.sales_page.about_agreed' } as const;

/** The day of a next step: how late it is, today, or the date. */
function when(day: string): string {
  const n = daysFrom(day);
  return n === 0 ? t('console.sales_page.today') : n === -1 ? t('console.sales_page.yesterday') : n < 0 ? t('console.sales_page.days_late', { n: -n }) : fmtDate(day, 'day');
}
const isDue = (d: DealRow) => d.stage !== 'lost' && !!d.nextOn && daysFrom(d.nextOn) <= 0;
const isLate = (d: DealRow) => isDue(d) && daysFrom(d.nextOn!) < 0;
/** Agreed, and nobody has started setting the school up. */
const waits = (d: DealRow) => d.stage === 'agreed' && !d.draftId && !d.renews;

/** The sales tracker: schools being talked to on a board by stage, with their next step, a proposal from the price list, and every contract's renewal. */
export function SalesPage() {
  const app = useApp();
  const qc = useQueryClient();
  const deals = useQuery({ queryKey: ['deals'], queryFn: app.api.sales.deals, enabled: app.can('billing.read') });
  const renewals = useQuery({ queryKey: ['renewals'], queryFn: app.api.sales.renewals, enabled: app.can('billing.read') });
  // A card is drawn in its new stage while the move is saved, and while it is asked why a deal was lost.
  const { going, put, back } = useGoing<DealStage>();
  const all = (deals.data ?? []).map((d) => (going[d.id] ? { ...d, stage: going[d.id]! } : d));
  const open = all.filter((d) => d.stage !== 'lost' && d.stage !== 'agreed');
  const { tab, tabs } = usePageTabs('/sales', { deals: all.length ? open.length : undefined, renewals: renewals.data?.filter((r) => r.state === 'soon' || r.state === 'notice').length });
  const { toast, say } = useToast();
  /** What is open: a deal, a new one (with what is known of it), or why one was lost. */
  const [dlg, setDlg] = useState<{ deal?: DealRow; start?: Partial<DealInput>; lost?: boolean } | null>(null);
  const [find, setFind] = useState('');
  const [country, setCountry] = useState('');
  const [plan, setPlan] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [lostOpen, setLostOpen] = useState(false);
  const plans = useQuery({ queryKey: ['plans'], queryFn: app.api.plans, enabled: app.can('billing.read') });
  const renew = (schoolId: string, schoolName: string) => setDlg({ start: { renews: schoolId, schoolName, source: t('console.sales_page.renewal') } });
  // Arrived from the cockpit: open the renewal deal, or start one for the school whose contract ends.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !deals.data) return;
    const q = new URLSearchParams(location.search);
    const id = q.get('deal'), school = q.get('renew');
    if (id) { const d = deals.data.find((x) => x.id === id); if (d) setDlg({ deal: d }); }
    else if (school) { if (!renewals.data) return; renew(school, renewals.data.find((x) => x.schoolId === school)?.name ?? ''); }
    asked.current = true;
  }, [deals.data, renewals.data]);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['deals'] });
  /** The answer goes on the board at once, before the list is asked for again: a card never shows the stage it left. */
  const saved = (d: DealRow) => { qc.setQueryData<DealRow[]>(['deals'], (l) => l?.map((x) => (x.id === d.id ? d : x))); refresh(); };
  const moved = (d: DealRow) => { saved(d); say(t('console.sales_page.moved_to', { name: d.schoolName, stage: DEAL_STAGE_LABELS[d.stage] })); };
  /** A move saves the whole deal, so it starts from what the deal is now: someone may have changed it since this page loaded. */
  const change = async (d: DealRow, to: Partial<DealInput>) => app.api.sales.save(d.id, { ...((await qc.fetchQuery({ queryKey: ['deals'], queryFn: app.api.sales.deals, staleTime: 0 })).find((x) => x.id === d.id) ?? d), ...to });
  const move = useMutation({ mutationFn: (v: { d: DealRow; stage: DealStage }) => change(v.d, { stage: v.stage }), onSuccess: moved, onError: (e) => say((e as Error).message, 'bad'), onSettled: (_r, _e, v) => back(v.d.id, v.stage) });
  const act = (d: DealRow, stage: DealStage) => { put(d.id, stage); if (stage === 'lost') setDlg({ deal: d, lost: true }); else move.mutate({ d, stage }); };
  const shut = () => { if (dlg?.lost) back(dlg.deal!.id, 'lost'); setDlg(null); };
  const setUp = useMutation({ mutationFn: (d: DealRow) => app.api.sales.setUp(d.id), onSuccess: (r) => { refresh(); app.go(`/onboarding/new/${r.draftId}`); }, onError: (e) => say((e as Error).message, 'bad') });
  const canWrite = app.can('billing.write');
  if (!app.can('billing.read')) {
    return (
      <Page title={t('console.sales_page.sales')} sub={t('console.sales_page.sub')}>
        <div><EmptyCard title={t('console.sales_page.sales')} chip={{ text: t('console.sales_page.not_for_your_role'), tone: 'a' }} icon="lock" heading={t('console.sales_page.for_founders_and_finance')} body={t('console.sales_page.ask_a_super_admin')} /></div>
      </Page>
    );
  }
  const m = (n: number) => fmtMoney(n, PRICE_CURRENCY);
  const worth = (l: DealRow[]) => m(l.reduce((a, d) => a + d.yearly, 0));
  const words = find.trim().toLowerCase();
  const found = all.filter((d) => (!words || [d.schoolName, d.contactName, d.contactEmail, d.contactPhone].some((x) => x.toLowerCase().includes(words))) && (!country || d.country === country) && (!plan || d.plan === plan));
  const due = found.filter(isDue).length;
  const shown = dueOnly ? found.filter(isDue) : found;
  const lost = all.filter((d) => d.stage === 'lost').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const countries = [...new Set(all.map((d) => d.country).filter(Boolean))];
  return (
    <Page title={t('console.sales_page.sales')} toast={toast} tabs={tabs} loading={deals.isLoading && !deals.data}
      sub={tab === 'renewals' ? t('console.sales_page.renewals_sub') : open.length ? t('console.sales_page.open_worth', { n: open.length, amount: worth(open) }) : t('console.sales_page.sub')}
      error={deals.isError && !deals.data ? { message: (deals.error as Error).message, retry: () => void deals.refetch() } : null}
      actions={tab === 'deals' && <>{lost.length > 0 && <button type="button" className="btn" onClick={() => setLostOpen(true)}>{t('console.sales_page.lost_n', { n: lost.length })}</button>}
        {canWrite && <button type="button" className="btn pri" onClick={() => setDlg({})}><Icon name="plus" />{t('console.sales_page.add_a_deal')}</button>}</>}
      overlays={<>
        {dlg && !dlg.lost && <DealDialog deal={dlg.deal} start={dlg.start} onClose={shut} onDone={(msg, d) => { if (d) saved(d); else refresh(); shut(); say(msg); }} />}
        {dlg?.lost && <LostDialog deal={dlg.deal!} run={async (lostReason) => moved(await change(dlg.deal!, { stage: 'lost', lostReason }))} onClose={shut} />}
        {lostOpen && <Dialog title={t('console.sales_page.lost_n', { n: lost.length })} onClose={() => setLostOpen(false)} width={560}>
          <div className="rows lscroll">{lost.map((d) => <div key={d.id} className="row"><span className="grow"><b>{d.schoolName}</b><small>{d.lostReason}</small></span><button type="button" className="btn sm" onClick={() => { setLostOpen(false); setDlg({ deal: d }); }}>{t('console.sales_page.open')}</button></div>)}</div>
        </Dialog>}
      </>}>
      {tab === 'deals' && (all.length === 0 ? <div><EmptyState scene="deals" onAction={canWrite ? () => setDlg({}) : undefined} /></div> : (
        <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="fbar">
            <div style={{ flex: '9 1 200px', maxWidth: 340 }}><Field label="" icon="search" type="search" aria-label={t('console.sales_page.find')} placeholder={t('console.sales_page.find_example')} value={find} onChange={setFind} /></div>
            <Select style={{ flex: '1 1 166px', maxWidth: 180 }} aria-label={t('console.sales_page.country')} value={country} onChange={setCountry} options={[{ value: '', label: t('console.sales_page.every_country') }, ...countries.map((c) => ({ value: c, label: countryName(c) }))]} />
            <Select style={{ flex: '1 1 142px', maxWidth: 160 }} aria-label={t('console.sales_page.plan')} value={plan} onChange={setPlan} options={[{ value: '', label: t('console.sales_page.every_plan') }, ...(plans.data ?? []).map((p) => ({ value: p.key, label: p.name }))]} />
            {(due > 0 || dueOnly) && <button type="button" className={`fp ${dueOnly ? 'on' : ''}`} aria-pressed={dueOnly} onClick={() => setDueOnly(!dueOnly)}>{t('console.sales_page.due_now')}<b className={`num ${found.some(isLate) ? 'down' : ''}`}>{due}</b></button>}
          </div>

          {!shown.some((d) => d.stage !== 'lost') && shown.length < all.length ? <EmptyNote icon="search" title={t('console.sales_page.no_deal_matches')} body={t(lost.length ? 'console.sales_page.try_another_word_or_lost' : 'console.sales_page.try_another_word')} /> : <Board<DealRow, DealStage> items={shown} laneOf={(d) => d.stage} on={dlg?.deal?.id} name={(d) => d.schoolName} openLabel={(d) => t('console.sales_page.open_it', { name: d.schoolName })} onOpen={(d) => setDlg({ deal: d })}
            onMove={canWrite ? act : undefined} out={{ key: 'lost', label: t('console.sales_page.mark_lost') }}
            lanes={LANES.map((stage) => {
              const here = shown.filter((d) => d.stage === stage), waiting = here.filter(waits).length, priced = here.some((d) => d.yearly > 0);
              return { key: stage, label: DEAL_STAGE_LABELS[stage], head: <><small>{t(ABOUT[stage])}</small>{(priced || waiting > 0) && <p>{priced && <span className="num">{t('console.sales_page.amount_a_year', { amount: worth(here) })}</span>}{waiting > 0 && <span>{t('console.sales_page.n_to_set_up', { n: waiting })}</span>}</p>}</> };
            })}
            card={(d) => <>
              <span className="kw"><b>{d.schoolName}</b><small>{[d.renews && t('console.sales_page.renewal'), d.students ? t('console.sales_page.n_students', { n: d.students }) : t('console.sales_page.size_not_known')].filter(Boolean).join(' · ')}</small></span>
              {d.yearly > 0 && <span className="kp num">{m(d.yearly)}<small>{t('console.sales_page.a_year')}</small></span>}
              <span className="ks"><small className={d.nextStep && 'do'}>{d.nextStep || t('console.sales_page.no_next_step')}</small>{d.nextOn && <span className={`kl num ${isLate(d) ? 'bad' : isDue(d) ? 'warn' : ''}`}><Icon name="calendar" size={16} />{when(d.nextOn)}</span>}</span>
            </>}
            extra={(d) => d.stage === 'agreed' && !d.renews && canWrite && app.can('schools.write') && <button type="button" className="btn sm ton" disabled={busyFor(setUp, d)} onClick={() => setUp.mutate(d)}>{d.draftId ? t('console.sales_page.open_the_set_up') : t('console.sales_page.set_it_up')}</button>} />}
        </div>
      ))}
      {tab === 'renewals' && (!renewals.data ? <section className="card"><NotYet q={renewals} /></section> : !renewals.data.length ? <div><EmptyState scene="renewals" onAction={app.can('schools.write') ? () => app.go('/onboarding/new') : undefined} /></div>
        : <Renewals rows={renewals.data} dealOf={(r) => open.find((d) => d.renews === r.schoolId)} onDeal={canWrite ? (r, deal) => (deal ? setDlg({ deal }) : renew(r.schoolId, r.name)) : undefined} />)}
    </Page>
  );
}

/** Every running school's contract, the one that ends first on top: when it ends, how long is left to give notice, and the deal that renews it. */
function Renewals({ rows, dealOf, onDeal }: { rows: RenewalRow[]; dealOf: (r: RenewalRow) => DealRow | undefined; onDeal?: (r: RenewalRow, deal?: DealRow) => void }) {
  const app = useApp();
  const school = (r: RenewalRow) => `/schools/${r.schoolId}`;
  return (
    <div className="hb">
      <section className="card"><div className="rows lscroll">
        {rows.map((r) => {
          const deal = dealOf(r);
          return (
            <div key={r.schoolId} className="row wrap">
              {/* the school takes the room there is; on a phone the amount and its button take a line of their own, one at each end */}
              <span className="grow" style={{ flexGrow: 999 }}><b><a href={url(school(r))} onClick={(e) => { e.preventDefault(); app.go(school(r)); }} style={{ color: 'inherit' }}>{r.name}</a></b>
                <small>{r.endsOn ? t('console.sales_page.ends_notice', { ends: fmtDate(r.endsOn, 'dayYear'), notice: fmtDate(r.noticeBy!, 'dayYear') }) : t('console.sales_page.no_end_date')}</small></span>
              {r.state === 'ended' ? <span className="tag bad">{t('console.sales_page.ended')}</span> : r.state === 'notice' ? <span className="tag bad">{t('console.sales_page.notice_passed')}</span>
                : r.state === 'soon' && <span className="tag warn">{t('console.sales_page.days_left', { n: daysFrom(r.noticeBy!) })}</span>}
              <span style={{ flexGrow: 1, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <span className="num" style={{ whiteSpace: 'nowrap' }}>{t('console.sales_page.a_month', { amount: fmtMoney(r.monthly, r.currency) })}</span>
                <span style={{ flex: '0 0 116px', display: 'flex' }}>
                  {!r.endsOn ? app.can('schools.write') && <button type="button" className="btn sm" style={{ flex: 1 }} onClick={() => app.go(school(r))}>{t('console.sales_page.set_the_end_date')}</button>
                    : onDeal && <button type="button" className="btn sm" style={{ flex: 1 }} onClick={() => onDeal(r, deal)}>{deal ? t('console.sales_page.open_deal') : t('console.sales_page.add_a_deal')}</button>}
                </span>
              </span>
            </div>
          );
        })}
      </div></section>
    </div>
  );
}

/** A deal let go over Lost says why first. */
function LostDialog({ deal, run, onClose }: { deal: DealRow; run: (why: string) => Promise<void>; onClose: () => void }) {
  const shake = useShake();
  const [why, setWhy] = useState(deal.lostReason);
  const [err, setErr] = useState<Record<string, string>>({});
  const save = useMutation({ mutationFn: () => run(why), onSuccess: onClose, onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={t('console.sales_page.mark_lost_title', { name: deal.schoolName })} onClose={onClose} width={460} shake={shake.cls}>
      <div className="stack">
        <AreaField rows={3} label={t('console.sales_page.why_lost')} value={why} onChange={(v) => { setWhy(v); setErr({}); }} error={err.lostReason} maxLength={300} placeholder={t('console.sales_page.why_lost_example')} />
        <FormError err={err} />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn" onClick={onClose}>{t('console.sales_page.cancel')}</button>
          <button type="button" className="btn pri" disabled={save.isPending} onClick={() => save.mutate()}>{t('console.sales_page.mark_lost')}</button>
        </div>
      </div>
    </Dialog>
  );
}

/** The proposal on paper, or as a PDF from the print window. */
function printProposal(d: DealRow, plan: string) {
  const m = (n: number) => fmtMoney(n, PRICE_CURRENCY);
  printDoc({ title: t('console.sales_page.proposal'), by: 'Tangent', notes: [t('console.sales_page.proposal_for', { name: d.schoolName }), d.contactName && t('console.sales_page.attention', { name: d.contactName }), fmtDate(schoolToday(), 'long')], head: [t('console.sales_page.what_it_includes'), ''], ends: [1],
    rows: [[t('console.sales_page.plan'), plan], [t('console.sales_page.students'), fmtNumber(d.students)], ...(d.modules.length ? [[t('console.sales_page.modules'), d.modules.map((k) => MODULES.find((x) => x.key === k)?.name ?? k).join(', ')]] : []), ...(d.discountPct ? [[t('console.sales_page.discount_row'), `${d.discountPct}%`]] : [])],
    totals: [[t('console.sales_page.proposal_year'), m(d.yearly)], [t('console.sales_page.proposal_month'), m(d.monthly)]], foot: [t('console.sales_page.proposal_foot'), 'tangent.uno'] });
}

function DealDialog({ deal, start, onClose, onDone }: { deal?: DealRow; start?: Partial<DealInput>; onClose: () => void; onDone: (m: string, d?: DealRow) => void }) {
  const app = useApp();
  const shake = useShake();
  const canWrite = app.can('billing.write'), ro = !canWrite;
  const plans = useQuery({ queryKey: ['plans'], queryFn: app.api.plans });
  const [f, setF] = useState({
    schoolName: deal?.schoolName ?? start?.schoolName ?? '', contactName: deal?.contactName ?? '', contactEmail: deal?.contactEmail ?? '', contactPhone: deal?.contactPhone ?? '', country: deal?.country ?? '', source: deal?.source ?? start?.source ?? '',
    students: deal?.students ? String(deal.students) : '', stage: deal?.stage ?? ('contact' as DealStage), nextStep: deal?.nextStep ?? '', nextOn: deal?.nextOn ?? '', plan: deal?.plan ?? '',
    modules: deal?.modules ?? [] as string[], discountPct: deal?.discountPct ? String(deal.discountPct) : '', notes: deal?.notes ?? '', lostReason: deal?.lostReason ?? '',
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const [twin, setTwin] = useState('');
  const set = (patch: Partial<typeof f>) => { setF((x) => ({ ...x, ...patch })); setErr({}); setTwin(''); };
  const body = (force: boolean): DealInput => ({ ...f, students: Number(f.students || 0), discountPct: Number(f.discountPct || 0), nextOn: f.nextOn || null, force, renews: deal ? deal.renews : start?.renews ?? null });
  const remove = useMutation({ mutationFn: () => app.api.sales.remove(deal!.id), onSuccess: () => onDone(t('console.sales_page.deal_removed')), onError: (e) => { setErr(problem(e)); shake.hit(); } });
  const save = useMutation({
    mutationFn: (force: boolean) => (deal ? app.api.sales.save(deal.id, body(force)) : app.api.sales.create(body(force))),
    onSuccess: (d) => onDone(!deal ? t('console.sales_page.deal_added') : d.stage === deal.stage ? t('console.sales_page.deal_saved') : t('console.sales_page.moved_to', { name: d.schoolName, stage: DEAL_STAGE_LABELS[d.stage] }), d),
    onError: (e) => {
      if (e instanceof HttpError && e.code === 'conflict') { setTwin(e.message); return; }
      setErr(problem(e)); shake.hit();
    },
  });
  const planOf = (key: string) => plans.data?.find((p) => p.key === key);
  const plan = planOf(f.plan);
  const onTop = plan ? MODULES.filter((x) => !x.core && x.state !== 'planned' && !plan.modules.includes(x.key) && (canWrite || f.modules.includes(x.key))) : [];
  return (
    <Dialog title={deal ? deal.schoolName : t('console.sales_page.add_a_deal')} onClose={onClose} width={860} shake={shake.cls}>
      <div className="stack">
        <div className="help" style={{ marginTop: 0 }}>{deal ? t('console.sales_page.added_by', { by: deal.createdBy, ago: ago(deal.createdAt) }) : t('console.sales_page.only_the_name')}</div>
        {/* Where the deal stands on one side, who they are and what they were offered on the other; on a narrow screen one under the other. */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,320px),1fr))', gap: '16px 32px' }}>
          <div className="stack">
            <Field disabled={ro} label={t('console.sales_page.school')} value={f.schoolName} onChange={(schoolName) => set({ schoolName })} error={err.schoolName} maxLength={120} placeholder={t('console.sales_page.school_example')} />
            <SelectField disabled={ro} label={t('console.sales_page.stage')} value={f.stage} onChange={(s) => set({ stage: s as DealStage })} options={DEAL_STAGES.map((s) => ({ value: s, label: DEAL_STAGE_LABELS[s] }))} />
            {f.stage === 'lost' && <AreaField rows={2} disabled={ro} label={t('console.sales_page.why_lost')} value={f.lostReason} onChange={(lostReason) => set({ lostReason })} error={err.lostReason} maxLength={300} placeholder={t('console.sales_page.why_lost_example')} />}
            <Field disabled={ro} label={t('console.sales_page.next_step')} value={f.nextStep} onChange={(nextStep) => set({ nextStep })} maxLength={200} placeholder={t('console.sales_page.next_step_example')} />
            <DateField disabled={ro} label={t('console.sales_page.by_when')} value={f.nextOn} onChange={(nextOn) => set({ nextOn })} error={err.nextOn} />
            <AreaField disabled={ro} label={t('console.sales_page.notes')} value={f.notes} onChange={(notes) => set({ notes })} rows={4} maxLength={5000} placeholder={t('console.sales_page.notes_example')} />
          </div>
          <div className="stack">
            <Field disabled={ro} label={t('console.sales_page.contact')} value={f.contactName} onChange={(contactName) => set({ contactName })} maxLength={80} placeholder={t('console.sales_page.contact_example')} />
            <Field type="email" disabled={ro} label={t('console.sales_page.email')} value={f.contactEmail} onChange={(contactEmail) => set({ contactEmail })} error={err.contactEmail} maxLength={160} placeholder={t('console.sales_page.email_example')} />
            <div className="two">
              <Field type="tel" disabled={ro} label={t('console.sales_page.phone')} value={f.contactPhone} onChange={(contactPhone) => set({ contactPhone })} maxLength={24} placeholder={t('console.sales_page.phone_example')} />
              <SelectField disabled={ro} label={t('console.sales_page.country')} value={f.country} onChange={(country) => set({ country })} options={[{ value: '', label: t('console.sales_page.not_known_yet') }, ...COUNTRIES.map((c) => ({ value: c, label: countryName(c) })).sort((a, b) => a.label.localeCompare(b.label))]} />
            </div>
            <div className="two">
              <NumberField disabled={ro} label={t('console.sales_page.students')} value={f.students} onChange={(students) => set({ students })} min={0} max={100000} error={err.students} />
              <Field disabled={ro} label={t('console.sales_page.where_from')} value={f.source} onChange={(source) => set({ source })} maxLength={60} placeholder={t('console.sales_page.where_from_example')} />
            </div>
            <div className="two">
              <SelectField disabled={ro} label={t('console.sales_page.plan')} value={f.plan} onChange={(p) => set({ plan: p })} options={[{ value: '', label: t('console.sales_page.no_plan_yet') }, ...(plans.data ?? []).map((p) => ({ value: p.key, label: p.name }))]} />
              <NumberField disabled={ro} label={t('console.sales_page.discount')} value={f.discountPct} onChange={(discountPct) => set({ discountPct })} min={0} max={100} decimals error={err.discountPct} />
            </div>
          </div>
        </div>
        {onTop.length > 0 && (
          <div className="fld" role="group" aria-label={t('console.sales_page.modules_on_top')}><label>{t('console.sales_page.modules_on_top')}</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))', gap: '10px 12px' }}>
              {onTop.map((x) => <Checkbox key={x.key} disabled={ro} checked={f.modules.includes(x.key)} onChange={(on) => set({ modules: on ? [...f.modules, x.key] : f.modules.filter((k) => k !== x.key) })} label={x.name} />)}
            </div></div>
        )}
        {twin && <div className="emsg" role="alert">{twin}</div>}
        <FormError err={err} />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          {deal?.plan && <button className="btn" onClick={() => printProposal(deal, planOf(deal.plan)?.name ?? deal.plan)}><Icon name="print" />{t('console.sales_page.proposal')}</button>}
          {deal && canWrite && <button className="btn dng" disabled={remove.isPending} onClick={() => confirmFirst({ title: t('console.sales_page.remove_q'), body: t('console.sales_page.remove_q_body'), yes: t('console.sales_page.remove_q_yes') }, () => remove.mutate())}>{t('console.sales_page.remove')}</button>}
          <span style={{ flex: 1 }}></span>
          <button className="btn" onClick={onClose}>{canWrite ? t('console.sales_page.cancel') : t('console.sales_page.close')}</button>
          {canWrite && (twin ? <button className="btn pri" disabled={save.isPending} onClick={() => save.mutate(true)}>{t(deal ? 'console.sales_page.save_anyway' : 'console.sales_page.add_anyway')}</button>
            : <button className="btn pri" disabled={save.isPending} onClick={() => save.mutate(false)}>{t(deal ? 'console.sales_page.save' : 'console.sales_page.add_deal')}</button>)}
        </div>
      </div>
    </Dialog>
  );
}
