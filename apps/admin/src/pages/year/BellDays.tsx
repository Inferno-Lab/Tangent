import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TimetableCycle, addDays, dayName, schoolToday, slotDays, weekday } from '@tangent/contracts';
import { Dialog, EmptyNote, ErrorLine, Icon, Select, TimeField, useShake, t } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { problem, useSetting } from '../../app/kit';

export type BellDay = { day: number; classId: string };

/** The school's timetable days ("Saturday", "Day 3") and its usual periods, shared by the list and the dialog. */
function useBellSetup() {
  const app = useApp();
  const cycleRaw = useSetting<unknown>('timetable.cycle', { kind: 'week', length: 6 });
  const off = useSetting<string[]>('calendar.weeklyOff', ['sun']);
  const cycle = TimetableCycle.safeParse(cycleRaw).data ?? { kind: 'week' as const, length: 6 };
  const offIso = off.map((d) => ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(d) + 1).filter((d) => d > 0);
  const days = slotDays(cycle, offIso);
  // This week's Monday names the weekdays in the reader's language.
  const monday = addDays(schoolToday(), -((weekday(schoolToday()) + 6) % 7));
  const nameOf = (day: number) => { const d = days.find((x) => x.day === day); return d?.n ? t('admin.bell_days.day_n', { n: d.n }) : `${dayName(addDays(monday, (day - 1) % 7))}${d?.week ? ` ${d.week.toUpperCase()}` : ''}`; };
  const setup = useQuery({ queryKey: ['setup'], queryFn: app.api.setup.sections });
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes, staleTime: 5 * 60_000 });
  const times = useQuery({ queryKey: ['period-times'], queryFn: app.api.timetable.times });
  const periods = useMemo(() => (setup.data?.find((s) => s.kind === 'periods')?.rows ?? [])
    .map((r) => ({ idx: Number(r.number), label: r.label ?? '', starts: r.starts_at ?? '', ends: r.ends_at ?? '' })).sort((a, b) => a.starts.localeCompare(b.starts)), [setup.data]);
  return { days, nameOf, classes: classes.data ?? [], times: times.data ?? [], periods };
}

/**
 * The days that keep their own bell times (a short Saturday, the youngest classes leaving early), each opening to change it;
 * `open` names the day being changed, or a new one.
 */
export function BellDays({ say, canEdit, open, onOpen, onClose }: { say: (m: string, tone?: 'bad') => void; canEdit: boolean; open: BellDay | 'new' | null; onOpen: (d: BellDay) => void; onClose: () => void }) {
  const b = useBellSetup();
  if (!b.periods.length) return null;
  const own = [...new Map(b.times.map((x) => [`${x.day}|${x.classId ?? ''}`, { day: x.day, classId: x.classId ?? '' }])).values()].sort((x, y) => x.day - y.day);
  const usualEnd = b.periods[b.periods.length - 1]!.ends;
  const home = (d: BellDay) => { const mine = b.times.filter((x) => x.day === d.day && (x.classId ?? '') === d.classId);
    return b.periods.map((p) => mine.find((x) => x.period === p.idx)?.ends ?? p.ends).sort().pop() ?? usualEnd; };
  return (
    <section className="card">
      <div className="ch"><h2>{t('admin.bell_days.days_with_own_times')}</h2><small className="num">{own.length}</small></div>
      {!own.length ? <EmptyNote icon="calendar" title={t('admin.bell_days.none_yet')} body={t('admin.bell_days.help')} /> : (
        <div className="vc">
          {own.map((d) => { const cls = b.classes.find((c) => c.id === d.classId)?.name; const n = b.times.filter((x) => x.day === d.day && (x.classId ?? '') === d.classId).length;
            return <div key={`${d.day}|${d.classId}`} className="sr" style={{ gridTemplateColumns: '44px minmax(0,1fr) auto' }}>
              <span className="ht"><Icon name="calendar" /></span>
              <span><b>{b.nameOf(d.day)}{cls ? ` · ${cls}` : ''}</b><small>{t('admin.bell_days.n_changed', { n })} · {t('admin.bell_days.home_at', { at: home(d) })}</small></span>
              {canEdit ? <button className="btn sm" onClick={() => onOpen(d)}>{t('admin.bell_days.open')}</button> : <span />}
            </div>; })}
        </div>
      )}
      {canEdit && open && <BellDayDialog key={open === 'new' ? 'new' : `${open.day}|${open.classId}`} start={open === 'new' ? { day: b.days[0]?.day ?? 1, classId: '' } : open} say={say} onClose={onClose} />}
    </section>
  );
}

/** One day's own times: for every class or one class; periods left at their usual times stay usual, none different puts the day back. */
function BellDayDialog({ start, say, onClose }: { start: BellDay; say: (m: string, tone?: 'bad') => void; onClose: () => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const shake = useShake();
  const b = useBellSetup();
  const [day, setDay] = useState(String(start.day));
  const [classId, setClassId] = useState(start.classId);
  const own = b.times.filter((x) => x.day === Number(day) && (x.classId ?? '') === classId);
  const [draft, setDraft] = useState<Record<number, { starts: string; ends: string }>>({});
  // Starts from the day's own times, else the usual ones.
  useEffect(() => { setDraft(Object.fromEntries(b.periods.map((p) => { const o = own.find((x) => x.period === p.idx); return [p.idx, { starts: o?.starts ?? p.starts, ends: o?.ends ?? p.ends }]; }))); }, [day, classId, b.times, b.periods]); // eslint-disable-line react-hooks/exhaustive-deps
  const [err, setErr] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (reset: boolean) => app.api.timetable.putTimes({ day: Number(day), classId: classId || null,
      times: reset ? [] : b.periods.filter((p) => draft[p.idx] && (draft[p.idx]!.starts !== p.starts || draft[p.idx]!.ends !== p.ends)).map((p) => ({ period: p.idx, ...draft[p.idx]! })) }),
    onSuccess: (r, reset) => { qc.setQueryData(['period-times'], r); void qc.invalidateQueries({ queryKey: ['timetable'] }); setErr({}); say(reset ? t('admin.bell_days.back_to_usual') : t('admin.bell_days.saved')); onClose(); },
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  return (
    <Dialog title={t('admin.bell_days.a_day_with_its_own_times')} tag={own.length ? { text: t('admin.bell_days.n_changed', { n: own.length }), tone: 'v' } : undefined} onClose={onClose} width={620} shake={shake.cls}>
      <div className="stack">
        <p className="help" style={{ margin: 0 }}>{t('admin.bell_days.help')}</p>
        <div className="two">
          <Select aria-label={t('admin.bell_days.day')} value={day} onChange={setDay} options={b.days.map((d) => ({ value: String(d.day), label: b.nameOf(d.day) }))} />
          <Select aria-label={t('admin.bell_days.which_classes')} value={classId} onChange={setClassId} options={[{ value: '', label: t('admin.bell_days.every_class') }, ...b.classes.map((c) => ({ value: c.id, label: c.name }))]} />
        </div>
        <div className="lscroll" style={{ maxHeight: 420 }}>
          {b.periods.map((p) => (
            <div key={p.idx} className="kv" style={{ alignItems: 'center', gap: 12 }}>
              <span style={{ minWidth: 120 }}>{p.label}<small style={{ display: 'block', color: 'var(--ink3)' }}>{p.starts}–{p.ends}</small></span>
              <span className="two" style={{ flex: 1 }}>
                <TimeField label={t('admin.bell_days.starts')} value={draft[p.idx]?.starts ?? p.starts} onChange={(v) => setDraft({ ...draft, [p.idx]: { ...(draft[p.idx] ?? p), starts: v } })} />
                <TimeField label={t('admin.bell_days.ends')} value={draft[p.idx]?.ends ?? p.ends} onChange={(v) => setDraft({ ...draft, [p.idx]: { ...(draft[p.idx] ?? p), ends: v } })} />
              </span>
            </div>
          ))}
        </div>
        {Object.values(err)[0] && <ErrorLine>{Object.values(err)[0]}</ErrorLine>}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        {own.length > 0 && <button className="btn" disabled={save.isPending} onClick={() => save.mutate(true)}>{t('admin.bell_days.use_the_usual_times')}</button>}
        <button className="btn pri" disabled={save.isPending} onClick={() => save.mutate(false)}>{save.isPending ? t('admin.bell_days.saving') : t('admin.bell_days.save_this_day')}</button>
      </div>
    </Dialog>
  );
}
