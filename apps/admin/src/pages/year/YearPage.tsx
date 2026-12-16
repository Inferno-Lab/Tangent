import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PromotionPreview, YearRow } from '@tangent/contracts';
import { fmtMoney, schoolToday } from '@tangent/contracts';
import { DateField, Dialog, EmptyCard, Field, Icon, NumberField, Select, useShake, EmptyNote, t, busyFor, Skeleton, FormError } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { Page, useToast } from '../../app/Page';
import { StudentPick, dateLabel, problem } from '../../app/kit';
import { usePageTabs } from '../../app/tabs';
import { useShellChrome } from '../../app/Layout';
import { BellsTab, ClassesTab, HolidaysTab, SubjectsTab, TermsTab } from './YearTabs';
import { OptionsTab } from './OptionsTab';
import { useSetupEditor } from './SetupSections';

type Kid = { id: string; name: string; className: string };

/** Academic year: each tab draws its own part of the school's year (YearTabs), Year-end moves the school into the next one. */
export function YearPage() { const { tab, tabs } = usePageTabs('/year');
  const chrome = useShellChrome();
  if (tab === 'year-end') return <YearEnd tabs={tabs} />;
  if (tab === 'holidays') return <HolidaysTab tabs={tabs} />;
  if (tab === 'classes') return <ClassesTab tabs={tabs} />;
  if (tab === 'subjects') return <SubjectsTab tabs={tabs} />;
  if (tab === 'options') return <OptionsTab tabs={tabs} />;
  // Bell times: the usual ones, and (with the timetable) days that keep their own.
  if (tab === 'bells') return <BellsTab tabs={tabs} timed={!!chrome.shell?.modules.includes('timetable')} />;
  return <TermsTab tabs={tabs} />;
}

/** Year-end: draft the next year, promote students into it, then start it; where each class goes, and what to know before promoting. */
function YearEnd({ tabs }: { tabs: React.ReactNode }) { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const ed = useSetupEditor(say);
  const [dlg, setDlg] = useState<'year' | 'promote' | null>(null);
  const [grade, setGrade] = useState('');
  // Starting a year, removing a draft and undoing a promotion each ask first.
  const [sure, setSure] = useState<{ what: 'start' | 'remove' | 'undo'; id: string; text: string } | null>(null);
  const view = useQuery({ queryKey: ['year'], queryFn: app.api.year.view });
  const can = app.user.permissions.includes('year.manage');
  const preview = useQuery({ queryKey: ['year', 'preview'], queryFn: app.api.year.preview, enabled: can });
  const refresh = () => void qc.invalidateQueries({ predicate: (q) => ['year', 'students', 'classes', 'shell', 'setup'].includes(String(q.queryKey[0])) });
  const done = (m: string) => { setDlg(null); refresh(); say(m); };
  const act = useMutation({ mutationFn: async (a: { what: 'start' | 'remove' | 'undo'; id: string }) => { if (a.what === 'start') { await app.api.year.start(a.id); return t('admin.year_page.the_new_year_has_started'); }
      if (a.what === 'remove') { await app.api.year.remove(a.id); return t('admin.year_page.the_draft_year_was_removed'); }
      await app.api.year.undo(a.id); return t('admin.year_page.every_student_is_back_where');
    },
    onSuccess: (m) => { refresh(); say(m); }, onError: (e) => say((e as Error).message, 'bad') });
  const v = view.data;
  const cur = v?.years.find((y) => y.status === 'current');
  const draft = v?.years.find((y) => y.status === 'draft');
  const run = draft && v?.runs.find((r) => r.toYear === draft.id && !r.undoneAt);
  const nextLabel = draft?.label ?? (cur ? `${Number(cur.label.slice(0, 4)) + 1}-${String(Number(cur.label.slice(0, 4)) + 2).slice(2)}` : '');
  const yl = (x: string) => x.replace('-', '–');
  const draftRow = draft && ed.rows('years').find((r) => r.label === draft.label);
  const classes = preview.data?.classes ?? [];
  const gradeOf = (name: string) => name.split(' ', 1)[0] ?? '';
  const grades = [...new Set(classes.map((c) => gradeOf(c.fromName)))];
  const shown = classes.filter((c) => !grade || gradeOf(c.fromName) === grade);
  const up = shown.reduce((n, c) => n + (c.toClassId ? c.students : 0), 0), out = shown.reduce((n, c) => n + (c.toClassId ? 0 : c.students), 0);
  const leaving = classes.filter((c) => !c.toClassId);
  // A class below the top grade with nowhere to go would send its students out of the school.
  const top = Math.max(0, ...classes.map((c) => Number(gradeOf(c.fromName)) || 0));
  const stuck = leaving.filter((c) => (Number(gradeOf(c.fromName)) || 0) < top);
  const step = (state: 'done' | 'on' | '', n: number, title: string, body: string, actions: React.ReactNode) => (
    <div className={`ystep ${state}`}><span className="fx" style={{ gap: 10 }}><span className="n">{state === 'done' ? <Icon name="check" size={16} /> : n}</span><b>{title}</b></span><p>{body}</p><span className="fx" style={{ gap: 8, marginTop: 'auto', flexWrap: 'wrap' }}>{actions}</span></div>
  );
  const off = (text: string) => <button className="btn sm" disabled>{text}</button>;
  return (
    <Page title={t('admin.year_page.academic_year')} sub={t('admin.year_page.promote_students_start_the_new')} toast={toast} loading={view.isLoading && !v}
      error={view.isError && !v ? { message: (view.error as Error).message, retry: () => void view.refetch() } : null} tabs={tabs}
      overlays={v && <>
        {ed.overlay}
        {dlg === 'year' && <NewYear years={v.years} onClose={() => setDlg(null)} onDone={done} />}
        {dlg === 'promote' && <Promote years={v.years} onClose={() => setDlg(null)} onDone={done} />}
        {sure && (
          <Dialog title={t('admin.year_page.are_you_sure')} onClose={() => setSure(null)} width={460}>
            <p style={{ margin: 0, font: '400 14px/1.5 var(--fb)' }}>{sure.text}</p>
            <div className="tgrow" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
              <button className="btn" onClick={() => setSure(null)}>{t('admin.year_page.not_now')}</button>
              <button className="btn pri" disabled={act.isPending} onClick={() => { act.mutate({ what: sure.what, id: sure.id }); setSure(null); }}>{t('admin.year_page.yes')}</button>
            </div>
          </Dialog>
        )}
      </>}>
      {v && <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <section className="steps">
          {draft
            ? step('done', 1, t('admin.year_page.draft_label', { label: yl(draft.label) }), t('admin.year_page.drafted_body', { from: dateLabel(draft.startsOn), to: dateLabel(draft.endsOn) }), can && !run && <>
                {draftRow && ed.can('years') && <button className="btn sm" onClick={() => ed.open('years', draftRow)}>{t('admin.year_page.change_dates')}</button>}
                <button className="btn sm quiet" disabled={busyFor(act, draft.id)} onClick={() => setSure({ what: 'remove', id: draft.id, text: t('admin.year_page.remove_the_draft', { label: draft.label }) })}>{t('admin.year_page.remove_the_draft_btn')}</button></>)
            : step('on', 1, t('admin.year_page.draft_label', { label: yl(nextLabel) }), t('admin.year_page.draft_body'), can && <button className="btn sm pri" onClick={() => setDlg('year')}>{t('admin.year_page.draft_next_year')}</button>)}
          {run
            ? step('done', 2, t('admin.year_page.promote_students'), t('admin.year_page.promoted_body', { n: run.students }), can && <button className="btn sm" disabled={act.isPending} onClick={() => setSure({ what: 'undo', id: run.id, text: t('admin.year_page.undo_the_latest_promotion_students', { students: run.students }) })}>{t('admin.year_page.undo_the_promotion')}</button>)
            : step(draft ? 'on' : '', 2, t('admin.year_page.promote_students'), t('admin.year_page.promote_body'), can && (draft ? <button className="btn sm pri" onClick={() => setDlg('promote')}>{t('admin.year_page.check_the_numbers')}</button> : off(t('admin.year_page.after_the_draft'))))}
          {step(run ? 'on' : '', 3, t('admin.year_page.start_the_year'), t('admin.year_page.start_body', { label: yl(nextLabel) }),
            can && (run && draft ? <button className="btn sm pri" disabled={busyFor(act, draft.id)} onClick={() => setSure({ what: 'start', id: draft.id, text: t('admin.year_page.start_the_year_now_running', { label: draft.label }) })}>{t('admin.year_page.start_label', { label: yl(draft.label) })}</button> : off(t('admin.year_page.after_promotion'))))}
        </section>
        {can && <div className="g" style={{ gridTemplateColumns: 'minmax(0,1.5fr) minmax(0,1fr)' }} data-even="">
          <section className="card flush" style={{ ['--cols' as string]: 'minmax(0,1fr) 92px 80px 80px 80px' }}>
            <div className="ch" style={{ padding: '22px 24px 10px', flexWrap: 'wrap' }}><h2>{t('admin.year_page.where_each_class_goes')}</h2><small>{t('admin.year_page.before_you_promote_small')}</small><span className="sp" />
              {grades.length > 1 && <Select style={{ width: 160 }} aria-label={t('admin.year_page.grade')} value={grade} onChange={setGrade} options={[{ value: '', label: t('admin.year_page.every_grade') }, ...grades.map((g) => ({ value: g, label: g }))]} />}</div>
            {preview.isLoading ? <div style={{ padding: '0 24px 24px' }}><Skeleton kind="table" rows={5} /></div> : !classes.length ? <div style={{ padding: '0 24px 24px' }}><EmptyNote icon="people" title={t('admin.year_page.no_classes_to_promote')} body={t('admin.year_page.classes_come_from_academic_year')} /></div> : <div className="scroll-x"><div style={{ minWidth: 520 }}>
              <div className="trow h"><span>{t('admin.year_page.class')}</span><span>{t('admin.year_page.into_col')}</span><span className="r">{t('admin.year_page.move_up')}</span><span className="r">{t('admin.year_page.stay')}</span><span className="r">{t('admin.year_page.leave')}</span></div>
              <div className="lscroll" style={{ maxHeight: 320 }}>
                {shown.map((c) => <div key={c.fromClassId} className="trow"><b>{c.fromName}</b>{c.toName ? <span>{c.toName}</span> : <span className="t3">{t('admin.year_page.leaves_school')}</span>}
                  <span className="r num">{c.toClassId ? c.students : 0}</span><span className="r num">0</span><span className="r num">{c.toClassId ? 0 : c.students}</span></div>)}
              </div>
              <div className="trow" style={{ minHeight: 56, borderTop: '1.5px solid var(--line2)' }}><b>{t('admin.year_page.n_classes', { n: shown.length })}</b><span /><b className="r num">{up}</b><b className="r num">0</b><b className="r num">{out}</b></div>
            </div></div>}
          </section>
          <section className="card">
            <div className="ch"><h2>{t('admin.year_page.before_you_promote')}</h2></div>
            <div className="rows">
              {!!preview.data?.dues && <div className="row"><span className="ht warn"><Icon name="fees" /></span><span className="grow"><b>{t('admin.year_page.still_owe', { n: preview.data.duesStudents })}</b><small>{t('admin.year_page.still_owe_small', { amount: fmtMoney(preview.data.dues) })}</small></span></div>}
              <div className="row"><span className="ht info"><Icon name="people" /></span><span className="grow"><b>{t('admin.year_page.who_stays')}</b><small>{t('admin.year_page.who_stays_small')}</small></span></div>
              {classes.length > 0 && (stuck.length
                ? <div className="row"><span className="ht warn"><Icon name="warning" /></span><span className="grow"><b>{t('admin.year_page.no_class_next', { n: stuck.length })}</b><small>{t('admin.year_page.no_class_next_small', { classes: stuck.map((c) => c.fromName).join(', ') })}</small></span></div>
                : <div className="row"><span className="ht ok"><Icon name="check" /></span><span className="grow"><b>{t('admin.year_page.every_class_has_next')}</b>
                  <small>{leaving.length ? t('admin.year_page.leave_the_school', { classes: leaving.map((c) => c.fromName).join(', ') }) : t('admin.year_page.nobody_leaves')}</small></span></div>)}
            </div>
            <p className="note" style={{ marginTop: 'auto' }}>{t('admin.year_page.undo_until_start')}</p>
          </section>
        </div>}
      </div>}
    </Page>
  );
}

function NewYear({ years, onClose, onDone }: { years: YearRow[]; onClose: () => void; onDone: (m: string) => void }) { const app = useApp();
  const shake = useShake();
  const cur = years.find((y) => y.status === 'current');
  const nextStart = cur ? `${Number(cur.endsOn.slice(0, 4))}-${cur.startsOn.slice(5)}` : schoolToday();
  const [f, setF] = useState({ label: cur ? `${Number(cur.label.slice(0, 4)) + 1}-${String(Number(cur.label.slice(0, 4)) + 2).slice(2)}` : '', startsOn: nextStart > (cur?.endsOn ?? '') ? nextStart : '', endsOn: '', raisePct: '0' });
  const fees = !!useShellChrome().shell?.modules.includes('fees');
  const [err, setErr] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (x: string) => { setF((o) => ({ ...o, [k]: x })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const save = useMutation({ mutationFn: () => app.api.year.create({ ...f, raisePct: Number(f.raisePct) || 0 }), onSuccess: () => onDone(t('admin.year_page.is_drafted_promote_students_then', { label: f.label })), onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={t('admin.year_page.draft_next_year')} onClose={onClose} width={480} shake={shake.cls}>
      <div className="stack">
        <Field label={t('admin.year_page.name')} value={f.label} onChange={set('label')} error={err.label} placeholder="2027-28" />
        <div className="two"><DateField label={t('admin.year_page.starts')} value={f.startsOn} onChange={set('startsOn')} error={err.startsOn} /><DateField label={t('admin.year_page.ends')} value={f.endsOn} onChange={set('endsOn')} error={err.endsOn} /></div>
        {fees && cur && <NumberField label={t('admin.year_page.raise_fees')} value={f.raisePct} onChange={set('raisePct')} error={err.raisePct} min={-50} max={100} decimals hint={t('admin.year_page.raise_fees_hint')} />}
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{t('admin.year_page.cancel')}</button>
        <button className="btn pri" disabled={save.isPending || !f.label || !f.startsOn || !f.endsOn} onClick={() => save.mutate()}>{save.isPending ? t('admin.year_page.saving') : t('admin.year_page.draft_year')}</button>
      </div>
    </Dialog>
  );
}

function Promote({ years, onClose, onDone }: { years: YearRow[]; onClose: () => void; onDone: (m: string) => void }) { const app = useApp();
  const shake = useShake();
  const preview = useQuery({ queryKey: ['year', 'preview'], queryFn: app.api.year.preview });
  const [moves, setMoves] = useState<PromotionPreview['classes']>([]);
  const [held, setHeld] = useState<Kid[]>([]);
  const [leaving, setLeaving] = useState<Kid[]>([]);
  const target = years.find((y) => y.status === 'draft');
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (preview.data) { setMoves(preview.data.classes); setHeld(preview.data.repeating); } }, [preview.data]);
  const run = useMutation({ mutationFn: () => app.api.year.promote({ toYear: target!.id, moves: moves.map((m) => ({ fromClassId: m.fromClassId, toClassId: m.toClassId })), detained: held.map((k) => k.id), leaving: leaving.map((k) => k.id) }),
    onSuccess: (r) => onDone(t('admin.year_page.students_moved_up_and_left', { moved: r.moved, left: r.left })), onError: (e) => { setErr((e as Error).message); shake.hit(); } });
  const classes = preview.data?.classes ?? [];
  const total = moves.reduce((n, m) => n + m.students, 0);
  return (
    <Dialog title={t('admin.year_page.promote_students')} tag={target ? { text: t('admin.year_page.into', { label: target.label }), tone: 'v' } : undefined} onClose={onClose} width={640} shake={shake.cls}>
      {preview.isLoading ? <Skeleton kind="table" rows={5} /> : !classes.length ? <EmptyCard title={t('admin.year_page.promotion')} chip={{ text: t('admin.year_page.0_classes'), tone: 'v' }} icon="people" heading={t('admin.year_page.no_classes_to_promote')} body={t('admin.year_page.classes_come_from_academic_year')} /> : (
        <div className="stack">
          <div className="help">{t('admin.year_page.each_class_moves_to_the')}</div>
          <div className="lscroll" style={{ maxHeight: 280 }}>
            {moves.map((m, i) => (
              <div key={m.fromClassId} className="kv" style={{ alignItems: 'center' }}>
                <span>{m.fromName} · {m.students}</span>
                <b style={{ minWidth: 200 }}><Select compact aria-label={t('admin.year_page.where_goes', { fromName: m.fromName })} value={m.toClassId ?? ''} onChange={(x) => setMoves((l) => l.map((y, j) => (j === i ? { ...y, toClassId: x || null } : y)))}
                  options={[{ value: '', label: t('admin.year_page.leaves_the_school') }, ...classes.map((c) => ({ value: c.fromClassId, label: c.fromName }))]} /></b>
              </div>
            ))}
          </div>
          <div>
            <StudentPick label={t('admin.year_page.detained_stay_in_their_class')} value={null} onChange={(s) => s && setHeld((l) => (l.some((x) => x.id === s.id) ? l : [...l, s]))} />
            {!!preview.data?.repeating.length && <p className="help" style={{ margin: '6px 0 0' }}>{t('admin.year_page.repeating_from_results')}</p>}
            {!!preview.data?.retaking.length && <p className="help" style={{ margin: '6px 0 0' }}>{t('admin.year_page.retaking_move_up', { n: preview.data.retaking.length, names: preview.data.retaking.map((k) => k.name).join(', ') })}</p>}
            {held.length > 0 && <div className="tgrow" style={{ marginTop: 8 }}>{held.map((k) => <button key={k.id} type="button" className="chip a" onClick={() => setHeld((l) => l.filter((x) => x.id !== k.id))}>{k.name} ×</button>)}</div>}
          </div>
          <div>
            <StudentPick label={t('admin.year_page.leaving_the_school_besides_the')} value={null} onChange={(s) => s && setLeaving((l) => (l.some((x) => x.id === s.id) ? l : [...l, s]))} />
            {leaving.length > 0 && <div className="tgrow" style={{ marginTop: 8 }}>{leaving.map((k) => <button key={k.id} type="button" className="chip c" onClick={() => setLeaving((l) => l.filter((x) => x.id !== k.id))}>{k.name} ×</button>)}</div>}
          </div>
          {!!preview.data?.dues && <div className="help">{t('admin.year_page.still_owed', { amount: fmtMoney(preview.data.dues), n: preview.data.duesStudents })}</div>}
          {err && <div className="emsg" role="alert">{err}</div>}
        </div>
      )}
      {/* A last look at the numbers before anything moves. */}
      {checking && (() => { const tops = moves.filter((m) => m.toClassId === null).reduce((n, m) => n + m.students, 0);
        const out = tops + leaving.length;
        return <div className="card" style={{ padding: 16, marginTop: 16 }}><b style={{ font: '700 15px var(--fb)' }}>{t('admin.year_page.move_stay_leave', { up: Math.max(0, total - out - held.length), held: held.length, out })}</b><p className="help" style={{ margin: '6px 0 0' }}>{t('admin.year_page.into_undo', { label: target?.label ?? '' })}</p></div>;
      })()}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={checking ? () => setChecking(false) : onClose}>{checking ? t('admin.year_page.back') : t('admin.year_page.cancel')}</button>
        {checking
          ? <button className="btn pri" disabled={run.isPending || !target || !moves.length} onClick={() => run.mutate()}>{run.isPending ? t('admin.year_page.promoting') : t('admin.year_page.yes_promote')}</button>
          : <button className="btn pri" disabled={!target || !moves.length} onClick={() => setChecking(true)}>{t('admin.year_page.check_the_numbers')}</button>}
      </div>
    </Dialog>
  );
}

