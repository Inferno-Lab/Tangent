import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, fmtDate, schoolToday, type HomeworkBreak, type HomeworkDetail, type HomeworkFile, type HomeworkRow } from '@tangent/contracts';
import { Checkbox, DateField, Dialog, Field, Icon, NumberField, Segmented, Select, SelectField, useShake, EmptyState, EmptyNote, t, useUnsaved, Skeleton, FormError, printDoc } from '@tangent/web-ui';
import { useShellChrome } from '../../app/Layout';
import { useApp } from '../../app/context';
import { Page, useToast } from '../../app/Page';
import { AddBtn, AreaField, Attach, Avatar, dateLabel, problem, useOpenParam, useSetting, useTaughtSubjects } from '../../app/kit';
import { uploadFile } from '@tangent/api-client';
import { usePageTabs } from '../../app/tabs';

const refresh = (qc: ReturnType<typeof useQueryClient>) => void qc.invalidateQueries({ predicate: (q) => ['homework', 'dashboard'].includes(String(q.queryKey[0])) });

export function HomeworkPage() {
  const { tabs } = usePageTabs('/homework');
  const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const [classId, setClassId] = useState('');
  const [setting, setSetting] = useState(false);
  const [changing, setChanging] = useState<HomeworkDetail | null>(null);
  const [open, setOpen] = useOpenParam();
  const [subjectId, setSubjectId] = useState('');
  const [state, setState] = useState<'open' | 'closed' | 'all'>('open');
  const [mine, setMine] = useState(false);
  const [breakId, setBreakId] = useState('');
  const chrome = useShellChrome();
  const breaks = useBreaks();
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes, staleTime: 5 * 60_000 });
  const subjects = useQuery({ queryKey: ['subjects'], queryFn: app.api.subjects, staleTime: 10 * 60_000 });
  const list = useQuery({ queryKey: ['homework', classId, subjectId, breakId], queryFn: () => app.api.homework.list({ ...(classId ? { classId } : {}), ...(subjectId ? { subjectId } : {}), ...(breakId ? { breakId } : {}) }) });
  const all = list.data ?? [];
  // A teacher's own homework comes first; "Mine" shows only theirs.
  // A holiday's homework is one set: every piece of it shows, whatever its due date.
  const rows = all.filter((r) => (breakId || state === 'all' || (state === 'open') === (r.dueOn >= schoolToday())) && (!mine || r.teacherId === app.user.id))
    .sort((a, b) => Number(b.teacherId === app.user.id) - Number(a.teacherId === app.user.id));
  const iSet = all.some((r) => r.teacherId === app.user.id);
  const canWrite = app.user.permissions.includes('homework.write');
  const handed = rows.reduce((a, r) => a + r.handedIn, 0);
  const total = rows.reduce((a, r) => a + r.total, 0);
  const onTime = rows.reduce((a, r) => a + r.onTime, 0);
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const today = schoolToday();
  const holiday = breaks.find((b) => b.id === breakId);
  const className = classes.data?.find((c) => c.id === classId)?.name ?? '';
  // A class's homework for a holiday, printed as the one set families take home, subject by subject.
  const printSet = () => holiday && printDoc({
    title: t('admin.homework_page.set_title', { name: holiday.name, className }), by: chrome.shell?.school.name ?? '',
    notes: [t('admin.homework_page.set_note', { from: fmtDate(holiday.startsOn), to: fmtDate(holiday.endsOn) })],
    head: [t('admin.homework_page.subject'), t('admin.homework_page.homework'), t('admin.homework_page.due')],
    rows: [...rows].sort((a, b) => a.subjectName.localeCompare(b.subjectName)).map((r) => [r.subjectName, { text: r.title, sub: r.description }, fmtDate(r.dueOn)]),
  });
  return (
    <Page title={t('admin.homework_page.homework')} sub={classId ? t('admin.homework_page.class', { p0: classes.data?.find((c) => c.id === classId)?.name ?? '' }) : t('admin.homework_page.what_has_been_set_and')} tabs={tabs} toast={toast} loading={list.isLoading && !list.data}
      error={list.isError && !list.data ? { message: (list.error as Error).message, retry: () => void list.refetch() } : null}
      filters={<Select compact aria-label={t('admin.homework_page.class_2')} value={classId} onChange={setClassId} options={[{ value: '', label: t('admin.homework_page.all_classes') }, ...(classes.data ?? []).map((c) => ({ value: c.id, label: t('admin.homework_page.class_3', { name: c.name }) }))]} />}
      actions={canWrite && <AddBtn onClick={() => setSetting(true)}>{t('admin.homework_page.set_homework')}</AddBtn>}
      overlays={<>
        {setting && <SetHomework defaultClass={classId} onClose={() => setSetting(false)} onDone={(d, failed) => { setSetting(false); refresh(qc); say(failed.length ? t('admin.homework_page.homework_set_but_could_not', { p0: failed.join(', ') }) : t('admin.homework_page.homework_set_families_are_told'), failed.length ? 'bad' : undefined); setOpen(d.id); }} />}
        {changing && <SetHomework hw={changing} defaultClass={classId} onClose={() => setChanging(null)} onDone={(_d, failed) => { setChanging(null); refresh(qc); say(failed.length ? t('admin.homework_page.saved_but_could_not_be', { p0: failed.join(', ') }) : t('admin.homework_page.homework_changed')); }} />}
        {open && !changing && <HomeworkSheet id={open} canWrite={canWrite} onChange={setChanging} onClose={() => setOpen(null)} onSaved={(m) => { refresh(qc); say(m); }} onRemoved={() => { setOpen(null); refresh(qc); say(t('admin.homework_page.homework_removed')); }} />}
      </>}>
      {all.length === 0 ? (
        <div><EmptyState scene="homework" onAction={canWrite ? () => setSetting(true) : undefined} /></div>
      ) : (
        <section className="grid">
          <div className="tile t-v s4 rise"><span className="lbl">{t('admin.homework_page.handed_in')}</span><div className="big" style={{ marginTop: 8 }}>{pct(handed)}%</div><div style={{ font: '600 13px var(--fb)', opacity: 0.8 }}>{handed} {t('admin.homework_page.of')}{' '}{total} {t('admin.homework_page.pieces_of_work')}</div></div>
          <div className="tile t-a s4 rise" style={{ '--d': '.05s' } as React.CSSProperties}><span className="lbl">{t('admin.homework_page.on_time')}</span><div className="big" style={{ marginTop: 8 }}>{pct(onTime)}%</div><div style={{ font: '600 13px var(--fb)', opacity: 0.75 }}>{t('admin.homework_page.handed_in_by_the_due')}</div></div>
          <div className="tile t-l s4 rise" style={{ '--d': '.1s' } as React.CSSProperties}><span className="lbl">{t('admin.homework_page.homework_set')}</span><div className="big" style={{ marginTop: 8 }}>{rows.length}</div><div style={{ font: '600 13px var(--fb)', color: 'var(--ink3)' }}>{t('admin.homework_page.n_still_open', { n: rows.filter((r) => r.dueOn >= today).length })}</div></div>
          <div className="card tbl s12 rise" style={{ '--d': '.14s', padding: 0 } as React.CSSProperties}>
            <div className="ch" style={{ padding: '24px 24px 12px', flexWrap: 'wrap', gap: 10 }}>
              <h2>{t('admin.homework_page.homework')}</h2><span className="chip v">{rows.length}</span>
              <span className="grow"></span>
              {!breakId && <Segmented label={t('admin.homework_page.open_or_closed')} value={state} onChange={setState} options={[{ value: 'open', label: t('admin.homework_page.open') }, { value: 'closed', label: t('admin.homework_page.closed') }, { value: 'all', label: t('admin.homework_page.all') }]} />}
              <Select compact aria-label={t('admin.homework_page.subject')} value={subjectId} onChange={setSubjectId} options={[{ value: '', label: t('admin.homework_page.all_subjects') }, ...(subjects.data ?? []).map((s) => ({ value: s.id, label: s.name }))]} />
              {breaks.length > 0 && <Select compact aria-label={t('admin.homework_page.holiday')} value={breakId} onChange={setBreakId} options={[{ value: '', label: t('admin.homework_page.any_homework') }, ...breaks.map((b) => ({ value: b.id, label: t('admin.homework_page.for_break', { name: b.name }) }))]} />}
              {iSet && <Checkbox checked={mine} onChange={setMine} label={t('admin.homework_page.only_mine')} />}
              {holiday && classId && rows.length > 0 && <button className="btn sm" onClick={printSet}><Icon name="print" />{t('admin.homework_page.print_the_set')}</button>}
            </div>
            <div className="scroll-x lscroll" data-fill="">
              <div className="hwlw" style={{ minWidth: 640 }}>
                <div className="grd th" style={{ '--cols': COLS } as React.CSSProperties}><span>{t('admin.homework_page.homework')}</span><span>{t('admin.homework_page.class_2')}</span><span>{t('admin.homework_page.due')}</span><span>{t('admin.homework_page.handed_in')}</span><span style={{ textAlign: 'end' }}>{t('admin.homework_page.count')}</span></div>
                {rows.map((r) => <Row key={r.id} r={r} today={today} onOpen={() => setOpen(r.id)} />)}
                {rows.length === 0 && <div style={{ padding: '4px 20px 20px' }}><EmptyNote icon="filter" title={t('admin.homework_page.nothing_fits_these_filters')} body={t('admin.homework_page.try_another_class_or_status')} /></div>}
              </div>
            </div>
          </div>
        </section>
      )}
    </Page>
  );
}

const COLS = 'minmax(0,1.7fr) 70px 90px minmax(120px,1fr) 90px';

/** The calendar's holidays holiday homework can be set for, where the school sets it (homework.holiday). */
function useBreaks(): HomeworkBreak[] {
  const app = useApp();
  const on = !!useShellChrome().shell?.features.includes('homework.holiday');
  return useQuery({ queryKey: ['homework-breaks'], enabled: on, staleTime: 5 * 60_000, queryFn: app.api.homework.breaks }).data ?? [];
}

function Row({ r, today, onOpen }: { r: HomeworkRow; today: string; onOpen: () => void }) {
  const p = r.total ? Math.round((r.handedIn / r.total) * 100) : 0;
  const overdue = r.dueOn < today && r.handedIn < r.total;
  return (
    <button className="rowbtn" onClick={onOpen} aria-label={t('admin.homework_page.open_2', { title: r.title, className: r.className })}>
      <div className="grd rw hwl" style={{ '--cols': COLS } as React.CSSProperties}>
        <span style={{ minWidth: 0 }}>
          <b data-tip={r.title} style={{ overflowWrap: 'anywhere', font: '700 14px/1.25 var(--fb)' }}>{r.title}</b>
          <small style={{ color: 'var(--ink3)', font: '600 12px var(--fb)' }}>{r.breakName ? `${t('admin.homework_page.for_break', { name: r.breakName })} · ` : ''}{r.subjectName} {t('admin.homework_page.set')}{' '}{dateLabel(r.assignedOn)}{r.teacherName ? t('admin.homework_page.by', { teacherName: r.teacherName }) : ''}</small>
        </span>
        <span className="chip">{r.className}</span>
        <span className={`chip ${overdue ? 'c' : ''}`}>{t('admin.homework_page.due')}{' '}{dateLabel(r.dueOn)}</span>
        <span className="us hs" style={{ gap: 6 }}><div className="bar" style={{ height: 14 }}><i style={{ width: `${p}%` }}></i></div></span>
        <b className="num" style={{ font: '700 13px var(--fb)', textAlign: 'end' }}>{r.handedIn} / {r.total}</b>
      </div>
    </button>
  );
}

/** Sets homework, or changes it later (families are not told again for a correction). */
function SetHomework({ hw, defaultClass, onClose, onDone }: { hw?: HomeworkDetail; defaultClass: string; onClose: () => void; onDone: (d: HomeworkDetail, failed: string[]) => void }) {
  const app = useApp();
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes, staleTime: 5 * 60_000 });
  const dueDays = useSetting<number>('homework.defaultDueDays', 2);
  const outOf = useSetting<number>('homework.defaultMarks', 20);
  const breaks = useBreaks().filter((b) => b.endsOn >= schoolToday() || b.id === hw?.breakId);
  const [f, setF] = useState({ breakId: hw?.breakId ?? '', classId: hw?.classId ?? defaultClass, subjectId: hw?.subjectId ?? '', title: hw?.title ?? '', description: hw?.description ?? '', dueOn: hw?.dueOn ?? addDays(schoolToday(), dueDays), maxMarks: String(hw?.maxMarks ?? outOf) });
  // Where the school keeps a subject's homework to its own teacher, only theirs are offered (the server holds the same rule).
  const mine = useQuery({ queryKey: ['homework-subjects', f.classId], enabled: !!f.classId, queryFn: () => app.api.homework.subjects(f.classId) });
  const subjects = useTaughtSubjects([f.classId], hw ? [hw.subjectId] : []).filter((s) => !mine.data?.mine || mine.data.mine.includes(s.id));
  // What the class already has that day, so work does not pile onto one day (a correction leaves itself out).
  const load = useQuery({ queryKey: ['homework-day', f.classId, f.dueOn], enabled: !!f.classId && !!f.dueOn, queryFn: () => app.api.homework.day(f.classId, f.dueOn) });
  const others = (load.data?.homework ?? []).filter((h) => !(hw && h.title === hw.title && h.subjectId === hw.subjectId));
  const markedByDefault = useSetting<boolean>('homework.marked', true);
  const [graded, setGraded] = useState(hw?.graded ?? markedByDefault);
  const [err, setErr] = useState<Record<string, string>>({});
  const shake = useShake();
  const set = (k: keyof typeof f) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const [files, setFiles] = useState<File[]>([]);
  const make = useMutation({
    mutationFn: async () => {
      const body = { classId: f.classId, subjectId: f.subjectId, title: f.title.trim(), description: f.description.trim(), dueOn: f.dueOn, maxMarks: Number(f.maxMarks) || outOf, graded, draft: false, fileIds: [], breakId: f.breakId || null };
      const d = hw ? await app.api.homework.update(hw.id, body) : await app.api.homework.create(body);
      // Attached once the homework exists; one that fails is said by name, and the homework stays set.
      const failed: string[] = [];
      for (const file of files) await uploadFile(app.api, 'homework_attachment', d.id, file).catch(() => failed.push(file.name));
      return { d, failed };
    },
    onSuccess: ({ d, failed }) => onDone(d, failed), onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  const go = () => {
    const p: Record<string, string> = {};
    if (!f.classId) p.classId = t('admin.homework_page.choose_a_class');
    if (!f.subjectId) p.subjectId = t('admin.homework_page.choose_a_subject');
    if (f.title.trim().length < 3) p.title = t('admin.homework_page.give_the_homework_a_title');
    if (f.dueOn < schoolToday() && f.dueOn !== hw?.dueOn) p.dueOn = t('admin.homework_page.pick_today_or_a_later');
    setErr(p);
    if (Object.keys(p).length) shake.hit(); else make.mutate();
  };
  return (
    <Dialog title={hw ? t('admin.homework_page.change', { title: hw.title }) : t('admin.homework_page.set_homework')} onClose={onClose} width={560} shake={shake.cls}>
      <div className="stack">
        <div className="two">
          {!hw && <SelectField label={t('admin.homework_page.class_2')} value={f.classId} onChange={set('classId')} error={err.classId} options={[{ value: '', label: t('admin.homework_page.pick_a_class') }, ...(classes.data ?? []).map((c) => ({ value: c.id, label: t('admin.homework_page.class_3', { name: c.name }) }))]} />}
          <SelectField label={t('admin.homework_page.subject')} value={f.subjectId} onChange={set('subjectId')} error={err.subjectId} options={[{ value: '', label: t('admin.homework_page.pick_a_subject') }, ...subjects.map((s) => ({ value: s.id, label: s.name }))]} />
        </div>
        {breaks.length > 0 && <SelectField label={t('admin.homework_page.holiday_homework')} value={f.breakId} error={err.breakId} onChange={(v) => {
          // Due the day after the holiday unless a later day is already chosen.
          const b = breaks.find((x) => x.id === v);
          setF((x) => ({ ...x, breakId: v, dueOn: b && x.dueOn <= b.endsOn ? addDays(b.endsOn, 1) : x.dueOn }));
          setErr((e) => ({ ...e, breakId: '', dueOn: '', _: '' }));
        }} options={[{ value: '', label: t('admin.homework_page.not_for_a_holiday') }, ...breaks.map((b) => ({ value: b.id, label: t('admin.homework_page.break_dates', { name: b.name, from: fmtDate(b.startsOn), to: fmtDate(b.endsOn) }) }))]} />}
        <Field label={t('admin.homework_page.title')} value={f.title} onChange={set('title')} error={err.title} maxLength={120} placeholder={t('admin.homework_page.linear_equations_questions_1_to')} />
        <AreaField placeholder={t('admin.homework_page.what_to_do_optional_example')} label={t('admin.homework_page.what_to_do_optional')} value={f.description} onChange={set('description')} error={err.description} maxLength={1000} rows={3} />
        <div className="two">
          <DateField label={t('admin.homework_page.due_on')} value={f.dueOn} min={schoolToday()} onChange={set('dueOn')} error={err.dueOn} />
          {graded ? <NumberField label={t('admin.homework_page.marks_out_of')} min={1} max={100} value={f.maxMarks} onChange={set('maxMarks')} error={err.maxMarks} /> : <div className="help" style={{ alignSelf: 'center' }}>{t('admin.homework_page.checked_when_handed_in_not')}</div>}
        </div>
        {load.data && (
          <p className="help" style={{ margin: 0 }}>
            {load.data.busy && <span className="chip c" style={{ marginInlineEnd: 8 }}>{t('admin.homework_page.busy_day')}</span>}
            {[
              others.length ? t('admin.homework_page.due_that_day', { n: others.length, subjects: [...new Set(others.map((h) => h.subjectName))].join(', ') }) : t('admin.homework_page.nothing_due_that_day'),
              ...(load.data.papers.length ? [t('admin.homework_page.papers_that_day', { papers: load.data.papers.map((p) => `${p.subjectName} (${p.examName})`).join(', ') })] : []),
            ].join(' ')}
          </p>
        )}
        <Checkbox checked={graded} onChange={setGraded} label={t('admin.homework_page.marked_out_of_a_number')} />
        <Attach files={files} onChange={setFiles} />
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        <button className="btn" onClick={onClose}>{t('admin.homework_page.cancel')}</button>
        <button className="btn pri" disabled={make.isPending} onClick={go}>{make.isPending ? t('admin.homework_page.saving') : hw ? t('admin.homework_page.save_changes') : t('admin.homework_page.set_homework')}</button>
      </div>
    </Dialog>
  );
}

interface Draft { handed: boolean; score: string; feedback: string }

function HomeworkSheet({ id, canWrite, onChange, onClose, onSaved, onRemoved }: { id: string; canWrite: boolean; onChange: (d: HomeworkDetail) => void; onClose: () => void; onSaved: (msg: string) => void; onRemoved: () => void }) {
  const app = useApp();
  // Removed, the sheet fades out still showing it while the page refreshes: it keeps what it has, never asks for gone homework.
  const gone = useRef(false);
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ['homework', 'detail', id], queryFn: ({ queryKey }) => (gone.current ? Promise.resolve(qc.getQueryData<Awaited<ReturnType<typeof app.api.homework.detail>>>(queryKey)!) : app.api.homework.detail(id)) });
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(false);
  const shake = useShake();
  const d = detail.data;
  useEffect(() => { if (d) setDraft(Object.fromEntries(d.students.map((s) => [s.studentId, { handed: !!s.handedAt, score: s.score == null ? '' : String(s.score), feedback: s.feedback }]))); }, [d]);
  const save = useMutation({
    mutationFn: () => {
      const changed = d!.students.filter((s) => { const x = draft[s.studentId]; return x && (x.handed !== !!s.handedAt || x.score !== (s.score == null ? '' : String(s.score)) || x.feedback !== s.feedback); });
      return app.api.homework.mark(id, { marks: changed.map((s) => { const x = draft[s.studentId]!; return { studentId: s.studentId, handed: x.handed, score: x.score === '' ? null : Number(x.score), feedback: x.feedback }; }) });
    },
    onSuccess: (r) => { onSaved(t('admin.homework_page.saved_hand_ins_are_up')); setErr(''); setDraft(Object.fromEntries(r.students.map((s) => [s.studentId, { handed: !!s.handedAt, score: s.score == null ? '' : String(s.score), feedback: s.feedback }]))); void detail.refetch(); },
    onError: (e) => { setErr(Object.values(problem(e))[0]!); shake.hit(); },
  });
  const remove = useMutation({ mutationFn: () => app.api.homework.remove(id), onSuccess: () => { gone.current = true; onRemoved(); }, onError: (e) => { setErr((e as Error).message); setConfirm(false); } });
  const dirty = d ? d.students.some((s) => { const x = draft[s.studentId]; return x && (x.handed !== !!s.handedAt || x.score !== (s.score == null ? '' : String(s.score)) || x.feedback !== s.feedback); }) : false;
  useUnsaved(dirty);
  const nothing = !dirty || save.isPending;
  return (
    <Dialog title={d ? d.title : t('admin.homework_page.homework')} tag={d ? { text: t('admin.homework_page.class_4', { subjectName: d.subjectName, className: d.className }), tone: 'v' } : undefined} onClose={onClose} width={720} shake={shake.cls}>
      {!d ? <Skeleton kind="table" rows={5} /> : (
        <>
          {d.description && <p style={{ margin: '0 0 6px', font: '400 14px/1.5 var(--fb)', color: 'var(--ink2)' }}>{d.description}</p>}
          <div className="tgrow" style={{ margin: '8px 0 12px' }}>
            <span className="chip">{t('admin.homework_page.set_2')}{' '}{dateLabel(d.assignedOn)}</span><span className="chip a">{t('admin.homework_page.due')}{' '}{dateLabel(d.dueOn)}</span>{d.graded ? <span className="chip">{t('admin.homework_page.out_of')}{' '}{d.maxMarks}</span> : <span className="chip">{t('admin.homework_page.checked_not_marked')}</span>}<span className="chip g">{d.handedIn} {t('admin.homework_page.of')}{' '}{d.total} {t('admin.homework_page.handed_in_2')}</span>
            <FileChips files={d.files} />
          </div>
          <div className="lscroll" style={{ maxHeight: 'min(48dvh,420px)', border: '1px solid var(--line)', borderRadius: 16 }}>
            {d.students.map((s) => {
              const x = draft[s.studentId] ?? { handed: false, score: '', feedback: '' };
              return (
                <div key={s.studentId} className="hwr">
                  <span className="rn num">{s.rollNo || '–'}</span>
                  <span className="hwn" style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}><Avatar name={s.name} size={30} /><b style={{ font: '700 14px var(--fb)', overflowWrap: 'anywhere' }} data-tip={s.name}>{s.name}</b></span>
                  <Checkbox checked={x.handed} disabled={!canWrite} onChange={(handed) => setDraft({ ...draft, [s.studentId]: { ...x, handed } })} label={<span>{x.handed ? (s.onTime || !s.handedAt ? t('admin.homework_page.handed_in') : t('admin.homework_page.late')) : t('admin.homework_page.not_yet')}</span>} />
                  {d.graded ? <input className="hws" inputMode="numeric" aria-label={t('admin.homework_page.marks_for', { name: s.name })} placeholder="–" disabled={!canWrite || !x.handed} value={x.score} onChange={(e) => setDraft({ ...draft, [s.studentId]: { ...x, score: e.target.value.replace(/\D/g, '').slice(0, 3) } })} /> : <span />}
                  {(x.handed || s.files.length > 0 || !!s.answer) && (
                    <div style={{ gridColumn: '2 / -1', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', paddingBottom: 6 }}>
                      {s.answer && <p className="hwans" aria-label={t('admin.homework_page.written_answer_of', { name: s.name })}>{s.answer}</p>}
                      <FileChips files={s.files} />
                      <input className="hws" style={{ flex: '1 1 200px', width: 'auto', minWidth: 0, textAlign: 'start' }} aria-label={t('admin.homework_page.feedback_for', { name: s.name })} placeholder={t('admin.homework_page.a_word_of_feedback_the')} disabled={!canWrite} maxLength={300}
                        value={x.feedback} onChange={(e) => setDraft({ ...draft, [s.studentId]: { ...x, feedback: e.target.value } })} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {err && <div className="emsg" role="alert" style={{ marginTop: 10 }}>{err}</div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
            {canWrite ? (confirm
              ? <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="help">{t('admin.homework_page.remove_this_homework')}</span><button className="btn dngf sm" onClick={() => remove.mutate()}>{t('admin.homework_page.yes_remove')}</button><button className="btn sm" onClick={() => setConfirm(false)}>{t('admin.homework_page.keep')}</button></span>
              : <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><button className="btn dng" onClick={() => setConfirm(true)}>{t('admin.homework_page.remove_homework')}</button>{d && <button className="btn" onClick={() => onChange(d)}>{t('admin.homework_page.change_2')}</button>}</span>) : <span />}
            <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <button className="btn" onClick={onClose}>{t('admin.homework_page.close')}</button>
              {canWrite && <button className="btn pri" disabled={nothing} onClick={() => save.mutate()}>{save.isPending ? t('admin.homework_page.saving') : t('admin.homework_page.save_hand_ins')}</button>}
            </span>
          </div>
        </>
      )}
    </Dialog>
  );
}

/** Files to open in a new tab: their links last a few minutes, so each is fetched on the click. */
function FileChips({ files }: { files: HomeworkFile[] }) {
  const app = useApp();
  if (!files.length) return null;
  const open = (id: string) => void app.api.files.url(id, true).then((u) => window.open(u.url, '_blank', 'noopener')).catch(() => undefined);
  return <>{files.map((f) => <button key={f.id} type="button" className="chip v" data-tip={t('admin.student_files.open')} onClick={() => open(f.id)}>{f.name}</button>)}</>;
}
