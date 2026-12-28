import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, fmtDate, fmtMoney, itemName, schoolNow, schoolToday, type DaycareBooking, type DaycareDay, type DaycareMark, type DaycarePlan, type Permission } from '@tangent/contracts';
import { AreaField, Checkbox, currentLanguage, DateField, EmptyCard, EmptyState, MonthField, SelectField, TimeField, busyFor, confirmFirst, t, useMore } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { AddBtn, StudentPick, dateLabel, useSetting } from '../../app/kit';
import { Card, Page, useToast } from '../../app/Page';
import { FormDialog, ListRow, useFind } from '../../app/parts';
import { usePageTabs } from '../../app/tabs';
import { NoDialog } from '../health/HealthPage';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
type Day = (typeof DAYS)[number];
/** Monday first: 16 November 2026 was one. */
const dayShort = (i: number) => new Intl.DateTimeFormat(currentLanguage(), { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 16 + i)));
type Say = (m: string, tone?: 'ok' | 'bad') => void;
const clock = () => schoolNow().toISOString().slice(11, 16);
const lastMonth = () => addDays(`${schoolToday().slice(0, 7)}-01`, -1).slice(0, 7);
const usePlans = () => useSetting<DaycarePlan[]>('daycare.plans', []);
const priceOf = (p: DaycarePlan) => t(`admin.daycare.price_${p.by}`, { price: fmtMoney(p.price) });

/** Hours beyond the school day: who is here today, who is booked, and the month's bill on the family's fees. */
export function DaycarePage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const { tab, tabs } = usePageTabs('/daycare');
  const can = (p: Permission) => app.user.permissions.includes(p);
  const plans = usePlans();
  const [date, setDate] = useState(schoolToday());
  const [month, setMonth] = useState(lastMonth());
  const [open, setOpen] = useState<'book' | 'walkIn' | 'bill' | null>(null);
  const day = useQuery({ queryKey: ['daycare', 'day', date], queryFn: () => app.api.daycare.day(date), enabled: tab !== 'bookings' && tab !== 'bill' });
  const books = useQuery({ queryKey: ['daycare', 'bookings'], queryFn: () => app.api.daycare.bookings(), enabled: tab === 'bookings' });
  const bill = useQuery({ queryKey: ['daycare', 'bill', month], queryFn: () => app.api.daycare.lines(month), enabled: tab === 'bill' });
  const q = tab === 'bookings' ? books : tab === 'bill' ? bill : day;
  const again = () => void qc.invalidateQueries({ queryKey: ['daycare'] });
  const book = can('daycare.manage') && plans.length ? () => setOpen('book') : undefined;
  const lines = bill.data ?? [], left = lines.reduce((n, l) => n + l.total - l.billed, 0);
  return (
    <Page title={t('admin.daycare.title')} sub={t('admin.daycare.sub')} toast={toast} tabs={tabs} loading={q.isLoading}
      error={q.isError && !q.data ? { message: q.error.message, retry: () => void q.refetch() } : null}
      filters={tab === 'bill' ? <div className="fend"><MonthField compact label={t('admin.kit.month')} value={month} max={schoolToday().slice(0, 7)} onChange={(m) => m && setMonth(m)} /></div>
        : tab === 'bookings' ? undefined : <div className="fend"><DateField compact label={t('admin.kit.day')} value={date} max={schoolToday()} onChange={(d) => d && setDate(d)} /></div>}
      actions={tab === 'bill' ? left > 0 ? <button className="btn pri" onClick={() => setOpen('bill')}>{t('admin.daycare.bill_month')}</button> : undefined
        : tab === 'bookings' ? book && !!books.data?.length ? <AddBtn onClick={book}>{t('admin.daycare.book')}</AddBtn> : undefined
          : can('daycare.mark') && plans.length ? <AddBtn onClick={() => setOpen('walkIn')}>{t('admin.daycare.walk_in')}</AddBtn> : undefined}
      overlays={<>
        {open === 'book' && <BookDialog plans={plans} onClose={() => setOpen(null)} onDone={() => { setOpen(null); again(); say(t('admin.daycare.booked')); }} />}
        {open === 'walkIn' && <WalkInDialog plans={plans} date={date} onClose={() => setOpen(null)} onDone={() => { setOpen(null); again(); say(t('admin.kit.saved')); }} />}
        {open === 'bill' && <BillDialog month={month} n={lines.filter((l) => l.total > l.billed).length} amount={left} onClose={() => setOpen(null)} onDone={(r) => { setOpen(null); again(); say(t('admin.daycare.billed', { n: r.billed, amount: fmtMoney(r.amount) })); }} />}
      </>}>
      {!plans.length && !(tab === 'bookings' ? books.data : tab === 'bill' ? lines : day.data)?.length ? <EmptyCard title={t('admin.daycare.title')} icon="daycare" heading={t('admin.daycare.no_plans')} body={t('admin.daycare.no_plans_body')} />
        : tab === 'bookings' ? <Bookings rows={books.data ?? []} manages={can('daycare.manage')} onAdd={book} say={say} again={again} />
        : tab === 'bill' ? !lines.length ? <EmptyCard title={fmtDate(`${month}-01`, 'month')} icon="daycare" heading={t('admin.daycare.nothing_to_bill')} body={t('admin.daycare.nothing_to_bill_body')} />
          : <Card style={{ padding: 0 }} title={fmtDate(`${month}-01`, 'month')} chip={<span className="chip">{fmtMoney(lines.reduce((n, l) => n + l.total, 0))}</span>}>
          <div className="lscroll">{lines.map((l) => <ListRow key={l.studentId} title={l.studentName} sub={[l.className, t('admin.daycare.n_days', { n: l.days }), t('admin.daycare.n_hours', { n: l.hours }), l.late > 0 && t('admin.daycare.late_part', { amount: fmtMoney(l.late) })]}>
              <span className={`chip ${l.billed >= l.total ? 'g' : ''}`}>{l.billed >= l.total ? t('admin.daycare.on_the_bill') : l.billed > 0 ? t('admin.daycare.left_to_bill', { amount: fmtMoney(l.total - l.billed) }) : t('admin.daycare.not_billed')}</span>
              <b className="num">{fmtMoney(l.total)}</b></ListRow>)}</div>
        </Card>
          : <Today rows={day.data ?? []} date={date} marks={can('daycare.mark')} onAdd={book} say={say} />}
    </Page>
  );
}

function Today({ rows, date, marks, onAdd, say }: { rows: DaycareDay[]; date: string; marks: boolean; onAdd?: () => void; say: Say }) { const app = useApp();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<DaycareDay | null>(null);
  const mark = useMutation({ mutationFn: (b: DaycareMark) => app.api.daycare.mark(b), onSuccess: (r) => { qc.setQueryData(['daycare', 'day', date], r); say(t('admin.kit.saved')); }, onError: (e) => say(e.message, 'bad') });
  if (!rows.length) return <EmptyState scene="daycare" onAction={onAdd} />;
  const now = date === schoolToday();
  return <><Card style={{ padding: 0 }} title={dateLabel(date)} chip={<span className="chip">{t('admin.daycare.here_now', { n: rows.filter((r) => r.in && !r.out).length })}</span>}>
    <div className="lscroll">{rows.map((r) => <ListRow key={r.studentId} title={r.studentName} sub={[r.className, r.planName, t('admin.kit.from_to', { from: r.from, to: r.to }), !r.booked && t('admin.daycare.not_booked')]}>
      {r.in && <span className="chip g">{t('admin.daycare.in_at', { time: r.in })}</span>}{r.out && <span className="chip">{t('admin.daycare.out_at', { time: r.out })}</span>}
      {r.lateMinutes > 0 && <span className="chip c">{r.lateCharge ? t('admin.daycare.late_charge', { n: r.lateMinutes, amount: fmtMoney(r.lateCharge) }) : t('admin.daycare.late_by', { n: r.lateMinutes })}</span>}
      {marks && now && !r.in && <button className="btn sm" disabled={mark.isPending && mark.variables?.studentId === r.studentId} onClick={() => mark.mutate({ studentId: r.studentId, date, plan: r.plan, in: clock() })}>{t('admin.daycare.came')}</button>}
      {marks && now && r.in && !r.out && <button className="btn sm" disabled={mark.isPending && mark.variables?.studentId === r.studentId} onClick={() => mark.mutate({ studentId: r.studentId, date, out: clock() })}>{t('admin.daycare.left')}</button>}
      {marks && <button className="btn sm" onClick={() => setEditing(r)}>{t('admin.daycare.times')}</button>}
    </ListRow>)}</div>
  </Card>
  {editing && <TimesDialog row={editing} date={date} onClose={() => setEditing(null)} onDone={(r) => { qc.setQueryData(['daycare', 'day', date], r); setEditing(null); say(t('admin.kit.saved')); }} />}</>;
}

function TimesDialog({ row, date, onClose, onDone }: { row: DaycareDay; date: string; onClose: () => void; onDone: (r: DaycareDay[]) => void }) { const app = useApp();
  const [f, setF] = useState({ in: row.in ?? '', out: row.out ?? '' });
  return <FormDialog title={row.studentName} tag={{ text: `${dateLabel(date)} · ${row.planName}`, tone: 'v' }} width={460} form={f} label={t('admin.kit.save')} onClose={onClose} onDone={onDone} run={() => app.api.daycare.mark({ studentId: row.studentId, date, plan: row.plan, in: f.in || null, out: f.out || null })}>
    {(err) => <div className="two"><TimeField label={t('admin.daycare.in')} value={f.in} error={err.in} onChange={(v) => setF({ ...f, in: v })} /><TimeField label={t('admin.daycare.out')} value={f.out} error={err.out} onChange={(v) => setF({ ...f, out: v })} /></div>}
  </FormDialog>;
}

const planOptions = (plans: DaycarePlan[]) => plans.filter((p) => p.active !== false).map((p) => ({ value: p.key, label: `${itemName(p)} · ${p.from}–${p.to}` }));

/** A child who stays today without a booking. */
function WalkInDialog({ plans, date, onClose, onDone }: { plans: DaycarePlan[]; date: string; onClose: () => void; onDone: () => void }) { const app = useApp();
  const options = planOptions(plans);
  const [f, setF] = useState({ who: null as { id: string; name: string; className: string } | null, plan: options[0]?.value ?? '', in: date === schoolToday() ? clock() : '', out: '' });
  return <FormDialog title={t('admin.daycare.walk_in')} tag={{ text: dateLabel(date), tone: 'v' }} form={f} ready={!!f.who && !!f.in} label={t('admin.kit.save')} onClose={onClose} onDone={onDone} run={() => app.api.daycare.mark({ studentId: f.who!.id, date, plan: f.plan, in: f.in, out: f.out || null })}>
    {(err) => <><StudentPick label={t('admin.kit.child')} value={f.who} error={err.studentId} onChange={(who) => setF({ ...f, who })} />
      <SelectField label={t('admin.daycare.plan')} value={f.plan} error={err.plan} onChange={(plan) => setF({ ...f, plan })} options={options} />
      <div className="two"><TimeField label={t('admin.daycare.in')} value={f.in} error={err.in} onChange={(v) => setF({ ...f, in: v })} /><TimeField label={t('admin.daycare.out')} value={f.out} error={err.out} onChange={(v) => setF({ ...f, out: v })} /></div></>}
  </FormDialog>;
}

const STATE = { asked: 'a', on: 'g', declined: '', ended: '' } as const;
function Bookings({ rows, manages, onAdd, say, again }: { rows: DaycareBooking[]; manages: boolean; onAdd?: () => void; say: Say; again: () => void }) { const app = useApp();
  const { found, box } = useFind(rows, (b) => [b.studentName, b.className, b.planName]);
  const [shown, more] = useMore(found, 25);
  const [saying, setSaying] = useState<DaycareBooking | null>(null);
  const bad = (e: Error) => say(e.message, 'bad');
  const agree = useMutation({ mutationFn: (id: string) => app.api.daycare.answer(id, { yes: true }), onSuccess: () => { again(); say(t('admin.daycare.booked')); }, onError: bad });
  const end = useMutation({ mutationFn: (id: string) => app.api.daycare.end(id), onSuccess: () => { again(); say(t('admin.daycare.ended')); }, onError: bad });
  if (!rows.length) return <EmptyState scene="bookings" onAction={onAdd} />;
  return <><Card style={{ padding: 0 }}>{box}{shown.map((b) => <ListRow key={b.id} title={b.studentName} note={b.note}
    sub={[b.className, b.planName, DAYS.filter((d) => b.days.includes(d)).map((d) => dayShort(DAYS.indexOf(d))).join(', '), b.to ? t('admin.kit.from_to', { from: dateLabel(b.from), to: dateLabel(b.to) }) : t('admin.daycare.since', { date: dateLabel(b.from) })]}>
    <span className={`chip ${STATE[b.status]}`}>{t(`admin.daycare.state_${b.status}`)}</span>
    {manages && b.status === 'asked' && <><button className="btn sm" disabled={busyFor(agree, b.id)} onClick={() => agree.mutate(b.id)}>{t('admin.kit.agree')}</button><button className="btn sm" onClick={() => setSaying(b)}>{t('admin.kit.say_no')}</button></>}
    {manages && b.status === 'on' && <button className="btn sm" disabled={busyFor(end, b.id)} onClick={() => confirmFirst({ title: t('admin.daycare.end_q'), body: `${b.studentName} · ${b.planName}`, yes: t('admin.daycare.end') }, () => end.mutate(b.id))}>{t('admin.daycare.end')}</button>}
  </ListRow>)}{more}</Card>
  {saying && <NoDialog title={`${saying.studentName} · ${saying.planName}`} run={(note) => app.api.daycare.answer(saying.id, { yes: false, note })} onClose={() => setSaying(null)} onDone={() => { setSaying(null); again(); say(t('admin.kit.said_no')); }} />}</>;
}

function BookDialog({ plans, onClose, onDone }: { plans: DaycarePlan[]; onClose: () => void; onDone: () => void }) { const app = useApp();
  const options = planOptions(plans);
  const off = useSetting<string[]>('calendar.weeklyOff', []);
  const [f, setF] = useState({ who: null as { id: string; name: string; className: string } | null, plan: options[0]?.value ?? '', from: schoolToday(), to: '', days: DAYS.filter((d) => !off.includes(d)) as Day[], note: '' });
  const plan = plans.find((p) => p.key === f.plan);
  return <FormDialog title={t('admin.daycare.book')} width={560} form={f} ready={!!f.who && f.days.length > 0} label={t('admin.daycare.book')} onClose={onClose} onDone={onDone} run={() => app.api.daycare.book({ studentId: f.who!.id, plan: f.plan, from: f.from, to: f.to || null, days: f.days, note: f.note })}>
    {(err) => <><StudentPick label={t('admin.kit.child')} value={f.who} error={err.studentId} onChange={(who) => setF({ ...f, who })} />
      <SelectField label={t('admin.daycare.plan')} value={f.plan} error={err.plan} onChange={(v) => setF({ ...f, plan: v })} options={options} />
      {plan && <p className="help" style={{ margin: 0 }}>{priceOf(plan)}</p>}
      <div className="fld" role="group" aria-label={t('admin.daycare.days')}><label>{t('admin.daycare.days')}</label><div className="tgrow">{DAYS.map((d, i) => <Checkbox key={d} label={dayShort(i)} checked={f.days.includes(d)} onChange={(x) => setF({ ...f, days: DAYS.filter((y) => (y === d ? x : f.days.includes(y))) })} />)}</div></div>
      <div className="two"><DateField label={t('admin.kit.from')} value={f.from} error={err.from} onChange={(from) => setF({ ...f, from })} /><DateField label={t('admin.daycare.to_optional')} value={f.to} min={f.from} error={err.to} onChange={(to) => setF({ ...f, to })} /></div>
      <AreaField label={t('admin.kit.note_optional')} placeholder={t('admin.daycare.note_example')} rows={2} maxLength={300} value={f.note} error={err.note} onChange={(note) => setF({ ...f, note })} /></>}
  </FormDialog>;
}

function BillDialog({ month, n, amount, onClose, onDone }: { month: string; n: number; amount: number; onClose: () => void; onDone: (r: { billed: number; amount: number }) => void }) { const app = useApp();
  const [dueOn, setDueOn] = useState(addDays(schoolToday(), 7));
  return <FormDialog title={t('admin.daycare.bill_month')} tag={{ text: fmtDate(`${month}-01`, 'month'), tone: 'v' }} width={460} form={dueOn} label={t('admin.daycare.bill_n', { n })} onClose={onClose} onDone={onDone} run={() => app.api.daycare.bill({ month, dueOn })}>
    {(err) => <><p className="help" style={{ margin: 0 }}>{t('admin.daycare.bill_body', { n, amount: fmtMoney(amount) })}</p><DateField label={t('admin.kit.due_on')} value={dueOn} min={schoolToday()} error={err.dueOn} onChange={(d) => d && setDueOn(d)} /></>}
  </FormDialog>;
}
