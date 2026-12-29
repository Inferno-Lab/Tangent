import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { HttpError } from '@tangent/api-client';
import { CURRICULA, SchoolDetailsPatch, STEP_LABELS, TAX_NUMBERS, auditLabel, formatExample, initials, type ActionKey, type ProvisionRunRow, type SchoolDetail } from '@tangent/contracts';
import { DateField, Dialog, EmptyCard, AuditDetail, Field, NumberField, PageScope, PhoneField, Select, SelectField, useShake, useToast, EmptyNote, t as tr, busyFor, Skeleton, saveFile, FormError, problem } from '@tangent/web-ui';
import { PRICE_CURRENCY } from '@tangent/config-engine';
import { useApp } from '../../app/context';
import { url } from '../../app/base';
import { useShellChrome } from '../../app/Layout';
import { count, price, statusOf, when } from '../../app/format';
import { SchoolView } from './school.view';
import { ConfigTab } from './ConfigTab';
import { DataTab } from './DataTab';
import { RolesTab } from './RolesTab';
import { IntegrationsTab } from './IntegrationsTab';
import { PlanTab } from './PlanTab';
import { SCHOOL_TABS } from '../../app/nav';

const STATE_WORDS: Record<string, string> = { done: tr('console.school_page.done'), waiting: tr('console.school_page.waiting_on_someone'), todo: tr('console.school_page.to_do'), queued: tr('console.school_page.queued'), building: tr('console.school_page.building'), failed: tr('console.school_page.failed'), unavailable: tr('console.school_page.not_set_up') };
const DESC: Record<string, string> = {
  database: tr('console.school_page.its_own_database_with_its'),
  'keys-storage': tr('console.school_page.encryption_key_and_file_space'),
  'migrate-seed': tr('console.school_page.tables_first_then_roles_statuses'),
  domain: tr('console.school_page.the_school_s_address_and'),
  admin: tr('console.school_page.invite_the_first_admin'),
  'build-profile': tr('console.school_page.the_app_s_build_file'),
  'store-checklist': tr('console.school_page.apple_and_google_steps_for'),
};
// The reader's own clock, always 24-hour, with seconds: the set-up log is read line by line.
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hourCycle: 'h23' });
const dur = (a: string | null, b: string | null) => (a && b ? `${Math.max(0.1, (new Date(b).getTime() - new Date(a).getTime()) / 1000).toFixed(1)}s` : '');

export function SchoolPage() {
  const { id, tab: asked } = useParams({ strict: false }) as { id: string; tab?: string };
  const app = useApp();
  const chrome = useShellChrome();
  const qc = useQueryClient();
  const school = useQuery({
    queryKey: ['school', id], queryFn: () => app.api.school(id),
    refetchInterval: (q) => (['queued', 'running'].includes(q.state.data?.runs[0]?.status ?? '') ? 1500 : false),
  });
  const plans = useQuery({ queryKey: ['plans'], queryFn: app.api.plans, staleTime: 5 * 60_000 });
  // The header shows the school's saved logo as its admin will load it (Configuration shares this query), once its database is there.
  const cfg = useQuery({ queryKey: ['config', id], queryFn: () => app.api.config.get(id), enabled: app.can('schools.configure') && !!school.data && school.data.status !== 'onboarding', staleTime: 60_000 });
  const bills = useQuery({ queryKey: ['invoices'], queryFn: app.api.billing.invoices, enabled: app.can('billing.read'), staleTime: 60_000 });
  const tabs = SCHOOL_TABS.filter((t) => !t.needs || app.can(t.needs));
  const tab = tabs.find((t) => t.key === asked)?.key ?? 'overview';
  const [dlg, setDlg] = useState<'support' | 'erase' | 'details' | 'pause' | null>(null);
  const [menu, setMenu] = useState(false);
  const [steps, setSteps] = useState(false);
  const { toast, say } = useToast();
  const [sup, setSup] = useState<{ id: string; until: number } | null>(null);
  const [left, setLeft] = useState(0);

  const d = school.data;
  // An open session of mine at this school comes from the server, so the bar and its countdown survive a reload.
  const sessions = useQuery({ queryKey: ['support'], queryFn: app.api.support.list, enabled: app.can('support.access'), staleTime: 15_000 });
  useEffect(() => {
    const mine = sessions.data?.find((r) => r.schoolId === id && r.status === 'active' && r.startedBy === app.user.email && r.expiresAt);
    if (mine && !sup) setSup({ id: mine.id, until: new Date(mine.expiresAt!).getTime() });
  }, [sessions.data, id, app.user.email, sup]);
  useEffect(() => {
    if (!sup) return;
    const t = setInterval(() => {
      const s = Math.max(0, Math.round((sup.until - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) setSup(null);
    }, 1000);
    setLeft(Math.max(0, Math.round((sup.until - Date.now()) / 1000)));
    return () => clearInterval(t);
  }, [sup]);

  const refresh = () => void qc.invalidateQueries({ predicate: (q) => ['school', 'schools', 'fleet', 'actions', 'runs'].includes(String(q.queryKey[0])) });
  const retry = useMutation({ mutationFn: (run: ProvisionRunRow) => app.api.runs.retry(run.id), onSuccess: refresh, onError: (e) => say((e as Error).message, 'bad') });
  const skip = useMutation({ mutationFn: (b: { run: ProvisionRunRow; step: ProvisionRunRow['steps'][number]['key'] }) => app.api.runs.skip(b.run.id, b.step), onSuccess: refresh, onError: (e) => say((e as Error).message, 'bad') });
  const check = useMutation({
    mutationFn: (b: { key: string; state: 'done' | 'waiting' | 'todo' }) => app.api.setChecklist(id, b.key, b.state), onSuccess: refresh, onError: (e) => say((e as Error).message, 'bad'),
  });
  const act = useMutation({
    mutationFn: (b: { action: ActionKey; params?: Record<string, unknown>; dryRun?: boolean; confirmCode?: string }) => app.api.actions.request({ action: b.action, schoolId: id, params: b.params ?? {}, dryRun: !!b.dryRun, confirmCode: b.confirmCode }),
    onSuccess: (r) => { refresh(); say(r.status === 'pending_approval' ? tr('console.school_page.sent_for_a_second_person') : r.status === 'failed' ? tr('console.school_page.that_did_not_work', { summary: r.summary }) : r.summary, r.status === 'failed' ? 'bad' : 'ok'); },
    onError: (e) => say((e as Error).message, 'bad'),
  });

  if (school.isError && !d) {
    return (
      <PageScope page="school">
        <main className="mn"><header className="hd"><div><h1>{tr('console.school_page.school')}</h1></div></header>
          <div><EmptyCard error title={tr('console.school_page.school')} chip={{ text: tr('console.school_page.couldn_t_load'), tone: 'c' }} icon="search" heading={tr('console.school_page.that_school_isn_t_here')} body={(school.error as Error).message} actions={<button className="btn pri" onClick={() => app.go('/')}>{tr('console.school_page.back_to_the_fleet')}</button>} /></div>
        </main>
      </PageScope>
    );
  }
  if (!d) {
    return (
      <PageScope page="school">
        <main className="mn" aria-busy="true"><header className="hd"><div><h1>&nbsp;</h1><p>&nbsp;</p></div></header>
          <Skeleton kind="cards" rows={4} />
        </main>
      </PageScope>
    );
  }

  const run = d.runs[0];
  const failed = run?.steps.findIndex((s) => s.status === 'failed') ?? -1;
  const failedStep = failed >= 0 ? run!.steps[failed]! : null;
  const running = run?.status === 'running' || run?.status === 'queued';
  const plan = plans.data?.find((p) => p.key === d.plan);
  const planName = plan?.name ?? d.plan;
  const lim = d.entitlement.limits;
  const pct = (n: number, of: number) => (of ? Math.min(100, Math.round((n / of) * 100)) : 0);
  const smsPct = pct(d.usage.sms, lim.smsPerMonth);
  const st = statusOf(d);
  const moving = d.status === 'live' && !d.wentLiveAt;
  const stChip = running ? 'v' : moving ? 'v' : d.status === 'live' ? 'g' : d.status === 'suspended' ? 'c' : 'a';
  const stText = running ? tr('console.school_page.setting_up') : moving ? tr('console.school_page.moving_in') : d.status === 'live' ? tr('console.school_page.live') : st.text;
  // The school's own invoices from Billing: the latest one, not a date made up here.
  const last = (bills.data ?? []).filter((b) => b.schoolId === d.id).sort((a, b) => b.period.localeCompare(a.period))[0];
  const settled = d.status === 'live' && !running && failed < 0;
  const lines = (run?.steps ?? []).flatMap((s) => s.log).sort((a, b) => a.at.localeCompare(b.at)).slice(-6);
  const done = d.checklist.filter((c) => c.state === 'done').length;

  const danger = app.can('schools.danger') && d.status !== 'archived' ? (
    <div className="card s12 rise" style={{ borderColor: 'color-mix(in srgb,var(--bad) 55%,transparent)' }}>
      <div className="ch"><h2>{tr('console.school_page.danger')}</h2></div>
      <div className="help">{tr('console.school_page.erasing_drops_the_school_s')}</div>
      <div style={{ marginTop: 12 }}><button className="btn dng" onClick={() => setDlg('erase')}>{tr('console.school_page.erase_this_school')}</button></div>
    </div>
  ) : null;
  const extra: ReactNode = tab === 'plan' ? <PlanTab key={d.entitlement.version} d={d} say={say} />
    : tab === 'configuration' ? <ConfigTab schoolId={d.id} say={say} />
      : tab === 'roles' ? <RolesTab schoolId={d.id} say={say} />
        : tab === 'data' ? <DataTab d={d} say={say} danger={danger} />
          : tab === 'messaging' ? <IntegrationsTab d={d} />
            : tab === 'technical' ? <Technical d={d} onAct={(a, p, dry) => act.mutate({ action: a, params: p, dryRun: dry })} busy={act.isPending} />
              : tab === 'audit' ? <Audit say={say} id={id} /> : null;

  const v = {
    ...chrome, tab, extra, toast, golive: tab === 'overview' && (d.status === 'live' || d.status === 'onboarding') ? <GoLive d={d} say={say} onDone={refresh} /> : null,
    name: d.name, shortName: d.shortName, color: d.color, logoText: d.logoText, logoUrl: cfg.data?.logoUrl || null, subtitle: tr('console.school_page.cell_plan', { slug: d.slug, cell: d.cell, planName }),
    fleetHref: url('/'), toFleet: (e: React.MouseEvent) => { e.preventDefault(); app.go('/'); },
    stChip, stText, canSupport: app.can('support.access') && d.status !== 'archived',
    openSupport: () => setDlg('support'),
    menu, setMenu, menuItems: [
      ...(app.can('schools.write') ? [{ label: tr('console.school_page.edit_details'), run: () => setDlg('details') }] : []),
      ...(app.can('schools.danger') && d.status === 'live' ? [{ label: tr('console.school_page.pause_this_school'), run: () => setDlg('pause') }] : []),
      ...(app.can('schools.danger') && d.status === 'suspended' ? [{ label: tr('console.school_page.bring_it_back'), run: () => act.mutate({ action: 'school.resume' }) }] : []),
      ...(app.can('billing.read') ? [{ label: tr('console.school_page.open_in_billing'), run: () => app.go(`/billing?school=${d.id}`) }] : []),
    ],
    tabs: tabs.map((t) => ({ key: t.key, n: t.label })), pickTab: (k: string) => app.go(k === 'overview' ? `/schools/${d.id}` : `/schools/${d.id}/${k}`),
    provTitle: d.status === 'onboarding' || running ? tr('console.school_page.setting_up_the_school') : tr('console.school_page.how_this_school_was_set'),
    // Once the school runs and nothing failed, the set-up steps fold into one line.
    folded: settled && !steps, setupLine: run ? tr('console.school_page.set_up_in_steps', { when: when(run.startedAt), length: run.steps.length }) : tr('console.school_page.set_up_before_set_up'), showSteps: () => setSteps(true), hideSteps: settled ? () => setSteps(false) : undefined,
    steps: (run?.steps ?? []).map((s, i) => ({
      n: STEP_LABELS[s.key] ?? s.label, num: i + 1, cls: s.status === 'running' ? 'run' : s.status === 'done' ? 'done' : s.status === 'failed' ? 'fail' : s.status === 'skipped' ? 'skip' : '',
      ok: s.status === 'done', bad: s.status === 'failed', todo: s.status === 'pending' || s.status === 'skipped',
      d: s.status === 'failed' ? (s.error ?? tr('console.school_page.step_did_not_finish')) : s.status === 'skipped' ? tr('console.school_page.skipped_for_now') : (s.log.at(-1)?.text ?? DESC[s.key] ?? ''),
      t: s.status === 'skipped' ? tr('console.school_page.skipped') : dur(s.startedAt, s.finishedAt),
    })),
    log: lines.length ? lines.map((l) => ({ t: clock(l.at), m: l.text, c: l.level === 'error' ? 'bad' : l.level === 'info' ? 'ok' : '' })) : [{ t: '--:--:--', m: tr('console.school_page.ready_nothing_has_run_for'), c: '' }],
    canRetry: !!failedStep && !!run && !running && app.can('schools.write'), canSkip: !!failedStep?.optional && !running && app.can('schools.write'), failedNo: failed + 1, busy: retry.isPending || skip.isPending,
    retry: () => run && retry.mutate(run), skip: () => run && failedStep && skip.mutate({ run, step: failedStep.key }),
    planName, invoiceLine: !app.can('billing.read') ? '' : last ? tr('console.school_page.last_invoice', { period: last.period, amount: price(last.amount), status: last.status }) : d.entitlement.trialUntil ? tr('console.school_page.free_until', { trialUntil: d.entitlement.trialUntil }) : tr('console.school_page.no_invoice_yet'),
    contactLine: tr('console.school_page.contact', { name: d.contact.name, phone: d.contact.phone }), canBilling: app.can('billing.read'), openBilling: () => app.go(`/billing?school=${d.id}`),
    planChip: stChip, planStatus: stText, yearly: plan ? tr('console.school_page.a_year_at_most', { amount: price(lim.students * plan.perStudentYear) }) : '', limitStudents: count(lim.students),
    u1: pct(d.usage.students, lim.students), u2: pct(d.usage.storageGb, lim.storageGb), studentsText: tr('console.school_page.of', { count: count(d.usage.students), count1: count(lim.students) }), storageText: tr('console.school_page.of_gb', { p0: d.usage.storageGb.toFixed(1), storageGb: lim.storageGb }),
    smsText: tr('console.school_page.used', { smsPct }), sms: Array.from({ length: 20 }, (_, k) => ({ c: k < Math.round(smsPct / 5) ? 'on' : '' })),
    checks: d.checklist.map((c) => ({ key: c.key, n: c.label, state: c.state, cls: c.state === 'done' ? 'd' : c.state === 'waiting' ? 'w' : 'n', who: c.by ? `${STATE_WORDS[c.state]} · ${c.by} · ${when(c.at)}` : '', set: (state: 'done' | 'waiting' | 'todo') => check.mutate({ key: c.key, state }) })),
    checkOptions: (['todo', 'waiting', 'done'] as const).map((k) => ({ value: k, label: STATE_WORDS[k]! })),
    checkDone: done, checkTotal: d.checklist.length, canWrite: app.can('schools.write'),
    sup: !!sup, clock: `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`,
    endSup: () => { if (sup) void app.api.support.end(sup.id).then(() => qc.invalidateQueries({ queryKey: ['support'] })).catch(() => undefined); setSup(null); },
    dialog: dlg === 'support' ? (
      <SupportDialog school={d} onClose={() => setDlg(null)} onStarted={(s) => { setDlg(null); setSup(s); }} />
    ) : dlg === 'erase' ? (
      <EraseDialog school={d} onClose={() => setDlg(null)} onSent={(done) => { setDlg(null); refresh(); if (done) app.go('/'); else say(tr('console.school_page.erasure_requested_a_second_person')); }} />
    ) : dlg === 'details' ? (
      <DetailsDialog d={d} onClose={() => setDlg(null)} onDone={() => { setDlg(null); refresh(); say(tr('console.school_page.details_saved')); }} />
    ) : dlg === 'pause' ? (
      <Dialog title={tr('console.school_page.pause', { name: d.name })} tag={{ text: tr('console.school_page.everyone_is_signed_out_of'), tone: 'a' }} onClose={() => setDlg(null)} width={460}>
        <p style={{ marginTop: 0 }}>{tr('console.school_page.its_admin_and_app_show')}</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button className="btn" onClick={() => setDlg(null)}>{tr('console.school_page.cancel')}</button>
          <button className="btn dngf" disabled={act.isPending} onClick={() => { setDlg(null); act.mutate({ action: 'school.suspend' }); }}>{tr('console.school_page.pause_it')}</button>
        </div>
      </Dialog>
    ) : null,
  };
  return <SchoolView v={v} />;
}

function Card({ title, chip, children, span = 's6' }: { title: string; chip?: ReactNode; children: ReactNode; span?: string }) {
  return (
    <div className={`card ${span} rise`}>
      <div className="ch"><h2>{title}</h2>{chip}</div>
      <div style={{ marginTop: 12 }}>{children}</div>
    </div>
  );
}

/** The school's machinery: versions, its database changes, app builds, health and backups. */
function Technical({ d, onAct, busy }: { d: SchoolDetail; onAct: (a: ActionKey, p?: Record<string, unknown>, dry?: boolean) => void; busy: boolean }) {
  const app = useApp();
  const qc = useQueryClient();
  const probe = useMutation({ mutationFn: () => app.api.probe(d.id), onSuccess: () => void qc.invalidateQueries({ queryKey: ['school'] }) });
  // While a backup is being taken the list refreshes until the new one is there, not after a fixed wait.
  const [waitingFor, setWaitingFor] = useState<number | null>(null);
  const backups = useQuery({ queryKey: ['backups', d.id], queryFn: () => app.api.backups(d.id), refetchInterval: waitingFor != null ? 2000 : false });
  useEffect(() => { if (waitingFor != null && (backups.data?.length ?? 0) > waitingFor) setWaitingFor(null); }, [backups.data, waitingFor]);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [build, setBuild] = useState<'android' | 'ios' | null>(null);
  const st = statusOf(d);
  return (
    <section className="grid" data-even>
      <Card title={tr('console.school_page.right_now')} chip={<span className={`st ${st.tone}`}><i></i>{st.text}</span>} span="s6">
        <div className="kv">{tr('console.school_page.answer_time')}<b>{d.healthMs != null ? tr('console.school_page.ms', { healthMs: d.healthMs }) : tr('console.school_page.not_measured_yet')}</b></div>
        <div className="kv">{tr('console.school_page.last_problem')}<b>{d.lastIncident ?? tr('console.school_page.none_recorded')}</b></div>
        <div className="kv">{tr('console.school_page.address')}<b style={{ overflowWrap: 'anywhere' }}>{d.adminUrl}</b></div>
        <div className="help">{tr('console.school_page.checked_every_minute_two_failures')}</div>
        <div style={{ marginTop: 12 }}><button className="btn" onClick={() => probe.mutate()} disabled={probe.isPending}>{probe.isPending ? tr('console.school_page.checking') : tr('console.school_page.check_this_school_now')}</button></div>
        {probe.error && <FormError err={problem(probe.error)} />}
      </Card>
      <Card title={tr('console.school_page.running_versions')} span="s6">
        <div className="kv">{tr('console.school_page.school_api')}<b>{d.versions.api}</b></div>
        <div className="kv">{tr('console.school_page.admin')}<b>{d.versions.admin}</b></div>
        <div className="kv">{tr('console.school_page.mobile_app')}<b>{d.versions.app}</b></div>
        <div className="kv">{tr('console.school_page.configuration')}<b>{d.configVersion}</b></div>
        <div className="kv">{tr('console.school_page.placed_on')}<b>{d.target} {tr('console.school_page.cell')}{' '}{d.cell} · {d.region}</b></div>
      </Card>
      <Card title={tr('console.school_page.database_changes')} span="s12">
        <div className="help">{tr('console.school_page.applies_changes_to_the_school')}{' '}<a href={url('/releases/database')} onClick={(e) => { e.preventDefault(); app.go('/releases/database'); }}>{tr('console.school_page.releases_database_changes')}</a>.</div>
        <div className="tgrow" style={{ marginTop: 12 }}>
          <button className="btn" onClick={() => onAct('migration.run', {}, true)} disabled={busy || !app.can('schools.write')}>{tr('console.school_page.rehearse')}</button>
          <button className="btn pri" onClick={() => onAct('migration.run')} disabled={busy || !app.can('schools.write')}>{tr('console.school_page.run_database_changes')}</button>
        </div>
      </Card>
      <Card title={tr('console.school_page.app_builds')} span="s12" chip={app.can('builds.write') ? <span className="tgrow"><button className="btn sm" onClick={() => setBuild('android')} disabled={busy}>{tr('console.school_page.build_android')}</button><button className="btn sm" onClick={() => setBuild('ios')} disabled={busy}>{tr('console.school_page.build_iphone')}</button></span> : undefined}>
        {d.builds.length === 0 && <EmptyNote icon="builds" title={tr('console.school_page.no_builds_yet')} body={tr('console.school_page.a_build_packages_this_school')} />}
        {d.builds.map((b) => (
          <div key={b.id} className="kv">
            <span>{b.platform === 'android' ? tr('console.school_page.android') : 'iPhone'} · {b.version} · {when(b.createdAt)}<br /><small style={{ color: b.status === 'failed' ? 'var(--bad)' : 'var(--ink3)' }}>{b.note}</small></span>
            <b>{b.url ? <a href={b.url} target="_blank" rel="noreferrer" style={{ color: 'var(--brand-ink)' }}>{tr('console.school_page.install')}</a> : <span className={`st ${b.status === 'done' ? 'g' : b.status === 'failed' ? 'c' : 'n'}`}><i></i>{STATE_WORDS[b.status] ?? b.status}</span>}</b>
          </div>
        ))}
      </Card>
      <Card title={tr('console.school_page.backups')} span="s12" chip={<span className="chip">{tr('console.school_page.n_kept', { n: (backups.data ?? []).length })}</span>}>
        <div className="help">{tr('console.school_page.the_whole_database_is_backed')}</div>
        {(backups.data ?? []).map((b) => (
          <div key={b.id} className="kv"><span style={{ overflowWrap: 'anywhere' }}>{when(b.takenAt)} · {b.kind === 'daily' ? tr('console.school_page.daily') : tr('console.school_page.by', { takenBy: b.takenBy })}</span>
            <b style={{ display: 'flex', gap: 10, alignItems: 'center' }}><span className="num">{Math.max(1, Math.round(b.bytes / 1024))} {tr('console.school_page.kb')}</span>{app.can('schools.write') && (restoring === b.id
                ? <><button className="btn sm dng" disabled={busy} onClick={() => { onAct('backup.restore', { backupId: b.id }); setRestoring(null); }}>{tr('console.school_page.ask_to_restore')}</button><button className="btn sm" onClick={() => setRestoring(null)}>{tr('console.school_page.keep')}</button></>
                : <button className="btn sm" onClick={() => setRestoring(b.id)}>{tr('console.school_page.restore')}</button>)}
            </b>
          </div>
        ))}
        {app.can('schools.write') && <div style={{ marginTop: 12 }}><button className="btn" disabled={busy || waitingFor != null} onClick={() => { setWaitingFor(backups.data?.length ?? 0); onAct('backup.take'); }}>{waitingFor != null ? tr('console.school_page.backing_up') : tr('console.school_page.back_up_now')}</button></div>}
      </Card>
      {build && (
        <Dialog title={tr('console.school_page.build_the_app', { p0: build === 'android' ? tr('console.school_page.android') : 'iPhone' })} tag={{ text: d.shortName, tone: 'v' }} onClose={() => setBuild(null)} width={460}>
          <p style={{ marginTop: 0 }}>{tr('console.school_page.it_is_built_from_the')}{' '}{build === 'android' ? tr('console.school_page.google_play_s_test_track') : 'TestFlight'}{tr('console.school_page.it_takes_about_20_minutes')}</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button className="btn" onClick={() => setBuild(null)}>{tr('console.school_page.cancel')}</button>
            <button className="btn pri" onClick={() => { onAct('build.app', { platform: build }); setBuild(null); }}>{tr('console.school_page.build')}</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

/** Everything the console did to this school: who, what (in words) and when; filtered, a page at a time, and exported. */
function Audit({ id, say }: { id: string; say: (m: string, tone?: 'bad') => void }) {
  const app = useApp();
  const [f, setF] = useState({ actor: '', action: '', from: '', to: '' });
  const [pages, setPages] = useState<string[]>([]);
  const before = pages.at(-1);
  const q = useQuery({ queryKey: ['audit', id, f, before], queryFn: () => app.api.audit(id, { ...clean(f), before }), enabled: app.can('audit.read') });
  const team = useQuery({ queryKey: ['team'], queryFn: app.api.team.list, staleTime: 60_000, enabled: app.can('audit.read') });
  if (!app.can('audit.read')) return <EmptyCard title={tr('console.school_page.audit')} chip={{ text: tr('console.school_page.not_for_your_role'), tone: 'a' }} icon="lock" heading={tr('console.school_page.the_audit_log_is_for')} body={tr('console.school_page.ask_a_super_admin_if')} />;
  const rows = q.data ?? [];
  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); setPages([]); };
  const download = () => void app.api.auditSheet(id, clean(f)).then((b) => saveFile(b, 'audit.xlsx'), (e: Error) => say(e.message, 'bad'));
  return (
    <section className="card tbl rise" style={{ padding: 0 }}>
      <div className="ch" style={{ padding: '20px 20px 8px', flexWrap: 'wrap', gap: 10 }}>
        <h2>{tr('console.school_page.audit')}</h2>
        <span className="grow"></span>
        <Select compact aria-label={tr('console.school_page.who')} value={f.actor} onChange={set('actor')} options={[{ value: '', label: tr('console.school_page.everyone') }, ...(team.data ?? []).map((p) => ({ value: p.email, label: p.name }))]} />
        <Select compact aria-label={tr('console.school_page.what')} value={f.action} onChange={set('action')} options={[{ value: '', label: tr('console.school_page.everything') }, { value: 'config.', label: tr('console.school_page.settings') }, { value: 'role', label: tr('console.school_page.roles') }, { value: 'import.', label: tr('console.school_page.imports') }, { value: 'action.', label: tr('console.school_page.risky_changes') }, { value: 'support.', label: tr('console.school_page.support_sessions') }, { value: 'integration.', label: tr('console.school_page.messaging') }]} />
        <DateField compact label={tr('console.school_page.from')} value={f.from} onChange={set('from')} max={f.to || undefined} />
        <DateField compact label={tr('console.school_page.to')} value={f.to} onChange={set('to')} min={f.from || undefined} />
        <button className="btn" onClick={download}>{tr('console.school_page.export')}</button>
      </div>
      {q.isLoading ? <Skeleton kind="rows" rows={4} style={{ margin: 20 }} />
        : !rows.length ? <div style={{ padding: '0 20px 20px' }}><EmptyNote icon={pages.length || Object.values(f).some(Boolean) ? 'search' : 'audit'} title={pages.length || Object.values(f).some(Boolean) ? tr('console.school_page.nothing_matches') : tr('console.school_page.nothing_has_happened_yet')} body={pages.length || Object.values(f).some(Boolean) ? tr('console.school_page.clear_a_filter_to_see') : tr('console.school_page.every_change_made_from_the')} /></div>
          : <div className="lscroll" style={{ padding: '0 20px' }}>{rows.map((r) => <div key={r.id} className="audr"><span className="av" aria-hidden="true">{initials(r.actor)}</span><span style={{ minWidth: 0 }}><b>{auditLabel(r.action)}</b><AuditDetail actor={r.actor} detail={r.detail} /></span><time dateTime={r.at}>{when(r.at)}</time></div>)}</div>}
      <div className="tgrow" style={{ padding: '12px 20px 20px' }}>
        <button className="btn sm" disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))}>{tr('console.school_page.newer')}</button>
        <button className="btn sm" disabled={rows.length < 50} onClick={() => setPages([...pages, rows.at(-1)!.id])}>{tr('console.school_page.older')}</button>
      </div>
    </section>
  );
}

const clean = (f: Record<string, string>) => Object.fromEntries(Object.entries(f).filter(([, v]) => v));

/**
 * Ready to go live: worked out from the school's own data, plus what only Tangent can tick. Go live ends moving in (the
 * school's Moving in page closes); it is pressed once every item is green.
 */
function GoLive({ d, say, onDone }: { d: SchoolDetail; say: (m: string, tone?: 'ok' | 'bad') => void; onDone: () => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['migration', d.id], queryFn: () => app.api.migration.view(d.id), enabled: d.status === 'live' });
  const [oldDues, setOldDues] = useState('');
  const [confirm, setConfirm] = useState(false);
  const can = app.can('schools.configure');
  const mark = useMutation({ mutationFn: (b: Parameters<typeof app.api.migration.mark>[1]) => app.api.migration.mark(d.id, b), onSuccess: (next) => qc.setQueryData(['migration', d.id], next), onError: (e) => say((e as Error).message, 'bad') });
  const go = useMutation({
    mutationFn: () => app.api.actions.request({ action: 'school.golive', schoolId: d.id, params: {}, dryRun: false }),
    onSuccess: (r) => { setConfirm(false); onDone(); say(r.status === 'pending_approval' ? tr('console.school_page.sent_for_a_second_person_2') : r.status === 'failed' ? r.summary : r.summary, r.status === 'failed' ? 'bad' : 'ok'); },
    onError: (e) => say((e as Error).message, 'bad'),
  });
  if (d.wentLiveAt) return <div className="card s12 rise"><div className="ch"><h2>{tr('console.school_page.live')}</h2><span className="chip g">{tr('console.school_page.since')}{' '}{when(d.wentLiveAt)}</span></div><div className="help">{tr('console.school_page.moving_in_is_over_the')}</div></div>;
  if (d.status !== 'live') return <div className="card s12 rise"><div className="ch"><h2>{tr('console.school_page.ready_to_go_live')}</h2><span className="chip v">{tr('console.school_page.after_set_up')}</span></div><div className="help">{tr('console.school_page.the_go_live_checklist_starts')}</div></div>;
  const v = q.data;
  if (!v) return <Skeleton kind="rows" rows={3} />;
  const open = v.readiness.filter((r) => !r.done);
  return (
    <div className="card s12 rise">
      <div className="ch"><h2>{tr('console.school_page.ready_to_go_live')}</h2><span className={`chip ${open.length ? 'a' : 'g'}`}>{tr('console.school_page.n_of', { n: v.readiness.length - open.length, total: v.readiness.length })}</span></div>
      <div className="help">{tr('console.school_page.worked_out_from_the_school')}</div>
      <div style={{ marginTop: 10 }}>
        {v.readiness.map((r) => (
          <div key={r.key} className="grd rw rdy" style={{ '--cols': '28px minmax(0,1fr) minmax(0,auto)', height: 'auto', padding: '10px 0' } as React.CSSProperties}>
            <span className={`st ${r.done ? 'g' : 'a'}`} aria-label={r.done ? tr('console.school_page.done') : tr('console.school_page.not_yet')}><i></i></span>
            <b style={{ font: '700 14px var(--fb)' }}>{r.label}</b>
            <span style={{ color: 'var(--ink3)', font: '600 13px var(--fb)', textAlign: 'end', display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              {r.detail}
              {can && r.manual && <button className="btn sm" disabled={busyFor(mark, r.key)} onClick={() => mark.mutate({ key: r.key as 'config_reviewed' | 'staff_trained', done: !r.done })}>{r.done ? tr('console.school_page.undo') : tr('console.school_page.mark_done')}</button>}
            </span>
          </div>
        ))}
        {can && v.dues && (
          <div className="frow" style={{ gridTemplateColumns: 'minmax(0,300px) auto', justifyContent: 'start', columnGap: 10, marginTop: 12 }}>
            <NumberField placeholder="125000" label={tr('console.school_page.the_old_system_s_total')} min={0} value={oldDues || (v.dues.oldSystem == null ? '' : String(v.dues.oldSystem))} onChange={setOldDues} hint={tr('console.school_page.from_its_dues_report_must')} />
            <button className="btn" disabled={mark.isPending} onClick={() => mark.mutate({ key: 'old_dues', amount: oldDues === '' ? null : Math.round(Number(oldDues)) })}>{tr('console.school_page.compare')}</button>
          </div>
        )}
      </div>
      {app.can('schools.write') && (
        <div style={{ marginTop: 16, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn pri" disabled={open.length > 0 || go.isPending} onClick={() => setConfirm(true)}>{tr('console.school_page.go_live')}</button>
          <span className="help" style={{ margin: 0 }}>{open.length ? tr('console.school_page.still_open', { n: open.length }) : tr('console.school_page.every_item_is_green')}</span>
        </div>
      )}
      {confirm && (
        <Dialog title={tr('console.school_page.take_live', { name: d.name })} tag={{ text: tr('console.school_page.moving_in_ends'), tone: 'v' }} onClose={() => setConfirm(false)} width={460}>
          <p style={{ marginTop: 0 }}>{tr('console.school_page.the_school_s_moving_in')}</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button className="btn" onClick={() => setConfirm(false)}>{tr('console.school_page.not_yet')}</button>
            <button className="btn pri" disabled={go.isPending} onClick={() => go.mutate()}>{tr('console.school_page.go_live')}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** What Tangent keeps about the school beside its own settings. Its name, colours and address are in Configuration → School identity. */
function DetailsDialog({ d, onClose, onDone }: { d: SchoolDetail; onClose: () => void; onDone: () => void }) {
  const app = useApp();
  const shake = useShake();
  const [f, setF] = useState({ name: d.contact.name, phone: d.contact.phone, email: d.contact.email, taxNumber: d.taxNumber, board: d.board,
    currency: d.contract.currency, rate: d.contract.rate == null ? '' : String(d.contract.rate), perStudentYear: d.contract.perStudentYear == null ? '' : String(d.contract.perStudentYear), residency: d.residency, group: d.group.name, webAddress: d.webAddress || d.slug,
    endsOn: d.contract.endsOn ?? '', noticeDays: String(d.contract.noticeDays ?? 60) });
  const cells = useQuery({ queryKey: ['cells'], queryFn: app.api.cells, staleTime: 60_000 });
  const regions = [...new Set([d.region, ...(cells.data ?? []).map((c) => c.region)])].filter(Boolean).sort();
  const [err, setErr] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const save = useMutation({
    mutationFn: () => app.api.setDetails(d.id, SchoolDetailsPatch.parse({ contact: { name: f.name, phone: f.phone, email: f.email }, taxNumber: f.taxNumber, board: f.board,
      contract: { currency: f.currency.trim(), rate: f.rate === '' ? null : Number(f.rate), perStudentYear: f.perStudentYear === '' ? null : Number(f.perStudentYear),
        endsOn: f.endsOn || null, noticeDays: f.noticeDays === '' ? 60 : Number(f.noticeDays) }, residency: f.residency, group: f.group, webAddress: f.webAddress })),
    onSuccess: onDone,
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  return (
    <Dialog title={tr('console.school_page.school_details')} tag={{ text: d.shortName, tone: 'v' }} onClose={onClose} width={520} shake={shake.cls}>
      <div className="stack">
        <div className="help" style={{ marginTop: 0 }}>{tr('console.school_page.tangent_s_contact_at_the')}</div>
        <Field label={tr('console.school_page.contact_name')} value={f.name} onChange={set('name')} error={err.name} maxLength={80} placeholder={tr('console.school_page.contact_name_example')} />
        <div className="two">
          <PhoneField country={d.country} label={tr('console.school_page.phone')} value={f.phone} onChange={set('phone')} error={err.phone} />
          <Field label={tr('console.school_page.email')} type="email" value={f.email} onChange={set('email')} error={err.email} />
        </div>
        <div className="two">
          <Field label={tr('console.school_page.tax_number')} value={f.taxNumber} onChange={set('taxNumber')} error={err.taxNumber} maxLength={20} hint={tr('console.school_page.on_the_school_s_invoices')}
            placeholder={formatExample('taxNumber', d.country) || undefined} format={TAX_NUMBERS[d.country] ? { pattern: TAX_NUMBERS[d.country]!.pattern, message: TAX_NUMBERS[d.country]!.hint } : undefined} />
          <SelectField label={tr('console.school_page.curriculum')} value={f.board} onChange={set('board')} error={err.board} options={CURRICULA.map((c) => ({ value: c.key, label: c.name }))} />
        </div>
        <div className="lbl" style={{ marginTop: 6 }}>{tr('console.school_page.contract')}</div>
        <div className="two">
          <Field label={tr('console.school_page.billed_in', { list: PRICE_CURRENCY })} value={f.currency} onChange={(v) => set('currency')(v.toUpperCase().slice(0, 3))} error={err.currency} placeholder={PRICE_CURRENCY} />
          <NumberField placeholder="0.012" label={tr('console.school_page.rate', { list: PRICE_CURRENCY })} decimals value={f.rate} onChange={set('rate')} error={err.rate} min={0} />
        </div>
        <NumberField placeholder="1200" label={tr('console.school_page.agreed_price')} decimals value={f.perStudentYear} onChange={set('perStudentYear')} error={err.perStudentYear} min={0}
          hint={tr('console.school_page.agreed_price_hint')} />
        <div className="two">
          <DateField label={tr('console.school_page.contract_ends')} value={f.endsOn} onChange={set('endsOn')} error={err.endsOn} hint={tr('console.school_page.contract_ends_hint')} />
          <NumberField label={tr('console.school_page.notice_days')} value={f.noticeDays} onChange={set('noticeDays')} error={err.noticeDays} min={0} max={365} />
        </div>
        <SelectField label={tr('console.school_page.data_stays_in')} value={f.residency} onChange={set('residency')} error={err.residency}
          options={[{ value: '', label: tr('console.school_page.any_region') }, ...regions.map((r) => ({ value: r, label: r }))]} />
        <Field label={tr('console.school_page.group')} value={f.group} onChange={set('group')} error={err.group} maxLength={60} placeholder={tr('console.school_page.group_example')}
          hint={d.group.schools.length ? tr('console.school_page.group_with', { schools: d.group.schools.join(', ') }) : tr('console.school_page.group_hint')} />
        <Field label={tr('console.school_page.web_address')} value={f.webAddress} onChange={(v) => set('webAddress')(v.toLowerCase())} error={err.webAddress} maxLength={32} placeholder={d.slug}
          hint={tr('console.school_page.web_address_hint', { name: f.webAddress.trim() || d.slug, slug: d.slug })} />
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{tr('console.school_page.cancel')}</button>
        <button className="btn pri" disabled={save.isPending} onClick={() => save.mutate()}>{tr('console.school_page.save')}</button>
      </div>
    </Dialog>
  );
}

function SupportDialog({ school, onClose, onStarted }: { school: SchoolDetail; onClose: () => void; onStarted: (s: { id: string; until: number }) => void }) {
  const app = useApp();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const shake = useShake();
  const start = useMutation({
    mutationFn: () => app.api.support.start(school.id, reason.trim()),
    onSuccess: (r) => {
      window.open(`${r.adminUrl.replace(/\/$/, '')}/#support=${r.token}`, '_blank', 'noopener');
      onStarted({ id: r.session.id, until: new Date(r.expiresAt).getTime() });
    },
    onError: (e) => { setErr(e instanceof HttpError ? (e.fields.reason ?? e.message) : (e as Error).message); shake.hit(); },
  });
  const go = () => {
    if (reason.trim().length < 8) { setErr(tr('console.school_page.say_why_in_a_few')); shake.hit(); return; }
    start.mutate();
  };
  return (
    <Dialog title={tr('console.school_page.look_inside', { shortName: school.shortName })} tag={{ text: tr('console.school_page.read_only_30_minutes'), tone: 'v' }} onClose={onClose} width={480} shake={shake.cls}>
      <p>{tr('console.school_page.you_will_see_the_school')}</p>
      <div className="fld">
        <label htmlFor="sup-r">{tr('console.school_page.why_do_you_need_to')}</label>
        <div className={`inp ${err ? 'err shake' : ''}`} style={{ height: 'auto' }}>
          <textarea id="sup-r" value={reason} onChange={(e) => { setReason(e.target.value); setErr(''); }} rows={3} placeholder={tr('console.school_page.for_example_principal_reported_attendance')} style={{ flex: 1, border: 0, outline: 0, background: 'none', font: '600 15px var(--fb)', color: 'var(--ink)', padding: '12px 0', resize: 'none' }} aria-invalid={!!err} />
        </div>
        {err && <div className="emsg" role="alert">{err}</div>}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
        <button className="btn" onClick={onClose}>{tr('console.school_page.cancel')}</button>
        <button className="btn pri" onClick={go} disabled={start.isPending}>{start.isPending ? tr('console.school_page.opening') : tr('console.school_page.start_session')}</button>
      </div>
    </Dialog>
  );
}

function EraseDialog({ school, onClose, onSent }: { school: SchoolDetail; onClose: () => void; onSent: (done: boolean) => void }) {
  const app = useApp();
  const [typed, setTyped] = useState('');
  const [bad, setBad] = useState('');
  const shake = useShake();
  const send = useMutation({
    mutationFn: () => app.api.actions.request({ action: 'school.erase', schoolId: school.id, confirmCode: typed.trim() }),
    onSuccess: (r) => onSent(r.status === 'done'),
    onError: (e) => { setBad(e instanceof HttpError ? (e.fields.confirmCode ?? e.message) : (e as Error).message); shake.hit(); },
  });
  const go = () => {
    if (typed.trim() !== school.slug) { setBad(tr('console.school_page.that_isn_t_the_school')); shake.hit(); return; }
    send.mutate();
  };
  return (
    <Dialog dark title={tr('console.school_page.erase', { name: school.name })} tag={{ text: tr('console.school_page.permanent_needs_a_second_approver'), tone: 'c' }} onClose={onClose} shake={shake.cls} width={480}>
      <p>{tr('console.school_page.its_database_is_dropped_its')}</p>
      <div className="typed">
        <label htmlFor="er-in">{tr('console.school_page.type')}{' '}<b style={{ color: 'var(--on-deep)' }}>{school.slug}</b> {tr('console.school_page.to_continue')}</label>
        <input id="er-in" className={`shake ${bad ? 'err' : ''}`} placeholder={school.slug} value={typed} onChange={(e) => { setTyped(e.target.value); setBad(''); }} autoComplete="off" aria-invalid={!!bad} />
      </div>
      {bad && <div className="emsg" role="alert" style={{ marginTop: 10 }}>{bad}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" style={{ background: 'transparent', color: 'var(--on-deep)', borderColor: 'color-mix(in srgb,var(--on-deep) 18%,transparent)' }} onClick={onClose}>{tr('console.school_page.cancel')}</button>
        <button className="btn dngf" onClick={go} disabled={send.isPending}>{tr('console.school_page.request_erasure')}</button>
      </div>
    </Dialog>
  );
}
