import { useState, type CSSProperties, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { admissionStages, papersMissing, addDays, fmtDate, fmtMoney, itemName, schoolInstant, schoolMinutes, schoolToday, stageName, tx, visibleFields, type AdmissionSlotPut, type AdmissionSlotRow, type CustomValues, type AdmissionCategory, type AdmissionStage, type EnquiryPatch, type EnquiryRow, type EnquiryStage, type ListItem, type PointRule, papersHeld, type CustomFieldsSetting, type StudentPaper } from '@tangent/contracts';
import { Board, EmptyNote, NotYet, Checkbox, CustomFieldInputs, customLines, DateField, Dialog, ErrorLine, Field, gradeLabel, Icon, Stream, useGoing, type IconName, NumberField, PhoneField, Select, SelectField, TimeField, currentLanguage, useShake, EmptyState, t, useUnsaved, confirmFirst, FormError } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { Page, useToast } from '../../app/Page';
import { FormDialog } from '../../app/parts';
import { AddBtn, AreaField, Avatar, dateLabel, problem, useCountry, useGrades, useSetting } from '../../app/kit';
import { usePageTabs } from '../../app/tabs';
import { PaperList } from '../students/Papers';
import { StudentForm } from '../students/StudentForm';
import { DeclineDialog, Followups } from './Followups';
import { SecondParentFields, secondOf, type SecondDraft } from '../students/SecondParent';

type Column = { stage: EnquiryStage; label: string; hint: string; def?: AdmissionStage };
/** The school's stages from the first enquiry to enrolment (People → Settings), read the way the server reads them. */
const useStages = (): AdmissionStage[] => admissionStages(useSetting<unknown>('admissions.stages', undefined));
/** A stage's name for the board: the school's own in the reader's language; a child not taken is only ever "declined". */
const labelOf = (stages: AdmissionStage[], s: EnquiryStage) => (s === 'declined' ? t('admin.admissions_page.declined') : stages.some((x) => x.key === s) ? stageName(stages, s, currentLanguage()) : sourceLabel(s));
/** A source as stored (older rows keep a key like `walk-in`), or the key of a stage the school removed, shown as words. */
const sourceLabel = (s: string) => tx(s.includes(' ') || /[A-Z]/.test(s) ? s : s.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()));
const refresh = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ predicate: (q) => ['admissions', 'students', 'shell', 'dashboard', 'classes'].includes(String(q.queryKey[0])) });

export function AdmissionsPage() {
  const { tab, tabs } = usePageTabs('/admissions');
  return tab === 'followups' ? <Followups tabs={tabs} /> : <Enquiries tabs={tabs} />;
}

function Enquiries({ tabs }: { tabs: ReactNode }) {
  const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const [adding, setAdding] = useState(false);
  const [dlg, setDlg] = useState<{ kind: 'day' | 'enrol' | 'view' | 'decline'; row: EnquiryRow; to?: EnquiryStage } | null>(null);
  const [find, setFind] = useState('');
  const [gradeOf, setGradeOf] = useState('');
  const [sourceOf, setSourceOf] = useState('');
  const [declinedOpen, setDeclinedOpen] = useState(false);
  const [ranked, setRanked] = useState(false);
  const [times, setTimes] = useState(false);
  const reasons = useSetting<string[]>('admissions.declineReasons', []);
  const cats = useSetting<AdmissionCategory[]>('admissions.categories', []);
  const pts = useSetting<PointRule[]>('admissions.points', []);
  const list = useQuery({ queryKey: ['admissions'], queryFn: app.api.admissions.list });
  const grades = useGrades();
  const grade = (g: number) => grades.find((x) => x.value === String(g))?.label ?? gradeLabel(g);
  // The school's stages, with any stage it removed that still holds a card (shown after its own, until it is empty).
  const stages = useStages();
  const online = useSetting<boolean>('admissions.onlineForm', false);
  const feeAmount = useSetting<number>('admissions.applicationFee', 0);
  const label = (s: EnquiryStage) => labelOf(stages, s);
  const gone = [...new Set((list.data ?? []).map((r) => r.stage))].filter((s) => s !== 'declined' && !stages.some((x) => x.key === s));
  const last = stages.at(-1)!;
  const columns: Column[] = [
    ...stages.slice(0, -1).map((d) => ({ stage: d.key, label: label(d.key), hint: d.hint && tx(d.hint), def: d })),
    ...gone.map((g) => ({ stage: g, label: label(g), hint: t('admin.admissions_page.no_longer_a_stage') })),
    { stage: 'enrolled', label: label('enrolled'), hint: last.hint && tx(last.hint) },
  ];
  // A ranked list is for a school that ranks: by points, a score, seats a grade is short of, or a draw.
  const seats = useSetting<unknown[]>('admissions.seats', []);
  const ranks = pts.length > 0 || cats.length > 0 || seats.length > 0 || stages.some((d) => d.scored);
  const flow = stages.map((d) => d.key);
  const step = (s: EnquiryStage, by: 1 | -1) => { const i = flow.indexOf(s); return i < 0 ? (by > 0 ? flow[1] : undefined) : flow[i + by]; };
  const canWrite = app.user.permissions.includes('admissions.write');
  // A card is drawn in its new stage while that stage's question is open and while the move is saved, without the day and the
  // offer's dates of the one it left (the server clears them too); the newest in a stage is on top.
  const { going, put, back } = useGoing<EnquiryStage>();
  const rows = (list.data ?? []).map((r) => (going[r.id] ? { ...r, stage: going[r.id]!, stageAt: new Date().toISOString(), stageOn: null, slot: null, acceptBy: null, acceptedOn: null } : r)).sort((a, b) => b.stageAt.localeCompare(a.stageAt));
  /** The answer goes on the board at once, before the list is asked for again: a card never shows the stage it left. */
  const saved = (r: EnquiryRow) => { qc.setQueryData<EnquiryRow[]>(['admissions'], (l) => l?.map((x) => (x.id === r.id ? r : x))); void refresh(qc); };
  const shut = () => { if (dlg?.to) back(dlg.row.id, dlg.to); setDlg(null); };
  /** A move that messages the family says so before it is made: a message sent cannot be taken back. */
  const tells = (r: EnquiryRow, to: EnquiryStage) => (stages.find((d) => d.key === to)?.tellFamily && (r.phone || r.email) ? t('admin.admissions_page.tell_family_body', { guardianName: r.guardianName, childName: r.childName }) : undefined);
  const moved = (r: EnquiryRow) => { saved(r); say(t(tells(r, r.stage) ? 'admin.admissions_page.moved_and_told' : 'admin.admissions_page.moved_to', { childName: r.childName, label: label(r.stage), guardianName: r.guardianName })); };
  const move = useMutation({
    mutationFn: (v: { id: string; stage: EnquiryStage }) => app.api.admissions.patch(v.id, { stage: v.stage }),
    // The record the move was made from closes; one opened since shows the new stage, and stays.
    onSuccess: (r) => { moved(r); setDlg((d) => (d?.row.id === r.id && d.row.stage !== r.stage ? null : d)); },
    onError: (e) => say((e as Error).message, 'bad'),
    onSettled: (_r, _e, v) => back(v.id, v.stage),
  });
  /** Every move, dropped or pressed: to its new stage at once, then whatever that stage asks first. */
  const act = (r: EnquiryRow, to: EnquiryStage) => {
    put(r.id, to);
    const told = tells(r, to);
    if (stages.find((d) => d.key === to)?.needsDate) setDlg({ kind: 'day', row: r, to });
    else if (to === 'enrolled') setDlg({ kind: 'enrol', row: r, to });
    // Why is asked only where the school keeps its reasons.
    else if (to === 'declined' && reasons.length) setDlg({ kind: 'decline', row: r, to });
    else if (told) confirmFirst({ title: t('admin.admissions_page.tell_family_q', { label: label(to) }), body: told, yes: t('admin.admissions_page.tell_family_yes'), danger: false }, () => move.mutate({ id: r.id, stage: to }), () => back(r.id, to));
    else move.mutate({ id: r.id, stage: to });
  };
  /** Why a child cannot go to a stage, as the server would say it: enrolled for good, a stage the school removed, papers still to come. */
  const refuse = (r: EnquiryRow, to: EnquiryStage) => {
    if (r.stage === 'enrolled') return t('admin.admissions_page.enrolled_change_their_details_on');
    if (to === 'declined') return undefined;
    if (!flow.includes(to)) return t('admin.admissions_page.no_longer_a_stage');
    const short = flow.indexOf(to) > flow.indexOf(r.stage) ? papersMissing(stages, to, r.docs) : [];
    return short.length ? t('admin.admissions_page.needed_first', { names: short.map((d) => tx(d)).join(', ') }) : undefined;
  };
  const declined = rows.filter((r) => r.stage === 'declined');
  const open = rows.filter((r) => r.stage !== 'enrolled' && r.stage !== 'declined').length;
  const enrolled = rows.filter((r) => r.stage === 'enrolled').length;
  const today = schoolToday();
  const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  const sources = [...new Set(rows.map((r) => r.source))].sort();
  const words = find.trim().toLowerCase();
  const shown = rows.filter((r) => (!words || r.childName.toLowerCase().includes(words) || r.guardianName.toLowerCase().includes(words)) && (!gradeOf || String(r.gradeSought) === gradeOf) && (!sourceOf || r.source === sourceOf));
  // The heads say how many of the children shown got to each stage (one in a stage the school removed had applied, and that stage is as far along as the one before it), and what is worth knowing there.
  const live = shown.filter((r) => r.stage !== 'declined');
  const share = (s: EnquiryStage) => { const i = flow.includes(s) ? flow.indexOf(s) : flow.length - 2; return live.length ? live.filter((r) => { const at = flow.indexOf(r.stage); return at < 0 ? i <= 1 : at >= i; }).length / live.length : 0; };
  const note = (c: Column) => {
    const here = live.filter((r) => r.stage === c.stage);
    if (c.stage === 'enrolled' && here.length) return t('admin.admissions_page.days_on_average', { n: Math.round(here.reduce((a, r) => a + days(r.createdAt, r.stageAt), 0) / here.length) });
    if (c.stage === 'enrolled' || c.stage === 'enquiry' || !c.def) return c.hint;
    if (c.def.needsDate) return t('admin.admissions_page.n_this_week', { n: here.filter((r) => r.stageOn && r.stageOn >= today && r.stageOn <= addDays(today, 6)).length });
    if (c.def.tellFamily) return t('admin.admissions_page.n_waiting_over_a_week', { n: here.filter((r) => days(r.stageAt, new Date().toISOString()) > 7).length });
    return t('admin.admissions_page.pct_reach_it', { pct: Math.round(share(c.stage) * 100) });
  };
  /** What matters about a child's application, a line each: what is in the way first, then what is set. */
  const lines = (r: EnquiryRow) => {
    const def = stages.find((d) => d.key === r.stage);
    const missing = (def?.documents ?? []).filter((d) => !r.docs[d]);
    const out: { icon: IconName; text: string; tone?: 'bad' | 'warn' | 'ok' }[] = [];
    if (r.stage === 'enrolled') return [{ icon: 'check', text: dateLabel(r.stageAt.slice(0, 10)), tone: 'ok' }] satisfies typeof out;
    if (r.ageIssue) out.push({ icon: 'warning', text: t('admin.admissions_page.age_does_not_fit'), tone: 'warn' });
    if (missing.length) out.push({ icon: 'file', text: missing.length === 1 ? t('admin.admissions_page.doc_missing', { doc: tx(missing[0]!) }) : t('admin.admissions_page.docs_missing', { n: missing.length }), tone: 'warn' });
    // The fee is taken when a family applies: a reminder only while the application is at that point.
    if (feeAmount > 0 && !r.feePaid && (r.stage === 'enquiry' || r.stage === stages[1]?.key)) out.push({ icon: 'fees', text: t('admin.admissions_page.fee_due'), tone: 'warn' });
    if (r.acceptedOn) out.push({ icon: 'check', text: t('admin.admissions_page.accepted'), tone: 'ok' });
    else if (r.acceptBy) out.push({ icon: 'calendarEnd', text: t(r.acceptBy < today ? 'admin.admissions_page.not_accepted_by' : 'admin.admissions_page.accept_by', { date: dateLabel(r.acceptBy) }), tone: r.acceptBy < today ? 'bad' : r.acceptBy === today ? 'warn' : undefined });
    if (def?.tellFamily && days(r.stageAt, new Date().toISOString()) > 7) out.push({ icon: 'time', text: t('admin.admissions_page.waiting_days', { n: days(r.stageAt, new Date().toISOString()) }), tone: 'warn' });
    if (r.scores[r.stage]) out.push({ icon: 'check', text: t('admin.admissions_page.scored', { score: r.scores[r.stage] }), tone: 'ok' });
    else if (r.stageOn) out.push({ icon: 'calendar', text: r.slot ? slotWhen(r.slot.startsAt) : dateLabel(r.stageOn) });
    const cat = cats.find((c) => c.key === r.category);
    if (r.category) out.push({ icon: 'people', text: cat ? itemName(cat, currentLanguage()) : r.category });
    if (pts.length && r.pointTotal) out.push({ icon: 'sort', text: t('admin.admissions_page.n_points', { n: r.pointTotal }) });
    return out;
  };
  return (
    <Page title={t('admin.admissions_page.admissions')} sub={rows.length ? t('admin.admissions_page.open_enrolled', { open, length: enrolled }) : t('admin.admissions_page.from_first_enquiry_to_first')} tabs={tabs} toast={toast} loading={list.isLoading && !list.data}
      error={list.isError && !list.data ? { message: (list.error as Error).message, retry: () => void list.refetch() } : null}
      actions={<>{online && <a className="btn" href={`${app.base}/apply`} target="_blank" rel="noreferrer"><Icon name="link" />{t('admin.admissions_page.the_page_families_apply_from')}</a>}
        {stages.some((d) => d.needsDate) && <button type="button" className="btn" onClick={() => setTimes(true)}>{t('admin.admissions_page.test_times')}</button>}
        {ranks && <button type="button" className="btn" onClick={() => setRanked(true)}>{t('admin.admissions_page.ranked_list')}</button>}
        {declined.length > 0 && <button type="button" className="btn" onClick={() => setDeclinedOpen(true)}>{t('admin.admissions_page.declined_n', { n: declined.length })}</button>}
        {canWrite && <AddBtn onClick={() => setAdding(true)}>{t('admin.admissions_page.new_enquiry')}</AddBtn>}</>}
      overlays={<>
        {adding && <NewEnquiry onClose={() => setAdding(false)} onDone={() => { setAdding(false); refresh(qc); say(t('admin.admissions_page.enquiry_added')); }} />}
        {dlg?.kind === 'day' && <StageDay row={dlg.row} stage={dlg.to!} title={label(dlg.to!)} note={tells(dlg.row, dlg.to!)} run={(day) => app.api.admissions.patch(dlg.row.id, { stage: dlg.to, ...day })} onClose={shut} onDone={(r) => { moved(r); shut(); }} />}
        {dlg?.kind === 'decline' && <DeclineDialog child={dlg.row.childName} reasons={reasons} run={(declineReason) => app.api.admissions.patch(dlg.row.id, { stage: 'declined', declineReason })} onClose={shut} onDone={(r) => { moved(r); shut(); }} />}
        {dlg?.kind === 'enrol' && <Enrol row={dlg.row} note={tells(dlg.row, 'enrolled')} onClose={shut} onDone={(name, adm) => { saved({ ...dlg.row, stage: 'enrolled', stageAt: new Date().toISOString(), admissionNo: adm }); shut(); say(t(tells(dlg.row, 'enrolled') ? 'admin.admissions_page.is_enrolled_and_told' : 'admin.admissions_page.is_enrolled_admission_number', { name, adm, guardianName: dlg.row.guardianName })); }} />}
        {dlg?.kind === 'view' && <Details row={dlg.row} stages={stages} canWrite={canWrite} moving={move.isPending} back={dlg.row.stage === 'declined' ? undefined : step(dlg.row.stage, -1)} next={dlg.row.stage === 'declined' ? undefined : step(dlg.row.stage, 1)} onClose={() => setDlg(null)} onMove={(stage) => act(dlg.row, stage)} onSaved={(r) => { saved(r); setDlg(null); say(t('admin.admissions_page.saved')); }} />}
        {times && <Times stages={stages.filter((d) => d.needsDate)} canWrite={canWrite} onClose={() => setTimes(false)} />}
        {ranked && <Ranking first={Number(gradeOf || grades[0]?.value || 1)} stages={stages} canWrite={canWrite} onClose={() => setRanked(false)} onOpen={(r) => { setRanked(false); setDlg({ kind: 'view', row: r }); }} />}
        {declinedOpen && <Dialog title={t('admin.admissions_page.declined_n', { n: declined.length })} onClose={() => setDeclinedOpen(false)} width={560}>
          <div className="rows lscroll">{declined.map((r) => <div key={r.id} className="row"><span className="grow"><b>{r.childName}</b><small>{[grade(r.gradeSought), r.guardianName, r.declineReason && itemName({ name: r.declineReason }, currentLanguage())].filter(Boolean).join(' · ')}</small></span><button className="btn sm" onClick={() => { setDeclinedOpen(false); setDlg({ kind: 'view', row: r }); }}>{t('admin.admissions_page.open_it')}</button></div>)}</div>
        </Dialog>}
      </>}>
      {rows.length === 0 ? (
        <div><EmptyState scene="admissions" onAction={canWrite ? () => setAdding(true) : undefined} /></div>
      ) : (
        <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="fbar">
            <div style={{ flex: '9 1 200px', maxWidth: 340 }}><Field label="" icon="search" type="search" aria-label={t('admin.admissions_page.find')} placeholder={t('admin.admissions_page.find_a_child_or_guardian')} value={find} onChange={setFind} /></div>
            <Select style={{ flex: '1 1 150px', maxWidth: 170 }} aria-label={t('admin.admissions_page.grade_3')} value={gradeOf} onChange={setGradeOf} options={[{ value: '', label: t('admin.admissions_page.every_grade') }, ...grades]} />
            <Select style={{ flex: '1 1 158px', maxWidth: 170 }} aria-label={t('admin.admissions_page.how_they_found_us')} value={sourceOf} onChange={setSourceOf} options={[{ value: '', label: t('admin.admissions_page.every_source') }, ...sources.map((x) => ({ value: x, label: sourceLabel(x) }))]} />
          </div>

          {!live.length && shown.length < rows.length ? <EmptyNote icon="search" title={t('admin.admissions_page.nobody_matches')} body={t(declined.length ? 'admin.admissions_page.try_another_word_or_declined' : 'admin.admissions_page.try_another_word_or_clear')} /> : <Board<EnquiryRow, EnquiryStage> className="way" items={live} laneOf={(r) => r.stage} on={dlg?.row.id} name={(r) => r.childName} openLabel={(r) => t('admin.admissions_page.open', { childName: r.childName })} onOpen={(r) => setDlg({ kind: 'view', row: r })}
            onMove={canWrite ? act : undefined} refuse={refuse} out={{ key: 'declined', label: t('admin.admissions_page.decline') }}
            lanes={columns.map((c, i) => ({ key: c.stage, label: c.label, head: <><small>{note(c)}</small><Stream shares={columns.map((x) => share(x.stage))} at={i} /></>,
              foot: c.stage === 'enrolled' && live.some((r) => r.stage === 'enrolled') && <a className="kf" href={`${app.base}/students`} onClick={(e) => { e.preventDefault(); app.go('/students'); }}>{t('admin.admissions_page.open_in_students')}<Icon name="next" size={14} /></a> }))}
            card={(r) => <>
              <span className="kt"><Avatar name={r.childName} size={28} /><b>{r.childName}</b><small>{grade(r.gradeSought)} · {r.stage === 'enrolled' && r.admissionNo ? r.admissionNo : r.guardianName}</small></span>
              {lines(r).map((x) => <span key={x.text} className={`kl ${x.tone ?? ''}`}><Icon name={x.icon} size={14} />{x.text}</span>)}
            </>} />}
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

/** The day a child's test or interview is on: one of the school's times where it keeps them, or just a day. */
function StageDay({ row, stage, title, note, run, onClose, onDone }: { row: EnquiryRow; stage: EnquiryStage; title: string; note?: string; run: (day: Pick<EnquiryPatch, 'stageOn' | 'slotId'>) => Promise<EnquiryRow>; onClose: () => void; onDone: (r: EnquiryRow) => void }) {
  const [f, setF] = useState({ on: addDays(schoolToday(), 3), slotId: '' });
  return <FormDialog title={title} tag={{ text: row.childName, tone: 'v' }} width={460} form={f} ready={!!(f.on || f.slotId)} label={f.slotId ? t('admin.admissions_page.book_this_time') : t('admin.admissions_page.move_on_that_day')} onClose={onClose} onDone={onDone} run={() => run(f.slotId ? { slotId: f.slotId } : { stageOn: f.on })}>
    {(err) => <><SlotPick stage={stage} grade={row.gradeSought} value={f.slotId} error={err.slotId} onChange={(slotId) => setF({ ...f, slotId })} />
      {!f.slotId && <DateField label={t('admin.admissions_page.which_day')} value={f.on} error={err.stageOn} onChange={(on) => setF({ ...f, on })} />}
      {note && <div className="help">{note}</div>}</>}
  </FormDialog>;
}

/** An application's fee in a line: paid (online or at the office, and when) or still to pay. */
const feeWords = (row: EnquiryRow, fee: number) => row.feePaid
  ? t(row.feePaid.online ? 'admin.admissions_page.fee_paid_online' : 'admin.admissions_page.fee_paid_office', { fee: fmtMoney(row.feePaid.amount), date: dateLabel(row.feePaid.on) })
  : t('admin.admissions_page.fee_not_paid', { fee: fmtMoney(fee) });

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** When a slot is held, in the reader's way: "Sat 14 Dec · 10:00 · Hall". */
const slotWhen = (at: string, place = '') => [fmtDate(at, 'weekday'), fmtDate(at, 'time'), place].filter(Boolean).join(' · ');

/** The slots a stage is held in for a grade, with what is left in each; nothing once it is known that the school keeps none for it. */
function SlotPick({ stage, grade, value, keep, onChange, error }: { stage: string; grade: number; value: string; keep?: string; onChange: (v: string) => void; error?: string }) {
  const app = useApp();
  const q = useQuery({ queryKey: ['admissions', 'slots'], queryFn: app.api.admissions.slots });
  const today = schoolInstant(schoolToday()).toISOString();
  const mine = (q.data ?? []).filter((s) => s.stage === stage && (s.grade === null || s.grade === grade) && (s.startsAt >= today || s.id === keep || s.id === value));
  if (!q.data) return <NotYet q={q} kind="form" rows={1} />;
  if (!mine.length) return null;
  return <SelectField label={t('admin.admissions_page.time')} value={value} onChange={onChange} error={error}
    options={[{ value: '', label: t('admin.admissions_page.no_time_just_a_day') }, ...mine.map((s) => {
      const left = s.seats - s.booked + (s.id === keep ? 1 : 0);
      return { value: s.id, label: t('admin.admissions_page.slot_left', { when: slotWhen(s.startsAt, s.place), n: Math.max(0, left) }), disabled: left <= 0 && s.id !== value };
    })]} />;
}

/** The times the school holds its tests and interactions: each with its stage, grade, place and how many it takes. */
function Times({ stages, canWrite, onClose }: { stages: AdmissionStage[]; canWrite: boolean; onClose: () => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const grades = useGrades();
  const q = useQuery({ queryKey: ['admissions', 'slots'], queryFn: app.api.admissions.slots });
  const [edit, setEdit] = useState<AdmissionSlotRow | 'new' | null>(null);
  const [err, setErr] = useState('');
  const done = (r: AdmissionSlotRow[]) => { qc.setQueryData(['admissions', 'slots'], r); void qc.invalidateQueries({ queryKey: ['admissions'] }); setEdit(null); setErr(''); };
  const drop = useMutation({ mutationFn: (id: string) => app.api.admissions.deleteSlot(id), onSuccess: done, onError: (e) => setErr((e as Error).message) });
  const gradeName = (g: number | null) => g === null ? t('admin.admissions_page.every_grade') : grades.find((x) => x.value === String(g))?.label ?? String(g);
  const rows = q.data ?? [];
  return (
    <Dialog title={t('admin.admissions_page.test_times')} onClose={onClose} width={720}>
      <div className="stack">
        <p>{t('admin.admissions_page.test_times_help')}</p>
        {err && <ErrorLine>{err}</ErrorLine>}
        {!q.data ? <NotYet q={q} /> : !rows.length ? <EmptyNote icon="calendar" title={t('admin.admissions_page.no_times_yet')} body={t('admin.admissions_page.no_times_yet_body')} />
          : <div className="rows lscroll">{rows.map((s) => (
            <div key={s.id} className="row wrap" style={{ gap: 8 }}>
              <span className="grow"><b>{slotWhen(s.startsAt, s.place)}</b><small style={{ overflowWrap: 'anywhere' }}>{[labelOf(stages, s.stage), gradeName(s.grade)].join(' · ')}</small></span>
              <span className={`chip ${s.booked >= s.seats ? 'a' : 'g'}`}>{t('admin.admissions_page.booked_of', { n: s.booked, seats: s.seats })}</span>
              {canWrite && <button type="button" className="btn sm" onClick={() => setEdit(s)}>{t('admin.admissions_page.edit')}</button>}
              {canWrite && <button type="button" className="btn sm dng" disabled={drop.isPending} onClick={() => confirmFirst({ title: t('admin.admissions_page.remove_time_q'), body: s.booked ? t('admin.admissions_page.remove_time_booked', { n: s.booked }) : t('admin.admissions_page.remove_time_body'), yes: t('admin.admissions_page.remove'), danger: true }, () => drop.mutate(s.id))}>{t('admin.admissions_page.remove')}</button>}
            </div>))}</div>}
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>{t('admin.admissions_page.close')}</button>
          {canWrite && <button type="button" className="btn pri" onClick={() => setEdit('new')}><Icon name="plus" size={16} />{t('admin.admissions_page.add_a_time')}</button>}
        </div>
      </div>
      {edit && <TimeEdit slot={edit === 'new' ? null : edit} stages={stages} onClose={() => setEdit(null)} onDone={done} />}
    </Dialog>
  );
}

function TimeEdit({ slot, stages, onClose, onDone }: { slot: AdmissionSlotRow | null; stages: AdmissionStage[]; onClose: () => void; onDone: (r: AdmissionSlotRow[]) => void }) {
  const app = useApp();
  const grades = useGrades();
  const shake = useShake();
  const at = slot ? new Date(slot.startsAt) : null;
  const [f, setF] = useState({ stage: slot?.stage ?? stages[0]?.key ?? '', grade: slot?.grade === null || !slot ? '' : String(slot.grade), day: at ? schoolToday(at) : addDays(schoolToday(), 7),
    time: at ? hhmm(schoolMinutes(at)) : '10:00', place: slot?.place ?? '', seats: String(slot?.seats ?? 20) });
  const [err, setErr] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const save = useMutation({
    mutationFn: () => {
      const b: AdmissionSlotPut = { stage: f.stage, grade: f.grade === '' ? null : Number(f.grade), startsAt: schoolInstant(f.day, f.time).toISOString(), place: f.place.trim(), seats: Number(f.seats) };
      return app.api.admissions.putSlot(slot?.id ?? null, b);
    },
    onSuccess: onDone, onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  const go = () => {
    const p: Record<string, string> = {};
    if (!f.day) p.day = t('admin.admissions_page.pick_the_day');
    if (!f.time) p.time = t('admin.admissions_page.pick_the_time');
    if (!(Number(f.seats) >= 1)) p.seats = t('admin.admissions_page.at_least_one_child');
    setErr(p);
    if (Object.keys(p).length) shake.hit(); else save.mutate();
  };
  return (
    <Dialog title={slot ? t('admin.admissions_page.change_time') : t('admin.admissions_page.add_a_time')} onClose={onClose} width={520} shake={shake.cls}>
      <div className="stack">
        <div className="two">
          <SelectField label={t('admin.admissions_page.stage')} value={f.stage} onChange={set('stage')} error={err.stage} options={stages.map((d) => ({ value: d.key, label: labelOf(stages, d.key) }))} />
          <SelectField label={t('admin.admissions_page.grade_3')} value={f.grade} onChange={set('grade')} options={[{ value: '', label: t('admin.admissions_page.every_grade') }, ...grades]} />
        </div>
        <div className="two">
          <DateField label={t('admin.admissions_page.which_day')} value={f.day} onChange={set('day')} error={err.day} />
          <TimeField label={t('admin.admissions_page.time')} value={f.time} onChange={set('time')} error={err.time} />
        </div>
        <div className="two">
          <Field placeholder={t('admin.admissions_page.place_example')} label={t('admin.admissions_page.place_optional')} value={f.place} onChange={set('place')} error={err.place} maxLength={80} />
          <NumberField label={t('admin.admissions_page.children_it_takes')} min={1} max={500} value={f.seats} onChange={set('seats')} error={err.seats} />
        </div>
        <FormError err={err} />
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>{t('admin.admissions_page.cancel')}</button>
          <button type="button" className="btn pri" disabled={save.isPending} onClick={go}>{save.isPending ? t('admin.admissions_page.saving') : t('admin.admissions_page.save')}</button>
        </div>
      </div>
    </Dialog>
  );
}

/** An application becomes a student: the school's student form, filled in with what the family already gave. */
function Enrol({ row, note, onClose, onDone }: { row: EnquiryRow; note?: string; onClose: () => void; onDone: (name: string, adm: string) => void }) {
  const app = useApp();
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes, staleTime: 5 * 60_000 });
  useGrades();
  const own = useSetting<CustomFieldsSetting>('fields.custom', {}).student ?? [];
  const papers = useSetting<StudentPaper[]>('students.documents', []);
  const fit = (classes.data ?? []).filter((c) => c.grade === row.gradeSought);
  const a = row.form?.answers ?? {};
  const said = (k: string) => (typeof a[k] === 'string' ? (a[k] as string) : '');
  const title = t('admin.admissions_page.enrol_2', { childName: row.childName }), tag = { text: gradeLabel(row.gradeSought), tone: 'v' as const };
  if (!classes.data) return <Dialog title={title} tag={tag} onClose={onClose} width={560}><NotYet q={classes} kind="form" rows={6} /></Dialog>;
  return <StudentForm title={title} tag={tag} label={t('admin.admissions_page.enrol_student')} classes={fit.length ? fit : classes.data} onClose={onClose}
    note={[row.ageIssue && ageWords(row.ageIssue), note].filter(Boolean).map((x) => <div key={x} className="help" role="note" style={{ margin: 0 }}>{x}</div>)}
    start={{ name: row.childName, dob: row.dob ?? '', guardianName: row.guardianName, guardianPhone: row.phone, guardianEmail: row.email ?? '', gender: said('gender'), bloodGroup: said('blood_group'), address: said('address'),
      second: row.second ? { name: row.second.name, phone: row.second.phone, relation: row.second.relation ?? '' } : null, custom: Object.fromEntries(Object.entries(a).filter(([k]) => own.some((f) => f.key === k))), held: papersHeld(papers, row.docs) }}
    save={async (b) => { const s = await app.api.admissions.enrol(row.id, b); onDone(s.name, s.admissionNo); }} />;
}

function Details({ row, stages, canWrite, moving, back, next, onClose, onMove, onSaved }: { row: EnquiryRow; stages: AdmissionStage[]; canWrite: boolean; moving: boolean; back?: EnquiryStage; next?: EnquiryStage; onClose: () => void; onMove: (s: EnquiryStage) => void; onSaved: (r: EnquiryRow) => void }) {
  const app = useApp();
  const label = (s: EnquiryStage) => labelOf(stages, s);
  const here = stages.find((d) => d.key === row.stage);
  // Documents asked for at the stages reached so far (all of them once enrolled), and any already received.
  const reached = stages.findIndex((d) => d.key === row.stage) + 1;
  const asked = [...new Set([...stages.slice(0, Math.max(reached, 0)).flatMap((d) => d.documents), ...Object.keys(row.docs)])];
  const [score, setScore] = useState(row.scores[row.stage] ?? '');
  const [slotId, setSlotId] = useState(row.slot?.id ?? '');
  const feeAmount = useSetting<number>('admissions.applicationFee', 0);
  const [feePaid, setFeePaid] = useState(!!row.feePaid);
  const [docs, setDocs] = useState<Record<string, boolean>>(Object.fromEntries(asked.map((d) => [d, !!row.docs[d]])));
  const qc = useQueryClient();
  const files = useQuery({ queryKey: ['files', 'student_document', row.id], queryFn: () => app.api.files.list('student_document', row.id), enabled: row.stage !== 'enrolled' });
  const lines = asked.map((d) => ({ key: d, label: tx(d), needed: stages.some((x) => x.needed?.includes(d)) }));
  // What still has to come in before the next stage: said on the button that moves there.
  const short = next ? papersMissing(stages, next, { ...row.docs, ...Object.fromEntries((files.data ?? []).filter((x) => x.doc).map((x) => [x.doc, true])) }) : [];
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
  const dirty = (Object.keys(f) as (keyof typeof f)[]).some((k) => f[k].trim() !== was[k]) || score.trim() !== (row.scores[row.stage] ?? '') || docsChanged.length > 0 || secondChanged || claimChanged.length > 0 || accepted !== !!row.acceptedOn || answersChanged || slotId !== (row.slot?.id ?? '') || feePaid !== !!row.feePaid;
  useUnsaved(dirty);
  // A move closes the record: what was typed in it is saved first.
  const first = dirty ? { disabled: true, 'data-tip': t('admin.admissions_page.save_first') } : { disabled: moving };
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
      if (slotId !== (row.slot?.id ?? '')) b.slotId = slotId || null;
      if (feePaid !== !!row.feePaid) b.feePaid = feePaid;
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
          <div className="kv"><span>{t('admin.admissions_page.grade_3')}</span><b>{gradeLabel(Number(f.gradeSought))}</b></div>
          <div className="kv"><span>{t('admin.admissions_page.guardian')}</span><b>{row.guardianName}</b></div>
          <div className="kv"><span>{t('admin.admissions_page.phone')}</span><b>{row.phone || t('admin.admissions_page.not_given')}</b></div>
          {row.email && <div className="kv"><span>{t('admin.admissions_page.email')}</span><b>{row.email}</b></div>}
          {row.second && <div className="kv"><span>{t('admin.second_parent.other_parent')}</span><b>{row.second.name} · {row.second.phone}</b></div>}
          <div className="kv"><span>{t('admin.admissions_page.how_they_found_us')}</span><b>{sourceLabel(row.source)}</b></div>
          {row.stageOn && <div className="kv"><span>{label(row.stage)}</span><b>{row.slot ? slotWhen(row.slot.startsAt, row.slot.place) : dateLabel(row.stageOn)}</b></div>}
          {Object.entries(row.scores).map(([k, v]) => <div key={k} className="kv"><span>{t('admin.admissions_page.score_at', { stage: label(k) })}</span><b>{v}</b></div>)}
          {row.dob && <div className="kv"><span>{t('admin.admissions_page.date_of_birth')}</span><b>{dateLabel(row.dob)}</b></div>}
          <ClaimLines row={row} />
          {(row.feePaid || feeAmount > 0) && <div className="kv"><span>{t('admin.admissions_page.application_fee')}</span><b>{feeWords(row, feeAmount)}</b></div>}
          {row.form && customLines(row.form.fields, row.form.answers).map((l) => <div key={l.label} className="kv"><span>{l.label}</span><b style={{ overflowWrap: 'anywhere' }}>{l.text}</b></div>)}
          {row.stage !== 'enrolled' && (files.data ? (lines.length > 0 || files.data.length > 0) && <PaperList papers={lines} files={files.data} held={row.docs} owner={row.id} onAdded={() => undefined} canWrite={false} />
            : (lines.length > 0 || !files.isPending) && <NotYet q={files} rows={lines.length} />)}
          {row.stage === 'declined' && row.declineReason && <div className="kv"><span>{t('admin.followups.why')}</span><b>{tx(row.declineReason)}</b></div>}
          {row.note && <div className="kv"><span>{t('admin.admissions_page.note')}</span><b>{row.note}</b></div>}
          {row.stage === 'enrolled' && <div className="help">{t('admin.admissions_page.enrolled_change_their_details_on')}</div>}
        </> : <>
          <div className="two">
            <Field placeholder={t('admin.admissions_page.child_s_name_example')} label={t('admin.admissions_page.child_s_name')} value={f.childName} onChange={set('childName')} error={err.childName} maxLength={80} />
            <SelectField label={t('admin.admissions_page.grade_wanted')} value={f.gradeSought} onChange={set('gradeSought')} options={grades.some((g) => g.value === f.gradeSought) ? grades : [{ value: f.gradeSought, label: gradeLabel(Number(f.gradeSought)) }, ...grades]} />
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
          {row.stageOn && <div className="kv"><span>{label(row.stage)}</span><b>{row.slot ? slotWhen(row.slot.startsAt, row.slot.place) : dateLabel(row.stageOn)}</b></div>}
          {here?.needsDate && <SlotPick stage={row.stage} grade={Number(f.gradeSought || row.gradeSought)} value={slotId} keep={row.slot?.id} onChange={(v) => { setSlotId(v); setErr((e) => ({ ...e, slotId: '' })); }} error={err.slotId} />}
          {Object.entries(row.scores).map(([k, v]) => <div key={k} className="kv"><span>{t('admin.admissions_page.score_at', { stage: label(k) })}</span><b>{v}</b></div>)}
          {here?.scored && <Field placeholder={t('admin.admissions_page.score_at_example')} label={t('admin.admissions_page.score_at', { stage: label(row.stage) })} value={score} onChange={(v) => { setScore(v); setErr({}); }} error={err.score} maxLength={20} hint={t('admin.admissions_page.a_mark_or_a_grade')} />}
          {form && <div className="stack" role="group" aria-label={form.title}><label className="help" style={{ margin: 0 }}>{form.title}</label>
            <CustomFieldInputs defs={visibleFields(form, answers)} values={answers} onChange={(v) => { setAnswers(v); setErr((e) => ({ ...e, _: '' })); }} errors={err} /></div>}
          {(row.feePaid || feeAmount > 0) && <div className="fld"><label>{t('admin.admissions_page.application_fee')}</label>
            {row.feePaid?.online ? <span className="help" style={{ margin: 0 }}>{feeWords(row, feeAmount)}</span>
              : <Checkbox checked={feePaid} label={t('admin.admissions_page.fee_paid_at_office', { fee: fmtMoney(row.feePaid?.amount ?? feeAmount) })} onChange={setFeePaid} />}</div>}
          {!files.data ? <NotYet q={files} rows={lines.length + 1} /> : <PaperList papers={lines} files={files.data} held={row.docs} ticks={docs} onTick={(d, on) => setDocs({ ...docs, [d]: on })} owner={row.id} canWrite
            onAdded={() => { void qc.invalidateQueries({ queryKey: ['files', 'student_document', row.id] }); void refresh(qc); }} />}
          <AreaField placeholder={t('admin.admissions_page.note_example')} label={t('admin.admissions_page.note')} value={f.note} onChange={set('note')} rows={3} maxLength={400} />
          <FormError err={err} />
        </>}
      </div>
      <div className="tgrow ends" style={{ marginTop: 20 }}>
        <span style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {!locked && (row.stage === 'declined' ? <button className="btn" {...first} onClick={() => onMove('enquiry')}>{t('admin.admissions_page.reopen')}</button> : <button className="btn dng" {...first} onClick={() => onMove('declined')}>{t('admin.admissions_page.decline')}</button>)}
          {!locked && back && <button className="btn" {...first} onClick={() => onMove(back)}>{t('admin.admissions_page.back_to_stage', { label: label(back) })}</button>}
        </span>
        <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <button className="btn" onClick={onClose}>{locked ? t('admin.admissions_page.close') : t('admin.admissions_page.cancel')}</button>
          {!locked && next && <button className="btn" {...(short.length && !dirty ? { disabled: true, 'data-tip': t('admin.admissions_page.needed_first', { names: short.map((d) => tx(d)).join(', ') }) } : first)} onClick={() => onMove(next)}>{next === 'enrolled' ? t('admin.admissions_page.enrol') : t('admin.admissions_page.move_to', { label: label(next) })}</button>}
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
    <Dialog title={t('admin.admissions_page.ranked_list')} onClose={onClose} width={860}>
      <div className="stack">
        <div className="fend"><SelectField fit label={t('admin.admissions_page.grade_3')} value={grade} onChange={(g) => { setGrade(g); setErr(''); }} options={grades} />
          {canWrite && r && r.rows.length > 0 && !r.drawnOn && <button className="btn" disabled={draw.isPending} onClick={() => confirmFirst({ title: t('admin.admissions_page.draw_lots_q'), body: t('admin.admissions_page.draw_lots_body', { n: r.rows.length }), yes: t('admin.admissions_page.draw_lots'), danger: false }, () => draw.mutate())}>{t('admin.admissions_page.draw_lots')}</button>}</div>
        {r?.drawnOn && <p className="help">{t('admin.admissions_page.lots_drawn_on', { date: dateLabel(r.drawnOn.slice(0, 10)) })}</p>}
        {r && r.seats !== null && <div className="tgrow">{r.pools.map((p) => <span key={p.category} className={`chip ${p.taken >= (p.seats ?? 0) ? 'a' : 'g'}`}>{t('admin.admissions_page.pool_left', { pool: poolName(p.category), left: Math.max(0, (p.seats ?? 0) - p.taken), seats: p.seats ?? 0 })}</span>)}</div>}
        {r && r.seats === null && <p className="help">{t('admin.admissions_page.no_seat_limit')}</p>}
        {err && <ErrorLine>{err}</ErrorLine>}
        {!r ? <NotYet q={q} kind="table" />
          : !r.rows.length ? <EmptyNote icon="waiting" title={t('admin.admissions_page.no_open_applications')} body={t('admin.admissions_page.no_open_applications_body')} />
          : <div className="tbl scroll-x"><div style={{ minWidth: 700 }} className="lscroll">
            <div className="grd th" style={{ '--cols': RANK_COLS } as CSSProperties}><span>#</span><span>{t('admin.admissions_page.child')}</span><span>{t('admin.admissions_page.points')}</span><span>{t('admin.admissions_page.score')}</span><span>{t('admin.admissions_page.drawn')}</span><span>{t('admin.admissions_page.stage')}</span></div>
            {r.rows.map((x) => (
              <div key={x.id} className="grd rw" role="button" tabIndex={0} style={{ '--cols': RANK_COLS, height: 'auto', minHeight: 56, paddingBlock: 8, cursor: 'pointer' } as CSSProperties}
                onClick={() => onOpen(x)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(x); } }}>
                <b className="num">{x.rank}</b>
                <span style={{ minWidth: 0 }}><b>{x.childName}</b><small className="help" style={{ display: 'block', overflowWrap: 'anywhere' }}>{[x.category ? poolName(x.category) : '', x.guardianName].filter(Boolean).join(' · ')}</small></span>
                <span className="num">{x.pointTotal}</span><span className="num">{x.score || '–'}</span><span className="num">{x.drawNo ?? '–'}</span>
                <span className="tgrow" style={{ gap: 6 }}><span className="chip">{labelOf(stages, x.stage)}</span>
                  {x.place === 'seat' && <span className="chip g" data-tip={t('admin.admissions_page.within_seats_tip')}>{t('admin.admissions_page.within_seats')}</span>}
                  {x.place === 'wait' && <span className="chip a">{t('admin.admissions_page.waitlist_n', { n: x.waitNo ?? 0 })}</span>}</span>
              </div>
            ))}
          </div></div>}
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>{t('admin.admissions_page.close')}</button></div>
      </div>
    </Dialog>
  );
}
