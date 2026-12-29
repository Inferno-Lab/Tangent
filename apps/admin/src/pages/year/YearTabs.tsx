import { useLayoutEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, closedByWeek, closedRules, fmtDate, parseDay, schoolToday, subjectColour, type ClosedRules } from '@tangent/contracts';
import { Checkbox, Dialog, EmptyNote, EmptyState, Field, gradeLabel, Icon, Segmented, Skeleton, currentLanguage, rowFill, t } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { Page, useToast } from '../../app/Page';
import { AddBtn, dateLabel, useGrades, useMediums, useSchoolConfig, useSetting } from '../../app/kit';
import { useHas } from '../../app/parts';
import { BellDays, type BellDay } from './BellDays';
import { useSetupEditor, useSetupSections } from './SetupSections';

type Tab = { tabs: React.ReactNode };

/** Academic year's frame: its title, the tab's line under it, the tabs and the tab's own buttons. */
function Frame({ tabs, sub, toast, actions, overlays, children }: Tab & { sub: string; toast: React.ComponentProps<typeof Page>['toast']; actions?: React.ReactNode; overlays?: React.ReactNode; children: React.ReactNode }) {
  return <Page title={t('admin.year_page.academic_year')} sub={sub} toast={toast} tabs={tabs} actions={actions} overlays={overlays}>{children}</Page>;
}
type Editor = ReturnType<typeof useSetupEditor>;
type SetupRow = ReturnType<Editor['rows']>[number];

const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const day = (d: string) => fmtDate(d, 'day');
const span = (a: string, b: string) => (a === b || !b ? day(a) : `${day(a)} – ${day(b)}`);
const daysIn = (a: string, b: string) => Math.round((parseDay(b || a).getTime() - parseDay(a).getTime()) / 864e5) + 1;
/** "Dec" from a day, in the school's language. */
const mon = (d: string) => fmtDate(`${d.slice(0, 8)}01`, 'day').replace(/\d+/, '').trim();
const dayNo = (d: string) => fmtDate(d, 'day').match(/\d+/)?.[0] ?? '';
const byStart = (a: SetupRow, b: SetupRow) => (a.starts_on ?? '').localeCompare(b.starts_on ?? '');
const label = (y: string) => y.replace('-', '–');

/** The school's weekly days off, as weekday numbers (0 is Sunday). */
function useOffDays(): number[] {
  return useSetting<string[]>('calendar.weeklyOff', ['sun']).map((d) => WEEK.indexOf(d)).filter((n) => n >= 0);
}

/** The week's rules that close the school (its weekly days off, a 2nd Saturday), as the server reads them. */
const dayLong = (i: number) => fmtDate(addDays('2026-01-04', i), 'weekdayLong').split(/[ ,]/)[0];
const useWeekRules = (): ClosedRules => closedRules(useSchoolConfig()?.settings ?? {});

/** School days from `from` to `to`: not closed by the week's rules, not inside a holiday. */
function schoolDays(from: string, to: string, week: ClosedRules, holidays: SetupRow[]): number {
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (!closedByWeek(week, d) && !holidays.some((h) => d >= (h.starts_on ?? '') && d <= (h.ends_on || h.starts_on || ''))) n++;
  return n;
}

/** The holidays of one year, soonest first. */
const yearHolidays = (rows: SetupRow[], y: SetupRow | undefined) => rows.filter((h) => !y || ((h.starts_on ?? '') <= (y.ends_on ?? '') && (h.ends_on || h.starts_on || '') >= (y.starts_on ?? ''))).sort(byStart);

/** A row that opens its record when the person may change it. */
function Row({ onOpen, cols, children, name }: { onOpen?: () => void; cols: string; children: React.ReactNode; name: string }) {
  return onOpen
    ? <button type="button" className="sr rowbtn" style={{ gridTemplateColumns: cols }} onClick={onOpen} aria-label={t('admin.year_tabs.open', { name })}>{children}</button>
    : <div className="sr" style={{ gridTemplateColumns: cols }}>{children}</div>;
}

function Loading({ ed }: { ed: Editor }) {
  if (ed.list.isLoading) return <Skeleton kind="rows" rows={4} />;
  return <EmptyNote icon="warning" title={t('admin.year_tabs.didnt_load')} body={(ed.list.error as Error | null)?.message ?? ''} />;
}

/** The year as a ribbon: its months, the rows given (terms, reporting periods), its holidays and today. */
function Ribbon({ year, bands, holidays }: { year: SetupRow; bands: { name: string; rows: SetupRow[]; tone: 'term' | 'report' }[]; holidays: SetupRow[] }) {
  const start = year.starts_on ?? '', end = year.ends_on ?? '';
  const total = daysIn(start, end);
  const at = (d: string) => Math.min(1, Math.max(0, (daysIn(start, d) - 1) / total));
  const m0 = Number(start.slice(0, 4)) * 12 + Number(start.slice(5, 7)) - 1;
  const col = (d: string) => Math.min(11, Math.max(0, Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1 - m0));
  const months = Array.from({ length: 12 }, (_, i) => { const m = m0 + i; return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-01`; });
  const today = schoolToday();
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const hols = [...holidays].sort((x, y) => (x.starts_on ?? '').localeCompare(y.starts_on ?? ''));
  // Each holiday's name under its mark, in the first lane where it clears the one before (measured, so it never overlaps).
  const band = useRef<HTMLSpanElement>(null);
  const [names, setNames] = useState<{ x: number; lane: number }[]>([]);
  useLayoutEffect(() => {
    const el = band.current;
    if (!el) return;
    const place = () => {
      const w = el.clientWidth, ends: number[] = [];
      setNames([...el.querySelectorAll<HTMLElement>('.hn')].map((n) => {
        const x = Math.max(0, Math.min(Number(n.dataset.at) * w, w - n.offsetWidth));
        let lane = ends.findIndex((e) => e <= x);
        if (lane < 0) lane = ends.length;
        ends[lane] = x + n.offsetWidth + 8;
        return { x, lane };
      }));
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [holidays, start]);
  const lanes = names.length ? Math.max(...names.map((n) => n.lane)) + 1 : hols.length ? 1 : 0;
  return (
    <div className="scroll-x" style={{ paddingBottom: 32 }}>
      <div className="yr" style={{ minWidth: 760 }}>
        <span />{months.map((m) => <span key={m} className="m">{mon(m)}</span>)}
        {bands.filter((b) => b.rows.length).map((b) => [
          <span key={`${b.name}-l`} className="rl">{b.name}</span>,
          ...b.rows.map((r) => { const now = (r.starts_on ?? '') <= today && today <= (r.ends_on ?? '');
            const look = b.tone === 'term'
              ? (now ? { background: 'var(--bright)', color: 'var(--on-bright)' } : { background: 'var(--deep3)', color: 'var(--on-deep)' })
              : (now ? { background: 'var(--deep2)', color: 'var(--on-deep)', boxShadow: 'inset 0 0 0 1.5px var(--on-deep2)' } : { background: 'var(--deep2)', color: 'var(--on-deep2)', boxShadow: 'inset 0 0 0 1px var(--deep3)' });
            return <span key={r.id} className="seg-y" data-tip={`${r.name} · ${span(r.starts_on ?? '', r.ends_on ?? '')}`} style={{ gridColumn: `${2 + col(r.starts_on ?? start)}/${3 + col(r.ends_on ?? end)}`, ...look }}>
              {r.name} {b.tone === 'term' ? <small>{span(r.starts_on ?? '', r.ends_on ?? '')}</small> : now ? <small>{t('admin.year_tabs.now_small')}</small> : null}</span>; }),
        ])}
        <span className="rl" style={{ alignSelf: 'start', paddingTop: 2 }}>{t('admin.year_tabs.holidays')}</span>
        <span ref={band} className="hol" style={{ gridColumn: '2/14', height: 22 + lanes * 18 }}>
          {hols.map((h) => { const a = at(h.starts_on ?? start); const n = daysIn(h.starts_on ?? '', h.ends_on ?? '');
            return <i key={h.id} data-tip={`${h.name} · ${span(h.starts_on ?? '', h.ends_on ?? '')}`} style={{ insetInlineStart: pct(a), ...(n > 1 ? { width: pct(n / total) } : {}) }} />; })}
          {hols.map((h, i) => <span key={`${h.id}-n`} className="hn" data-at={at(h.starts_on ?? start)}
            style={names[i] ? { insetInlineStart: names[i]!.x, top: 24 + names[i]!.lane * 18 } : { visibility: 'hidden' }}>{h.name}</span>)}
        </span>
        {today >= start && today <= end && <span className="now" style={{ insetInlineStart: `calc(120px + (100% - 120px) * ${at(today).toFixed(3)})` }}><span>{t('admin.year_tabs.today', { day: day(today) })}</span></span>}
      </div>
    </div>
  );
}

/** Years and terms: the year as a ribbon, then its years, terms and reporting periods. */
export function TermsTab({ tabs }: Tab) { const app = useApp();
  const { toast, say } = useToast();
  const ed = useSetupEditor(say);
  const off = useWeekRules();
  const frame = (body: React.ReactNode) => <Frame tabs={tabs} toast={toast} sub={t('admin.year_tabs.sub_terms')} overlays={ed.overlay}>{body}</Frame>;
  if (!ed.list.data) return frame(<Loading ed={ed} />);
  const years = [...ed.rows('years')].sort(byStart).reverse();
  const cur = years.find((y) => y.current) ?? years[0];
  if (!cur) return frame(<EmptyState scene="year" onAction={ed.can('years') ? () => ed.open('years') : undefined} />);
  const today = schoolToday();
  const mine = (kind: string) => ed.rows(kind).filter((r) => r.year === cur.label).sort(byStart);
  const terms = mine('terms'), reports = mine('reporting_periods');
  const holidays = yearHolidays(ed.rows('holidays'), cur);
  const term = terms.find((r) => (r.starts_on ?? '') <= today && today <= (r.ends_on ?? ''));
  const next = holidays.find((h) => (h.starts_on ?? '') >= today);
  const left = today <= (cur.ends_on ?? '') ? schoolDays(today > (cur.starts_on ?? '') ? today : cur.starts_on ?? today, cur.ends_on ?? today, off, holidays) : 0;
  const weeks = (r: SetupRow) => Math.round(daysIn(r.starts_on ?? '', r.ends_on ?? '') / 7);
  const when = (r: SetupRow, over: string, past: string) => (r.ends_on ?? '') < today ? { text: past, tone: '' } : (r.starts_on ?? '') <= today ? { text: t('admin.year_tabs.now'), tone: 'br' } : { text: over, tone: '' };
  const status = (y: SetupRow) => (y === cur ? { text: t('admin.year_tabs.current'), tone: 'ok' } : (y.starts_on ?? '') > today ? { text: t('admin.year_tabs.draft'), tone: 'warn' } : { text: t('admin.year_tabs.archived'), tone: '' });
  const add = (kind: string) => ed.can(kind) && <button className="btn sm" onClick={() => ed.open(kind)}><Icon name="plus" />{t('admin.year_tabs.add')}</button>;
  const open = (kind: string, r: SetupRow) => (ed.can(kind) ? () => ed.open(kind, r) : undefined);
  const list = (kind: string, rows: SetupRow[], small: (r: SetupRow) => string, tag: (r: SetupRow) => { text: string; tone: string }) => rows.length
    ? <div className="vc">{rows.map((r) => { const g = tag(r); return <Row key={r.id} name={r.name ?? r.label ?? ''} cols="minmax(0,1fr) auto" onOpen={open(kind, r)}><span><b>{r.name ?? label(r.label ?? '')}</b><small>{small(r)}</small></span><span className={`tag ${g.tone}`}>{g.text}</span></Row>; })}</div>
    : <EmptyNote icon="calendar" title={t('admin.year_tabs.none_yet')} />;
  return frame(
    <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section className="card deep" style={{ padding: '24px 28px 8px', gap: 22 }}>
        <div className="fx" style={{ gap: 16, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div className="vc" style={{ gap: 6 }}><span className="lbl">{t('admin.year_tabs.this_year')}</span><div className="fig" style={{ fontSize: 56 }}>{label(cur.label ?? '')}</div></div>
          <span className="sp" />
          <div className="kpis" style={{ minWidth: 'min(600px, 100%)' }}>
            {term
              ? <div className="kpi"><span className="lbl">{t('admin.year_tabs.term_week', { term: term.name })}</span><b className="num">{t('admin.year_tabs.n_of', { n: Math.min(weeks(term), Math.floor(daysIn(term.starts_on ?? '', today) / 7) + 1), of: weeks(term) })}</b><small>{t('admin.year_tabs.ends', { day: day(term.ends_on ?? '') })}</small></div>
              : <div className="kpi"><span className="lbl">{t('admin.year_tabs.terms')}</span><b className="num">{terms.length}</b><small>{t('admin.year_tabs.between_terms')}</small></div>}
            <div className="kpi"><span className="lbl">{t('admin.year_tabs.school_days_left')}</span><b className="num">{left}</b><small>{t('admin.year_tabs.days_a_week', { n: 7 - off.weeklyOff.length })}</small></div>
            <div className="kpi"><span className="lbl">{t('admin.year_tabs.next_holiday')}</span><b>{next ? day(next.starts_on ?? '') : '–'}</b>
              <small>{next ? t('admin.year_tabs.name_days', { name: next.name, n: daysIn(next.starts_on ?? '', next.ends_on ?? '') }) : t('admin.year_tabs.none_left')}</small></div>
          </div>
        </div>
        <Ribbon year={cur} holidays={holidays} bands={[{ name: t('admin.year_tabs.terms'), rows: terms, tone: 'term' }, { name: t('admin.year_tabs.reporting'), rows: reports, tone: 'report' }]} />
      </section>
      <div className="g" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }} data-even="">
        <section className="card">
          <div className="ch"><h2>{t('admin.year_tabs.years')}</h2><small className="num">{years.length}</small><span className="sp" />
            {app.user.permissions.includes('year.manage') && !years.some((y) => (y.starts_on ?? '') > today) && <button className="btn sm" onClick={() => app.go('/year/year-end')}><Icon name="plus" />{t('admin.year_tabs.draft_next_year')}</button>}</div>
          {list('years', years, (y) => `${fmtDate(y.starts_on ?? '', 'dayYear')} – ${fmtDate(y.ends_on ?? '', 'dayYear')}`, status)}
          <p className="note" style={{ marginTop: 'auto' }}>{t('admin.year_tabs.drafted_in_year_end')}</p>
        </section>
        <section className="card">
          <div className="ch"><h2>{t('admin.year_tabs.terms')}</h2><small className="num">{terms.length}</small><span className="sp" />{add('terms')}</div>
          {list('terms', terms, (r) => t('admin.year_tabs.span_weeks', { span: span(r.starts_on ?? '', r.ends_on ?? ''), n: weeks(r) }), (r) => when(r, t('admin.year_tabs.next'), t('admin.year_tabs.over')))}
        </section>
        <section className="card">
          <div className="ch"><h2>{t('admin.year_tabs.reporting_periods')}</h2><small className="num">{reports.length}</small><span className="sp" />{add('reporting_periods')}</div>
          {list('reporting_periods', reports, (r) => span(r.starts_on ?? '', r.ends_on ?? ''), (r) => when(r, t('admin.year_tabs.next'), t('admin.year_tabs.reported')))}
        </section>
      </div>
    </div>
  );
}

/** Holidays: the next one large with the year's closed days on a ribbon, then every holiday as a card, the ones gone by folded away. */
export function HolidaysTab({ tabs }: Tab) { const app = useApp();
  const { toast, say } = useToast();
  const ed = useSetupEditor(say);
  const off = useWeekRules();
  const [past, setPast] = useState(false);
  const [bringing, setBringing] = useState(false);
  const can = ed.can('holidays');
  const frame = (body: React.ReactNode) => <Frame tabs={tabs} toast={toast} sub={t('admin.year_page.days_the_school_is_closed')}
    actions={can && <>{app.user.permissions.includes('setup.write') && <button className="btn" onClick={() => setBringing(true)}><Icon name="download" />{t('admin.year_page.bring_in_public_holidays')}</button>}<AddBtn onClick={() => ed.open('holidays')}>{t('admin.year_tabs.add_holiday')}</AddBtn></>}
    overlays={<>{ed.overlay}{bringing && <PublicHolidays onClose={() => setBringing(false)} onDone={(m) => { setBringing(false); say(m); }} />}</>}>{body}</Frame>;
  if (!ed.list.data) return frame(<Loading ed={ed} />);
  const years = ed.rows('years');
  const cur = years.find((y) => y.current) ?? [...years].sort(byStart).pop();
  const all = yearHolidays(ed.rows('holidays'), cur);
  if (!all.length) return frame(<EmptyState scene="holidays" onAction={can ? () => ed.open('holidays') : undefined} />);
  const today = schoolToday();
  const end = (h: SetupRow) => h.ends_on || h.starts_on || '';
  const coming = all.filter((h) => end(h) >= today), gone = all.filter((h) => end(h) < today).reverse();
  const next = coming[0];
  const closed = all.reduce((n, h) => n + daysIn(h.starts_on ?? '', end(h)), 0);
  const lost = all.reduce((n, h) => n + schoolDays(h.starts_on ?? '', end(h), off, []), 0);
  const until = next ? daysIn(today, next.starts_on ?? today) - 1 : 0;
  const card = (h: SetupRow, old: boolean, fill?: React.CSSProperties) => { const n = daysIn(h.starts_on ?? '', end(h)); const s = h.starts_on ?? '';
    const onOff = n === 1 && closedByWeek(off, s);
    const body = <>
      <div className="fx" style={{ gap: 12 }}>
        <span className={`ht date${old ? '' : ' warn'}`} style={old ? { background: 'var(--s2)', color: 'var(--t2)' } : undefined}>{dayNo(s)}<small>{mon(s)}</small></span>
        <span className="grow"><b style={{ display: 'block', fontWeight: 650, overflowWrap: 'anywhere' }}>{h.name}</b>
          <small className="t2" style={{ fontSize: 13 }}>{n > 1 ? span(s, end(h)) : fmtDate(s, 'weekdayLong').split(/[ ,]/)[0]}{onOff ? ` · ${t('admin.year_tabs.already_off')}` : ''}</small></span>
        <span className="tag xs num">{t('admin.year_tabs.n_days', { n })}</span>
      </div>
    </>;
    return can
      ? <button key={h.id} type="button" className="cc" onClick={() => ed.open('holidays', h)} style={{ textAlign: 'start', font: 'inherit', color: 'inherit', cursor: 'pointer', border: 0, ...(old ? { opacity: 0.72 } : {}), ...fill }}>{body}</button>
      : <div key={h.id} className="cc" style={{ ...(old ? { opacity: 0.72 } : {}), ...fill }}>{body}</div>; };
  const cn = (n: number) => ({ ['--cn' as string]: Math.min(3, n) });
  return frame(
    <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section className="card deep" style={{ padding: '24px 28px 8px', gap: 22 }}>
        <div className="fx" style={{ gap: 16, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div className="vc" style={{ gap: 6, minWidth: 0 }}>
            <span className="lbl">{next ? (until > 0 ? t('admin.year_tabs.next_in', { n: until }) : t('admin.year_tabs.on_now')) : t('admin.year_tabs.no_more_this_year')}</span>
            <div className="fig" style={{ fontSize: 44, lineHeight: '50px', overflowWrap: 'anywhere' }}>{next?.name ?? label(cur?.label ?? '')}</div>
            {next && <span className="note" style={{ color: 'var(--on-deep2)' }}>{daysIn(next.starts_on ?? '', end(next)) > 1 ? span(next.starts_on ?? '', end(next)) : fmtDate(next.starts_on ?? '', 'weekdayLong')} · {t('admin.year_tabs.n_days', { n: daysIn(next.starts_on ?? '', end(next)) })}</span>}
          </div>
          <span className="sp" />
          <div className="kpis" style={{ minWidth: 'min(600px, 100%)' }}>
            <div className="kpi"><span className="lbl">{t('admin.year_tabs.closed_this_year')}</span><b className="num">{t('admin.year_tabs.n_days', { n: closed })}</b><small>{t('admin.year_tabs.school_days_of_them', { n: lost })}</small></div>
            <div className="kpi"><span className="lbl">{t('admin.year_tabs.still_to_come')}</span><b className="num">{coming.length}</b><small>{t('admin.year_tabs.of_holidays', { n: all.length })}</small></div>
            <div className="kpi"><span className="lbl">{t('admin.year_tabs.weekly_days_off')}</span><b style={{ whiteSpace: 'normal' }}>{off.weeklyOff.map((d) => dayLong(WEEK.indexOf(d))).join(', ') || '–'}</b>{off.weeksOffDay && off.weeksOff?.length ? <small>{t('admin.year_tabs.some_weeks', { day: dayLong(WEEK.indexOf(off.weeksOffDay)), weeks: new Intl.ListFormat(currentLanguage(), { type: 'conjunction' }).format(off.weeksOff.map((w) => (w === 'last' ? t('admin.year_tabs.last_week') : w))) })}</small> : null}<small>{t('admin.year_tabs.not_counted')}</small></div>
          </div>
        </div>
        {cur && <Ribbon year={cur} holidays={all} bands={[{ name: t('admin.year_tabs.terms'), rows: ed.rows('terms').filter((r) => r.year === cur.label).sort(byStart), tone: 'term' }]} />}
      </section>
      {coming.length > 0 && <section className="vc" style={{ gap: 12 }}>
        <div className="gh"><span>{t('admin.year_tabs.coming_up')}</span></div>
        <div className="ccs" style={cn(coming.length)}>{coming.map((h, i) => card(h, false, rowFill(i, coming.length, Math.min(3, coming.length))))}</div>
      </section>}
      {gone.length > 0 && <section className="vc" style={{ gap: 12 }}>
        <div className="gh fx" style={{ gap: 10 }}><span>{t('admin.year_tabs.gone_by', { n: gone.length })}</span><span className="sp" />
          <button className="btn sm" aria-expanded={past} onClick={() => setPast(!past)}>{past ? t('admin.year_tabs.hide') : t('admin.year_tabs.show')}</button></div>
        {past && <div className="ccs" style={cn(gone.length)}>{gone.map((h, i) => card(h, true, rowFill(i, gone.length, Math.min(3, gone.length))))}</div>}
      </section>}
    </div>
  );
}

/** Classes: a card for each grade, its sections with their class teacher and size. */
export function ClassesTab({ tabs }: Tab) { const app = useApp();
  const { toast, say } = useToast();
  const ed = useSetupEditor(say);
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes });
  const [q, setQ] = useState('');
  useGrades();
  // The languages the school teaches in, where it has more than one: each class names its medium, and the list can show one.
  const mediums = useMediums();
  const [medium, setMedium] = useState('');
  const frame = (body: React.ReactNode) => <Frame tabs={tabs} toast={toast} sub={t('admin.year_tabs.sub_classes')} overlays={ed.overlay}
    actions={ed.can('classes') && <AddBtn onClick={() => ed.open('classes')}>{t('admin.year_tabs.add_class')}</AddBtn>}>{body}</Frame>;
  if (!ed.list.data || !classes.data) return frame(classes.isError ? <EmptyNote icon="warning" title={t('admin.year_tabs.didnt_load')} /> : <Loading ed={ed} />);
  if (!classes.data.length) return frame(<EmptyState scene="year" label={t('admin.setup_sections.add_the_first_class')} onAction={ed.can('classes') ? () => ed.open('classes') : undefined} />);
  const find = q.trim().toLowerCase();
  const shown = classes.data.filter((c) => (!medium || c.medium === medium) && (!find || `${c.name} ${c.classTeacherName ?? ''} ${mediums.name(c.medium)}`.toLowerCase().includes(find)));
  const grades = [...new Set(shown.map((c) => c.grade))].sort((a, b) => a - b).map((g) => ({ g, rows: shown.filter((c) => c.grade === g).sort((a, b) => a.section.localeCompare(b.section)) }));
  const students = classes.data.reduce((n, c) => n + c.studentCount, 0);
  const none = classes.data.filter((c) => !c.classTeacherName).length;
  const rowOf = (name: string) => ed.rows('classes').find((r) => r.class === name);
  return frame(
    <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="fbar">
        <div style={{ width: 300, maxWidth: '100%' }}><Field label="" icon="search" type="search" aria-label={t('admin.year_tabs.find')} placeholder={t('admin.year_tabs.find_class')} value={q} onChange={setQ} /></div>
        {mediums.list.length > 0 && <Segmented label={t('admin.year_tabs.medium')} value={medium} onChange={setMedium} options={[{ value: '', label: t('admin.year_tabs.every_medium') }, ...mediums.list.map((m) => ({ value: m.key, label: mediums.name(m.key), count: classes.data.filter((c) => c.medium === m.key).length }))]} />}
        <span className="note"><b className="num" style={{ color: 'var(--t1)' }}>{students}</b> {t('admin.year_tabs.students_in_classes', { n: classes.data.length })}{none > 0 && <> · <span className="down">{t('admin.year_tabs.no_teacher_n', { n: none })}</span></>}</span>
      </div>
      {!grades.length ? <EmptyNote icon="search" title={t('admin.year_tabs.nothing_matches')} /> : (
        <section className="ccs" style={{ ['--cn' as string]: Math.min(4, grades.length) }}>
          {grades.map(({ g, rows }, i) => (
            <div key={g} className="cc" style={rowFill(i, grades.length, Math.min(4, grades.length))}>
              <div className="fx" style={{ gap: 8 }}><b className="d" style={{ fontSize: 17, lineHeight: '22px' }}>{gradeLabel(g)}</b><span className="sp" /><small className="t3 num" style={{ fontSize: 12 }}>{t('admin.year_tabs.n_students', { n: rows.reduce((n, c) => n + c.studentCount, 0) })}</small></div>
              <div className="vc">
                {rows.map((c) => { const r = rowOf(c.name);
                  return <Row key={c.id} name={c.name} cols="32px minmax(0,1fr) auto" onOpen={r && ed.can('classes') ? () => ed.open('classes', r) : undefined}>
                    <span className="lt">{c.section}</span>
                    <span className="cut"><b style={{ fontWeight: 600 }}>{c.classTeacherName ?? t('admin.year_tabs.no_class_teacher')}</b><small className="num">{t('admin.year_tabs.n_students', { n: c.studentCount })}{mediums.list.length > 0 && ` · ${mediums.name(c.medium) || t('admin.year_tabs.no_medium')}`}</small></span>
                    {c.classTeacherName ? <span /> : <span className="tag xs warn">{t('admin.year_tabs.choose')}</span>}
                  </Row>; })}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

/** Subjects: each with its colour, the grades it is taught in, its teachers and its periods a week. */
export function SubjectsTab({ tabs }: Tab) { const app = useApp();
  const has = useHas();
  const { toast, say } = useToast();
  const ed = useSetupEditor(say);
  const subjects = useQuery({ queryKey: ['subjects'], queryFn: app.api.subjects });
  useGrades();
  // What each grade is taught, where that differs from the whole school's list.
  const taught = useSetupSections(['class_subjects'], say);
  const frame = (body: React.ReactNode) => <Frame tabs={tabs} toast={toast} sub={t('admin.year_tabs.sub_subjects')} overlays={<>{ed.overlay}{taught.overlay}</>}
    actions={ed.can('subjects') && <AddBtn onClick={() => ed.open('subjects')}>{t('admin.year_tabs.add_subject')}</AddBtn>}>{body}</Frame>;
  if (!ed.list.data || !subjects.data) return frame(subjects.isError ? <EmptyNote icon="warning" title={t('admin.year_tabs.didnt_load')} /> : <Loading ed={ed} />);
  if (!subjects.data.length) return frame(<EmptyState scene="subjects" onAction={ed.can('subjects') ? () => ed.open('subjects') : undefined} />);
  // Without a timetable there are no periods to count and no teachers to read off it; the grades are in the section below.
  const timed = has('timetable');
  const initials = (n: string) => (n.split(/\s+/).length > 1 ? n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('') : n.slice(0, 2)).toUpperCase();
  const where = (s: (typeof subjects.data)[number]) => [s.gradeFrom === null ? t('admin.year_tabs.not_in_timetable') : s.gradeFrom === s.gradeTo ? gradeLabel(s.gradeFrom) : t('admin.year_tabs.grades', { from: gradeLabel(s.gradeFrom), to: gradeLabel(s.gradeTo ?? s.gradeFrom) }),
    t('admin.year_tabs.n_teachers', { n: s.teachers })].join(' · ');
  return frame(
    <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section className="ccs" style={{ ['--cn' as string]: Math.min(3, subjects.data.length) }}>
        {subjects.data.map((s, i) => { const r = ed.rows('subjects').find((x) => x.name === s.name);
          const body = <>
            <span className={`ht sp sp-${subjectColour(s.name, s.color)}`} style={{ width: 44, height: 44, borderRadius: 14 }}>{initials(s.name)}</span>
            <span className="grow" style={{ minWidth: 0 }}><b style={{ display: 'block', fontWeight: 650, overflowWrap: 'anywhere' }}>{s.name}</b>{timed && <small className="t2" style={{ display: 'block', fontSize: 13, lineHeight: '18px' }}>{where(s)}</small>}</span>
            {timed && <span className="vc" style={{ textAlign: 'end', gap: 2 }}><b className="num">{t('admin.year_tabs.n_periods', { n: s.perWeek })}</b><small className="t3" style={{ fontSize: 12 }}>{t('admin.year_tabs.a_week')}</small></span>}
          </>;
          const look = { flexDirection: 'row', alignItems: 'center', gap: 14, ...rowFill(i, subjects.data.length, Math.min(3, subjects.data.length)) } as React.CSSProperties;
          return r && ed.can('subjects')
            ? <button key={s.id} type="button" className="cc" onClick={() => ed.open('subjects', r)} aria-label={t('admin.year_tabs.open', { name: s.name })} style={{ ...look, textAlign: 'start', font: 'inherit', color: 'inherit', cursor: 'pointer', border: 0 }}>{body}</button>
            : <div key={s.id} className="cc" style={look}>{body}</div>; })}
      </section>
      {timed && <p className="note">{t('admin.year_tabs.periods_note')}</p>}
      {taught.view}
    </div>
  );
}

const minutes = (hm: string) => { const [h, m] = hm.split(':').map(Number); return (h ?? 0) * 60 + (m ?? 0); };
const hours = (n: number) => (n % 60 ? t('admin.year_tabs.h_m', { h: Math.floor(n / 60), m: n % 60 }) : t('admin.year_tabs.h', { h: n / 60 }));

/** Bell times: the usual day as blocks by length, the days that keep their own times, and the day in numbers. */
export function BellsTab({ tabs, timed }: Tab & { timed: boolean }) {
  const { toast, say } = useToast();
  const ed = useSetupEditor(say);
  const off = useOffDays();
  const [changing, setChanging] = useState(false);
  const [dayOpen, setDayOpen] = useState<BellDay | 'new' | null>(null);
  // A day's own times are saved as timetable times, so only someone who may edit the timetable is offered them.
  const ownDays = useApp().user.permissions.includes('timetable.edit');
  const rows = [...ed.rows('periods')].sort((a, b) => (a.starts_at ?? '').localeCompare(b.starts_at ?? ''));
  const frame = (body: React.ReactNode) => <Frame tabs={tabs} toast={toast} sub={t('admin.year_tabs.sub_bells')} overlays={ed.overlay}
    actions={timed && ownDays && rows.length > 0 && <button className="btn" onClick={() => setDayOpen('new')}><Icon name="plus" />{t('admin.year_tabs.own_times_day')}</button>}>{body}</Frame>;
  if (!ed.list.data) return frame(<Loading ed={ed} />);
  if (!rows.length) return frame(<EmptyState scene="bells" onAction={ed.can('periods') ? () => ed.open('periods') : undefined} />);
  const len = (r: SetupRow) => minutes(r.ends_at ?? '') - minutes(r.starts_at ?? '');
  const teaching = rows.filter((r) => (r.kind ?? 'period') === 'period');
  const first = rows[0]!.starts_at ?? '', last = rows[rows.length - 1]!.ends_at ?? '';
  const common = teaching.map(len).sort((a, b) => teaching.filter((r) => len(r) === b).length - teaching.filter((r) => len(r) === a).length)[0] ?? 0;
  const open = WEEK.map((_, i) => i).filter((i) => !off.includes(i));
  const wd = (i: number) => fmtDate(addDays('2026-01-04', i), 'weekdayLong').split(/[ ,]/)[0];
  const daysText = open.length ? (open.length > 1 && open[open.length - 1]! - open[0]! === open.length - 1 ? t('admin.year_tabs.range_days', { from: wd(open[0]!), to: wd(open[open.length - 1]!) }) : open.map(wd).join(', ')) : '';
  const edit = changing && ed.can('periods');
  const taught = teaching.reduce((n, r) => n + len(r), 0), whole = minutes(last) - minutes(first);
  const breaks = rows.filter((r) => ['break', 'lunch', 'recess'].includes(r.kind ?? '')), broke = breaks.reduce((n, r) => n + len(r), 0);
  const parts = [{ key: 'teaching', m: taught, c: 'var(--brand)' }, { key: 'breaks', m: broke, c: 'var(--warn)' }, { key: 'other', m: Math.max(0, whole - taught - broke), c: 'var(--ink3)' }].filter((p) => p.m > 0);
  const usual = (
        <section className="card" style={{ gap: 18 }}>
          <div className="ch"><h2>{t('admin.year_tabs.usual_day')}</h2><small>{t('admin.year_tabs.days_from_to', { days: daysText, from: first, to: last })}</small><span className="sp" />
            {ed.can('periods') && (edit
              ? <><button className="btn sm" onClick={() => ed.open('periods')}><Icon name="plus" />{t('admin.year_tabs.add')}</button><button className="btn sm" onClick={() => setChanging(false)}>{t('admin.year_tabs.done')}</button></>
              : <button className="btn sm" onClick={() => setChanging(true)}>{t('admin.year_tabs.change')}</button>)}</div>
          <div className="day">
            {rows.map((r) => { const n = len(r); const cls = `blk ${(r.kind ?? 'period') === 'period' ? 'p' : 'br'}`;
              const inner = <><b>{r.label}</b><small>{t('admin.year_tabs.n_min', { n })}</small></>;
              return [<span key={`${r.id}-t`} className="tm">{r.starts_at}</span>,
                edit ? <button key={r.id} type="button" className={cls} onClick={() => ed.open('periods', r)} aria-label={t('admin.year_tabs.open', { name: r.label ?? '' })} style={{ minHeight: Math.round(n * 1.25), border: 0, font: 'inherit', textAlign: 'start', cursor: 'pointer', boxShadow: 'inset 0 0 0 1.5px var(--line2)' }}>{inner}<Icon name="edit" size={14} /></button>
                  : <div key={r.id} className={cls} style={{ minHeight: Math.round(n * 1.25) }}>{inner}</div>]; })}
            <span className="tm">{last}</span><span className="note" style={{ paddingTop: 6 }}>{t('admin.year_tabs.home_time')}</span>
          </div>
        </section>
  );
  const numbers = (
    <section className="card" style={{ gap: 18 }}>
      <div className="ch"><h2>{t('admin.year_tabs.day_in_numbers')}</h2></div>
      <div className="kpis">
        <div className="kpi"><span className="lbl">{t('admin.year_tabs.periods')}</span><b className="num">{teaching.length}</b><small>{t('admin.year_tabs.minutes_each', { n: common })}</small></div>
        <div className="kpi"><span className="lbl">{t('admin.year_tabs.teaching')}</span><b className="num">{hours(taught)}</b><small>{t('admin.year_tabs.of_at_school', { at: hours(whole) })}</small></div>
      </div>
      <div className="kpis" style={{ borderTop: '1px solid var(--line)', paddingTop: 18 }}>
        <div className="kpi"><span className="lbl">{t('admin.year_tabs.breaks')}</span><b className="num">{breaks.length}</b><small>{t('admin.year_tabs.minutes_in_all', { n: broke })}</small></div>
        <div className="kpi"><span className="lbl">{t('admin.year_tabs.school_day')}</span><b className="num">{first}–{last}</b><small>{daysText}</small></div>
      </div>
      <div className="vc" style={{ gap: 10 }}>
        <span className="track" style={{ height: 10, gap: 3, background: 'none' }}>{parts.map((p) => <i key={p.key} style={{ flex: p.m, background: p.c }} />)}</span>
        <span className="fx" style={{ gap: 16, flexWrap: 'wrap', fontSize: 13, color: 'var(--t2)' }}>{parts.map((p) => <span key={p.key} className="fx" style={{ gap: 6 }}><i className="dot" style={{ ['--c' as string]: p.c }} />{t(`admin.year_tabs.part_${p.key}`, { pct: Math.round((p.m / whole) * 100) })}</span>)}</span>
      </div>
    </section>
  );
  return frame(
    <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {timed ? <div className="g" style={{ gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1fr)' }} data-even="">
        {usual}
        <div className="vc" style={{ gap: 20 }}>
          <BellDays say={say} canEdit={ownDays} open={dayOpen} onOpen={setDayOpen} onClose={() => setDayOpen(null)} />
          {numbers}
        </div>
      </div> : <>{numbers}{usual}</>}
    </div>
  );
}

/** The country's public holidays this school year, from Tangent's holidays connection: the school ticks the ones it closes for. */
function PublicHolidays({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) { const app = useApp();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['setup', 'publicHolidays'], queryFn: app.api.setup.publicHolidays, retry: false });
  const [off, setOff] = useState<Set<string>>(new Set());
  const [err, setErr] = useState('');
  const key = (h: { date: string; name: string }) => `${h.date}|${h.name}`;
  // Days the school already keeps as a holiday start unticked, so nothing is added twice.
  const picked = (list.data ?? []).filter((h) => !h.have && !off.has(key(h)));
  const add = useMutation({
    mutationFn: async () => { for (const h of picked) await app.api.setup.save('holidays', { name: h.name, starts_on: h.date, ends_on: h.date }); return picked.length; },
    onSuccess: (n) => { void qc.invalidateQueries({ predicate: (q) => ['setup', 'events', 'shell'].includes(String(q.queryKey[0])) }); onDone(t('admin.year_page.public_holidays_added', { n })); },
    onError: (e) => { setErr((e as Error).message); void qc.invalidateQueries({ queryKey: ['setup'] }); },
  });
  return (
    <Dialog title={t('admin.year_page.bring_in_public_holidays')} onClose={onClose} width={520}>
      <div className="stack">
        {list.isLoading ? <Skeleton kind="rows" rows={3} />
          : list.isError ? <div className="emsg" role="alert">{(list.error as Error).message}</div>
          : !list.data!.length ? <EmptyNote icon="calendar" title={t('admin.year_page.no_public_holidays_came_back')} body={t('admin.year_page.the_connection_has_none_for')} />
          : <div className="lscroll" style={{ maxHeight: 360 }}>{list.data!.map((h) => (
              <div key={key(h)} className="kv" style={{ alignItems: 'center' }}>
                <Checkbox label={h.name} checked={!h.have && !off.has(key(h))} disabled={h.have} onChange={(on) => { const n = new Set(off); if (on) n.delete(key(h)); else n.add(key(h)); setOff(n); }} />
                <b className="num">{h.have ? t('admin.year_page.already_a_holiday', { day: dateLabel(h.date) }) : dateLabel(h.date)}</b>
              </div>
            ))}</div>}
        {err && <div className="emsg" role="alert">{err}</div>}
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>{t('admin.year_page.not_now')}</button>
          <button className="btn pri" disabled={add.isPending || !picked.length} onClick={() => add.mutate()}>{add.isPending ? t('admin.year_page.adding') : t('admin.year_page.add_n_holidays', { n: picked.length })}</button>
        </div>
      </div>
    </Dialog>
  );
}
