import { useState, type CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AdmissionStages, DEFAULT_ADMISSION_STAGES, addDays, itemName, schoolToday, stageName, tx, visibleFields, type CustomValues, type FileRow, type AdmissionCategory, type AdmissionStage, type EnquiryPatch, type EnquiryRow, type EnquiryStage, type ListItem, type PointRule } from '@tangent/contracts';
import { uploadFile } from '@tangent/api-client';
import { EmptyNote, Checkbox, CustomFieldInputs, customLines, DateField, Dialog, ErrorLine, Field, FilePick, Icon, PhoneField, Select, SelectField, currentLanguage, useShake, EmptyState, t, tintFor, useUnsaved, confirmFirst, FormError } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { Page, useToast } from '../../app/Page';
import { AddBtn, AreaField, dateLabel, problem, useCountry, useGrades, useSetting } from '../../app/kit';
import { usePageTabs } from '../../app/tabs';
import { SecondParentFields, secondOf, type SecondDraft } from '../students/SecondParent';

type Column = { stage: EnquiryStage; label: string; hint: string; def?: AdmissionStage };
/** The school's stages (People → Settings), read the way the server reads them. */
function useStages(): AdmissionStage[] {
  const raw = useSetting<unknown>('admissions.stages', DEFAULT_ADMISSION_STAGES);
  const parsed = AdmissionStages.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_ADMISSION_STAGES;
}
/** A stage's name for the board: the fixed three, else the school's own name in the reader's language. */
const labelOf = (stages: AdmissionStage[], s: EnquiryStage) =>
  s === 'enquiry' ? t('admin.admissions_page.enquiry') : s === 'enrolled' ? t('admin.admissions_page.enrolled') : s === 'declined' ? t('admin.admissions_page.declined') : stageName(stages, s, currentLanguage());
/** A source as stored (older rows keep a key like `walk-in`), shown as words. */
const sourceLabel = (s: string) => tx(s.includes(' ') || /[A-Z]/.test(s) ? s : s.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()));
const refresh = (qc: ReturnType<typeof useQueryClient>) => void qc.invalidateQueries({ predicate: (q) => ['admissions', 'students', 'shell', 'dashboard', 'classes'].includes(String(q.queryKey[0])) });

export function AdmissionsPage() {
  const { tabs } = usePageTabs('/admissions');
  const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const [adding, setAdding] = useState(false);
  const [dlg, setDlg] = useState<{ kind: 'day' | 'enrol' | 'view'; row: EnquiryRow; to?: EnquiryStage } | null>(null);
  const [find, setFind] = useState('');
  const [gradeOf, setGradeOf] = useState('');
  const [sourceOf, setSourceOf] = useState('');
  const [longer, setLonger] = useState<Record<string, boolean>>({});
  const [declinedOpen, setDeclinedOpen] = useState(false);
  const [ranked, setRanked] = useState(false);
  const cats = useSetting<AdmissionCategory[]>('admissions.categories', []);
  const pts = useSetting<PointRule[]>('admissions.points', []);
  const list = useQuery({ queryKey: ['admissions'], queryFn: app.api.admissions.list });
  const grades = useGrades();
  const grade = (g: number) => grades.find((x) => x.value === String(g))?.label ?? t('admin.admissions_page.grade', { g });
  // The school's stages, with any stage it removed that still holds a card (shown after its own, until it is empty).
  const stages = useStages();
  const online = useSetting<boolean>('admissions.onlineForm', false);
  const label = (s: EnquiryStage) => labelOf(stages, s);
  const gone = [...new Set((list.data ?? []).map((r) => r.stage))].filter((s) => !['enquiry', 'enrolled', 'declined'].includes(s) && !stages.some((x) => x.key === s));
  const columns: Column[] = [
    { stage: 'enquiry', label: label('enquiry'), hint: t('admin.admissions_page.asked_about_a_seat') },
    ...stages.map((d) => ({ stage: d.key, label: label(d.key), hint: d.hint && tx(d.hint), def: d })),
    ...gone.map((g) => ({ stage: g, label: g, hint: t('admin.admissions_page.no_longer_a_stage') })),
    { stage: 'enrolled', label: label('enrolled'), hint: t('admin.admissions_page.now_a_student') },
  ];
  const flow = ['enquiry', ...stages.map((d) => d.key), 'enrolled'];
  const step = (s: EnquiryStage, by: 1 | -1) => { const i = flow.indexOf(s); return i < 0 ? (by > 0 ? flow[1] : undefined) : flow[i + by]; };
  const canWrite = app.user.permissions.includes('admissions.write');
  const rows = list.data ?? [];
  const move = useMutation({
    mutationFn: (v: { id: string; stage: EnquiryStage; stageOn?: string }) => app.api.admissions.patch(v.id, { stage: v.stage, stageOn: v.stageOn }),
    onSuccess: (r) => { refresh(qc); say(stages.find((d) => d.key === r.stage)?.tellFamily ? t('admin.admissions_page.moved_and_told', { childName: r.childName, label: label(r.stage), guardianName: r.guardianName }) : t('admin.admissions_page.moved_to', { childName: r.childName, label: label(r.stage) })); setDlg(null); },
    onError: (e) => say((e as Error).message, 'bad'),
  });
  const act = (r: EnquiryRow, to: EnquiryStage) => {
    if (stages.find((d) => d.key === to)?.needsDate) setDlg({ kind: 'day', row: r, to });
    else if (to === 'enrolled') setDlg({ kind: 'enrol', row: r });
    // A stage that messages the family is asked about first: a message sent cannot be taken back.
    else if (stages.find((d) => d.key === to)?.tellFamily) confirmFirst({ title: t('admin.admissions_page.tell_family_q', { label: label(to) }), body: t('admin.admissions_page.tell_family_body', { guardianName: r.guardianName, childName: r.childName }), yes: t('admin.admissions_page.tell_family_yes') }, () => move.mutate({ id: r.id, stage: to }));
    else move.mutate({ id: r.id, stage: to });
  };
  const declined = rows.filter((r) => r.stage === 'declined');
  const open = rows.filter((r) => r.stage !== 'enrolled' && r.stage !== 'declined').length;
  const enrolled = rows.filter((r) => r.stage === 'enrolled');
  const today = schoolToday();
  const inStage = (s: EnquiryStage) => rows.filter((r) => r.stage === s);
  const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  // The funnel: each stage's cards, and what is worth knowing about it.
  const live = rows.filter((r) => r.stage !== 'declined');
  const reach = (i: number) => live.filter((r) => { const at = flow.indexOf(r.stage); return at < 0 ? i <= 1 : at >= i; }).length;
  const most = Math.max(1, ...flow.map((s) => inStage(s).length));
  const note = (s: EnquiryStage, i: number) => {
    if (s === 'enquiry') return t('admin.admissions_page.asked_about_a_seat');
    if (s === 'enrolled') {
      if (!enrolled.length) return t('admin.admissions_page.now_a_student');
      return t('admin.admissions_page.days_on_average', { n: Math.round(enrolled.reduce((a, r) => a + days(r.createdAt, r.stageAt), 0) / enrolled.length) });
    }
    const def = stages.find((d) => d.key === s);
    if (def?.needsDate) return t('admin.admissions_page.n_this_week', { n: inStage(s).filter((r) => r.stageOn && r.stageOn >= today && r.stageOn <= addDays(today, 6)).length });
    if (def?.tellFamily) return t('admin.admissions_page.n_waiting_over_a_week', { n: inStage(s).filter((r) => days(r.stageAt, new Date().toISOString()) > 7).length });
    return t('admin.admissions_page.pct_reach_it', { pct: live.length ? Math.round((reach(i) / live.length) * 100) : 0 });
  };
  const sources = [...new Set(rows.map((r) => r.source))].sort();
  const words = find.trim().toLowerCase();
  const shown = rows.filter((r) => (!words || r.childName.toLowerCase().includes(words) || r.guardianName.toLowerCase().includes(words)) && (!gradeOf || String(r.gradeSought) === gradeOf) && (!sourceOf || r.source === sourceOf));
  const tags = (r: EnquiryRow) => {
    const def = stages.find((d) => d.key === r.stage);
    const missing = (def?.documents ?? []).filter((d) => !r.docs[d]);
    const out: { text: string; tone: string; done?: boolean }[] = [];
    if (r.stage === 'enrolled') return [{ text: dateLabel(r.stageAt.slice(0, 10)), tone: 'ok', done: true }];
    out.push({ text: sourceLabel(r.source), tone: '' });
    const cat = cats.find((c) => c.key === r.category);
    if (r.category) out.push({ text: cat ? itemName(cat, currentLanguage()) : r.category, tone: 'info' });
    if (pts.length && r.pointTotal) out.push({ text: t('admin.admissions_page.n_points', { n: r.pointTotal }), tone: '' });
    if (r.ageIssue) out.push({ text: t('admin.admissions_page.age_does_not_fit'), tone: 'warn' });
    if (r.acceptedOn) out.push({ text: t('admin.admissions_page.accepted'), tone: 'ok' });
    else if (r.acceptBy) out.push({ text: r.acceptBy < today ? t('admin.admissions_page.not_accepted_by', { date: dateLabel(r.acceptBy) }) : t('admin.admissions_page.accept_by', { date: dateLabel(r.acceptBy) }), tone: r.acceptBy < today ? 'warn' : 'info' });
    if (missing.length === 1) out.push({ text: t('admin.admissions_page.doc_missing', { doc: missing[0] }), tone: 'warn' });
    if (missing.length > 1) out.push({ text: t('admin.admissions_page.docs_missing', { n: missing.length }), tone: 'warn' });
    if (r.scores[r.stage]) out.push({ text: t('admin.admissions_page.scored', { score: r.scores[r.stage] }), tone: 'ok' });
    else if (r.stageOn) out.push({ text: `${label(r.stage)} · ${dateLabel(r.stageOn)}`, tone: 'info' });
    if (def?.tellFamily && days(r.stageAt, new Date().toISOString()) > 7) out.push({ text: t('admin.admissions_page.waiting_days', { n: days(r.stageAt, new Date().toISOString()) }), tone: 'warn' });
    return out;
  };
  return (
    <Page title={t('admin.admissions_page.admissions')} sub={rows.length ? t('admin.admissions_page.open_enrolled', { open, length: enrolled.length }) : t('admin.admissions_page.from_first_enquiry_to_first')} tabs={tabs} toast={toast} loading={list.isLoading && !list.data}
      error={list.isError && !list.data ? { message: (list.error as Error).message, retry: () => void list.refetch() } : null}
      actions={<>{online && <a className="btn" href={`${app.base}/apply`} target="_blank" rel="noreferrer"><Icon name="link" />{t('admin.admissions_page.the_page_families_apply_from')}</a>}{canWrite && <AddBtn onClick={() => setAdding(true)}>{t('admin.admissions_page.new_enquiry')}</AddBtn>}</>}
      overlays={<>
        {adding && <NewEnquiry onClose={() => setAdding(false)} onDone={() => { setAdding(false); refresh(qc); say(t('admin.admissions_page.enquiry_added')); }} />}
        {dlg?.kind === 'day' && dlg.to && <StageDay row={dlg.row} stage={label(dlg.to)} onClose={() => setDlg(null)} onPick={(d) => move.mutate({ id: dlg.row.id, stage: dlg.to!, stageOn: d })} busy={move.isPending} />}
        {dlg?.kind === 'enrol' && <Enrol row={dlg.row} onClose={() => setDlg(null)} onDone={(name, adm) => { setDlg(null); refresh(qc); say(t('admin.admissions_page.is_enrolled_admission_number', { name, adm })); }} />}
        {dlg?.kind === 'view' && <Details row={dlg.row} stages={stages} canWrite={canWrite} back={dlg.row.stage === 'declined' ? undefined : step(dlg.row.stage, -1)} next={dlg.row.stage === 'declined' ? undefined : step(dlg.row.stage, 1)} onClose={() => setDlg(null)} onMove={(stage) => act(dlg.row, stage)} onSaved={() => { refresh(qc); setDlg(null); say(t('admin.admissions_page.saved')); }} />}
        {ranked && <Ranking first={Number(gradeOf || grades[0]?.value || 1)} stages={stages} canWrite={canWrite} onClose={() => setRanked(false)} onOpen={(r) => { setRanked(false); setDlg({ kind: 'view', row: r }); }} />}
        {declinedOpen && <Dialog title={t('admin.admissions_page.declined_n', { n: declined.length })} onClose={() => setDeclinedOpen(false)} width={520}>
          <div className="rows">{declined.map((r) => <div key={r.id} className="row"><span className="grow"><b>{r.childName}</b><small>{grade(r.gradeSought)} · {r.guardianName}</small></span><button className="btn sm" onClick={() => { setDeclinedOpen(false); setDlg({ kind: 'view', row: r }); }}>{t('admin.admissions_page.open_it')}</button></div>)}</div>
        </Dialog>}
      </>}>
      {rows.length === 0 ? (
        <div><EmptyState scene="admissions" onAction={canWrite ? () => setAdding(true) : undefined} /></div>
      ) : (
        <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="card deep" style={{ padding: '24px 28px', gap: 18 }}>
            <div className="funnel" style={{ '--cn': flow.length } as CSSProperties}>
              {flow.map((s, i) => (
                <div key={s} className="fs"><span className="lbl">{label(s)}</span><b className="num">{inStage(s).length}</b>
                  <span className="bar"><i style={{ width: `${Math.round((inStage(s).length / most) * 100)}%`, background: s === 'enrolled' ? 'var(--ok-d)' : 'var(--bright)' }}></i></span>
                  <small>{note(s, i)}</small></div>
              ))}
            </div>
          </section>

          <div className="fbar">
            <div style={{ width: 300, maxWidth: '100%' }}><Field label="" icon="search" type="search" aria-label={t('admin.admissions_page.find')} placeholder={t('admin.admissions_page.find_a_child_or_guardian')} value={find} onChange={setFind} /></div>
            <Select style={{ width: 160 }} aria-label={t('admin.admissions_page.grade_3')} value={gradeOf} onChange={setGradeOf} options={[{ value: '', label: t('admin.admissions_page.every_grade') }, ...grades]} />
            <Select style={{ width: 240 }} aria-label={t('admin.admissions_page.how_they_found_us')} value={sourceOf} onChange={setSourceOf} options={[{ value: '', label: t('admin.admissions_page.however_they_found_us') }, ...sources.map((x) => ({ value: x, label: sourceLabel(x) }))]} />
            <span className="sp"></span>
            <button type="button" className="btn sm" onClick={() => setRanked(true)}><Icon name="sort" size={16} />{t('admin.admissions_page.ranked_list')}</button>
            {declined.length > 0 && <button type="button" className="lnk" style={{ color: 'var(--ink)' }} onClick={() => { setDeclinedOpen(true); }}>{t('admin.admissions_page.declined_n', { n: declined.length })}</button>}
          </div>

          <div className="board" style={{ '--cn': columns.length, '--kh': '500px' } as CSSProperties}>
            {columns.map((c) => {
              const all = shown.filter((r) => r.stage === c.stage);
              const items = longer[c.stage] ? all : all.slice(0, 5);
              return (
                <section key={c.stage} className="kcol" aria-label={c.label}>
                  <div className="kh"><div className="fx"><b>{c.label}</b><span className="sp"></span><span className={`tag xs num ${c.stage === 'enrolled' ? 'ok' : ''}`}>{all.length}</span></div><small>{c.hint || ' '}</small></div>
                  <div className="kb">
                    {all.length === 0 && <EmptyNote icon="waiting" title={t('admin.admissions_page.nothing_here')} />}
                    {items.map((r) => {
                      const tint = tintFor(r.childName);
                      return (
                        <div key={r.id} className={`kc ${dlg?.row.id === r.id ? 'on' : ''}`} role="button" tabIndex={0} style={{ cursor: 'pointer' }} aria-label={t('admin.admissions_page.open', { childName: r.childName })}
                          onClick={() => setDlg({ kind: 'view', row: r })} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDlg({ kind: 'view', row: r }); } }}>
                          <span className="av sm" style={{ background: tint.bg, color: tint.fg }} aria-hidden="true">{r.initials}</span>
                          <span className="grow"><b>{r.childName}</b><small>{grade(r.gradeSought)} · {r.stage === 'enrolled' && r.admissionNo ? r.admissionNo : r.guardianName}</small>
                            <span className="tags">{tags(r).map((x, i) => <span key={i} className={`tag xs ${x.tone}`}>{x.done && <Icon name="check" size={14} />}{x.text}</span>)}</span></span>
                        </div>
                      );
                    })}
                  </div>
                  {c.stage === 'enrolled' && all.length > 0 ? <a className="kf" href={`${app.base}/students`} onClick={(e) => { e.preventDefault(); app.go('/students'); }}>{t('admin.admissions_page.open_in_students')}<Icon name="next" size={14} /></a>
                    : all.length > 5 && <a className="kf" href={`#${c.stage}`} onClick={(e) => { e.preventDefault(); setLonger({ ...longer, [c.stage]: !longer[c.stage] }); }}>{longer[c.stage] ? t('admin.admissions_page.fewer') : t('admin.admissions_page.n_more', { n: all.length - 5 })}<Icon name={longer[c.stage] ? 'caretUp' : 'caretDown'} size={14} /></a>}
                </section>
              );
            })}
          </div>
        </div>
      )}
    </Page>
  );
}

function NewEnquiry({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const app = useApp();
  const grades = useGrades();
  const sources = useSetting<string[]>('admissions.sources', [t('admin.admissions_page.walk_in')]);
  const country = useCountry();
  const [f, setF] = useState({ childName: '', gradeSought: '', guardianName: '', phone: '', email: '', source: '', note: '' });
  const [second, setSecond] = useState<SecondDraft>(null);
  const rels = useSetting<ListItem[]>('lists.relationships', []);
  const [err, setErr] = useState<Record<string, string>>({});
  const [claim, setClaim] = useState<Claim>({ dob: '', category: '', categoryRef: '', points: [] });
  const shake = useShake();
  const set = (k: keyof typeof f) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const make = useMutation({
    mutationFn: () => app.api.admissions.create({ childName: f.childName.trim(), gradeSought: Number(f.gradeSought || grades[0]?.value || 1), guardianName: f.guardianName.trim(), phone: f.phone.trim(), email: f.email.trim(), source: f.source || sources[0] || t('admin.admissions_page.walk_in'), note: f.note.trim(), second: secondOf(second),
      dob: claim.dob || null, category: claim.category, categoryRef: claim.categoryRef.trim(), points: claim.points }),
    onSuccess: onDone, onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  const go = () => {
    const p: Record<string, string> = {};
    if (f.childName.trim().length < 2) p.childName = t('admin.admissions_page.enter_the_child_s_name');
    if (f.guardianName.trim().length < 2) p.guardianName = t('admin.admissions_page.enter_the_guardian_s_name');
    if (!f.phone.trim()) p.phone = t('admin.admissions_page.enter_a_phone_number');
    if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) p.email = t('admin.admissions_page.enter_a_valid_email_or');
    setErr(p);
    if (Object.keys(p).length) shake.hit(); else make.mutate();
  };
  return (
    <Dialog title={t('admin.admissions_page.new_enquiry')} onClose={onClose} width={560} shake={shake.cls}>
      <div className="stack">
        <div className="two">
          <Field placeholder={t('admin.admissions_page.child_s_name_example')} label={t('admin.admissions_page.child_s_name')} value={f.childName} onChange={set('childName')} error={err.childName} maxLength={80} />
          <SelectField label={t('admin.admissions_page.grade_wanted')} value={f.gradeSought || grades[0]?.value || ''} onChange={set('gradeSought')} options={grades} />
        </div>
        <Field placeholder={t('admin.admissions_page.guardian_s_name_example')} label={t('admin.admissions_page.guardian_s_name')} value={f.guardianName} onChange={set('guardianName')} error={err.guardianName} maxLength={80} />
        <div className="two">
          <PhoneField country={country} label={t('admin.admissions_page.phone')} value={f.phone} onChange={set('phone')} error={err.phone} />
          <Field label={t('admin.admissions_page.email_optional')} type="email" value={f.email} onChange={set('email')} error={err.email} />
        </div>
        <SecondParentFields value={second} onChange={setSecond} err={err} country={country} relations={rels} label={t('admin.second_parent.add')} />
        <ClaimFields v={claim} set={(p) => { setClaim((x) => ({ ...x, ...p })); setErr((e) => ({ ...e, ...Object.fromEntries(Object.keys(p).map((k) => [k, ''])), _: '' })); }} err={err} />
        <SelectField label={t('admin.admissions_page.how_they_found_us')} value={f.source || sources[0] || ''} onChange={set('source')} options={sources.map((s) => ({ value: s, label: s }))} />
        <AreaField placeholder={t('admin.admissions_page.note_optional_example')} label={t('admin.admissions_page.note_optional')} value={f.note} onChange={set('note')} rows={2} maxLength={400} />
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        <button className="btn" onClick={onClose}>{t('admin.admissions_page.cancel')}</button>
        <button className="btn pri" disabled={make.isPending} onClick={go}>{make.isPending ? t('admin.admissions_page.adding') : t('admin.admissions_page.add_enquiry')}</button>
      </div>
    </Dialog>
  );
}

function StageDay({ row, stage, onClose, onPick, busy }: { row: EnquiryRow; stage: string; onClose: () => void; onPick: (d: string) => void; busy: boolean }) {
  const [d, setD] = useState(addDays(schoolToday(), 3));
  return (
    <Dialog title={stage} tag={{ text: row.childName, tone: 'v' }} onClose={onClose} width={440}>
      <DateField label={t('admin.admissions_page.which_day')} value={d} onChange={setD} />
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{t('admin.admissions_page.cancel')}</button>
        <button className="btn pri" disabled={busy || !d} onClick={() => onPick(d)}>{busy ? t('admin.admissions_page.saving') : t('admin.admissions_page.move_on_that_day')}</button>
      </div>
    </Dialog>
  );
}

function Enrol({ row, onClose, onDone }: { row: EnquiryRow; onClose: () => void; onDone: (name: string, adm: string) => void }) {
  const app = useApp();
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes, staleTime: 5 * 60_000 });
  const grades = useGrades();
  const fit = (classes.data ?? []).filter((c) => c.grade === row.gradeSought);
  const [classId, setClassId] = useState('');
  const [dob, setDob] = useState(row.dob ?? '');
  const [err, setErr] = useState<Record<string, string>>({});
  const shake = useShake();
  const chosen = classId || fit[0]?.id || '';
  const enrol = useMutation({ mutationFn: () => app.api.admissions.enrol(row.id, { classId: chosen, dob }), onSuccess: (s) => onDone(s.name, s.admissionNo), onError: (e) => { setErr(problem(e)); shake.hit(); } });
  const go = () => {
    const p: Record<string, string> = {};
    if (!chosen) p.classId = t('admin.admissions_page.choose_a_class');
    if (!dob) p.dob = t('admin.admissions_page.enter_the_date_of_birth');
    setErr(p);
    if (Object.keys(p).length) shake.hit(); else enrol.mutate();
  };
  return (
    <Dialog title={t('admin.admissions_page.enrol_2', { childName: row.childName })} tag={{ text: grades.find((x) => x.value === String(row.gradeSought))?.label ?? t('admin.admissions_page.grade_2', { gradeSought: row.gradeSought }), tone: 'v' }} onClose={onClose} width={460} shake={shake.cls}>
      <div className="stack">
        <SelectField label={t('admin.admissions_page.class')} value={chosen} onChange={(v) => { setClassId(v); setErr({ ...err, classId: '' }); }} error={err.classId}
          options={(fit.length ? fit : classes.data ?? []).map((c) => ({ value: c.id, label: t('admin.admissions_page.class_students', { name: c.name, studentCount: c.studentCount }) }))} />
        <DateField label={t('admin.admissions_page.date_of_birth')} value={dob} max={schoolToday()} onChange={(v) => { setDob(v); setErr({ ...err, dob: '' }); }} error={err.dob} />
        {row.ageIssue && <div className="help" role="note">{ageWords(row.ageIssue)}</div>}
        <div className="help">{row.guardianName} · {row.phone || t('admin.admissions_page.no_phone_yet')} {t('admin.admissions_page.becomes_the_guardian_on_the')}</div>
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{t('admin.admissions_page.cancel')}</button>
        <button className="btn pri" disabled={enrol.isPending} onClick={go}>{enrol.isPending ? t('admin.admissions_page.enrolling') : t('admin.admissions_page.enrol_student')}</button>
      </div>
    </Dialog>
  );
}

function Details({ row, stages, canWrite, back, next, onClose, onMove, onSaved }: { row: EnquiryRow; stages: AdmissionStage[]; canWrite: boolean; back?: EnquiryStage; next?: EnquiryStage; onClose: () => void; onMove: (s: EnquiryStage) => void; onSaved: () => void }) {
  const app = useApp();
  const label = (s: EnquiryStage) => labelOf(stages, s);
  const here = stages.find((d) => d.key === row.stage);
  // Documents asked for at the stages reached so far (all of them once enrolled), and any already received.
  const reached = row.stage === 'enrolled' ? stages.length : stages.findIndex((d) => d.key === row.stage) + 1;
  const asked = [...new Set([...stages.slice(0, Math.max(reached, 0)).flatMap((d) => d.documents), ...Object.keys(row.docs)])];
  const [score, setScore] = useState(row.scores[row.stage] ?? '');
  const [docs, setDocs] = useState<Record<string, boolean>>(Object.fromEntries(asked.map((d) => [d, !!row.docs[d]])));
  const grades = useGrades();
  const sources = useSetting<string[]>('admissions.sources', [t('admin.admissions_page.walk_in')]);
  const country = useCountry();
  const locked = row.stage === 'enrolled' || !canWrite;
  const [f, setF] = useState({ childName: row.childName, gradeSought: String(row.gradeSought), guardianName: row.guardianName, phone: row.phone, email: row.email ?? '', source: row.source, note: row.note });
  const [err, setErr] = useState<Record<string, string>>({});
  const shake = useShake();
  const set = (k: keyof typeof f) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const was = { childName: row.childName, gradeSought: String(row.gradeSought), guardianName: row.guardianName, phone: row.phone, email: row.email ?? '', source: row.source, note: row.note };
  const docsChanged = asked.filter((d) => docs[d] !== !!row.docs[d]);
  const rels = useSetting<ListItem[]>('lists.relationships', []);
  const [second, setSecond] = useState<SecondDraft>(row.second ? { name: row.second.name, phone: row.second.phone, relation: row.second.relation ?? '' } : null);
  const secondChanged = JSON.stringify(secondOf(second) ?? null) !== JSON.stringify(row.second ? secondOf({ name: row.second.name, phone: row.second.phone, relation: row.second.relation ?? '' }) : null);
  const claimWas: Claim = { dob: row.dob ?? '', category: row.category, categoryRef: row.categoryRef, points: row.points };
  const [claim, setClaim] = useState<Claim>(claimWas);
  const claimChanged = (Object.keys(claimWas) as (keyof Claim)[]).filter((k) => JSON.stringify(claim[k]) !== JSON.stringify(claimWas[k]));
  const [accepted, setAccepted] = useState(!!row.acceptedOn);
  // The admission form: the application's own, else the school's open one (asked of the family online, filled here for a walk-in).
  const open = useQuery({ queryKey: ['apply', 'info'], queryFn: app.api.apply.info, staleTime: 60_000, enabled: !locked && !row.form });
  const form = row.form ?? open.data?.form ?? null;
  const [answers, setAnswers] = useState<CustomValues>(row.form?.answers ?? {});
  const given = form ? Object.fromEntries(visibleFields(form, answers).map((q) => [q.key, answers[q.key]])) : {};
  const answersChanged = !!form && JSON.stringify(given) !== JSON.stringify(row.form ? Object.fromEntries(visibleFields(row.form, row.form.answers).map((q) => [q.key, row.form!.answers[q.key]])) : {});
  const dirty = (Object.keys(f) as (keyof typeof f)[]).some((k) => f[k].trim() !== was[k]) || score.trim() !== (row.scores[row.stage] ?? '') || docsChanged.length > 0 || secondChanged || claimChanged.length > 0 || accepted !== !!row.acceptedOn || answersChanged;
  useUnsaved(dirty);
  const save = useMutation({
    mutationFn: () => {
      const b: EnquiryPatch = {};
      if (f.childName.trim() !== was.childName) b.childName = f.childName.trim();
      if (f.gradeSought !== was.gradeSought) b.gradeSought = Number(f.gradeSought);
      if (f.guardianName.trim() !== was.guardianName) b.guardianName = f.guardianName.trim();
      if (f.phone.trim() !== was.phone) b.phone = f.phone.trim();
      if (f.email.trim() !== was.email) b.email = f.email.trim();
      if (f.source !== was.source) b.source = f.source;
      if (f.note.trim() !== was.note) b.note = f.note.trim();
      if (here?.scored && score.trim() !== (row.scores[row.stage] ?? '')) b.score = score.trim();
      if (docsChanged.length) b.docs = Object.fromEntries(docsChanged.map((d) => [d, docs[d]!]));
      if (secondChanged) b.second = secondOf(second) ?? null;
      if (claimChanged.includes('dob')) b.dob = claim.dob || null;
      if (claimChanged.includes('category') || claimChanged.includes('categoryRef')) { b.category = claim.category; b.categoryRef = claim.categoryRef.trim(); }
      if (claimChanged.includes('points')) b.points = claim.points;
      if (accepted !== !!row.acceptedOn) b.accepted = accepted;
      if (answersChanged) b.answers = given;
      return app.api.admissions.patch(row.id, b);
    },
    onSuccess: onSaved, onError: (e) => { setErr(Object.fromEntries(Object.entries(problem(e)).map(([k, v]) => [k.startsWith('answers.') ? `custom.${k.slice(8)}` : k, v]))); shake.hit(); },
  });
  const go = () => {
    const p: Record<string, string> = {};
    if (f.childName.trim().length < 2) p.childName = t('admin.admissions_page.enter_the_child_s_name');
    if (f.guardianName.trim().length < 2) p.guardianName = t('admin.admissions_page.enter_the_guardian_s_name');
    if (!f.phone.trim()) p.phone = t('admin.admissions_page.enter_a_phone_number');
    if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) p.email = t('admin.admissions_page.enter_a_valid_email_or');
    setErr(p);
    if (Object.keys(p).length) shake.hit(); else save.mutate();
  };
  // A source the school has since removed stays choosable on the enquiry that has it.
  const sourceOptions = [...new Set([...sources, row.source])].map((s) => ({ value: s, label: sourceLabel(s) }));
  return (
    <Dialog title={row.childName} tag={{ text: label(row.stage), tone: row.stage === 'declined' ? 'a' : 'v' }} onClose={onClose} width={560} shake={shake.cls}>
      <div className="stack">
        {locked ? <>
          <div className="kv"><span>{t('admin.admissions_page.grade_3')}</span><b>{grades.find((x) => x.value === f.gradeSought)?.label ?? t('admin.admissions_page.grade_2', { gradeSought: f.gradeSought })}</b></div>
          <div className="kv"><span>{t('admin.admissions_page.guardian')}</span><b>{row.guardianName}</b></div>
          <div className="kv"><span>{t('admin.admissions_page.phone')}</span><b>{row.phone || t('admin.admissions_page.not_given')}</b></div>
          {row.email && <div className="kv"><span>{t('admin.admissions_page.email')}</span><b>{row.email}</b></div>}
          {row.second && <div className="kv"><span>{t('admin.second_parent.other_parent')}</span><b>{row.second.name} · {row.second.phone}</b></div>}
          <div className="kv"><span>{t('admin.admissions_page.found_us_through')}</span><b>{sourceLabel(row.source)}</b></div>
          {row.stageOn && <div className="kv"><span>{label(row.stage)}</span><b>{dateLabel(row.stageOn)}</b></div>}
          {Object.entries(row.scores).map(([k, v]) => <div key={k} className="kv"><span>{t('admin.admissions_page.score_at', { stage: label(k) })}</span><b>{v}</b></div>)}
          {row.dob && <div className="kv"><span>{t('admin.admissions_page.date_of_birth')}</span><b>{dateLabel(row.dob)}</b></div>}
          <ClaimLines row={row} />
          {row.form && customLines(row.form.fields, row.form.answers).map((l) => <div key={l.label} className="kv"><span>{l.label}</span><b style={{ overflowWrap: 'anywhere' }}>{l.text}</b></div>)}
          {row.stage !== 'enrolled' && <Papers id={row.id} canWrite={false} />}
          {asked.length > 0 && <div className="kv"><span>{t('admin.admissions_page.documents')}</span><b style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' }}>{asked.map((d) => <span key={d} className={`chip ${row.docs[d] ? 'g' : ''}`} data-tip={row.docs[d] ? t('admin.admissions_page.doc_received') : t('admin.admissions_page.doc_not_yet')}>{row.docs[d] && <Icon name="check" size={12} />}{tx(d)}</span>)}</b></div>}
          {row.note && <div className="kv"><span>{t('admin.admissions_page.note')}</span><b>{row.note}</b></div>}
          {row.stage === 'enrolled' && <div className="help">{t('admin.admissions_page.enrolled_change_their_details_on')}</div>}
        </> : <>
          <div className="two">
            <Field placeholder={t('admin.admissions_page.child_s_name_example')} label={t('admin.admissions_page.child_s_name')} value={f.childName} onChange={set('childName')} error={err.childName} maxLength={80} />
            <SelectField label={t('admin.admissions_page.grade_wanted')} value={f.gradeSought} onChange={set('gradeSought')} options={grades.some((g) => g.value === f.gradeSought) ? grades : [{ value: f.gradeSought, label: t('admin.admissions_page.grade_2', { gradeSought: f.gradeSought }) }, ...grades]} />
          </div>
          <Field placeholder={t('admin.admissions_page.guardian_s_name_example')} label={t('admin.admissions_page.guardian_s_name')} value={f.guardianName} onChange={set('guardianName')} error={err.guardianName} maxLength={80} />
          <div className="two">
            <PhoneField country={country} label={t('admin.admissions_page.phone')} value={f.phone} onChange={set('phone')} error={err.phone} />
            <Field label={t('admin.admissions_page.email_optional')} type="email" value={f.email} onChange={set('email')} error={err.email} />
          </div>
          <SecondParentFields value={second} onChange={setSecond} err={err} country={country} relations={rels} label={t('admin.second_parent.add')} />
          <SelectField label={t('admin.admissions_page.how_they_found_us')} value={f.source} onChange={set('source')} options={sourceOptions} />
          <ClaimFields v={claim} set={(p) => { setClaim((x) => ({ ...x, ...p })); setErr((e) => ({ ...e, ...Object.fromEntries(Object.keys(p).map((k) => [k, ''])), _: '' })); }} err={err} />
          {row.ageIssue && claim.dob === (row.dob ?? '') && <div className="help" role="note">{ageWords(row.ageIssue)}</div>}
          {here?.takesSeat && row.offeredOn && <div className="fld"><label>{t('admin.admissions_page.offer')}</label>
            <span className="help" style={{ margin: 0 }}>{row.acceptBy ? t('admin.admissions_page.offered_on_accept_by', { on: dateLabel(row.offeredOn), by: dateLabel(row.acceptBy) }) : t('admin.admissions_page.offered_on', { on: dateLabel(row.offeredOn) })}</span>
            <Checkbox checked={accepted} label={t('admin.admissions_page.family_accepted')} onChange={setAccepted} /></div>}
          {row.stageOn && <div className="kv"><span>{label(row.stage)}</span><b>{dateLabel(row.stageOn)}</b></div>}
          {Object.entries(row.scores).map(([k, v]) => <div key={k} className="kv"><span>{t('admin.admissions_page.score_at', { stage: label(k) })}</span><b>{v}</b></div>)}
          {here?.scored && <Field placeholder={t('admin.admissions_page.score_at_example')} label={t('admin.admissions_page.score_at', { stage: label(row.stage) })} value={score} onChange={(v) => { setScore(v); setErr({}); }} error={err.score} maxLength={20} hint={t('admin.admissions_page.a_mark_or_a_grade')} />}
          {form && <div className="stack" role="group" aria-label={form.title}><label className="help" style={{ margin: 0 }}>{form.title}</label>
            <CustomFieldInputs defs={visibleFields(form, answers)} values={answers} onChange={(v) => { setAnswers(v); setErr((e) => ({ ...e, _: '' })); }} errors={err} /></div>}
          <Papers id={row.id} canWrite={canWrite} />
          {asked.length > 0 && (
            <div className="fld">
              <label>{t('admin.admissions_page.documents_received')}</label>
              <div className="tgrow">{asked.map((d) => <Checkbox key={d} checked={!!docs[d]} label={tx(d)} onChange={(on) => setDocs({ ...docs, [d]: on })} />)}</div>
            </div>
          )}
          <AreaField placeholder={t('admin.admissions_page.note_example')} label={t('admin.admissions_page.note')} value={f.note} onChange={set('note')} rows={3} maxLength={400} />
          <FormError err={err} />
        </>}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        <span style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {!locked && (row.stage === 'declined' ? <button className="btn" onClick={() => onMove('enquiry')}>{t('admin.admissions_page.reopen')}</button> : <button className="btn dng" onClick={() => onMove('declined')}>{t('admin.admissions_page.decline')}</button>)}
          {!locked && back && <button className="btn" onClick={() => onMove(back)}>{t('admin.admissions_page.back_to_stage', { label: label(back) })}</button>}
        </span>
        <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <button className="btn" onClick={onClose}>{locked ? t('admin.admissions_page.close') : t('admin.admissions_page.cancel')}</button>
          {!locked && next && <button className="btn" disabled={dirty} data-tip={dirty ? t('admin.admissions_page.save_first') : undefined} onClick={() => onMove(next)}>{next === 'enrolled' ? t('admin.admissions_page.enrol') : t('admin.admissions_page.move_to', { label: label(next) })}</button>}
          {!locked && <button className="btn pri" disabled={!dirty || save.isPending} onClick={go}>{save.isPending ? t('admin.admissions_page.saving') : t('admin.admissions_page.save')}</button>}
        </span>
      </div>
    </Dialog>
  );
}

type Claim = { dob: string; category: string; categoryRef: string; points: string[] };

/** The years and months a child is on the cut-off day, and what the grade asks for. */
const ageWords = (a: NonNullable<EnquiryRow['ageIssue']>) => t(a.max ? 'admin.admissions_page.age_asks_range' : 'admin.admissions_page.age_asks_min',
  { years: Math.floor(a.months / 12), months: a.months % 12, date: dateLabel(a.on), min: a.min, max: a.max });

/** What the school's rules read: the birthday, the category with the reference it asks for, and the points earned. */
function ClaimFields({ v, set, err }: { v: Claim; set: (p: Partial<Claim>) => void; err: Record<string, string> }) {
  const cats = useSetting<AdmissionCategory[]>('admissions.categories', []);
  const pts = useSetting<PointRule[]>('admissions.points', []);
  const lang = currentLanguage();
  const cat = cats.find((c) => c.key === v.category);
  const total = pts.filter((p) => v.points.includes(p.key)).reduce((a, p) => a + p.points, 0);
  // Of one group a child earns one: picking another of it takes the first off.
  const pick = (p: PointRule) => set({ points: v.points.includes(p.key) ? v.points.filter((k) => k !== p.key) : [...v.points.filter((k) => !p.group || pts.find((x) => x.key === k)?.group !== p.group), p.key] });
  const catSelect = <SelectField label={t('admin.admissions_page.category')} value={v.category} onChange={(x) => set({ category: x })} error={err.category}
    options={[{ value: '', label: t('admin.admissions_page.no_category') }, ...cats.map((c) => ({ value: c.key, label: itemName(c, lang) })), ...(v.category && !cat ? [{ value: v.category, label: v.category }] : [])]} />;
  return <>
    <DateField label={t('admin.admissions_page.date_of_birth')} value={v.dob} max={schoolToday()} onChange={(x) => set({ dob: x })} error={err.dob} />
    {(cats.length > 0 || v.category) && (cat?.refLabel ? <div className="two">{catSelect}
      <Field label={tx(cat.refLabel)} placeholder={t('admin.admissions_page.ref_example')} value={v.categoryRef} onChange={(x) => set({ categoryRef: x })} error={err.categoryRef} maxLength={40} /></div> : catSelect)}
    {pts.length > 0 && <div className="fld" role="group" aria-label={t('admin.admissions_page.points')}><label>{t('admin.admissions_page.points_total', { n: total })}</label>
      <div className="tgrow">{pts.map((p) => <button key={p.key} type="button" className={`chip ${v.points.includes(p.key) ? 'v' : ''}`} aria-pressed={v.points.includes(p.key)} onClick={() => pick(p)}>{itemName(p, lang)} · {p.points}</button>)}</div>
      {err.points && <ErrorLine>{err.points}</ErrorLine>}</div>}
  </>;
}

/** The category, points and draw an application has, read only. */
function ClaimLines({ row }: { row: EnquiryRow }) {
  const cats = useSetting<AdmissionCategory[]>('admissions.categories', []);
  const pts = useSetting<PointRule[]>('admissions.points', []);
  const lang = currentLanguage();
  const cat = cats.find((c) => c.key === row.category);
  return <>
    {row.category && <div className="kv"><span>{t('admin.admissions_page.category')}</span><b>{[cat ? itemName(cat, lang) : row.category, row.categoryRef].filter(Boolean).join(' · ')}</b></div>}
    {row.points.length > 0 && <div className="kv"><span>{t('admin.admissions_page.points_total', { n: row.pointTotal })}</span><b>{pts.filter((p) => row.points.includes(p.key)).map((p) => itemName(p, lang)).join(', ')}</b></div>}
    {row.drawNo !== null && <div className="kv"><span>{t('admin.admissions_page.drawn')}</span><b className="num">{row.drawNo}</b></div>}
    {row.offeredOn && <div className="kv"><span>{t('admin.admissions_page.offer')}</span><b>{[t('admin.admissions_page.offered_on', { on: dateLabel(row.offeredOn) }), row.acceptedOn ? t('admin.admissions_page.accepted_on', { on: dateLabel(row.acceptedOn) }) : row.acceptBy ? t('admin.admissions_page.accept_by', { date: dateLabel(row.acceptBy) }) : ''].filter(Boolean).join(' · ')}</b></div>}
  </>;
}

const RANK_COLS = '48px minmax(0,2fr) 80px 90px 70px minmax(0,1.2fr)';

/** A grade's open applications in the order seats go, its seats by category, and the draw of lots that breaks ties. */
function Ranking({ first, stages, canWrite, onClose, onOpen }: { first: number; stages: AdmissionStage[]; canWrite: boolean; onClose: () => void; onOpen: (r: EnquiryRow) => void }) {
  const app = useApp();
  const grades = useGrades();
  const cats = useSetting<AdmissionCategory[]>('admissions.categories', []);
  const lang = currentLanguage();
  const [grade, setGrade] = useState(String(first));
  const q = useQuery({ queryKey: ['admissions', 'ranking', grade], queryFn: () => app.api.admissions.ranking(Number(grade)) });
  const qc = useQueryClient();
  const [err, setErr] = useState('');
  const draw = useMutation({ mutationFn: () => app.api.admissions.draw(Number(grade)), onSuccess: (r) => { qc.setQueryData(['admissions', 'ranking', grade], r); refresh(qc); }, onError: (e) => setErr((e as Error).message) });
  const r = q.data;
  const poolName = (k: string) => k ? itemName(cats.find((c) => c.key === k) ?? { name: k }, lang) : t('admin.admissions_page.open_seats');
  return (
    <Dialog title={t('admin.admissions_page.ranked_list')} onClose={onClose} width={820}>
      <div className="stack">
        <div className="fend"><SelectField fit label={t('admin.admissions_page.grade_3')} value={grade} onChange={(g) => { setGrade(g); setErr(''); }} options={grades} />
          {canWrite && r && r.rows.length > 0 && !r.drawnOn && <button className="btn" disabled={draw.isPending} onClick={() => confirmFirst({ title: t('admin.admissions_page.draw_lots_q'), body: t('admin.admissions_page.draw_lots_body', { n: r.rows.length }), yes: t('admin.admissions_page.draw_lots') }, () => draw.mutate())}>{t('admin.admissions_page.draw_lots')}</button>}</div>
        {r?.drawnOn && <p className="help" style={{ margin: 0 }}>{t('admin.admissions_page.lots_drawn_on', { date: dateLabel(r.drawnOn.slice(0, 10)) })}</p>}
        {r && r.seats !== null && <div className="tgrow">{r.pools.map((p) => <span key={p.category} className={`chip ${p.taken >= (p.seats ?? 0) ? 'a' : 'g'}`}>{t('admin.admissions_page.pool_left', { pool: poolName(p.category), left: Math.max(0, (p.seats ?? 0) - p.taken), seats: p.seats ?? 0 })}</span>)}</div>}
        {r && r.seats === null && <p className="help" style={{ margin: 0 }}>{t('admin.admissions_page.no_seat_limit')}</p>}
        {err && <ErrorLine>{err}</ErrorLine>}
        {q.isError ? <EmptyNote icon="warning" title={t('admin.admissions_page.ranking_did_not_load')} body={(q.error as Error).message} />
          : !r ? <p className="help" style={{ margin: 0 }}>{t('admin.admissions_page.loading_ranking')}</p>
          : !r.rows.length ? <EmptyNote icon="waiting" title={t('admin.admissions_page.no_open_applications')} body={t('admin.admissions_page.no_open_applications_body')} />
          : <div className="tbl scroll-x"><div style={{ minWidth: 700 }} className="lscroll">
            <div className="grd th" style={{ '--cols': RANK_COLS } as CSSProperties}><span>#</span><span>{t('admin.admissions_page.child')}</span><span>{t('admin.admissions_page.points')}</span><span>{t('admin.admissions_page.score')}</span><span>{t('admin.admissions_page.drawn')}</span><span>{t('admin.admissions_page.stage')}</span></div>
            {r.rows.map((x) => (
              <div key={x.id} className="grd rw" role="button" tabIndex={0} style={{ '--cols': RANK_COLS, height: 'auto', minHeight: 56, paddingBlock: 8, cursor: 'pointer' } as CSSProperties}
                onClick={() => onOpen(x)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(x); } }}>
                <b className="num">{x.rank}</b>
                <span style={{ minWidth: 0 }}><b>{x.childName}</b><small className="help" style={{ display: 'block', overflowWrap: 'anywhere' }}>{[x.category ? poolName(x.category) : '', x.guardianName].filter(Boolean).join(' · ')}</small></span>
                <span className="num">{x.pointTotal}</span><span className="num">{x.score || '–'}</span><span className="num">{x.drawNo ?? '–'}</span>
                <span><span className="chip">{labelOf(stages, x.stage)}</span></span>
              </div>
            ))}
          </div></div>}
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>{t('admin.admissions_page.close')}</button></div>
      </div>
    </Dialog>
  );
}

const fileSize = (b: number) => (b > 1024 * 1024 ? t('admin.student_files.mb', { p0: (b / 1024 / 1024).toFixed(1) }) : t('admin.student_files.kb', { p0: Math.max(1, Math.round(b / 1024)) }));

/** An application's papers (uploaded by the family with it, or by the office): opened here, and the student's once enrolled. */
function Papers({ id, canWrite }: { id: string; canWrite: boolean }) {
  const app = useApp();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['files', 'student_document', id], queryFn: () => app.api.files.list('student_document', id) });
  const [err, setErr] = useState('');
  const add = useMutation({ mutationFn: (file: File) => uploadFile(app.api, 'student_document', id, file), onSuccess: () => { setErr(''); void qc.invalidateQueries({ queryKey: ['files', 'student_document', id] }); }, onError: (e) => setErr((e as Error).message) });
  const open = async (f: FileRow) => { try { window.open((await app.api.files.url(f.id, true)).url, '_blank', 'noopener'); } catch (e) { setErr((e as Error).message); } };
  const rows = list.data ?? [];
  if (!rows.length && !canWrite) return null;
  return (
    <div className="fld" role="group" aria-label={t('admin.admissions_page.papers')}>
      <label>{t('admin.admissions_page.papers')}</label>
      {rows.map((f) => <div key={f.id} className="kv" style={{ alignItems: 'center' }}>
        <button type="button" className="chip" style={{ overflowWrap: 'anywhere', textAlign: 'start' }} onClick={() => void open(f)} disabled={f.status !== 'clean'} data-tip={f.status === 'clean' ? t('admin.admissions_page.open_paper') : t('admin.admissions_page.paper_being_checked')}>{f.name}</button>
        <b className="num">{fileSize(f.bytes)}</b></div>)}
      {canWrite && <div><FilePick accept="application/pdf,image/jpeg,image/png" className="btn sm" disabled={add.isPending} onPick={(file) => add.mutate(file)}>{add.isPending ? t('admin.admissions_page.uploading') : t('admin.admissions_page.add_a_paper')}</FilePick></div>}
      {err && <ErrorLine>{err}</ErrorLine>}
    </div>
  );
}
