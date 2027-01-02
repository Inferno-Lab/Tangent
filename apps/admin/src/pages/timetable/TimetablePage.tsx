import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HttpError } from '@tangent/api-client';
import { firstName, fmtNumber, addDays, dayLabel, dayMonth, dayName, schoolMinutes, schoolToday, weekday, type SlotRow, type TimetableView as TT, subjectColour } from '@tangent/contracts';
import { Dialog, EmptyCard, PageScope, Segmented, tintFor, useToast, EmptyState, t as tr, Skeleton, printDoc } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { useShellChrome } from '../../app/Layout';
import { useSetting, useSettingsPending } from '../../app/kit';
import { TimetableView } from './timetable.view';
import { ChangeDialog, GenerateDialog, PlaceDialog, WeekDialog, overLimit } from './TimetableTools';
import { RoomsTab } from './RoomsTab';
import { usePageTabs } from '../../app/tabs';

const VIEWS = [tr('admin.timetable_page.week'), tr('admin.timetable_page.day'), tr('admin.timetable_page.list')];
const WEEK = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 } as const;
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));


/** The timetable, and the school's rooms with their bookings (the Rooms tab). */
export function TimetablePage() {
  const { tab, tabs } = usePageTabs('/timetable');
  return tab === 'rooms' ? <RoomsTab tabs={tabs} /> : <TimetableBoard tabs={tabs} />;
}

function TimetableBoard({ tabs }: { tabs: React.ReactNode }) { const app = useApp();
  const chrome = useShellChrome();
  const qc = useQueryClient();
  const [classId, setClassId] = useState('');
  const [clsOpen, setClsOpen] = useState(false);
  const [mode, setMode] = useState(() => (window.innerWidth < 640 ? 1 : 0)); // the week grid needs more width than a phone has
  // Opens on today and the period running now (or the first one), like a teacher looking up what is on.
  const [sel, setSel] = useState<{ day: number; period: number | null; slotId?: string }>({ day: ((weekday(schoolToday()) + 6) % 7) + 1, period: null });
  // The school's working days: every day except the weekly off days the console set.
  const off = useSetting<string[]>('calendar.weeklyOff', ['sun']), pending = useSettingsPending();
  const weekDays = (Object.entries(WEEK) as [string, number][]).filter(([k]) => !off.includes(k)).map(([, n]) => n);
  const { toast, say } = useToast();
  const [chooser, setChooser] = useState(false);
  const [tool, setTool] = useState<'place' | 'change' | 'week' | 'make' | null>(null);
  useEffect(() => { const off = () => setClsOpen(false); document.addEventListener('click', off); return () => document.removeEventListener('click', off); }, []);

  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes, staleTime: 5 * 60_000 });
  // A class teacher opens on their own class.
  useEffect(() => { if (!classId && classes.data?.length) setClassId(classes.data.find((c) => c.classTeacherId === app.user.id)?.id ?? classes.data[0]!.id); }, [classes.data, classId, app.user.id]);
  const tt = useQuery({ queryKey: ['timetable', classId], queryFn: () => app.api.timetable.view(classId), enabled: !!classId, placeholderData: keepPreviousData });
  const loads = useQuery({ queryKey: ['loads', classId, tt.data?.version, tt.data?.draftChanges], queryFn: () => app.api.timetable.loads(classId), enabled: !!classId });

  const refresh = () => void qc.invalidateQueries({ predicate: (q) => ['timetable', 'loads', 'shell'].includes(String(q.queryKey[0])) });
  const cover = useMutation({ mutationFn: (b: { slotId: string; teacherId: string; over?: true }) => app.api.timetable.cover(b),
    onSuccess: refresh, onError: (e, b) => { if (!overLimit(e, () => cover.mutate({ ...b, over: true }))) say((e as Error).message, 'bad'); } });
  const give = (slotId: string, teacherId: string, over?: true): void => void app.api.timetable.patch(slotId, { teacherId, over }).then(() => { say(tr('admin.timetable_page.teacher_changed_publish_to_tell')); refresh(); })
    .catch((e) => { if (!overLimit(e, () => give(slotId, teacherId, true))) say((e as Error).message, 'bad'); });
  const publish = useMutation({ mutationFn: () => app.api.timetable.publish(),
    onSuccess: (r) => { say(tr('admin.timetable_page.published_families_and_teachers_notified', { fmtNumber: fmtNumber(r.families), teachers: r.teachers })); refresh(); },
    onError: (e) => say(e instanceof HttpError ? e.message : tr('admin.timetable_page.could_not_publish_try_again'), 'bad') });

  const data: TT | undefined = tt.data;
  // The days of the school's cycle (a week, A and B weeks, or Day 1 to Day N), as the server lays them out.
  const DAYS = data?.days.length ? data.days.map((d) => d.day) : weekDays;
  const weekly = !data?.days.some((d) => d.week || d.n);
  const classList = classes.data ?? [];

  const failed = [classes, tt].find((q) => q.isError && !q.data);
  if (failed) { return (
      <PageScope page="timetable">
        <main className="mn"><header className="hd"><div><h1>{tr('admin.timetable_page.timetable')}</h1></div></header>
          <div><EmptyCard error title={tr('admin.timetable_page.timetable')} chip={{ text: tr('admin.timetable_page.couldn_t_load'), tone: 'c' }} icon="warning" heading={tr('admin.timetable_page.that_didn_t_load')} body={failed.error!.message} actions={<button className="btn pri" onClick={() => void failed.refetch()}>{tr('admin.timetable_page.try_again')}</button>} /></div>
        </main>
      </PageScope>
    );
  }
  if (classes.isSuccess && classList.length === 0) { return (
      <PageScope page="timetable">
        <main className="mn"><header className="hd"><div><h1>{tr('admin.timetable_page.timetable')}</h1><p>{tr('admin.timetable_page.no_classes_yet')}</p></div></header>
          <div><EmptyState scene="timetable" onAction={() => app.go('/year/classes')} /></div>
        </main>
      </PageScope>
    );
  }
  if (!data || pending) { return (
      <PageScope page="timetable">
        <main className="mn" aria-busy="true"><header className="hd"><div><h1>{tr('admin.timetable_page.timetable')}</h1><p>&nbsp;</p></div></header>
          <Skeleton kind="table" rows={8} />
        </main>
      </PageScope>
    );
  }

  const today = schoolToday();
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  // A weekly timetable's days have this week's dates; A/B weeks and cycles of days are named, not dated.
  const dateOf = (day: number) => addDays(monday, ((day - 1) % 7));
  const nameOf = (day: number) => { const d = data.days.find((x) => x.day === day);
    if (d?.n) return tr('admin.timetable_page.day_n', { n: d.n });
    return d?.week ? `${dayName(dateOf(day), true)} ${d.week.toUpperCase()}` : dayName(dateOf(day), true); };
  const isToday = (day: number) => (weekly ? dateOf(day) === today : data.today === day);
  const shownDays = mode === 1 ? [DAYS.includes(sel.day) ? sel.day : DAYS[0] ?? 1] : DAYS;
  // A split class has a lesson for each half in one period.
  const slotsAt = (d: number, p: number) => data.slots.filter((s) => s.day === d && s.period === p);
  const taker = (s: SlotRow) => s.substituteName ?? s.teacherName;
  const badIds = new Set(data.clashes.flatMap((c) => c.slotIds));
  const periodDef = (idx: number) => data.periods.find((p) => p.idx === idx);
  const now = schoolMinutes();
  // A subject's spectrum colour (contracts subjectColour), the same in the admin and the app.
  const subjectKey = (s: Pick<SlotRow, 'subjectName' | 'subjectColor'>) => `sub sp-${subjectColour(s.subjectName, s.subjectColor)}`;
  const running = data.periods.find((p) => p.kind === 'period' && now >= toMin(p.starts) && now < toMin(p.ends)) ?? data.periods.find((p) => p.kind === 'period');
  const at = { day: DAYS.includes(sel.day) ? sel.day : DAYS[0] ?? 1, period: sel.period ?? running?.idx ?? 0 };
  const cellOf = (day: number, p: { idx: number; starts: string; ends: string }, ri: number) => { const all = slotsAt(day, p.idx), s = all[0];
    // The day's own bell times where the school set some (a short Friday), else the period's.
    const own = data.times[`${day}|${p.idx}`];
    const starts = own?.starts ?? p.starts, ends = own?.ends ?? p.ends;
    const live = isToday(day) && now >= toMin(starts) && now < toMin(ends);
    const on = at.day === day && at.period === p.idx;
    const base = { sel: on ? 'sel' : '', pressed: on ? 'true' : 'false', d: (ri * 0.04 + day * 0.03).toFixed(2), pg: live ? Math.round(((now - toMin(starts)) / (toMin(ends) - toMin(starts))) * 100) : 0, now: live ? 'now' : '', pick: () => setSel({ day, period: p.idx }) };
    if (!s) return { ...base, k: 'n', n: tr('admin.timetable_page.free'), t: tr('admin.timetable_page.not_placed'), r: '', tip: undefined, bad: '', isBad: false, isFixed: false };
    const bad = all.some((x) => badIds.has(x.id) && !x.substituteId);
    return { ...base, k: bad ? '' : subjectKey(s), n: all.map((x) => x.choiceName ?? x.subjectName).join(' / '), t: all.map(taker).join(' / '), r: all.map((x) => x.room).filter(Boolean).join(' / '),
      tip: all.map((x) => [x.subjectName, taker(x), x.room].filter(Boolean).join('\n')).join('\n'), bad: bad ? 'bad' : '', isBad: bad, isFixed: all.some((x) => x.substituteId) };
  };
  const rows = data.periods.map((p, ri) => (p.kind === 'period'
    ? { brk: false, per: true, l: p.label, t: p.starts, cells: shownDays.map((d) => cellOf(d, p, ri)) }
    : { brk: true, per: false, l: '', t: '', name: tr('admin.timetable_page.to', { label: p.label, starts: p.starts, ends: p.ends }) }));

  const here = slotsAt(at.day, at.period);
  const cur = here.find((s) => s.id === sel.slotId) ?? here[0];
  const curDef = periodDef(at.period);
  const clash = cur ? data.clashes.find((c) => c.slotIds.includes(cur.id)) : undefined;
  const selBad = !!cur && !!clash && !cur.substituteId;
  const teacherId = cur?.substituteId ?? cur?.teacherId;
  const myLoad = (loads.data ?? []).find((l) => l.teacherId === teacherId);
  const loadMax = myLoad?.max ?? 30;
  const loadNow = myLoad?.periodsPerWeek ?? 0;
  const top = [...(loads.data ?? [])].sort((a, b) => b.periodsPerWeek - a.periodsPerWeek).slice(0, 4);
  const subjects = [...new Map(data.slots.map((s) => [s.subjectId, s])).values()];
  const canEdit = app.user.permissions.includes('timetable.edit');
  const fixedNow = !!cur?.substituteId;

  // The class's whole week on one sheet, whichever view is open.
  const print = () => printDoc({ title: tr('admin.timetable_page.class_2', { name: data.className }), by: chrome.shell?.school.name ?? '', notes: [`${tr('admin.timetable_page.timetable')} · ${chrome.shell?.term.name || tr('admin.timetable_page.this_year')}`], grid: true, landscape: true,
    head: ['', ...DAYS.map(nameOf)], rows: data.periods.map((p) => p.kind !== 'period' ? [`${p.label} · ${tr('admin.timetable_page.to_2', { starts: p.starts, ends: p.ends })}`]
      : [{ text: p.label, sub: tr('admin.timetable_page.to_2', { starts: p.starts, ends: p.ends }) }, ...DAYS.map((d) => { const l = slotsAt(d, p.idx); return l.length ? { text: l.map((s) => s.choiceName ?? s.subjectName).join(' / '), sub: l.map((s) => [taker(s), s.room].filter(Boolean).join(' · ')).join(' / ') } : ''; })]) });

  const v = { ...chrome, tabs,
    className: data.className, term: chrome.shell?.term.name || tr('admin.timetable_page.this_year'), version: data.version, isDraft: data.draftChanges > 0, draftChanges: data.draftChanges,
    clsOpen: clsOpen ? 'open' : '', clsExp: clsOpen ? 'true' : 'false', clsLabel: tr('admin.timetable_page.class', { className: data.className }),
    toggleCls: (e: React.MouseEvent) => { e.stopPropagation(); setClsOpen((o) => !o); },
    classes: classList.map((c, i) => ({ n: tr('admin.timetable_page.class_2', { name: c.name }), on: c.id === classId, sel: c.id === classId ? 'true' : 'false', d: 40 + Math.min(i, 8) * 30, pick: () => { setClassId(c.id); setClsOpen(false); } })),
    views: VIEWS.map((x, i) => ({ n: x, on: i === mode ? 'on' : '', sel: i === mode ? 'true' : 'false', pick: () => setMode(i) })),
    mode: ['week', 'day', 'list'][mode],
    // One column per teaching day: a school that teaches six or seven days gets six or seven, never a wrapped row.
    tgStyle: { '--days': String(shownDays.length) },
    publish: () => publish.mutate(),
    weekLabel: weekly ? tr('admin.timetable_page.every_week_shown_for', { dayMonth: dayMonth(dateOf(DAYS[0] ?? 1)), dayMonth1: dayMonth(dateOf(DAYS.at(-1) ?? 5)) })
      : data.days.some((d) => d.n) ? tr('admin.timetable_page.a_cycle_of_days', { n: data.days.length }) : tr('admin.timetable_page.a_and_b_weeks'),
    clashChip: data.clashes.length ? 'c' : 'g', clashText: data.clashes.length ? tr('admin.timetable_page.to_fix', { length: data.clashes.length }) : tr('admin.timetable_page.no_clashes'),
    legend: subjects.map((s) => ({ k: subjectKey(s), n: s.subjectName })),
    days: shownDays.map((d) => ({ n: nameOf(d), d: weekly ? Number(dateOf(d).slice(8)) : '', today: isToday(d) ? 'today' : '' })),
    rows,
    list: data.slots.filter(() => mode === 2).sort((a, b) => a.day - b.day || a.period - b.period).map((s) => ({ day: nameOf(s.day), n: s.subjectName, t: s.substituteName ?? s.teacherName, time: tr('admin.timetable_page.to_2', { starts: periodDef(s.period)?.starts, ends: periodDef(s.period)?.ends }),
      k: badIds.has(s.id) && !s.substituteId ? 'bad' : subjectKey(s), pick: () => { setSel({ day: s.day, period: s.period, slotId: s.id }); setMode(1); } })),
    sel: { k: selBad ? 'c' : cur ? subjectKey(cur) : 'n', ab: (cur?.subjectName ?? tr('admin.timetable_page.free')).slice(0, 2), n: cur?.subjectName ?? tr('admin.timetable_page.free_period'), t: cur ? cur.substituteName ?? cur.teacherName : '', r: cur?.room ?? '',
      day: weekly ? `${dayLabel(dateOf(at.day))}` : nameOf(at.day), time: curDef ? tr('admin.timetable_page.to_2', { starts: curDef.starts, ends: curDef.ends }) : '', len: curDef ? tr('admin.timetable_page.min', { p0: toMin(curDef.ends) - toMin(curDef.starts) }) : '',
      bad: selBad, fixedNow, fine: !!cur && !selBad && !fixedNow, other: clash ? clash.classNames.filter((n) => n !== data.className).join(', ') || tr('admin.timetable_page.another_class') : '',
      suggest: clash?.suggestion ? firstName(clash.suggestion.teacherName) : null },
    canEdit, canPublish: app.user.permissions.includes('timetable.publish'),
    openWeek: () => setTool('week'), print,
    // Making the timetable is a feature the console switches on, for those who edit it.
    openMake: canEdit && chrome.shell?.features.includes('timetable.generate') ? () => setTool('make') : null,
    halves: here.length > 1 ? <Segmented label={tr('admin.timetable_page.which_group')} value={cur!.id} onChange={(slotId: string) => setSel({ ...at, slotId })} options={here.map((s) => ({ value: s.id, label: s.choiceName ?? s.subjectName }))} /> : null,
    periodTools: canEdit && curDef?.kind === 'period' ? <>
      <button className="btn sm" onClick={() => setTool(cur ? 'change' : 'place')}>{cur ? tr('admin.timetable_page.change_subject_or_room') : tr('admin.timetable_page.place_a_lesson')}</button>
      {cur?.choiceId && <button className="btn sm" onClick={() => setTool('place')}>{tr('admin.timetable_page.add_another_group')}</button>}
      {selBad && clash?.kind === 'teacher' && <button className="btn sm" onClick={() => void app.api.timetable.patch(cur!.id, { together: true }).then(() => { say(tr('admin.timetable_page.taught_together_now')); refresh(); }).catch((e) => say((e as Error).message, 'bad'))}>{tr('admin.timetable_page.taught_together')}</button>}
    </> : null,
    fix: () => { if (cur && clash?.suggestion) cover.mutate({ slotId: cur.id, teacherId: clash.suggestion.teacherId }, { onSuccess: () => say(tr('admin.timetable_page.clash_fixed_covers', { teacherName: clash.suggestion!.teacherName, dayName: dayName(dateOf(at.day), true), label: periodDef(at.period)?.label })) }); },
    change: () => setChooser(true),
    ringOff: (226 * (1 - Math.min(1, loadNow / loadMax))).toFixed(1), ringC: loadNow > loadMax * 0.9 ? 'var(--bad)' : 'var(--brand)', kLoad: loadNow, loadMax, loadName: myLoad?.name ?? cur?.teacherName ?? '',
    loads: top.map((l) => { const c = tintFor(l.name); return { n: l.name, s: l.subjects[0] ?? tr('admin.timetable_page.teacher'), ini: l.name.split(' ').map((w) => w[0]).slice(0, 2).join(''), bg: c.bg, fg: c.fg, v: l.periodsPerWeek, p: Math.round((l.periodsPerWeek / l.max) * 100), hot: l.periodsPerWeek > l.max * 0.9 ? 'hot' : '' }; }),
    unplaced: data.unplaced,
    toast,
    dialog: tool === 'place' && curDef ? <PlaceDialog classId={classId} grade={classList.find((c) => c.id === classId)?.grade ?? 0} there={here} day={at.day} dayName={nameOf(at.day)} period={at.period} label={curDef.label} onClose={() => setTool(null)} onDone={(m) => { setTool(null); refresh(); say(m); }} />
      : tool === 'change' && cur ? <ChangeDialog slot={cur} dayName={nameOf(cur.day)} onClose={() => setTool(null)} onDone={(m) => { setTool(null); refresh(); say(m); }} />
      : tool === 'make' ? <GenerateDialog classId={classId} className={data.className} grade={classList.find((c) => c.id === classId)?.grade ?? 0} classes={classList} onClose={() => setTool(null)} onDone={(m) => { setTool(null); refresh(); say(m); }} />
      : tool === 'week' ? <WeekDialog days={DAYS.map((d) => ({ day: d, name: nameOf(d) }))} onClose={() => setTool(null)} />
      : chooser && cur ? <TeacherChooser slot={cur} onClose={() => setChooser(false)} onPick={(id) => { setChooser(false); give(cur.id, id); }} /> : null };
  return <TimetableView v={v} />;
}

function TeacherChooser({ slot, onClose, onPick }: { slot: SlotRow; onClose: () => void; onPick: (id: string) => void }) { const { api } = useApp();
  const q = useQuery({ queryKey: ['teachers', slot.id], queryFn: () => api.timetable.teachers(slot.id) });
  return (
    <Dialog title={tr('admin.timetable_page.who_teaches', { subjectName: slot.subjectName })} onClose={onClose} width={480}>
      <p>{tr('admin.timetable_page.people_who_are_free_in')}</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 340, overflow: 'auto', marginBottom: 12 }}>
        {q.isLoading && <Skeleton kind="rows" rows={3} />}
        {(q.data ?? []).map((t) => (
          <button key={t.id} className="btn" disabled={!t.free && t.id !== slot.teacherId} onClick={() => onPick(t.id)} style={{ justifyContent: 'space-between', gap: 8, height: 'auto', minHeight: 48, padding: '6px 16px', borderRadius: 12, textAlign: 'start', opacity: t.free ? 1 : 0.55 }}>
            {/* The subjects go under the name, so a long one wraps between words on a phone. */}
            <span style={{ minWidth: 0 }}>{t.name}<small style={{ display: 'block', color: 'var(--ink3)', fontWeight: 600 }}>{t.subjects.join(', ')}</small></span>
            <span className="chip" style={{ height: 24 }}>{t.free ? `${t.load} / ${t.max}` : tr('admin.timetable_page.busy_then')}</span>
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>{tr('admin.timetable_page.cancel')}</button></div>
    </Dialog>
  );
}
