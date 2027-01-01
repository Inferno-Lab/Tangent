import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Segmented, tintFor, EmptyState, EmptyNote, Icon, t as tr, busyFor } from '@tangent/web-ui';
import { Page, useToast } from '../../app/Page';
import { useApp } from '../../app/context';
import { url } from '../../app/base';
import { ago, initials, statusOf, count, when } from '../../app/format';

export function HealthPage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const schools = useQuery({ queryKey: ['schools'], queryFn: () => app.api.schools(), refetchInterval: 20_000 });
  const fleet = useQuery({ queryKey: ['fleet'], queryFn: app.api.fleet });
  const [days, setDays] = useState('7');
  const [handled, setHandled] = useState(false);
  const errors = useQuery({ queryKey: ['errors', days, handled], queryFn: () => app.api.errors(Number(days), handled), refetchInterval: 60_000 });
  const done = useMutation({ mutationFn: app.api.errorHandled, onSuccess: () => { void qc.invalidateQueries({ queryKey: ['errors'] }); say(tr('console.health_page.marked_handled_it_comes_back')); }, onError: (e) => say((e as Error).message, 'bad') });
  const drills = useQuery({ queryKey: ['drills'], queryFn: app.api.drills });
  const history = useQuery({ queryKey: ['audit-check'], queryFn: app.api.auditCheck, enabled: app.can('audit.read') });
  const drill = useMutation({ mutationFn: app.api.runDrill, onSuccess: (d) => { void qc.invalidateQueries({ queryKey: ['drills'] }); say(d.ok ? tr('console.health_page.restored_rows_of_into_a', { count: count(d.rows), schoolName: d.schoolName }) : tr('console.health_page.the_drill_failed', { error: d.error }), d.ok ? undefined : 'bad'); }, onError: (e) => say((e as Error).message, 'bad') });
  const probe = useMutation({ mutationFn: app.api.probe, onSuccess: (r) => { void qc.invalidateQueries({ predicate: (q) => ['schools', 'fleet'].includes(String(q.queryKey[0])) }); say(tr('console.health_page.checked', { probed: r.probed })); }, onError: (e) => say((e as Error).message, 'bad') });
  const [open, setOpen] = useState('');
  const rows = (schools.data ?? []).filter((s) => s.status !== 'archived');
  const order = { down: 0, degraded: 1, unknown: 2, ok: 3 } as const;
  rows.sort((a, b) => order[a.health] - order[b.health] || a.name.localeCompare(b.name));
  const inc = fleet.data?.incident;
  const ok = rows.filter((s) => s.health === 'ok').length;
  const look = rows.filter((s) => s.health === 'down' || s.health === 'degraded');
  const timed = rows.filter((s) => s.healthMs != null).sort((a, b) => (b.healthMs ?? 0) - (a.healthMs ?? 0));
  const slow = timed[0];
  const lastDrill = (drills.data ?? [])[0];
  const errs = errors.data ?? [];
  const tech = (id: string) => `/schools/${id}/technical`;
  return (
    <Page title={tr('console.health_page.health')} sub={tr('console.health_page.each_school_s_api_answers')} toast={toast} loading={schools.isLoading} error={schools.isError ? { message: (schools.error as Error).message, retry: () => void schools.refetch() } : null}
      actions={<button className="btn pri" onClick={() => probe.mutate()} disabled={probe.isPending}><Icon name="refresh" />{probe.isPending ? tr('console.health_page.checking') : tr('console.health_page.check_every_school_now')}</button>}>
      {inc && (
        <div className={`inc ${inc.state === 'resolved' ? 'ok' : ''} rise`} role="status" style={{ padding: 20, borderRadius: 24, background: inc.state === 'resolved' ? 'var(--ok-s)' : 'var(--deep)', color: inc.state === 'resolved' ? 'var(--ok-i)' : 'var(--on-deep)' }}>
          <span className={`chip ${inc.state === 'resolved' ? 'g' : 'c'}`}>{inc.state === 'resolved' ? tr('console.health_page.resolved') : tr('console.health_page.incident', { p0: inc.schoolName ? ` · ${inc.schoolName}` : '' })}</span>
          <div className="fd" style={{ fontSize: 17, letterSpacing: '-.02em', marginTop: 10 }}>{inc.title}</div>
          <p style={{ margin: '4px 0 0', font: '400 13px/1.45 var(--fb)', opacity: .75 }}>{inc.body}</p>
        </div>
      )}
      {rows.length === 0 ? (
        <div><EmptyState scene="health" onAction={() => app.go('/onboarding/new')} /></div>
      ) : (
        <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="card deep" style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: 40, padding: 28 }}>
            <div className="vc" style={{ gap: 14, flex: '1.3 1 360px', minWidth: 0 }}>
              <span className="lbl">{tr('console.health_page.right_now')}</span>
              <div className="fig" style={{ fontSize: 56, lineHeight: '60px' }}>{tr('console.health_page.of', { length: ok, length1: rows.length })}</div>
              <span className="note">{tr('console.health_page.answering_normally_note')}{look.length > 0 && <> <b style={{ color: 'var(--on-deep)' }}>{look.map((s) => s.name).join(', ')}</b> {tr('console.health_page.need_a_look_short', { n: look.length })}</>}</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(24px,1fr))', gap: 5, marginTop: 4 }}>
                {rows.map((s) => (
                  <a key={s.id} href={url(tech(s.id))} onClick={(e) => { e.preventDefault(); app.go(tech(s.id)); }} aria-label={`${s.name}: ${statusOf(s).text}`} data-tip={`${s.name} · ${statusOf(s).text}`}
                    style={{ display: 'block', height: 26, borderRadius: 7, background: SQUARE[s.health] }}></a>
                ))}
              </div>
              <div className="meta" style={{ color: 'var(--on-deep2)' }}>
                <span><span className="dot" style={{ '--c': 'var(--ok-d)' } as React.CSSProperties}></span> {tr('console.health_page.normal')}</span>
                <span><span className="dot" style={{ '--c': 'var(--warn-d)' } as React.CSSProperties}></span> {tr('console.health_page.slow')}</span>
                <span><span className="dot" style={{ '--c': 'var(--bad-d)' } as React.CSSProperties}></span> {tr('console.health_page.not_answering')}</span>
                <span>{tr('console.health_page.each_square')}</span>
              </div>
            </div>
            <div className="vc" style={{ gap: 0, justifyContent: 'center', flex: '1 1 280px', minWidth: 0 }}>
              <Fact label={tr('console.health_page.slowest_answer')} value={slow ? tr('console.health_page.ms', { healthMs: count(slow.healthMs ?? 0) }) : '–'}
                note={slow ? [slow.name, timed[1] ? tr('console.health_page.the_rest_under', { ms: count(timed[1].healthMs ?? 0) }) : ''] : [tr('console.health_page.no_heartbeat_yet')]} />
              <Fact label={tr('console.health_page.last_restore_drill')} value={lastDrill ? (lastDrill.ok ? tr('console.health_page.passed') : tr('console.health_page.failed')) : '–'} bad={lastDrill && !lastDrill.ok}
                note={lastDrill ? [`${ago(lastDrill.at)} · ${lastDrill.schoolName}`, lastDrill.ok ? tr('console.health_page.rows_in', { rows: count(lastDrill.rows), s: Math.round(lastDrill.ms / 1000) }) : (lastDrill.error ?? '')] : [tr('console.health_page.no_drill_has_run_yet')]} />
              {history.data && <Fact last label={tr('console.health_page.console_history')} value={history.data.ok ? tr('console.health_page.whole') : tr('console.health_page.changed')} bad={!history.data.ok}
                note={history.data.ok ? [tr('console.health_page.entries_checked', { n: history.data.entries }), tr('console.health_page.line_by_line')] : [tr('console.health_page.changed_at', { when: when(history.data.brokenAt!.at) })]} />}
            </div>
          </section>

          {look.length > 0 && (
            <section className="card" style={{ gap: 12, borderColor: `var(--${look.some((s) => s.health === 'down') ? 'bad' : 'warn'})` }}>
              <div className="ch"><span className={`ht ${look.some((s) => s.health === 'down') ? 'bad' : 'warn'}`} aria-hidden="true"><Icon name="warning" /></span><h2>{tr('console.health_page.needs_a_look')}</h2></div>
              <div className="rows" style={{ margin: 0 }}>
                {look.map((s) => {
                  const t = tintFor(s.name);
                  const down = s.health === 'down';
                  return (
                    <div key={s.id} className="row wrap">
                      <span className="av" style={{ background: t.bg, color: t.fg }} aria-hidden="true">{initials(s.name)}</span>
                      <span className="grow" style={{ flex: '1 1 240px' }}><b>{down ? tr('console.health_page.is_not_answering', { name: s.name }) : tr('console.health_page.is_slow', { name: s.name, ms: count(s.healthMs ?? 0) })}</b>
                        <small>{[s.cell, s.lastIncident ? tr('console.health_page.last_incident', { what: s.lastIncident }) : ''].filter(Boolean).join(' · ')}</small></span>
                      <span className={`tag ${down ? 'bad' : 'warn'}`}>{down ? tr('console.health_page.not_answering') : tr('console.health_page.slow')}</span>
                      <a className="btn sm" href={url(tech(s.id))} onClick={(e) => { e.preventDefault(); app.go(tech(s.id)); }}>{tr('console.health_page.open_its_technical_page')}</a>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <div className="g" style={{ gridTemplateColumns: 'minmax(0,1.15fr) minmax(0,1fr)', alignItems: 'start' }} data-even="">
            <section className="card flush">
              <div className="ch" style={{ padding: '20px 24px 12px', flexWrap: 'wrap', gap: 10 }}>
                <h2>{handled ? tr('console.health_page.handled_errors') : tr('console.health_page.errors')}</h2>
                {!handled && errs.length > 0 && <span className="tag xs bad">{tr('console.health_page.n_not_handled', { n: errs.length })}</span>}
                <span className="sp"></span>
                <Segmented label={tr('console.health_page.range')} value={days} onChange={setDays} options={[{ value: '1', label: tr('console.health_page.day') }, { value: '7', label: tr('console.health_page.week') }, { value: '30', label: tr('console.health_page.month') }]} />
              </div>
              {errors.isError ? <div style={{ padding: '0 24px 24px' }}><EmptyNote icon="alert" title={tr('console.health_page.could_not_load')} body={(errors.error as Error).message} /></div>
                : !errs.length ? <div style={{ padding: '0 24px 24px' }}><EmptyNote icon="checkCircle" title={tr('console.health_page.no_errors', { which: handled ? 'all' : 'unhandled' })} body={tr('console.health_page.nothing_has_gone_wrong_in')} /></div> : (
                  <div style={{ '--cols': 'minmax(0,1fr) 88px' } as React.CSSProperties} className={errs.length > 25 ? 'lscroll' : undefined} data-even-scroll="">
                    {errs.map((e) => (
                      <Fragment key={e.fingerprint}>
                        <button type="button" className="trow" aria-expanded={open === e.fingerprint} onClick={() => setOpen(open === e.fingerprint ? '' : e.fingerprint)} style={{ paddingBlock: 12, width: '100%', textAlign: 'start' }}>
                          <span style={{ minWidth: 0 }}><b style={{ overflowWrap: 'anywhere' }}>{e.message}</b><small style={{ overflowWrap: 'anywhere' }}>{[e.source, e.schoolSlug ?? tr('console.health_page.every_school'), e.url].filter(Boolean).join(' · ')}</small></span>
                          {/* How often and how lately, one over the other: side by side they left a phone's message 90px. */}
                          <span className="r"><b className="num" style={{ display: 'block' }}>{e.count}×</b><small className="t2" style={{ display: 'block' }}>{ago(e.lastAt)}</small></span>
                        </button>
                        {open === e.fingerprint && (
                          <div className="vc" style={{ gap: 10, padding: '4px 24px 16px', borderTop: 0 }}>
                            <span className="note-c">{tr('console.health_page.first_seen')} {ago(e.firstAt)}{e.release ? tr('console.health_page.release', { release: e.release }) : ''}{e.handledBy ? ` · ${tr('console.health_page.by', { handledBy: e.handledBy })}` : ''}</span>
                            {e.stack && <pre style={{ margin: 0, padding: 12, borderRadius: 12, background: 'var(--s2)', font: '400 12px/1.5 var(--fm, monospace)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 260, overflow: 'auto' }}>{e.stack}</pre>}
                            {!e.handledBy && app.can('schools.write') && <button className="btn sm" style={{ alignSelf: 'flex-start' }} disabled={busyFor(done, e.fingerprint)} onClick={() => done.mutate(e.fingerprint)}>{tr('console.health_page.mark_handled')}</button>}
                          </div>
                        )}
                      </Fragment>
                    ))}
                  </div>
                )}
              <div className="trow" style={{ '--cols': 'minmax(0,1fr) auto', minHeight: 52, borderRadius: '0 0 24px 24px' } as React.CSSProperties}>
                <span className="note-c">{tr('console.health_page.open_one')}</span>
                <span className="r"><button type="button" className="lnk" onClick={() => { setHandled(!handled); }}>{handled ? tr('console.health_page.not_handled') : tr('console.health_page.handled')}</button></span>
              </div>
            </section>
            <Jobs say={say} />
          </div>

          <section className="card" style={{ gap: 14 }}>
            <div className="ch" style={{ flexWrap: 'wrap', gap: 10 }}><h2>{tr('console.health_page.restore_drills')}</h2><small>{tr('console.health_page.once_a_week_a_fresh')}</small><span className="sp"></span>
              <button className="btn sm" onClick={() => drill.mutate()} disabled={drill.isPending}>{drill.isPending ? tr('console.health_page.restoring') : tr('console.health_page.run_a_drill_now')}</button></div>
            {!(drills.data ?? []).length ? <EmptyNote icon="refresh" title={tr('console.health_page.no_drill_has_run_yet')} body={tr('console.health_page.a_restore_drill_brings_a')} /> : (
              <div className="ccs" style={{ '--cn': Math.min(4, (drills.data ?? []).length) } as React.CSSProperties}>
                {(drills.data ?? []).slice(0, 4).map((d) => (
                  <div key={d.id} className="cc" style={{ gap: 6 }}>
                    <span className={`tag xs ${d.ok ? 'ok' : 'bad'}`} style={{ alignSelf: 'flex-start' }}>{d.ok ? tr('console.health_page.restored') : tr('console.health_page.failed')}</span>
                    <b style={{ overflowWrap: 'anywhere' }}>{d.schoolName}</b>
                    <small className="t2" style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{d.ok ? tr('console.health_page.rows_students_s', { count: count(d.rows), count1: count(d.students), p2: (d.ms / 1000).toFixed(1) }) : d.error ?? ''}</small>
                    <small className="t2" style={{ fontSize: 12 }}>{ago(d.at)}</small>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </Page>
  );
}

const SQUARE: Record<string, string> = { ok: 'var(--ok-d)', degraded: 'var(--warn-d)', down: 'var(--bad-d)', unknown: 'var(--deep3)' };

/** One figure on the deep card's right: its label, the figure, and two short lines beside it. */
function Fact({ label, value, note, bad, last }: { label: string; value: string; note: string[]; bad?: boolean; last?: boolean }) {
  return (
    <div className="fx" style={{ gap: 14, padding: last ? '18px 0 4px' : '18px 0', borderBottom: last ? 0 : '1px solid var(--deep3)' }}>
      <span className="vc grow" style={{ minWidth: 140 }}><span className="lbl">{label}</span><span className="kpi" style={{ padding: 0 }}><b className={`num ${bad ? 'down' : ''}`}>{value}</b></span></span>
      <span className="note" style={{ textAlign: 'end', minWidth: 0, overflowWrap: 'anywhere' }}>{note.filter(Boolean).map((n, i) => <Fragment key={i}>{i > 0 && <br />}{n}</Fragment>)}</span>
    </div>
  );
}

const JOB_LABELS: Record<string, string> = { 'fees.reminders': tr('console.health_page.fee_reminders'), 'fees.lateFines': tr('console.health_page.late_fines'), 'files.scan': tr('console.health_page.virus_check'), 'files.thumb': tr('console.health_page.thumbnails'), 'payments.reconcile': tr('console.health_page.payment_reconciliation'),
  'approvals.timeLimits': tr('console.health_page.job_time_limits'), 'attendance.remind': tr('console.health_page.job_attendance_remind'), 'library.overdue': tr('console.health_page.job_library_overdue'), 'transport.documents': tr('console.health_page.job_transport_documents'), 'staff.documents': tr('console.health_page.job_staff_documents'),
  'meetings.remind': tr('console.health_page.job_meetings_remind'), 'people.photoZip': tr('console.health_page.job_photo_zip'), 'exams.yearCards': tr('console.health_page.job_year_cards'), 'reports.scheduled': tr('console.health_page.job_reports_scheduled'),
  'daily.send': tr('console.health_page.job_daily_send'), 'inspection.due': tr('console.health_page.job_inspection_due'), 'admissions.followups': tr('console.health_page.job_admissions_followups'),
  'students.birthdays': tr('console.health_page.job_birthdays'), 'retention.erase': tr('console.health_page.erase_leavers'), 'retention.again': tr('console.health_page.erase_again'), 'imports.run': tr('console.health_page.import'), 'notices.publish': tr('console.health_page.scheduled_notice'), 'transport.poll': tr('console.health_page.bus_positions'), 'files.usage': tr('console.health_page.storage_used') };
const JOB_TONE = { queued: '', running: 'info', done: 'ok', failed: 'bad' } as const;
const JOB_WORDS = { queued: tr('console.health_page.waiting'), running: tr('console.health_page.running'), done: tr('console.health_page.done'), failed: tr('console.health_page.failed') } as const;

/** Each school's background work (reminders, late fines, reconciliation, file checks, erasure): what is waiting, running or failed. */
function Jobs({ say }: { say: (m: string, tone?: 'bad') => void }) { const app = useApp();
  const qc = useQueryClient();
  const jobs = useQuery({ queryKey: ['jobs'], queryFn: app.api.jobs.list, refetchInterval: 20_000 });
  const retry = useMutation({ mutationFn: app.api.jobs.retry, onSuccess: () => { void qc.invalidateQueries({ queryKey: ['jobs'] }); say(tr('console.health_page.queued_again')); }, onError: (e) => say((e as Error).message, 'bad') });
  const [all, setAll] = useState(false);
  const list = jobs.data ?? [];
  const rank = { failed: 0, running: 1, queued: 2, done: 3 } as const;
  const sorted = [...list].sort((a, b) => rank[a.status] - rank[b.status] || Date.parse(b.finishedAt ?? b.runAt) - Date.parse(a.finishedAt ?? a.runAt));
  const shown = all ? sorted : sorted.slice(0, 5);
  const n = (s: keyof typeof rank) => list.filter((j) => j.status === s).length;
  const line = (j: (typeof list)[number]) => j.status === 'failed' ? tr('console.health_page.failed_on_try', { n: j.attempts, error: j.lastError ?? '' })
    : j.status === 'running' ? tr('console.health_page.running_since', { when: ago(j.runAt) }) : j.status === 'queued' ? tr('console.health_page.waiting_since', { when: ago(j.runAt) })
    : [tr('console.health_page.done_when', { when: ago(j.finishedAt ?? j.runAt) }), j.result].filter(Boolean).join(' · ');
  return (
    <section className="card flush">
      <div className="ch" style={{ padding: '20px 24px 12px', flexWrap: 'wrap', gap: 8 }}><h2>{tr('console.health_page.background_work')}</h2><span className="sp"></span>
        <span className="tag xs">{tr('console.health_page.n_waiting', { n: n('queued') })}</span><span className="tag xs info">{tr('console.health_page.n_running', { n: n('running') })}</span>
        <span className={`tag xs ${n('failed') ? 'bad' : 'ok'}`}>{n('failed') ? tr('console.health_page.failed_2', { failed: n('failed') }) : tr('console.health_page.nothing_failed')}</span></div>
      {jobs.isError ? <div style={{ padding: '0 24px 24px' }}><EmptyNote icon="alert" title={tr('console.health_page.could_not_load')} body={(jobs.error as Error).message} /></div>
        : !list.length ? <div style={{ padding: '0 24px 24px' }}><EmptyNote icon="time" title={tr('console.health_page.no_job_has_run_in')} body={tr('console.health_page.background_work_for_each_school')} /></div> : (
          <div style={{ '--cols': 'minmax(0,1fr) auto' } as React.CSSProperties} className={shown.length > 25 ? 'lscroll' : undefined} data-even-scroll="">
            {shown.map((j) => (
              <div key={j.id} className="trow" style={{ paddingBlock: 12 }}>
                <span style={{ minWidth: 0 }}><b style={{ overflowWrap: 'anywhere' }}>{JOB_LABELS[j.kind] ?? j.kind} · {j.schoolName ?? tr('console.health_page.every_school')}</b><small style={{ overflowWrap: 'anywhere', ...(j.status === 'failed' ? { color: 'var(--bad-i)' } : {}) }}>{line(j)}</small></span>
                {j.status === 'failed' && app.can('schools.write') ? <button className="btn sm" disabled={busyFor(retry, j.id)} onClick={() => retry.mutate(j.id)}>{tr('console.health_page.retry')}</button>
                  : <span className={`tag xs ${JOB_TONE[j.status]}`}>{JOB_WORDS[j.status]}</span>}
              </div>
            ))}
          </div>
        )}
      {list.length > 0 && (
        <div className="trow" style={{ '--cols': 'minmax(0,1fr) auto', minHeight: 52, borderRadius: '0 0 24px 24px' } as React.CSSProperties}>
          <span className="note-c">{tr('console.health_page.jobs_order')}</span>
          {sorted.length > shown.length && <button type="button" className="lnk r" onClick={() => setAll(true)}>{tr('console.health_page.all_of_it', { n: sorted.length })}</button>}
        </div>
      )}
    </section>
  );
}
