import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Dialog, EmptyCard, NotYet, PageScope, EmptyNote, t as tr, Skeleton, useToast } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { url } from '../../app/base';
import { useShellChrome } from '../../app/Layout';
import { FleetHue } from './FleetHue';

const STATE: Record<string, string> = { draft: tr('console.fleet_page.ready_to_start'), rolling: tr('console.fleet_page.rolling_out'), paused: tr('console.fleet_page.paused'), halted: tr('console.fleet_page.halted'), done: tr('console.fleet_page.finished'), rolled_back: tr('console.fleet_page.rolled_back') };

export function FleetPage() { const app = useApp();
  const chrome = useShellChrome();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [alerts, setAlerts] = useState(false);
  const [error, setError] = useState('');
  const { toast, say } = useToast();
  const fleet = useQuery({ queryKey: ['fleet'], queryFn: app.api.fleet, refetchInterval: (q) => (q.state.data?.release?.status === 'rolling' ? 4000 : 30_000) });
  const schools = chrome.schools;
  const f = fleet.data;

  const refresh = () => void qc.invalidateQueries({ predicate: (q) => ['fleet', 'schools', 'releases'].includes(String(q.queryKey[0])) });
  const pause = useMutation({ mutationFn: (b: { id: string; paused: boolean }) => app.api.releases.pause(b.id, b.paused), onSuccess: refresh, onError: (e) => say((e as Error).message, 'bad') });
  const rollback = useMutation({ mutationFn: (id: string) => app.api.releases.rollback(id), onSuccess: () => { setConfirm(false); refresh(); }, onError: (e) => setError((e as Error).message) });
  // Dismissed for this person only, and remembered by the server.
  const dismiss = useMutation({ mutationFn: app.api.dismissIncident, onSuccess: refresh, onError: (e) => say((e as Error).message, 'bad') });

  const failed = [fleet, schools].find((q) => q.isError && !q.data);
  if (failed) { return (
      <PageScope page="fleet">
        <main className="mn"><header className="hd"><div><h1>{tr('console.fleet_page.fleet')}</h1></div></header>
          <div><EmptyCard error title={tr('console.fleet_page.fleet')} chip={{ text: tr('console.fleet_page.couldn_t_load'), tone: 'c' }} icon="warning" heading={tr('console.fleet_page.that_didn_t_load')} body={(failed.error as Error).message} actions={<button className="btn pri" onClick={() => void failed.refetch()}>{tr('console.fleet_page.try_again')}</button>} /></div>
        </main>
      </PageScope>
    );
  }
  if (!f || !schools.data) { return (
      <PageScope page="fleet">
        <main className="mn" aria-busy="true"><header className="hd"><div><h1>{tr('console.fleet_page.fleet')}</h1><p>&nbsp;</p></div></header>
          <Skeleton kind="cards" rows={3} />
        </main>
      </PageScope>
    );
  }

  const rel = f.release;
  const relSchools = rel?.waves.flatMap((w) => w.schools) ?? [];
  const done = relSchools.filter((s) => s.state === 'done').length;
  const total = relSchools.length;
  const paused = rel?.status === 'paused';
  const live = rel && ['rolling', 'paused', 'halted'].includes(rel.status);
  const wave = rel ? Math.max(1, rel.waves.findIndex((w) => w.status === 'rolling' || w.status === 'halted') + 1 || rel.waves.filter((w) => w.status === 'done').length) : 0;

  const incident = f.incident;
  const calm = !chrome.pending && !f.degraded && incident?.state !== 'open';

  const v = { ...chrome,
    openAlerts: () => setAlerts(true), onboard: app.can('schools.write') ? () => app.go('/onboarding/new') : undefined, openReleases: () => app.go('/releases'),
    openSchools: () => app.go('/schools'), openHealth: () => app.go('/health'),
    alertCount: chrome.pending + (incident?.state === 'open' ? 1 : 0) + (f.degraded > 0 ? 1 : 0),
    relState: rel ? STATE[rel.status] : tr('console.fleet_page.no_release_yet'),
    relLine: rel ? tr('console.fleet_page.of_schools', { p0: rel.waves.length ? tr('console.fleet_page.wave_of', { wave, length: rel.waves.length }) : '', done, total }) : tr('console.fleet_page.create_a_release_to_update'),
    done, total,
    canPause: !!live && rel?.status !== 'halted' && app.can('releases.write'), canRollback: !!live && app.can('releases.write'), toast, relCta: rel ? tr('console.fleet_page.open_releases') : tr('console.fleet_page.create_a_release'), busy: pause.isPending || rollback.isPending,
    pauseLabel: paused ? tr('console.fleet_page.resume_wave') : tr('console.fleet_page.pause_wave'), pauseIc: paused ? 'play' : 'pause',
    pause: () => rel && pause.mutate({ id: rel.id, paused: !paused }), rollback: () => setConfirm(true),
    inc: incident ? { cls: incident.state === 'resolved' ? 'ok' : '', tag: incident.state === 'resolved' ? tr('console.fleet_page.resolved') : tr('console.fleet_page.incident', { p0: incident.schoolName ? ` · ${incident.schoolName}` : '' }),
      title: incident.title, body: incident.body, dismiss: () => dismiss.mutate(incident.id), open: incident.schoolId ? () => app.go(`/schools/${incident.schoolId}/technical`) : undefined } : null,
    alertsDialog: alerts && (
      <Dialog title={tr('console.fleet_page.alerts')} tag={calm && !chrome.actions.data ? undefined : { text: calm ? tr('console.fleet_page.all_clear') : tr('console.fleet_page.needs_you'), tone: calm ? 'g' : 'a' }} onClose={() => setAlerts(false)} width={460}>
        <div className="stack">
          {incident?.state === 'open' && <div className="kv" style={{ alignItems: 'flex-start' }}><span><b style={{ color: 'var(--ink)' }}>{incident.title}</b><br /><small style={{ color: 'var(--ink3)' }}>{incident.body}</small></span><b><button className="btn sm" onClick={() => { setAlerts(false); app.go(incident.schoolId ? `/schools/${incident.schoolId}/technical` : '/health'); }}>{tr('console.fleet_page.open')}</button></b></div>}
          {chrome.pending > 0 && <div className="kv"><span>{tr('console.fleet_page.waiting_for_a_second_person', { n: chrome.pending })}</span><b><button className="btn sm" onClick={() => { setAlerts(false); app.go('/approvals'); }}>{tr('console.fleet_page.review')}</button></b></div>}
          {f.degraded > 0 && <div className="kv"><span>{tr('console.fleet_page.answering_slowly', { n: f.degraded })}</span><b><button className="btn sm" onClick={() => { setAlerts(false); app.go('/health'); }}>{tr('console.fleet_page.open_health')}</button></b></div>}
          {calm && (!chrome.actions.data ? <NotYet q={chrome.actions} rows={2} /> : <EmptyNote icon="checkCircle" title={tr('console.fleet_page.nothing_needs_you_right_now')} body={tr('console.fleet_page.approvals_incidents_and_slow_schools')} />)}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}><button className="btn pri" onClick={() => setAlerts(false)}>{tr('console.fleet_page.done')}</button></div>
      </Dialog>
    ),
    dialog: confirm && rel ? (
      <Dialog title={tr('console.fleet_page.mark_as_rolled_back', { version: rel.version })} tag={{ text: tr('console.fleet_page.the_code_does_not_change'), tone: 'a' }} onClose={() => setConfirm(false)} width={460}>
        <p>{tr('console.fleet_page.schools_signed_off_on')}{' '}{rel.version} {tr('console.fleet_page.are_marked_with_the_version')}</p>
        {error && <div className="emsg" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button className="btn" onClick={() => setConfirm(false)}>{tr('console.fleet_page.keep_rolling')}</button>
          <button className="btn dngf" disabled={rollback.isPending} onClick={() => rollback.mutate(rel.id)}>{tr('console.fleet_page.mark_as_rolled_back_2')}</button>
        </div>
      </Dialog>
    ) : null };
  return <FleetHue v={{ ...v, openApprovals: () => app.go('/approvals'), schoolHref: (id: string) => url(`/schools/${id}`), goSchool: (id: string) => app.go(`/schools/${id}`) }} f={f} schools={schools.data} actions={chrome.actions} />;
}
