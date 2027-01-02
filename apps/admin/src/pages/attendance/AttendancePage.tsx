import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HttpError } from '@tangent/api-client';
import { addDays, dayLabel, markMeaning, usesMark, type AttendanceMarkDef, type AttendanceStatus, type RegisterPart } from '@tangent/contracts';
import { DateField, EmptyCard, EmptyState, Icon, Segmented, Select, t, Skeleton, listOf } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { useHas } from '../../app/parts';
import { useSetting } from '../../app/kit';
import { Page, useToast } from '../../app/Page';
import { usePageTabs } from '../../app/tabs';
import { useApprovalList } from '../approvals/ApprovalList';
import { PeriodGrid } from './PeriodGrid';

// The roll call's status colour for what each mark means (design/hue/src/Attendance.html); the school names its own marks.
const TONE: Record<AttendanceStatus, string> = { present: 'ok', late: 'warn', half_day: 'warn', leave: 'info', absent: 'bad' };

export function AttendancePage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const { tab, tabs } = usePageTabs('/attendance');
  const [leaveView, setLeaveView] = useState<'waiting' | 'decided'>('waiting');
  const leave = useApprovalList(leaveView, 'leave', say, tab === 'leave');
  const [classId, setClassId] = useState('');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<string | null>(null);
  // The school's own marks (Attendance → Settings): its names and letters, each with what it means.
  const used = useSetting<AttendanceMarkDef[]>('attendance.statuses', []);
  const has = useHas();
  const tells = useSetting<boolean>('attendance.notifyParents', true) && has('attendance.parentAlerts');
  const lockDays = useSetting<number>('attendance.lockAfterDays', 2);
  const options = used.map((m) => ({ value: m.key, label: m.name, cls: TONE[m.meaning], key: m.code || m.name.charAt(0).toUpperCase() }));
  const meaningOf = (key: string | null) => (key ? markMeaning(used, key) : null);
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes, staleTime: 5 * 60_000 });
  // The roll call opens on the latest school day, which the dashboard already works out; an earlier day can be picked to correct it.
  const today = useQuery({ queryKey: ['dashboard', 1], queryFn: () => app.api.dashboard(1), staleTime: 60_000 });
  const latest = today.data?.day.date ?? '';
  const date = picked ?? latest;
  // Past the correction window only someone who approves requests may change a day; the server says so if needed.
  const mayOld = app.user.permissions.includes('approvals.decide');
  // The roll call opens on the person's own class (the one they are class teacher of), else the first they work with.
  useEffect(() => { if (!classId && classes.data?.length) setClassId((classes.data.find((c) => c.classTeacherId === app.user.id) ?? classes.data[0]!).id); }, [classes.data, classId, app.user.id]);
  const rollBy = useSetting<string>('attendance.rollBy', 'classTeacher');
  // With a morning and an afternoon register the server opens the one it is now; the switch picks the other.
  const [part, setPart] = useState<RegisterPart | null>(null);
  const day = useQuery({ queryKey: ['attendance-day', classId, date, part], queryFn: () => app.api.attendance.day(classId, date, part ?? undefined), enabled: !!classId && !!date && tab === 'roll' });
  useEffect(() => { setDraft({}); }, [classId, date, part]);

  const save = useMutation({ // The whole day is saved at once, so marks already saved go back with the changes.
    mutationFn: () => app.api.attendance.save({ classId, date, part: day.data?.part, marks: marks.flatMap((m) => { const status = statusOf(m.studentId, m.status); return status ? [{ studentId: m.studentId, status }] : []; }) }),
    onSuccess: () => { setDraft({});
      void qc.invalidateQueries({ predicate: (q) => ['attendance-day', 'dashboard', 'shell', 'students'].includes(String(q.queryKey[0])) });
      say(t(tells ? 'admin.attendance_page.roll_call_saved_parents_of' : 'admin.attendance_page.roll_call_saved'));
    },
    onError: (e) => say(e instanceof HttpError ? e.message : t('admin.attendance_page.could_not_save_try_again'), 'bad') });

  const cls = classes.data?.find((c) => c.id === classId);
  // Who takes the daily roll is the school's (Attendance → Settings): with "the class teacher", other teachers read it here.
  const takesRoll = app.user.permissions.includes('classes.all') || rollBy !== 'classTeacher' || cls?.classTeacherId === app.user.id;
  // Someone who approves requests corrects a roll once it is saved, without being one of those who take it.
  const canMark = app.user.permissions.includes('attendance.mark') && takesRoll || (!!day.data?.submitted && app.user.permissions.includes('approvals.decide'));
  const marks = day.data?.marks ?? [];
  const statusOf = (id: string, saved: string | null) => draft[id] ?? saved;
  // A mark already saved is for whoever approves requests to correct where the school says so (attendance.changeSaved); a child not marked yet is not.
  const fixed = (m: { status: string | null }) => !canMark || (!!day.data?.submitted && !day.data.mayChange && !!m.status);
  const open = marks.some((m) => !fixed(m));
  const counts = { present: 0, late: 0, absent: 0, none: 0 };
  for (const m of marks) { const s = meaningOf(statusOf(m.studentId, m.status)); if (s === 'present' || s === 'half_day') counts.present++; else if (s === 'late') counts.late++; else if (s === 'absent' || s === 'leave') counts.absent++; else counts.none++; }
  const n = (x: number) => (day.data ? x : '–');
  // “Late” shows only where the school marks it (or an older day still holds it).
  const late = usesMark(used, 'late') || counts.late > 0;
  // Marks filled in from approved leave are not saved yet, so they count as changes to save.
  const changed = Object.keys(draft).length + (day.data?.submitted ? 0 : marks.filter((m) => m.status && !(m.studentId in draft)).length);
  const loading = classes.isLoading || today.isLoading;
  const err = [classes, today, day].find((q) => q.isError && !q.data);

  return (
    <Page title={t('admin.attendance_page.attendance')} sub={date ? `${dayLabel(date)} · ${cls ? t('admin.attendance_page.class', { name: cls.name }) : ''}` : t('admin.attendance_page.roll_call')} toast={toast} loading={loading} overlays={leave.overlay}
      error={err ? { message: (err.error as Error).message, retry: () => void err.refetch() } : null}
      tabs={tabs}
      filters={<>
        {tab !== 'leave' && !!classes.data?.length && (
          <>
            {latest && <DateField compact label={t('admin.attendance_page.day')} value={date} onChange={(d) => setPicked(d && d !== latest ? d : null)} max={latest} min={mayOld ? undefined : addDays(latest, -lockDays)} />}
            <Select compact aria-label={t('admin.attendance_page.class_2')} value={classId} onChange={setClassId} options={classes.data.map((c) => ({ value: c.id, label: t('admin.attendance_page.class', { name: c.name }) }))} />
            {tab === 'roll' && (day.data?.parts.length ?? 0) > 1 && (
              <Segmented label={t('admin.attendance_page.register')} value={day.data!.part} onChange={(v) => setPart(v as RegisterPart)}
                options={[{ value: 'am', label: t('admin.attendance_page.morning') }, { value: 'pm', label: t('admin.attendance_page.afternoon') }]} />
            )}
          </>
        )}
      </>}>
      {tab === 'leave' ? (
        <div className="stack" style={{ gap: 16 }}>
          <Segmented label={t('admin.attendance_page.leave_requests')} value={leaveView} onChange={setLeaveView} options={[{ value: 'waiting', label: t('admin.attendance_page.waiting') }, { value: 'decided', label: t('admin.attendance_page.decided') }]} style={{ alignSelf: 'flex-start' }} />
          {leave.list}
        </div>
      ) : classes.data?.length === 0 ? (
        tab === 'periods' ? <div><EmptyState scene="periods" onAction={() => app.go('/year/classes')} /></div>
        : <div><EmptyState scene="attendance" onAction={() => app.go('/year/classes')} onLink={() => app.go('/students')} /></div>
      ) : tab === 'periods' ? (
        classId && date ? <PeriodGrid classId={classId} date={date} say={say} /> : null
      ) : (
        <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card deep" style={{ flexDirection: 'row', alignItems: 'center', gap: 40, flexWrap: 'wrap' }}>
            <div className="vc" style={{ gap: 4 }}><span className="lbl">{t('admin.attendance_page.present')}</span><span className="fig" style={{ fontSize: 44 }}>{n(counts.present)}<small>{t('admin.attendance_page.of')}{' '}{n(marks.length)}</small></span></div>
            {late && <div className="vc" style={{ gap: 4 }}><span className="lbl">{t('admin.attendance_page.late')}</span><span className="fig" style={{ fontSize: 44, color: 'var(--warn-d)' }}>{n(counts.late)}</span></div>}
            <div className="vc" style={{ gap: 4 }}><span className="lbl">{t('admin.attendance_page.away')}</span><span className="fig" style={{ fontSize: 44, color: 'var(--bad-d)' }}>{n(counts.absent)}</span></div>
            <div className="vc" style={{ gap: 4 }}><span className="lbl">{t('admin.attendance_page.not_marked')}</span><span className="fig" style={{ fontSize: 44, color: 'var(--on-deep)' }}>{n(counts.none)}</span></div>
            <div className="vc grow" style={{ gap: 10, minWidth: 240 }}>
              <div className="bar" style={{ height: 14, borderRadius: 7 }} aria-hidden="true">
                <i style={{ flex: counts.present, minWidth: 0, background: 'var(--bright)' }} /><i style={{ flex: counts.late, minWidth: 0, background: 'var(--warn-d)' }} />
                <i style={{ flex: counts.absent, minWidth: 0, background: 'var(--bad-d)' }} /><i style={{ flex: counts.none, minWidth: 0, background: 'var(--deep3)' }} />
              </div>
              <span style={{ fontSize: 14, lineHeight: '20px', color: 'var(--on-deep2)' }}>{!canMark ? (app.user.permissions.includes('attendance.mark') ? t('admin.attendance_page.class_teacher_takes_it', { name: cls?.classTeacherName ?? t('admin.attendance_page.the_class_teacher') }) : t('admin.attendance_page.you_can_look_at_attendance')) : changed ? t('admin.attendance_page.not_saved_yet', { changed }) : !open && marks.length ? t('admin.attendance_page.saved_ask_office') : day.data?.submitted ? t('admin.attendance_page.submitted_tap_a_letter_to') : counts.none ? t('admin.attendance_page.still_to_mark_before_you', { none: counts.none }) : t('admin.attendance_page.everyone_is_marked_save_to')}</span>
            </div>
            {canMark && day.data && (open || !marks.length) && (
              <div className="fx" style={{ gap: 8, flexWrap: 'wrap' }}>
                {marks.length > 0 && <button className="btn ond" onClick={() => setDraft(Object.fromEntries(marks.filter((m) => !fixed(m) && !m.onLeave && statusOf(m.studentId, m.status) !== 'present').map((m) => [m.studentId, 'present' as const])))}><Icon name="check" className="i" />{t('admin.attendance_page.mark_all_present')}</button>}
                {changed > 0 && <button className="btn ond" onClick={() => setDraft({})}>{t('admin.attendance_page.discard')}</button>}
                <button className="btn bri" disabled={!changed || save.isPending} onClick={() => save.mutate()}><Icon name="check" className="i" />{save.isPending ? t('admin.attendance_page.saving') : t('admin.attendance_page.save_roll')}</button>
              </div>
            )}
          </section>
          {!day.data && <Skeleton kind="table" rows={6} />}
          {day.data && marks.length === 0 && <EmptyCard title={t('admin.attendance_page.class_3', { p0: cls?.name ?? '' })} chip={{ text: t('admin.attendance_page.0_students'), tone: 'v' }} icon="people" heading={t('admin.attendance_page.no_students_in_this_class')} body={t('admin.attendance_page.students_appear_here_once_they')} />}
          {marks.length > 0 && (
            <div className="g" style={{ gridTemplateColumns: `repeat(auto-fill,minmax(min(${options.length > 3 ? 300 : 260}px,100%),1fr))`, gap: 8 }}>
              {marks.map((m) => { const s = statusOf(m.studentId, m.status);
                return (
                  <div className="cell" key={m.studentId}>
                    {m.rollNo && <span className="rn num">{m.rollNo}</span>}
                    <b className="grow cut" style={{ fontSize: 14, fontWeight: 600 }} data-tip={m.onLeave ? t('admin.attendance_page.on_leave_the_office_approved', { name: m.name }) : undefined}>{m.name}
                      {/* What everyone with this child must know (Health). */}
                      {m.alerts.length > 0 && <small style={{ display: 'block', color: 'var(--bad)' }}>{m.alerts.join(', ')}</small>}</b>
                    <span className="fx" data-ro={fixed(m) || undefined} role="group" aria-label={t('admin.attendance_page.attendance_for', { name: m.name })} style={{ gap: 4 }}>
                      {options.map((o) => (
                        <button key={o.value} className={`pk ${s === o.value ? o.cls : ''}`} aria-label={o.label} aria-pressed={s === o.value} data-tip={o.label} disabled={fixed(m)} onClick={() => setDraft({ ...draft, [m.studentId]: o.value })}>{o.key}</button>
                      ))}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {tells && <div className="fx t2" style={{ gap: 8, fontSize: 14 }}><Icon name="messages" className="i" />{t('admin.attendance_page.families_of_absent_students_are', { marks: listOf(used.filter((m) => m.meaning === 'absent' || m.meaning === 'late').map((m) => m.name)) })}</div>}
        </div>
      )}
    </Page>
  );
}
