import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, fmtDate, schoolToday, type MenuWeek } from '@tangent/contracts';
import { AreaField, EmptyCard, EmptyState, Icon, confirmFirst, printDoc, t } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { useShellChrome } from '../../app/Layout';
import { AddBtn, dateLabel } from '../../app/kit';
import { Card, Page, useToast } from '../../app/Page';
import { FormDialog, ListRow } from '../../app/parts';

type Day = MenuWeek['days'][number];
const written = (w: MenuWeek | undefined) => !!w?.days.some((d) => Object.values(d.meals).some(Boolean));

/** What the school serves, a week at a time, with what some children must not eat beside it. */
export function MenuPage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const [on, setOn] = useState(schoolToday());
  const [open, setOpen] = useState<Day | null>(null);
  const q = useQuery({ queryKey: ['menu', on], queryFn: () => app.api.menu.week(on) });
  const before = useQuery({ queryKey: ['menu', addDays(on, -7)], queryFn: () => app.api.menu.week(addDays(on, -7)) });
  const w = q.data, days = w?.days.filter((d) => d.open || Object.values(d.meals).some(Boolean)) ?? [];
  const { shell } = useShellChrome();
  // For the notice board: a row for each day, a column for each meal.
  const print = () => w && printDoc({ title: t('admin.menu.title'), by: shell?.school.name ?? '', notes: [t('admin.kit.from_to', { from: fmtDate(w.from), to: fmtDate(addDays(w.from, 6), 'dayYear') })], grid: true, landscape: true,
    head: ['', ...w.meals.map((m) => m.name)], rows: days.map((d) => [{ text: fmtDate(d.date, 'weekdayLong'), sub: d.open ? '' : t('admin.menu.closed') }, ...w.meals.map((m) => d.meals[m.key] ?? '')]) });
  const done = (r: MenuWeek) => { qc.setQueryData(['menu', on], r); setOpen(null); say(t('admin.kit.saved')); };
  const copy = useMutation({ mutationFn: () => app.api.menu.save({ days: before.data!.days.map((d) => ({ date: addDays(d.date, 7), meals: d.meals })) }), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['menu'] }); say(t('admin.menu.copied')); }, onError: (e) => say(e.message, 'bad') });
  const ask = () => (written(w) ? confirmFirst({ title: t('admin.menu.copy_q'), body: t('admin.menu.copy_body'), yes: t('admin.menu.copy') }, () => copy.mutate()) : copy.mutate());
  return (
    <Page title={t('admin.menu.title')} sub={w ? t('admin.kit.from_to', { from: fmtDate(w.from), to: fmtDate(addDays(w.from, 6), 'dayYear') }) : t('admin.menu.sub')} toast={toast} loading={q.isLoading && !w}
      error={q.isError && !w ? { message: q.error.message, retry: () => void q.refetch() } : null}
      filters={<><button className="btn ico" aria-label={t('admin.menu.week_before')} data-tip={t('admin.menu.week_before')} onClick={() => setOn(addDays(on, -7))}><Icon name="back" /></button>
        <button className="btn" onClick={() => setOn(schoolToday())}>{t('admin.menu.this_week')}</button>
        <button className="btn ico" aria-label={t('admin.menu.week_after')} data-tip={t('admin.menu.week_after')} onClick={() => setOn(addDays(on, 7))}><Icon name="next" /></button></>}
      actions={w?.meals.length ? <>{written(w) && <button className="btn" onClick={print}><Icon name="print" />{t('admin.menu.print')}</button>}{written(before.data) && <button className="btn" disabled={copy.isPending} onClick={ask}>{t('admin.menu.copy')}</button>}
        {written(w) && days[0] && <AddBtn onClick={() => setOpen(days.find((d) => !Object.values(d.meals).some(Boolean)) ?? days[0]!)}>{t('admin.menu.write')}</AddBtn>}</> : undefined}
      overlays={open && w && <DayDialog day={open} week={w} onClose={() => setOpen(null)} onDone={done} />}>
      {w && !w.meals.length ? <EmptyCard title={t('admin.menu.title')} icon="menu" heading={t('admin.menu.no_meals')} body={t('admin.menu.no_meals_body')} />
        : !written(w) ? <EmptyState scene="menu" onAction={days[0] ? () => setOpen(days[0]!) : undefined} />
          : <Card style={{ padding: 0 }}>{days.map((d) => <ListRow key={d.date} title={fmtDate(d.date, 'weekdayLong')} sub={[!d.open && t('admin.menu.closed')]}
            note={w!.meals.filter((m) => d.meals[m.key]).map((m) => t('admin.menu.meal_is', { meal: m.name, food: d.meals[m.key]! })).join('\n') || t('admin.menu.nothing_yet')}>
            <button className="btn sm" onClick={() => setOpen(d)}>{t('admin.kit.edit')}</button></ListRow>)}</Card>}
      {!!w?.avoid.length && <Card title={t('admin.menu.must_not_eat')}><div className="tgrow">{w.avoid.map((a) => <span key={a.text} className="chip c">{t('admin.menu.avoid', { text: a.text, n: a.children })}</span>)}</div></Card>}
    </Page>
  );
}

function DayDialog({ day, week, onClose, onDone }: { day: Day; week: MenuWeek; onClose: () => void; onDone: (w: MenuWeek) => void }) { const app = useApp();
  const [f, setF] = useState<Record<string, string>>(day.meals);
  return <FormDialog title={dateLabel(day.date)} tag={week.avoid.length ? { text: t('admin.menu.some_must_not', { list: week.avoid.map((a) => a.text).join(', ') }), tone: 'c' } : undefined} form={f} label={t('admin.kit.save')} onClose={onClose} onDone={onDone}
    run={() => app.api.menu.save({ days: [{ date: day.date, meals: Object.fromEntries(week.meals.map((m) => [m.key, f[m.key] ?? ''])) }] })}>
    {(err) => <>{week.meals.map((m) => <AreaField key={m.key} label={m.name} placeholder={t('admin.menu.food_example')} rows={2} maxLength={200} value={f[m.key] ?? ''} error={err[m.key]} onChange={(v) => setF({ ...f, [m.key]: v })} />)}</>}
  </FormDialog>;
}
