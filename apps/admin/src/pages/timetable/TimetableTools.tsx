import { Fragment, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { SlotRow, TimetableGenerated, WeekOf } from '@tangent/contracts';
import { Dialog, Field, gradeLabel, Segmented, SelectField, useShake, t, Skeleton, printDoc, FormError, confirmFirst } from '@tangent/web-ui';
import { useShellChrome } from '../../app/Layout';
import { useApp } from '../../app/context';
import { problem, useGrades, useTaughtSubjects } from '../../app/kit';

const DAY = ['', t('admin.timetable_tools.monday'), t('admin.timetable_tools.tuesday'), t('admin.timetable_tools.wednesday'), t('admin.timetable_tools.thursday'), t('admin.timetable_tools.friday'), t('admin.timetable_tools.saturday'), t('admin.timetable_tools.sunday')];

/**
 * Makes the draft timetable of this class, its grade or every class: fills the gaps round the lessons placed, or starts them
 * again. Then says what it placed and what is left for a person, and why. Families see nothing until it is published.
 */
export function GenerateDialog({ classId, className, grade, classes, onClose, onDone }: {
  classId: string; className: string; grade: number; classes: { id: string; grade: number }[]; onClose: () => void; onDone: (m: string) => void;
}) {
  const { api } = useApp();
  const shake = useShake();
  const [who, setWho] = useState('class');
  const [how, setHow] = useState('fill');
  const [err, setErr] = useState<Record<string, string>>({});
  useGrades();
  const ids = who === 'class' ? [classId] : who === 'grade' ? classes.filter((c) => c.grade === grade).map((c) => c.id) : classes.map((c) => c.id);
  const make = useMutation({ mutationFn: () => api.timetable.generate({ classIds: ids, fresh: how === 'fresh' }), onError: (e) => { setErr(problem(e)); shake.hit(); } });
  const r: TimetableGenerated | undefined = make.data;
  const go = () => (how === 'fresh'
    ? confirmFirst({ title: t('admin.timetable_tools.start_again_q'), body: t('admin.timetable_tools.start_again_body'), yes: t('admin.timetable_tools.start_again'), danger: false }, () => make.mutate())
    : make.mutate());
  const done = () => onDone(t('admin.timetable_tools.made_toast', { n: r?.placed ?? 0 }));
  return (
    <Dialog title={t('admin.timetable_tools.make_title')} onClose={r ? done : onClose} width={520} shake={shake.cls}>
      {r ? (
        <div className="stack">
          <p>{r.placed ? t('admin.timetable_tools.made', { n: r.placed }) : t('admin.timetable_tools.made_none')}</p>
          {r.left.length > 0 && <>
            <b>{t('admin.timetable_tools.left_title')}</b>
            <div className="rows lscroll">{r.left.map((l, i) => (
              <div key={i} className="row wrap" style={{ gap: 8 }}>
                <span className="grow">
                  <b>{t('admin.timetable_tools.left_line', { className: l.className, subject: l.subjectName })}</b>
                  <small>{l.why === 'teacher' ? t('admin.timetable_tools.why_teacher') : l.why === 'option' ? t('admin.timetable_tools.why_option') : t('admin.timetable_tools.why_room', { name: l.teacherName ?? '' })}</small>
                </span>
                <span className="chip a">{t('admin.timetable_tools.n_lessons', { n: l.n })}</span>
              </div>
            ))}</div>
          </>}
          <div className="tgrow" style={{ justifyContent: 'flex-end' }}><button className="btn pri" onClick={done}>{t('admin.timetable_tools.done')}</button></div>
        </div>
      ) : (
        <div className="stack">
          <SelectField label={t('admin.timetable_tools.which_classes')} value={who} onChange={setWho} options={[
            { value: 'class', label: t('admin.timetable_tools.this_class', { name: className }) },
            { value: 'grade', label: t('admin.timetable_tools.this_grade', { grade: gradeLabel(grade) }) },
            { value: 'all', label: t('admin.timetable_tools.every_class') },
          ]} />
          <SelectField label={t('admin.timetable_tools.lessons_placed')} value={how} onChange={setHow} options={[
            { value: 'fill', label: t('admin.timetable_tools.fill_gaps') }, { value: 'fresh', label: t('admin.timetable_tools.start_again') },
          ]} />
          <p className="muted" style={{ margin: 0 }}>{how === 'fresh' ? t('admin.timetable_tools.fresh_help') : t('admin.timetable_tools.fill_help')}</p>
          <FormError err={err} />
          <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={onClose}>{t('admin.timetable_tools.cancel')}</button>
            <button className="btn pri" disabled={make.isPending} onClick={go}>{make.isPending ? t('admin.timetable_tools.making') : t('admin.timetable_tools.make_it')}</button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** Puts a lesson in a free period: subject, teacher (only those free then are accepted), room. */
export function PlaceDialog({ classId, grade, there, day, dayName, period, label, onClose, onDone }: { classId: string; grade: number; there: SlotRow[]; day: number; dayName: string; period: number; label: string; onClose: () => void; onDone: (m: string) => void }) {
  const { api } = useApp();
  const shake = useShake();
  const offered = useTaughtSubjects([classId]);
  const splits = !!useShellChrome().shell?.features.includes('school.options');
  const groups = useQuery({ queryKey: ['options'], queryFn: api.options.list, enabled: splits });
  const staff = useQuery({ queryKey: ['staff-names'], queryFn: api.staff.names });
  const [f, setF] = useState({ subjectId: '', teacherId: '', room: '', choiceId: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const place = useMutation({
    mutationFn: (yes: { over?: true; together?: true }) => api.timetable.place({ classId, day, period, subjectId: f.subjectId, teacherId: f.teacherId, room: f.room.trim() || null, choiceId: f.choiceId || null, ...yes }),
    onSuccess: () => onDone(t('admin.timetable_tools.lesson_placed_publish_to_tell')),
    onError: (e, yes) => { if (overLimit(e, () => place.mutate({ ...yes, over: true })) || taughtTogether(e, () => place.mutate({ ...yes, together: true }))) return; setErr(problem(e)); shake.hit(); },
  });
  // A split class has one lesson for each choice of an option in the period: the choices still without one.
  const choices = (groups.data ?? []).filter((g) => g.grades.includes(grade) && (!there.length || there.every((s) => g.choices.some((c) => c.id === s.choiceId))))
    .flatMap((g) => g.choices.filter((c) => !there.some((s) => s.choiceId === c.id)).map((c) => ({ value: c.id, label: `${g.name}: ${c.name}` })));
  const teachers = (staff.data ?? []).filter((s) => s.teaches && (!f.subjectId || !s.subjects.length || s.subjects.some((x) => x.id === f.subjectId)));
  return (
    <Dialog title={t('admin.timetable_tools.place_a_lesson', { p0: dayName, label })} onClose={onClose} width={480} shake={shake.cls}>
      <div className="stack">
        {choices.length > 0 && <SelectField label={t('admin.timetable_tools.who_is_it_for')} value={f.choiceId} onChange={(choiceId) => { setF({ ...f, choiceId }); setErr({}); }} error={err.choiceId} options={[{ value: '', label: there.length ? t('admin.timetable_tools.choose_a_group') : t('admin.timetable_tools.the_whole_class') }, ...choices]} />}
        <SelectField label={t('admin.timetable_tools.subject')} value={f.subjectId} onChange={(subjectId) => { setF({ ...f, subjectId }); setErr({}); }} error={err.subjectId} options={[{ value: '', label: t('admin.timetable_tools.choose_a_subject') }, ...offered.map((s) => ({ value: s.id, label: s.name }))]} />
        <SelectField label={t('admin.timetable_tools.teacher')} value={f.teacherId} onChange={(teacherId) => { setF({ ...f, teacherId }); setErr({}); }} error={err.teacherId} options={[{ value: '', label: t('admin.timetable_tools.choose_a_teacher') }, ...teachers.map((s) => ({ value: s.id, label: s.name }))]} />
        <Field label={t('admin.timetable_tools.room_optional')} value={f.room} onChange={(room) => setF({ ...f, room })} maxLength={20} placeholder="B-204" />
        <FormError err={err} />
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>{t('admin.timetable_tools.cancel')}</button>
          <button className="btn pri" disabled={place.isPending || !f.subjectId || !f.teacherId || (there.length > 0 && !f.choiceId)} onClick={() => place.mutate({})}>{place.isPending ? t('admin.timetable_tools.placing') : t('admin.timetable_tools.place')}</button>
        </div>
      </div>
    </Dialog>
  );
}

/** A teacher at their weekly limit: the school asks before one more lesson (timetable.overLimit). Says whether this was that. */
export function overLimit(e: unknown, again: () => void): boolean {
  const body = problem(e).over;
  if (body) confirmFirst({ title: t('admin.timetable_tools.give_one_more'), body, yes: t('admin.timetable_tools.give_it_anyway'), danger: false }, again);
  return !!body;
}

/** The teacher has another class of this subject then: asks whether the two are taught together. Says whether this was that. */
export function taughtTogether(e: unknown, again: () => void): boolean {
  const body = problem(e).together;
  if (body) confirmFirst({ title: t('admin.timetable_tools.taught_together'), body, yes: t('admin.timetable_tools.yes_together'), danger: false }, again);
  return !!body;
}

/** Changes a lesson's subject or room (the teacher has its own chooser), or frees the period. */
export function ChangeDialog({ slot, dayName, onClose, onDone }: { slot: SlotRow; dayName: string; onClose: () => void; onDone: (m: string) => void }) {
  const { api } = useApp();
  const shake = useShake();
  const offered = useTaughtSubjects([slot.classId], [slot.subjectId]);
  const [f, setF] = useState({ subjectId: slot.subjectId, room: slot.room ?? '' });
  const [freeing, setFreeing] = useState(false);
  const [err, setErr] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => api.timetable.patch(slot.id, { subjectId: f.subjectId !== slot.subjectId ? f.subjectId : undefined, room: f.room.trim() || null }),
    onSuccess: () => onDone(t('admin.timetable_tools.lesson_changed_publish_to_tell')), onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  const free = useMutation({ mutationFn: () => api.timetable.free(slot.id), onSuccess: () => onDone(t('admin.timetable_tools.the_period_is_free_now')), onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={`${slot.subjectName} · ${dayName}`} onClose={onClose} width={480} shake={shake.cls}>
      <div className="stack">
        <SelectField label={t('admin.timetable_tools.subject')} value={f.subjectId} error={err.subjectId} onChange={(subjectId) => { setF({ ...f, subjectId }); setErr({}); }} options={offered.map((s) => ({ value: s.id, label: s.name }))} />
        <Field label={t('admin.timetable_tools.room')} value={f.room} error={err.room} onChange={(room) => { setF({ ...f, room }); setErr({}); }} maxLength={20} placeholder="B-204" />
        <FormError err={err} />
        {freeing ? (
          <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
            <span className="help">{t('admin.timetable_tools.the_class_will_have_no')}</span>
            <button className="btn" onClick={() => setFreeing(false)}>{t('admin.timetable_tools.keep_it')}</button>
            <button className="btn dng" disabled={free.isPending} onClick={() => free.mutate()}>{t('admin.timetable_tools.yes_free_it')}</button>
          </div>
        ) : (
          <div className="tgrow">
            <button className="btn dng" onClick={() => setFreeing(true)}>{t('admin.timetable_tools.free_this_period')}</button>
            <span className="grow"></span>
            <button className="btn" onClick={onClose}>{t('admin.timetable_tools.cancel')}</button>
            <button className="btn pri" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? t('admin.timetable_tools.saving') : t('admin.timetable_tools.save')}</button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** One teacher's or one room's week across every class, to read or print. */
export function WeekDialog({ days: shown, onClose }: { days: { day: number; name: string }[]; onClose: () => void }) {
  const days = shown.map((d) => d.day);
  const nameOf = (d: number) => shown.find((x) => x.day === d)?.name ?? DAY[((d - 1) % 7) + 1];
  const { api } = useApp();
  const [by, setBy] = useState<'teacher' | 'room'>('teacher');
  const [pick, setPick] = useState('');
  const staff = useQuery({ queryKey: ['staff-names'], queryFn: api.staff.names, enabled: by === 'teacher' });
  const rooms = useQuery({ queryKey: ['rooms'], queryFn: api.timetable.rooms, enabled: by === 'room' });
  const week = useQuery<WeekOf>({ queryKey: ['week-of', by, pick], queryFn: () => api.timetable.week(by === 'teacher' ? { teacherId: pick } : { room: pick }), enabled: !!pick });
  const w = week.data;
  const { shell } = useShellChrome();
  // Classes taught together are one lesson, named by both.
  const at = (d: number, p: number) => { const l = w?.slots.filter((x) => x.day === d && x.period === p) ?? []; return l[0] && { ...l[0], className: [...new Set(l.map((x) => x.className))].join(', ') }; };
  const under = (s: WeekOf['slots'][number]) => [s.className, by === 'room' ? s.substituteName ?? s.teacherName : s.room].filter(Boolean).join(' · ');
  const print = () => { if (w) printDoc({ title: w.title, by: shell?.school.name ?? '', notes: [t('admin.timetable_page.timetable')], grid: true, landscape: true, head: ['', ...days.map((d) => nameOf(d) ?? '')],
    rows: w.periods.filter((p) => p.kind === 'period').map((p) => [{ text: p.label, sub: p.starts }, ...days.map((d) => { const s = at(d, p.idx); return s ? { text: s.subjectName, sub: under(s) } : ''; })]) }); };
  return (
    <Dialog title={t('admin.timetable_tools.a_teacher_s_or_a')} onClose={onClose} width={860}>
      <div className="stack">
        <div className="tgrow">
          <Segmented label={t('admin.timetable_tools.whose_week')} value={by} onChange={(v) => { setBy(v); setPick(''); }} options={[{ value: 'teacher', label: t('admin.timetable_tools.teacher') }, { value: 'room', label: t('admin.timetable_tools.room') }]} />
          <div style={{ minWidth: 240 }}>
            <SelectField label={by === 'teacher' ? t('admin.timetable_tools.teacher') : t('admin.timetable_tools.room')} value={pick} onChange={setPick}
              options={[{ value: '', label: by === 'teacher' ? t('admin.timetable_tools.choose_a_teacher') : t('admin.timetable_tools.choose_a_room') }, ...(by === 'teacher' ? (staff.data ?? []).filter((s) => s.teaches).map((s) => ({ value: s.id, label: s.name })) : (rooms.data ?? []).map((r) => ({ value: r, label: r })))]} />
          </div>
          {w && <button className="btn sm" onClick={print}>{t('admin.timetable_tools.print')}</button>}
        </div>
        {week.isLoading && pick && <Skeleton kind="table" rows={5} />}
        {w && (
          <div className="scroll-x">
            <div style={{ display: 'grid', gridTemplateColumns: `90px repeat(${days.length}, minmax(110px,1fr))`, gap: 4, minWidth: 90 + days.length * 114 }}>
              <span></span>
              {days.map((d) => <b key={d} style={{ font: '700 12px var(--fb)', color: 'var(--ink3)' }}>{nameOf(d)}</b>)}
              {w.periods.filter((p) => p.kind === 'period').map((p) => (
                <Fragment key={p.idx}>
                  <span style={{ font: '700 12px var(--fb)', color: 'var(--ink3)' }}>{p.label}<small style={{ display: 'block' }}>{p.starts}</small></span>
                  {days.map((d) => {
                    const s = at(d, p.idx);
                    return (
                      <span key={`${p.idx}-${d}`} style={{ padding: 8, borderRadius: 12, background: s ? 'var(--brand-soft)' : 'var(--s2)', minHeight: 44, font: '600 12px/1.3 var(--fb)' }}>
                        {s ? <><b style={{ display: 'block' }}>{s.subjectName}</b>{under(s)}</> : ''}
                      </span>
                    );
                  })}
                </Fragment>
              ))}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
