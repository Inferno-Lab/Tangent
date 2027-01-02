import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_RELATIONSHIPS, MEETING_MODES, MeetingInput, fmtDate, itemName, listOptions, schoolToday, type ListItem, type MeetingRegister, type MeetingRow, type MeetingSlotRow } from '@tangent/contracts';
import { Checkbox, DateField, Dialog, EmptyNote, Field, NumberField, Segmented, SelectField, TimeField, useShake, t, EmptyState, busyFor, confirmFirst, rowFill, tintFor, FormError, NotYet } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { useShellChrome } from '../../app/Layout';
import { Page, useToast } from '../../app/Page';
import { AddBtn, Face, problem, stamp, useSetting } from '../../app/kit';
import { usePageTabs } from '../../app/tabs';
import { Committee } from './Committee';

const MODE = { inPerson: t('admin.meetings.in_person'), online: t('admin.meetings.online'), either: t('admin.meetings.in_person_or_online') } as const;
const STATE = { draft: { label: t('admin.meetings.draft'), tone: '' }, open: { label: t('admin.meetings.open_to_book'), tone: 'ok' }, closed: { label: t('admin.meetings.closed'), tone: 'warn' } } as const;
const time = (iso: string) => stamp(iso).split(', ').pop();
const mins = (hm: string) => { const [h, m] = hm.split(':').map(Number); return (h ?? 0) * 60 + (m ?? 0); };
/** How many teachers a day has: its times divided by the times one teacher's hours make. */
const teachersOf = (m: MeetingRow) => { const each = Math.max(1, Math.floor((mins(m.to) - mins(m.from) + m.gapMinutes) / (m.slotMinutes + m.gapMinutes)));
  return m.teacherIds.length || Math.round(m.slots / each); };
const toInput = (m: MeetingRow): MeetingInput => ({ title: m.title, date: m.date, from: m.from, to: m.to, slotMinutes: m.slotMinutes, gapMinutes: m.gapMinutes, mode: m.mode, place: m.place, link: m.link,
  classIds: m.classIds, teacherIds: m.teacherIds, closesAt: m.closesAt, status: m.status });
const where = (m: MeetingRow) => (m.place ? `${MODE[m.mode]}, ${m.place}` : MODE[m.mode]);
const initials = (name: string) => name.split(' ').map((w) => w[0]).slice(0, 2).join('');
const surname = (name: string | null) => (name ?? '').trim().split(' ').pop() ?? '';

/** Parent-teacher meetings: the days as cards, and the chosen day's times per teacher; families book in the app; the office sees and changes bookings. */
export function MeetingsPage() {
  const { tab, tabs } = usePageTabs('/meetings');
  return tab === 'committee' ? <Committee tabs={tabs} /> : <Meetings tabs={tabs} />;
}

function Meetings({ tabs }: { tabs: ReactNode }) { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const canManage = app.user.permissions.includes('meetings.manage');
  const list = useQuery({ queryKey: ['meetings'], queryFn: app.api.meetings.list });
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes });
  const [editing, setEditing] = useState<MeetingRow | 'new' | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const done = (m: string) => { setEditing(null); void qc.invalidateQueries({ queryKey: ['meetings'] }); say(m); };
  const today = schoolToday();
  // Days to come first, soonest first; then the ones that are over, latest first.
  const rows = [...(list.data ?? [])].sort((x, y) => (x.date < today) !== (y.date < today) ? (x.date < today ? 1 : -1) : x.date < today ? y.date.localeCompare(x.date) : x.date.localeCompare(y.date));
  // The day open: the one picked, else the next day to come (the first card).
  const open = rows.find((m) => m.id === pick) ?? rows[0];
  const className = (id: string) => (classes.data ?? []).find((c) => c.id === id)?.name ?? '';
  return (
    <Page title={t('admin.meetings.meetings')} sub={t('admin.meetings.sub')} tabs={tabs} toast={toast} loading={list.isLoading && !list.data}
      error={list.isError && !list.data ? { message: (list.error as Error).message, retry: () => void list.refetch() } : null}
      actions={canManage ? <AddBtn onClick={() => setEditing('new')}>{t('admin.meetings.plan_a_meeting')}</AddBtn> : undefined}
      overlays={editing && <MeetingDialog meeting={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={done} />}>
      {!rows.length || !open ? <EmptyState scene="meetings" onAction={canManage ? () => setEditing('new') : undefined} /> : (
        <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="ccs" style={{ ['--cn' as string]: Math.min(3, rows.length) }}>
            {rows.map((m, i) => { const over = m.date < today; const pct = m.slots ? Math.round((m.booked / m.slots) * 100) : 0; const n = teachersOf(m);
              const [day, month] = [fmtDate(m.date, 'day').match(/\d+/)?.[0] ?? '', fmtDate(`${m.date.slice(0, 8)}01`, 'day').replace(/\d+/, '').trim()];
              return (
                <button key={m.id} type="button" className={`cc${m.id === open.id ? ' on' : ''}`} aria-pressed={m.id === open.id} onClick={() => setPick(m.id)} style={{ textAlign: 'start', font: 'inherit', color: 'inherit', cursor: 'pointer', border: 0, ...rowFill(i, rows.length, Math.min(3, rows.length)) }}>
                  <div className="fx" style={{ gap: 12 }}>
                    <span className="ht date" style={over ? { background: 'var(--s2)', color: 'var(--t2)' } : undefined}>{day}<small>{month}</small></span>
                    <span className="grow"><b style={{ display: 'block', fontWeight: 650, overflowWrap: 'anywhere' }}>{m.title}</b>
                      <small className="t2" style={{ fontSize: 13 }}>{fmtDate(m.date, 'weekday').split(/[ ,]/)[0]} · {m.from}–{m.to} · {where(m)}</small></span>
                  </div>
                  <span className={`tag ${over ? '' : STATE[m.status].tone}`} style={{ alignSelf: 'flex-start' }}>{over ? t('admin.meetings.over') : STATE[m.status].label}</span>
                  <div className="vc" style={{ gap: 6 }}>
                    <div className="fx note" style={{ flexWrap: 'wrap' }}>
                      <span>{m.status === 'draft' && !over ? t('admin.meetings.book_once_open')
                        : <><b className="num" style={{ color: 'var(--t1)' }}>{m.booked}</b> {over ? t('admin.meetings.of_were_booked', { of: m.slots }) : t('admin.meetings.of_booked', { of: m.slots })}</>}</span>
                      <span className="sp" /><span>{t('admin.meetings.teachers', { n })}</span>
                    </div>
                    <span className="track"><i style={{ width: `${m.status === 'draft' && !over ? 0 : pct}%`, minWidth: 0, ...(over ? { background: 'var(--t3)' } : {}) }} /></span>
                  </div>
                </button>
              ); })}
          </section>
          <Day key={open.id} meeting={open} canManage={canManage} classNames={open.classIds.map(className).filter(Boolean)} onEdit={() => setEditing(open)} say={say} />
        </div>
      )}
    </Page>
  );
}

/** The chosen day: its hours, whose families book, and each teacher's times in a grid; the office closes booking or cancels a booking (the family is told). */
function Day({ meeting: m, canManage, classNames, onEdit, say }: { meeting: MeetingRow; canManage: boolean; classNames: string[]; onEdit: () => void; say: (m: string, tone?: 'ok' | 'bad') => void }) { const app = useApp();
  const qc = useQueryClient();
  const { shell } = useShellChrome();
  const [register, setRegister] = useState(false);
  const q = useQuery({ queryKey: ['meeting-slots', m.id], queryFn: () => app.api.meetings.slots(m.id) });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['meeting-slots', m.id] }); void qc.invalidateQueries({ queryKey: ['meetings'] }); };
  const cancel = useMutation({ mutationFn: (s: MeetingSlotRow) => app.api.meetings.cancel(s.id), onSuccess: () => { refresh(); say(t('admin.meetings.booking_cancelled')); },
    onError: (e) => say((e as Error).message, 'bad') });
  const status = useMutation({ mutationFn: (s: MeetingRow['status']) => app.api.meetings.save(m.id, MeetingInput.parse({ ...toInput(m), status: s })),
    onSuccess: (r) => { refresh(); say(t('admin.meetings.saved', { title: r.title })); }, onError: (e) => say((e as Error).message, 'bad') });
  const slots = q.data ?? [];
  const times = [...new Set([...slots].sort((x, y) => x.startsAt.localeCompare(y.startsAt)).map((s) => time(s.startsAt) ?? ''))];
  const teachers = [...new Map(slots.map((s) => [s.teacherId, s.teacherName])).entries()];
  const over = m.date < schoolToday();
  const gap = m.gapMinutes ? t('admin.meetings.minutes_gap', { n: m.gapMinutes }) : t('admin.meetings.no_gap');
  const legend = [['b', t('admin.meetings.booked')], ['f', t('admin.meetings.free')], ['c', t('admin.meetings.closed_by_teacher')]] as const;
  return (
    <section className="card" style={{ gap: 18 }}>
      <div className="fx" style={{ gap: 12, flexWrap: 'wrap' }}>
        <div className="vc"><h2 className="d" style={{ fontSize: 22, lineHeight: '28px', overflowWrap: 'anywhere' }}>{m.title}</h2>
          <span className="meta"><span>{fmtDate(m.date, 'weekdayLong')} · {m.from}–{m.to}</span><span>{t('admin.meetings.minutes_each_n', { n: m.slotMinutes })} · {gap}</span>
            {classNames.length > 0 && <span>{t('admin.meetings.families_of', { classes: classNames.join(', ') })}</span>}</span></div>
        <span className="sp" />
        {canManage && !over && m.status === 'open' && <button className="btn" disabled={status.isPending} onClick={() => status.mutate('closed')}>{t('admin.meetings.close_booking')}</button>}
        {canManage && !over && m.status !== 'open' && <button className="btn" disabled={status.isPending} onClick={() => status.mutate('open')}>{t('admin.meetings.open_booking')}</button>}
        {shell?.features.includes('ptm.register') && m.date <= schoolToday() && <button className="btn" onClick={() => setRegister(true)}>{t('admin.meetings.who_came')}</button>}
        {canManage && <button className="btn" onClick={onEdit}>{t('admin.meetings.change')}</button>}
      </div>
      {register && <RegisterDialog meeting={m} onClose={() => setRegister(false)} onDone={(msg) => { setRegister(false); say(msg); }} />}
      {!q.data ? <NotYet q={q} rows={8} /> : !teachers.length ? <EmptyNote icon="calendarAdd" title={t('admin.meetings.no_times')} /> : <>
        <div className="fx" style={{ gap: 18, fontSize: 13, color: 'var(--t2)', flexWrap: 'wrap' }}>
          {legend.map(([k, label]) => <span key={k} className="fx" style={{ gap: 8 }}><i className={`slot ${k}`} style={{ minHeight: 14, width: 22, padding: 0, borderRadius: 5 }} />{label}</span>)}
        </div>
        <div className="lscroll" style={{ paddingBottom: 6 }}>
          <div className="slots" style={{ ['--cn' as string]: times.length, minWidth: 200 + times.length * 66 }}>
            <span className="th" />{times.map((tm) => <span key={tm} className="th">{tm}</span>)}
            {teachers.map(([tid, name]) => { const mine = slots.filter((s) => s.teacherId === tid); const c = tintFor(name);
              return [
                <span key={tid} className="who"><span className="av sm" style={{ background: c.bg, color: c.fg }}>{initials(name)}<Face id={tid} /></span>
                  <span><b>{name}</b><small>{t('admin.meetings.booked_of', { n: mine.filter((s) => s.state === 'booked').length, of: mine.length })}</small></span></span>,
                ...times.map((tm) => { const s = mine.find((x) => time(x.startsAt) === tm);
                  if (!s) return <span key={`${tid}${tm}`} />;
                  if (s.state === 'booked') return canManage && !over
                    ? <button key={s.id} type="button" className="slot b" style={{ border: 0, textAlign: 'start', cursor: 'pointer' }} disabled={busyFor(cancel, s)}
                      data-tip={`${s.studentName ?? ''}${s.bookedBy ? ` · ${s.bookedBy}` : ''}${s.mode ? ` · ${MODE[s.mode]}` : ''}`}
                      onClick={() => confirmFirst({ title: t('admin.meetings.cancel_q'), body: t('admin.meetings.cancel_q_body'), yes: t('admin.meetings.cancel_q_yes') }, () => cancel.mutate(s))}>{surname(s.studentName)}</button>
                    : <span key={s.id} className="slot b" data-tip={`${s.studentName ?? ''}${s.bookedBy ? ` · ${s.bookedBy}` : ''}`}>{surname(s.studentName)}</span>;
                  return <span key={s.id} className={`slot ${s.state === 'closed' ? 'c' : 'f'}`}>{s.state === 'closed' ? t('admin.meetings.closed_short') : t('admin.meetings.free')}</span>; }),
              ]; })}
          </div>
        </div>
      </>}
    </section>
  );
}

/** Who came on the day, class by class: each child not marked, did not come, or who came for them (the school's relationships). */
function RegisterDialog({ meeting: m, onClose, onDone }: { meeting: MeetingRow; onClose: () => void; onDone: (m: string) => void }) { const app = useApp();
  const [classId, setClassId] = useState<string | undefined>();
  const q = useQuery({ queryKey: ['meeting-register', m.id, classId], queryFn: () => app.api.meetings.register(m.id, classId) });
  const rels = useSetting<ListItem[]>('lists.relationships', DEFAULT_RELATIONSHIPS);
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [err, setErr] = useState<Record<string, string>>({});
  const shake = useShake();
  const reg: MeetingRegister | undefined = q.data;
  // '' not marked, 'no' did not come, else the key of who came ('came' when the school left it blank).
  const mark = (s: MeetingRegister['students'][number]) => marks[s.studentId] ?? (s.came === null ? '' : !s.came ? 'no' : s.who || 'came');
  const options = [{ value: '', label: t('admin.meetings.not_marked') }, { value: 'no', label: t('admin.meetings.did_not_come') }, { value: 'came', label: t('admin.meetings.came') },
    ...listOptions(rels).map((r) => ({ value: r.key, label: t('admin.meetings.came_with', { who: itemName(r) }) }))];
  const save = useMutation({
    mutationFn: () => app.api.meetings.putRegister(m.id, { classId: reg!.classId!, rows: Object.entries(marks).map(([studentId, v]) => ({ studentId, came: v === '' ? null : v !== 'no', who: v === 'no' || v === 'came' ? '' : v })) }),
    onSuccess: (r) => onDone(t('admin.meetings.register_saved', { came: r.students.filter((s) => s.came).length, n: r.students.length })),
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  const pick = (v: string) => { setMarks({}); setClassId(v); };
  return (
    <Dialog title={t('admin.meetings.who_came_title', { title: m.title })} onClose={onClose} width={640} shake={shake.cls}>
      <div className="stack">
        {(reg?.classes.length ?? 0) > 1 && <SelectField label={t('admin.meetings.class')} value={reg!.classId ?? ''} onChange={pick} options={reg!.classes.map((c) => ({ value: c.id, label: c.name }))} />}
        {!q.data ? <NotYet q={q} /> : !reg?.students.length ? <EmptyNote icon="people" title={t('admin.meetings.no_children')} /> : <>
          <div className="help" style={{ marginTop: 0 }}>{t('admin.meetings.register_counts', { came: reg.students.filter((s) => !['', 'no'].includes(mark(s))).length, booked: reg.students.filter((s) => s.booked).length, n: reg.students.length })}</div>
          <div className="lscroll" style={{ maxHeight: '52vh' }}>
            <div className="two">{reg.students.map((s) => (
              <SelectField key={s.studentId} label={s.booked ? t('admin.meetings.reg_booked', { roll: s.rollNo, name: s.name }) : t('admin.meetings.reg_row', { roll: s.rollNo, name: s.name })}
                value={mark(s)} onChange={(v) => setMarks((x) => ({ ...x, [s.studentId]: v }))} options={options} />
            ))}</div>
          </div>
        </>}
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        <button className="btn" onClick={onClose}>{t('admin.meetings.cancel')}</button>
        <button className="btn pri" disabled={save.isPending || !Object.keys(marks).length || !reg?.classId} onClick={() => save.mutate()}>{t('admin.meetings.save')}</button>
      </div>
    </Dialog>
  );
}

function MeetingDialog({ meeting, onClose, onDone }: { meeting: MeetingRow | null; onClose: () => void; onDone: (m: string) => void }) { const app = useApp();
  const shake = useShake();
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes });
  const staff = useQuery({ queryKey: ['staff-names'], queryFn: app.api.staff.names });
  const [f, setF] = useState<MeetingInput>(() => meeting
    ? { title: meeting.title, date: meeting.date, from: meeting.from, to: meeting.to, slotMinutes: meeting.slotMinutes, gapMinutes: meeting.gapMinutes, mode: meeting.mode, place: meeting.place, link: meeting.link,
      classIds: meeting.classIds, teacherIds: meeting.teacherIds, closesAt: meeting.closesAt, status: meeting.status }
    : { title: '', date: schoolToday(), from: '09:00', to: '12:00', slotMinutes: 10, gapMinutes: 0, mode: 'inPerson', place: '', link: '', classIds: [], teacherIds: [], closesAt: null, status: 'draft' });
  const [err, setErr] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const put = (p: Partial<MeetingInput>) => { setF({ ...f, ...p }); setErr({}); };
  const save = useMutation({
    mutationFn: () => { const b = MeetingInput.parse(f); return meeting ? app.api.meetings.save(meeting.id, b) : app.api.meetings.add(b); },
    onSuccess: (r) => onDone(meeting ? t('admin.meetings.saved', { title: r.title }) : t('admin.meetings.planned', { title: r.title, n: r.slots })),
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  const del = useMutation({ mutationFn: () => app.api.meetings.remove(meeting!.id), onSuccess: () => onDone(t('admin.meetings.removed')), onError: (e) => setErr(problem(e)) });
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  return (
    <Dialog title={meeting ? t('admin.meetings.edit_meeting') : t('admin.meetings.plan_a_meeting')} onClose={onClose} width={720} shake={shake.cls}>
      <div className="stack">
        <Field placeholder={t('admin.meetings.title_example')} label={t('admin.meetings.title')} value={f.title} error={err.title} maxLength={100} onChange={(v) => put({ title: v })} />
        <div className="two">
          <DateField label={t('admin.meetings.day')} value={f.date} error={err.date} min={meeting ? undefined : schoolToday()} onChange={(v) => put({ date: v })} />
          <SelectField label={t('admin.meetings.how')} value={f.mode} onChange={(v) => put({ mode: v as MeetingInput['mode'] })} options={MEETING_MODES.map((m) => ({ value: m, label: MODE[m] }))} />
        </div>
        <div className="frow" style={{ gridTemplateColumns: '130px 130px 140px 140px', justifyContent: 'start', columnGap: 8 }}>
          <div><TimeField label={t('admin.meetings.from')} value={f.from} onChange={(v) => put({ from: v })} /></div>
          <div><TimeField label={t('admin.meetings.until')} value={f.to} error={err.to} onChange={(v) => put({ to: v })} /></div>
          <div><NumberField label={t('admin.meetings.minutes_each')} min={5} max={60} value={String(f.slotMinutes)} onChange={(v) => put({ slotMinutes: Math.min(60, Math.max(5, Number(v) || 10)) })} /></div>
          <div><NumberField label={t('admin.meetings.minutes_between')} min={0} max={30} value={String(f.gapMinutes)} onChange={(v) => put({ gapMinutes: Math.min(30, Math.max(0, Number(v) || 0)) })} /></div>
        </div>
        {f.mode !== 'online' && <Field placeholder={t('admin.meetings.where_example')} label={t('admin.meetings.where')} value={f.place} maxLength={100} onChange={(v) => put({ place: v })} />}
        {f.mode !== 'inPerson' && <Field placeholder={t('admin.meetings.link_optional_example')} label={t('admin.meetings.link_optional')} type="url" value={f.link} error={err.link} maxLength={300} onChange={(v) => put({ link: v })} />}
        <div className="fld"><label>{t('admin.meetings.whose_families_book')}</label>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{(classes.data ?? []).map((c) => <Checkbox key={c.id} checked={f.classIds.includes(c.id)} label={c.name} onChange={() => put({ classIds: toggle(f.classIds, c.id) })} />)}</div>
          {err.classIds && <div className="emsg">{err.classIds}</div>}
        </div>
        <div className="fld"><label>{t('admin.meetings.teachers_none_means_class_teachers')}</label>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{(staff.data ?? []).filter((s) => s.teaches).map((s) => <Checkbox key={s.id} checked={f.teacherIds.includes(s.id)} label={s.name} onChange={() => put({ teacherIds: toggle(f.teacherIds, s.id) })} />)}</div>
          {err.teacherIds && <div className="emsg">{err.teacherIds}</div>}
        </div>
        <Segmented label={t('admin.meetings.state')} value={f.status} onChange={(v) => put({ status: v })} options={(['draft', 'open', 'closed'] as const).map((s) => ({ value: s, label: STATE[s].label }))} />
        {(meeting?.booked ?? 0) > 0 && <div className="help" style={{ marginTop: 0 }}>{t('admin.meetings.booked_locked')}</div>}
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        {meeting && (confirm
          ? <span style={{ marginInlineEnd: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}><button className="btn sm dngf" disabled={del.isPending} onClick={() => del.mutate()}>{t('admin.meetings.yes_remove')}</button><button className="btn sm" onClick={() => setConfirm(false)}>{t('admin.meetings.keep')}</button></span>
          : <button className="btn dng" style={{ marginInlineEnd: 'auto' }} onClick={() => setConfirm(true)}>{t('admin.meetings.remove')}</button>)}
        <button className="btn" onClick={onClose}>{t('admin.meetings.cancel')}</button>
        <button className="btn pri" disabled={save.isPending || f.title.trim().length < 3 || !f.classIds.length} onClick={() => save.mutate()}>{t('admin.meetings.save')}</button>
      </div>
    </Dialog>
  );
}
