import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { YEAR_OUTCOMES, fmtNumber, itemName, type ReportArea, type YearResults, type YearStudent } from '@tangent/contracts';
import { AreaField, Checkbox, Dialog, EmptyNote, EmptyState, FormError, Select, SelectField, currentLanguage, saveFile, t, useShake } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { Page, useToast } from '../../app/Page';
import { openPdf, problem, stamp } from '../../app/kit';

// The colour of each outcome; its words are the school's own (the server reads them out: outcomeName).
const TONE = { passed: 'g', grace: 'g', retake: 'a', repeat: 'c', incomplete: '' } as const;

/** The year's result of a class: made by the school's own rules from the year's exams, with the areas beside the marks, and sent to families once. */
export function YearResultsTab({ tabs }: { tabs: React.ReactNode }) { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const [chosen, setChosen] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [rating, setRating] = useState(false);
  const [asking, setAsking] = useState<'release' | 'back' | null>(null);
  const [batch, setBatch] = useState(false);
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes, staleTime: 5 * 60_000 });
  const classId = chosen || classes.data?.[0]?.id || '';
  const key = ['exams', 'year', classId];
  const list = useQuery({ queryKey: key, queryFn: () => app.api.exams.year(classId), enabled: !!classId });
  const r = list.data;
  const can = (p: 'exams.write' | 'exams.publish') => app.user.permissions.includes(p);
  const put = (x: YearResults) => qc.setQueryData(key, x);
  const pdf = (studentId?: string) => void openPdf(app.api.exams.yearCards(classId, studentId)).catch((e: Error) => say(e.message, 'bad'));
  const send = useMutation({
    mutationFn: async () => (asking === 'release' ? app.api.exams.releaseYear(classId) : { families: 0, results: await app.api.exams.takeBackYear(classId) }),
    onSuccess: (x) => { put(x.results); say(asking === 'release' ? t('admin.year_results.sent_to_n', { n: x.families }) : t('admin.year_results.taken_back')); setAsking(null); },
    onError: (e) => { setAsking(null); say((e as Error).message, 'bad'); },
  });
  const student = r?.students.find((s) => s.studentId === open);
  const count = (o: YearStudent['outcome']) => r?.students.filter((s) => s.outcome === o).length ?? 0;
  const short = r?.students.filter((s) => s.short).length ?? 0;
  return (
    <Page title={t('admin.exams_page.exams')} sub={t('admin.year_results.sub')} tabs={tabs} toast={toast} loading={classes.isLoading || list.isLoading}
      error={classes.isError && !classes.data ? { message: (classes.error as Error).message, retry: () => void classes.refetch() } : list.isError ? { message: (list.error as Error).message, retry: () => void list.refetch() } : null}
      filters={<Select compact aria-label={t('admin.exams_page.class')} value={classId} onChange={setChosen} options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />}
      actions={r?.structured && <>
        {can('exams.write') && r.areas.length > 0 && !r.releasedAt && <button className="btn" onClick={() => setRating(true)}>{t('admin.year_results.rate_areas')}</button>}
        {r.students.length > 0 && <button className="btn" onClick={() => void app.api.exams.yearSheet(classId).then((b) => saveFile(b, `${r.className} - ${r.year}.xlsx`)).catch((e: Error) => say(e.message, 'bad'))}>{t('admin.year_results.sheet')}</button>}
        {r.students.length > 0 && <button className="btn" onClick={() => pdf()}>{t('admin.year_results.print_cards')}</button>}
        {can('exams.publish') && <button className="btn" onClick={() => setBatch(true)}>{t('admin.year_results.every_class')}</button>}
        {can('exams.publish') && r.students.length > 0 && <button className={`btn ${r.releasedAt ? '' : 'pri'}`} onClick={() => setAsking(r.releasedAt ? 'back' : 'release')}>{r.releasedAt ? t('admin.year_results.take_back') : t('admin.year_results.send')}</button>}
      </>}
      overlays={<>
        {batch && <BatchDialog onClose={() => setBatch(false)} />}
        {student && r && <StudentDialog s={student} r={r} classId={classId} onClose={() => setOpen(null)} onPrint={() => pdf(student.studentId)} onSaved={(x) => { put(x); setOpen(null); say(t('admin.year_results.saved')); }} />}
        {rating && r && <RateDialog r={r} classId={classId} onClose={() => setRating(false)} onSaved={(x) => { put(x); setRating(false); say(t('admin.year_results.saved')); }} />}
        {asking && r && <Dialog title={asking === 'release' ? t('admin.year_results.send_title', { name: r.className }) : t('admin.year_results.take_back_title', { name: r.className })} onClose={() => setAsking(null)} width={460}>
          <p style={{ marginTop: 0 }}>{asking === 'release' ? t('admin.year_results.send_body') : t('admin.year_results.take_back_body')}</p>
          <div className="tgrow" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={() => setAsking(null)}>{t('admin.year_results.cancel')}</button>
            <button className="btn pri" disabled={send.isPending} onClick={() => send.mutate()}>{send.isPending ? t('admin.year_results.working') : asking === 'release' ? t('admin.year_results.send') : t('admin.year_results.take_back')}</button></div>
        </Dialog>}
      </>}>
      {!r || !r.structured ? <EmptyState scene="yearResult" onAction={app.user.permissions.includes('settings.manage') ? () => app.go('/exams/settings') : undefined} /> : (
        <div className="stack" style={{ gap: 16 }}>
          <div className="tgrow">
            <span className={`chip ${r.releasedAt ? 'g' : 'a'}`}>{r.releasedAt ? t('admin.year_results.out_since', { day: stamp(r.releasedAt) }) : t('admin.year_results.not_out')}</span>
            {YEAR_OUTCOMES.filter((o) => count(o)).map((o) => <span key={o} className={`chip ${TONE[o]}`}>{r.students.find((s) => s.outcome === o)!.outcomeName}: {fmtNumber(count(o))}</span>)}
            {short > 0 && <span className="chip c">{t('admin.year_results.n_short', { n: short, pct: r.minAttendancePct })}</span>}
          </div>
          {!r.students.length ? <section className="card"><EmptyNote icon="people" title={t('admin.year_results.no_students')} body={t('admin.year_results.no_students_body')} /></section> : (
            <section className="card tbl rise" style={{ padding: 0, '--cols': '48px minmax(140px,1.6fr) 72px 64px 112px minmax(130px,1fr)' } as React.CSSProperties}>
              <div className="scroll-x lscroll" style={{ maxHeight: 'min(70dvh,720px)' }}>
                <div style={{ minWidth: 680 }}>
                  <div className="grd th">{['roll', 'student', 'result', 'grade', 'attendance', 'follows'].map((k) => <span key={k}>{t(`admin.year_results.col_${k}`)}</span>)}</div>
                  {r.students.map((s) => (
                    <button type="button" key={s.studentId} className="rowbtn" onClick={() => setOpen(s.studentId)} aria-label={t('admin.year_results.open', { name: s.name })}><div className="grd rw">
                      <span className="num">{s.rollNo || '–'}</span><b style={{ font: '700 14px var(--fb)', overflowWrap: 'anywhere' }}>{s.name}</b>
                      <span className="num">{s.pct === null ? '–' : `${fmtNumber(s.pct)}%`}</span><span>{s.grade || '–'}</span>
                      <span className="num">{s.attendancePct === null ? '–' : `${fmtNumber(s.attendancePct)}%`}</span>
                      <span className="tgrow"><span className={`chip ${TONE[s.outcome]}`}>{s.outcomeName}</span>{s.short && <span className={`chip ${s.waiver ? '' : 'c'}`}>{s.waiver ? t('admin.year_results.allowed') : t('admin.year_results.short')}</span>}</span>
                    </div></button>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </Page>
  );
}

/** One student's year: each subject with its parts, what was added to reach a pass, the remark, and leave to sit with less attendance. */
function StudentDialog({ s, r, classId, onClose, onPrint, onSaved }: { s: YearStudent; r: YearResults; classId: string; onClose: () => void; onPrint: () => void; onSaved: (x: YearResults) => void }) { const { api, user } = useApp();
  const shake = useShake();
  const [remark, setRemark] = useState(s.remark);
  const [waiver, setWaiver] = useState(s.waiver ?? '');
  const [err, setErr] = useState<Record<string, string>>({});
  const write = user.permissions.includes('exams.write') && !r.releasedAt;
  const waive = user.permissions.includes('exams.publish') && s.short && !r.releasedAt;
  const changed = (write && remark.trim() !== s.remark) || (waive && waiver.trim() !== (s.waiver ?? ''));
  const save = useMutation({ mutationFn: async () => {
    let out = r;
    if (write && remark.trim() !== s.remark) out = await api.exams.rate({ classId, termId: null, ratings: [{ studentId: s.studentId, area: '', value: remark.trim() }] });
    if (waive && waiver.trim() !== (s.waiver ?? '')) out = await api.exams.waive({ studentId: s.studentId, reason: waiver.trim() });
    return out;
  }, onSuccess: onSaved, onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={s.name} tag={{ text: s.outcomeName, tone: TONE[s.outcome] || 'v' }} onClose={onClose} width={640} shake={shake.cls}>
      <div className="stack">
        <div className="tgrow">
          <span className="chip v">{s.pct === null ? t('admin.year_results.incomplete') : `${fmtNumber(s.pct)}%`}{s.grade ? ` · ${s.grade}` : ''}</span>
          {r.terms.length > 1 && r.terms.map((x) => s.termPcts?.[x.id]?.pct != null && <span key={x.id} className="chip">{t('admin.year_results.term_pct', { term: x.name, n: fmtNumber(s.termPcts[x.id]!.pct!) })}</span>)}
          {s.gpa !== null && <span className="chip">{t('admin.year_results.gpa', { n: fmtNumber(s.gpa) })}</span>}
          {s.rank !== null && <span className="chip">{t('admin.year_results.rank', { n: s.rank })}</span>}
          {s.attendancePct !== null && <span className={`chip ${s.short ? 'c' : ''}`}>{t('admin.year_results.n_attended', { n: s.attendancePct })}</span>}
        </div>
        {!s.subjects.length ? <EmptyNote icon="exams" title={t('admin.year_results.no_subjects')} body={t('admin.year_results.no_subjects_body')} /> : (
          <div className="lscroll" style={{ maxHeight: 360 }}>
            {s.subjects.map((x) => (
              <div key={x.subjectId} className="kv" style={{ alignItems: 'center' }}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{x.name}
                  <small className="help" style={{ display: 'block', margin: 0 }}>{[...x.parts.map((p) => `${p.name}: ${p.got === null ? '–' : fmtNumber(p.got)} / ${fmtNumber(p.max)}`),
                    ...(r.terms.length > 1 ? r.terms.flatMap((y) => { const v = s.termPcts?.[y.id]?.subjects[x.subjectId]; return v == null ? [] : [t('admin.year_results.term_pct', { term: y.name, n: fmtNumber(v) })]; }) : []), ...(x.grace ? [t('admin.year_results.n_added', { n: fmtNumber(x.grace) })] : [])].join(' · ')}</small></span>
                <b className="tgrow" style={{ justifyContent: 'flex-end' }}>{x.total === null ? '–' : `${fmtNumber(x.total + x.grace)} / ${fmtNumber(x.max)}`}{x.grade && <span className={`chip ${x.pass ? 'g' : 'c'}`}>{x.grade}</span>}</b>
              </div>
            ))}
          </div>
        )}
        {(write || s.remark) && <AreaField rows={2} label={t('admin.year_results.remark')} placeholder={t('admin.year_results.remark_example')} maxLength={600} value={remark} disabled={!write} onChange={setRemark} />}
        {waive && <AreaField rows={2} label={t('admin.year_results.why_allowed')} hint={t('admin.year_results.why_allowed_help', { pct: r.minAttendancePct })} placeholder={t('admin.year_results.why_allowed_example')} maxLength={300} value={waiver} onChange={setWaiver} error={err.reason} />}
        {!waive && s.waiver && <p className="help" style={{ margin: 0 }}>{t('admin.year_results.allowed_because', { reason: s.waiver })}</p>}
        <FormError err={err} />
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onPrint}>{t('admin.year_results.print_card')}</button>
          {write || waive ? <button className="btn pri" disabled={!changed || save.isPending} onClick={() => save.mutate()}>{save.isPending ? t('admin.year_results.working') : t('admin.year_results.save')}</button> : <button className="btn" onClick={onClose}>{t('admin.year_results.close')}</button>}
        </div>
      </div>
    </Dialog>
  );
}

/** One area at a time for the whole class, for a term: picked from its scale, or written. */
function RateDialog({ r, classId, onClose, onSaved }: { r: YearResults; classId: string; onClose: () => void; onSaved: (x: YearResults) => void }) { const { api } = useApp();
  const shake = useShake();
  const [term, setTerm] = useState(r.terms[0]?.id ?? '');
  const [areaKey, setArea] = useState(r.areas[0]!.key);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [err, setErr] = useState<Record<string, string>>({});
  const area: ReportArea = r.areas.find((a) => a.key === areaKey)!;
  const at = (id: string) => `${term}|${areaKey}|${id}`;
  const was = (s: YearStudent) => s.areas[term]?.[areaKey] ?? '';
  const of = (s: YearStudent) => draft[at(s.studentId)] ?? was(s);
  const changed = r.students.filter((s) => of(s).trim() !== was(s));
  const save = useMutation({ mutationFn: () => api.exams.rate({ classId, termId: term || null, ratings: changed.map((s) => ({ studentId: s.studentId, area: areaKey, value: of(s).trim() })) }),
    onSuccess: onSaved, onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={t('admin.year_results.rate_areas')} onClose={onClose} width={640} shake={shake.cls}>
      <div className="stack">
        <div className="two">
          <SelectField label={t('admin.year_results.area')} value={areaKey} disabled={changed.length > 0} onChange={setArea} options={r.areas.map((a) => ({ value: a.key, label: a.group ? `${a.group}: ${itemName(a)}` : itemName(a) }))} />
          {r.terms.length > 0 && <SelectField label={t('admin.year_results.term')} value={term} disabled={changed.length > 0} onChange={setTerm} options={r.terms.map((x) => ({ value: x.id, label: x.name }))} />}
        </div>
        {changed.length > 0 && <p className="help" style={{ margin: 0 }}>{t('admin.year_results.save_first')}</p>}
        <div className="lscroll" style={{ maxHeight: 420 }}>
          {r.students.map((s) => (
            <div key={s.studentId} className="kv" style={{ alignItems: 'center' }}>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{s.name}<small className="help" style={{ display: 'block', margin: 0 }}>{s.rollNo}</small></span>
              {area.scale.length
                ? <Select compact aria-label={s.name} value={of(s)} onChange={(v) => setDraft({ ...draft, [at(s.studentId)]: v })} options={[{ value: '', label: t('admin.year_results.not_rated') }, ...area.scale.map((x) => ({ value: x, label: x }))]} />
                : <span style={{ flex: '1 1 240px' }}><AreaField rows={2} label={t('admin.year_results.in_words_for', { name: s.name })} placeholder={t('admin.year_results.in_words_example')} maxLength={600} value={of(s)} onChange={(v) => setDraft({ ...draft, [at(s.studentId)]: v })} /></span>}
            </div>
          ))}
        </div>
        <FormError err={err} />
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>{t('admin.year_results.cancel')}</button>
          <button className="btn pri" disabled={!changed.length || save.isPending} onClick={() => save.mutate()}>{save.isPending ? t('admin.year_results.working') : t('admin.year_results.save')}</button>
        </div>
      </div>
    </Dialog>
  );
}

/** Many classes' cards at once, made in the background into one PDF: what is being made, what was, and a new batch. */
function BatchDialog({ onClose }: { onClose: () => void }) { const app = useApp();
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes, staleTime: 5 * 60_000 });
  // Asked again every few seconds while a batch is under way, to show how far it has got.
  const list = useQuery({ queryKey: ['exams', 'cardBatches'], queryFn: app.api.exams.cardBatches, refetchInterval: (q) => (q.state.data?.some((b) => b.status === 'waiting' || b.status === 'running') ? 2000 : false) });
  const [picked, setPicked] = useState<string[] | null>(null);
  const chosen = picked ?? (classes.data ?? []).map((c) => c.id);
  const [err, setErr] = useState<Record<string, string>>({});
  const shake = useShake();
  const qc = useQueryClient();
  const start = useMutation({ mutationFn: () => app.api.exams.startCardBatch(chosen), onSuccess: (x) => { setErr({}); qc.setQueryData(['exams', 'cardBatches'], x); }, onError: (e) => { setErr(problem(e)); shake.hit(); } });
  const busy = list.data?.some((b) => b.status === 'waiting' || b.status === 'running');
  const download = (id: string) => void app.api.files.url(id, true).then((x) => { window.location.href = x.url; }).catch((e) => setErr(problem(e)));
  return (
    <Dialog title={t('admin.year_results.every_class_title')} onClose={onClose} width={620} shake={shake.cls}>
      <div className="stack">
        <p className="help" style={{ margin: 0 }}>{t('admin.year_results.every_class_help')}</p>
        <div className="fld">
          <label>{t('admin.year_results.classes')}</label>
          <div className="tgrow">{(classes.data ?? []).map((c) => <Checkbox key={c.id} checked={chosen.includes(c.id)} label={c.name} onChange={(on) => { setPicked(on ? [...chosen, c.id] : chosen.filter((x) => x !== c.id)); setErr({}); }} />)}</div>
          {err.classIds && <div className="emsg" role="alert">{err.classIds}</div>}
        </div>
        <FormError err={err} />
        {(list.data ?? []).length > 0 && (
          <div className="fld">
            <label>{t('admin.year_results.made_lately')}</label>
            {list.data!.map((b) => (
              <div key={b.id} className="kv stk">
                <span>{new Intl.ListFormat(currentLanguage(), { type: 'unit' }).format(b.classNames)}</span>
                <b style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'flex-end' }}>
                  {b.status === 'done' ? t('admin.year_results.batch_done', { when: stamp(b.doneAt ?? b.createdAt) }) : b.status === 'failed' ? (b.error ?? t('admin.year_results.batch_failed'))
                    : t('admin.year_results.batch_making', { done: b.done, total: b.total })}
                  {b.status === 'done' && b.fileId && <button className="btn sm" onClick={() => download(b.fileId!)}>{t('admin.year_results.download')}</button>}
                </b>
              </div>
            ))}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        <button className="btn" onClick={onClose}>{t('admin.year_results.close')}</button>
        <button className="btn pri" disabled={start.isPending || busy || !chosen.length} data-tip={busy ? t('admin.year_results.batch_busy') : undefined} onClick={() => start.mutate()}>{t('admin.year_results.make_cards')}</button>
      </div>
    </Dialog>
  );
}
