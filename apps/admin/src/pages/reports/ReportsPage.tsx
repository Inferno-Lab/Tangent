import { useRef, useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { fmtDate, schoolToday, type ReportData, type ReportQuery } from '@tangent/contracts';
import { Checkbox, DateField, Dialog, Select, SelectField, EmptyState, EmptyNote, currentLanguage, t, busyFor, useStartsAtTop, confirmFirst, saveFile, printDoc, NotYet } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { Page, useToast } from '../../app/Page';
import { Ico, useOpenParam } from '../../app/kit';
import { useShellChrome } from '../../app/Layout';
import { usePageTabs } from '../../app/tabs';

/** Which reports each tab of the page (config-engine: the school module's reports page) holds, by the server's report areas. */
/** A phone, an ID or a receipt number: kept whole on one line like any figure. */
const FIGURE = /^\+?[\d][\d\s\-/.]*$/;
const AREAS: Record<string, string> = { attendance: 'Attendance', money: 'Fees', learning: 'Learning', people: 'People', registers: 'Registers', government: 'Government' };
/** A number in a cell ("88%", "₹1,200", 12) as a number, so columns sort by value. */
const num = (v: string | number | undefined) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0);
/** Rows shown before "Show all", as on the boards (design/hue/src/RvRep*.html). */
const FOLD = 5;
const CUSTOM = 'custom';
const TONE: Record<string, string> = { ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', info: 'var(--info)' };
const MORE: Record<ReportData['rowsAre'], (n: number) => string> = {
  class: (n) => t('admin.reports_page.more_class', { n }), student: (n) => t('admin.reports_page.more_student', { n }),
  exam: (n) => t('admin.reports_page.more_exam', { n }), fee: (n) => t('admin.reports_page.more_fee', { n }), row: (n) => t('admin.reports_page.more_row', { n }),
};
const weekday = (n: number) => new Intl.DateTimeFormat(currentLanguage(), { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 15 + n)));
const names = (xs: string[]) => new Intl.ListFormat(currentLanguage(), { type: 'conjunction' }).format(xs);

export function ReportsPage() {
  const app = useApp();
  const chrome = useShellChrome();
  const { toast, say } = useToast();
  const all = useQuery({ queryKey: ['reports'], queryFn: app.api.reports.list, staleTime: 10 * 60_000 });
  const { tab, tabs } = usePageTabs('/reports', all.data && Object.fromEntries(Object.entries(AREAS).map(([k, a]) => [k, all.data.filter((r) => r.area === a).length])));
  // The open report is in the address (?open=<report>), with its filters kept while it is open.
  const [id, setId] = useOpenParam();
  const [q, setQ] = useState<ReportQuery>({});
  const [custom, setCustom] = useState(false);
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [full, setFull] = useState(false);
  const [busy, setBusy] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes, staleTime: 5 * 60_000 });
  const periods = useQuery({ queryKey: ['reports', 'periods'], queryFn: app.api.reports.periods, staleTime: 10 * 60_000 });
  const schedules = useQuery({ queryKey: ['report-schedules'], queryFn: app.api.reports.schedules });
  const span = (periods.data ?? []).find((p) => p.from === q.from && p.to === q.to);
  const list = all.data?.filter((r) => r.area === AREAS[tab]);
  const pick = (list?.some((r) => r.id === id) ? id : '') || list?.[0]?.id || '';
  const info = list?.find((r) => r.id === pick);
  const data = useQuery({ queryKey: ['reports', pick, q], queryFn: () => app.api.reports.get(pick, q), enabled: !!pick, placeholderData: (p) => p });
  // Each report's headline for the list, as it reads with no filters (the same answer the open report starts from).
  const heads = useQueries({ queries: (list ?? []).map((r) => ({ queryKey: ['reports', r.id, {}], queryFn: () => app.api.reports.get(r.id, {}), staleTime: 5 * 60_000 })) });
  const view = useRef<HTMLDivElement>(null);
  useStartsAtTop(view, pick);
  const open = (next: string) => { setId(next); setQ({}); setCustom(false); setSort(null); setFull(false); };
  const narrow = (next: ReportQuery) => { setQ(next); setFull(false); };
  const d = data.data?.id === pick ? data.data : undefined;
  const download = async () => {
    setBusy(true);
    try {
      saveFile(await app.api.reports.sheet(pick, q), `${[d?.title, d?.scope].filter(Boolean).join(' - ')}.xlsx`);
      say(t('admin.reports_page.report_downloaded'));
    } catch (e) { say((e as Error).message, 'bad'); } finally { setBusy(false); }
  };
  const shown = d?.columns.filter((c) => c.screen !== false) ?? [];
  const rows = d && sort ? [...d.rows].sort((a, b) => {
    const x = a[sort.key] ?? '', y = b[sort.key] ?? '';
    const right = d.columns.find((c) => c.key === sort.key)?.align === 'right';
    return (right ? num(x) - num(y) : String(x).localeCompare(String(y))) * sort.dir;
  }) : d?.rows ?? [];
  const visible = full ? rows : rows.slice(0, FOLD);
  const cols = d ? ['minmax(0,1.3fr)', ...(d.bar ? ['minmax(0,1.6fr)'] : []), ...shown.slice(1).map((c) => (c.w ? `${c.w}px` : 'minmax(0,1fr)'))].join(' ') : '';
  // Wide enough that a phone scrolls the table sideways instead of squeezing its figures.
  const minWidth = d ? shown.reduce((a, c, i) => a + (i && c.w ? c.w : 100), d.bar ? 160 : 0) + 16 * (shown.length + (d.bar ? 1 : 0)) + 24 : 0;
  // A bar's segments: shares of 100 when they are percentages, else of the largest row.
  const most = d?.bar ? Math.max(1, ...d.rows.map((r) => d.bar!.keys.reduce((a, k) => a + num(r[k.key]), 0))) : 1;
  const width = (r: ReportData['rows'][number], key: string) => (String(r[key]).endsWith('%') ? num(r[key]) : (num(r[key]) / most) * 100);
  const head = (c: ReportData['columns'][number]) => (
    <button key={c.key} type="button" className={c.align === 'right' ? 'r' : undefined} style={{ border: 0, background: 'none', font: 'inherit', color: 'inherit', cursor: 'pointer', textAlign: c.align ?? 'start' }}
      aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} onClick={() => setSort(sort?.key === c.key ? { key: c.key, dir: sort.dir === 1 ? -1 : 1 } : { key: c.key, dir: c.align === 'right' ? -1 : 1 })}>
      {c.label}{sort?.key === c.key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
    </button>
  );
  // Every row and column on paper, in the order on screen, whatever is folded here.
  const print = () => { if (d) printDoc({ title: d.title, by: chrome.shell?.school.name ?? '', notes: [`${d.scope} · ${fmtDate(schoolToday(), 'long')}`], figures: d.summary, head: d.columns.map((c) => c.label),
    rows: rows.map((r) => d.columns.map((c) => r[c.key] ?? '')), ends: d.columns.flatMap((c, i) => (c.align === 'right' ? [i] : [])), landscape: d.columns.length > 8 }); };
  const sent = (schedules.data ?? []).filter((s) => s.reportId === pick)
    .map((s) => s.every === 'week' ? t('admin.reports_page.sent_weekly', { day: weekday(s.day), to: names(s.toNames) }) : t('admin.reports_page.sent_monthly', { day: s.day, to: names(s.toNames) }));
  return (
    <Page title={t('admin.reports_page.reports')} sub={t('admin.reports_page.numbers_you_can_read_download')} toast={toast} loading={all.isLoading && !all.data}
      error={all.isError && !all.data ? { message: (all.error as Error).message, retry: () => void all.refetch() } : null}
      tabs={tabs} overlays={scheduling && pick ? <Schedules reportId={pick} title={info?.title ?? ''} classId={q.classId ?? null} onClose={() => setScheduling(false)} say={say} /> : undefined}
      actions={<>{d && <>
        <button className="btn" onClick={print}><Ico d="print" />{t('admin.reports_page.print')}</button>
        <button className="btn" disabled={busy} onClick={() => void download()}><Ico d="download" />{busy ? t('admin.reports_page.preparing') : t('admin.reports_page.download')}</button>
        <button className="btn pri" onClick={() => setScheduling(true)}><Ico d="mail" />{t('admin.reports_page.send_regularly')}</button>
      </>}</>}>
      {(list?.length ?? 0) === 0 ? (
        <div><EmptyState scene="reports" onAction={() => app.go('/attendance')} onLink={() => app.go('/fees')} /></div>
      ) : (
        // As the report boards (design/hue/src/RvRepAttendance.html and its siblings): the reports with their headline, the open one's figures on the deep colour, its rows.
        <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="split" style={{ '--sc': '320px minmax(0,1fr)' } as React.CSSProperties}>
            <nav className="card" style={{ gap: 4, padding: 12 }} aria-label={t('admin.reports_page.reports')}>
              {list!.map((r, i) => {
                const h = (r.id === pick && d ? d : heads[i]?.data)?.summary[0];
                return (
                  <button key={r.id} type="button" className={`li ${r.id === pick ? 'on' : ''}`} aria-current={r.id === pick} data-tip={r.blurb} onClick={() => open(r.id)}
                    style={{ width: '100%', textAlign: 'start', border: 0, font: 'inherit', color: 'inherit', cursor: 'pointer', ...(r.id === pick ? {} : { background: 'none' }) }}>
                    <span className="grow"><b>{r.title}</b><small>{h?.label ?? ''}</small></span>
                    <b className={`num ${h?.tone === 'bad' ? 'down' : ''}`} style={{ font: '700 20px/24px var(--fd)' }}>{h?.value ?? '–'}</b>
                  </button>
                );
              })}
              {sent.length > 0 && <p className="note-c" style={{ padding: 12, borderTop: '1px solid var(--line)', marginTop: 8 }}>{sent.join(' · ')}</p>}
            </nav>

            <div ref={view} className="vc" style={{ gap: 20, minWidth: 0, scrollMarginTop: 12 }}>
              {!d ? <section className="card"><NotYet q={data} kind="cards" rows={4} /></section> : <>
                <section className="card deep" style={{ padding: '24px 28px', gap: 18 }}>
                  <div className="fx" style={{ gap: 10, flexWrap: 'wrap' }}>
                    <h2 style={{ font: '700 22px/28px var(--fd)', color: 'var(--on-deep)', margin: 0 }}>{d.title}</h2>
                    <span className="sp"></span>
                    {info?.filters.includes('class') && <Select compact style={{ width: 170 }} aria-label={t('admin.reports_page.class')} value={q.classId ?? ''} onChange={(v) => narrow({ ...q, classId: v || undefined })}
                      options={[{ value: '', label: t('admin.reports_page.whole_school') }, ...(classes.data ?? []).map((c) => ({ value: c.id, label: t('admin.reports_page.class_2', { name: c.name }) }))]} />}
                    {info?.filters.includes('dates') && <Select compact style={{ width: 190 }} aria-label={t('admin.reports_page.period')} value={custom ? CUSTOM : span ? `${span.from}|${span.to}` : ''}
                      onChange={(v) => { setCustom(v === CUSTOM); if (v === CUSTOM) return; const [from, to] = v.split('|'); narrow({ ...q, from: from || undefined, to: to || undefined }); }}
                      options={[{ value: '', label: info.period ?? t('admin.reports_page.any_dates') }, ...(periods.data ?? []).map((p) => ({ value: `${p.from}|${p.to}`, label: p.name })), { value: CUSTOM, label: t('admin.reports_page.choose_dates') }]} />}
                  </div>
                  {custom && <div className="two">
                    <DateField label={t('admin.reports_page.from')} value={q.from ?? ''} onChange={(v) => narrow({ ...q, from: v || undefined })} max={q.to} />
                    <DateField label={t('admin.reports_page.to')} value={q.to ?? ''} onChange={(v) => narrow({ ...q, to: v || undefined })} min={q.from} />
                  </div>}
                  <div className="kpis">{d.summary.map((s) => (
                    <div className="kpi" key={s.label}><span className="lbl">{s.label}</span><b className={`num ${s.tone === 'bad' ? 'down' : ''}`}>{s.value}</b>{s.note && <small>{s.note}</small>}</div>
                  ))}</div>
                </section>
                <section className="card flush">
                  {d.rows.length === 0 ? <div style={{ padding: 20 }}><EmptyNote icon="reports" title={t('admin.reports_page.nothing_to_report_for_this')} body={t('admin.reports_page.it_fills_in_as_the')} /></div> : (
                    <div className="tscroll"><div className={full && rows.length > 25 ? 'lscroll' : undefined} style={{ '--cols': cols, minWidth } as React.CSSProperties}>
                      <div className="trow h">{head(shown[0]!)}{d.bar && <span>{d.bar.label}</span>}{shown.slice(1).map(head)}</div>
                      {visible.map((r, i) => {
                        const sid = r._student ? String(r._student) : null;
                        const last = i === visible.length - 1 && rows.length <= FOLD;
                        return (
                          <div className="trow" key={i} role={sid ? 'button' : undefined} tabIndex={sid ? 0 : undefined} onClick={sid ? () => app.go(`/students?open=${sid}`) : undefined}
                            onKeyDown={sid ? (e) => { if (e.key === 'Enter') app.go(`/students?open=${sid}`); } : undefined} style={{ cursor: sid ? 'pointer' : undefined, ...(last ? { borderRadius: '0 0 24px 24px' } : {}) }}>
                            <span style={{ minWidth: 0 }}><b style={{ overflowWrap: 'anywhere' }}>{r[shown[0]!.key]}</b>{r._sub && <small>{r._sub}</small>}</span>
                            {d.bar && <span className="track" style={{ height: 10, gap: 2 }}>{d.bar.keys.map((k) => <i key={k.key} style={{ width: `${width(r, k.key)}%`, background: TONE[k.tone ?? ''] ?? 'var(--brand)' }}></i>)}</span>}
                            {shown.slice(1).map((c) => c.strong
                              ? <b key={c.key} className={`num ${c.align === 'right' ? 'r' : ''}`}>{r[c.key]}</b>
                              : <span key={c.key} className={c.align === 'right' ? 'r num' : FIGURE.test(String(r[c.key] ?? '')) ? 'num' : undefined} style={c.align === 'right' || FIGURE.test(String(r[c.key] ?? '')) ? undefined : { overflowWrap: 'anywhere' }}>{r[c.key]}</span>)}
                          </div>
                        );
                      })}
                    </div></div>
                  )}
                  {/* Outside the sideways scroll, so a phone reaches Show all without scrolling the table. */}
                  {rows.length > FOLD && <div className="fx" style={{ minHeight: 52, padding: '0 20px', gap: 12, borderTop: '1px solid var(--line)' }}>
                    <span className="note-c grow">{full ? t('admin.reports_page.all_shown', { n: rows.length }) : MORE[d.rowsAre](rows.length - FOLD)}</span>
                    <button type="button" className="lnk" onClick={() => { setFull(!full); }}>{full ? t('admin.reports_page.show_fewer') : t('admin.reports_page.show_all')}</button>
                  </div>}
                </section>
              </>}
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}

/** A report sent by itself: every week or month, on a day, to chosen staff by email, covering the week or month before. */
function Schedules({ reportId, title, classId, onClose, say }: { reportId: string; title: string; classId: string | null; onClose: () => void; say: (m: string, tone?: 'ok' | 'bad') => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['report-schedules'], queryFn: app.api.reports.schedules });
  const staff = useQuery({ queryKey: ['staff-names'], queryFn: app.api.staff.names });
  const [every, setEvery] = useState<'week' | 'month'>('week');
  const [day, setDay] = useState('1');
  const [to, setTo] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const mine = (list.data ?? []).filter((s) => s.reportId === reportId);
  const add = useMutation({ mutationFn: () => app.api.reports.schedule({ reportId, classId, every, day: Number(day), to }),
    onSuccess: (rows) => { qc.setQueryData(['report-schedules'], rows); setTo([]); setErr(''); say(t('admin.reports_page.scheduled')); }, onError: (e) => setErr((e as Error).message) });
  const drop = useMutation({ mutationFn: (id: string) => app.api.reports.unschedule(id), onSuccess: (rows) => qc.setQueryData(['report-schedules'], rows), onError: (e) => setErr((e as Error).message) });
  return (
    <Dialog title={t('admin.reports_page.send_title_regularly', { title })} onClose={onClose} width={560}>
      <div className="stack">
        {mine.map((s) => (
          <div key={s.id} className="kv" style={{ alignItems: 'center' }}>
            <span>{s.every === 'week' ? t('admin.reports_page.every_weekday', { day: weekday(s.day) }) : t('admin.reports_page.every_month_on', { day: s.day })} · {s.toNames.join(', ')}</span>
            <button className="btn sm" disabled={busyFor(drop, s.id)} onClick={() => confirmFirst({ title: t('admin.reports_page.stop_q'), body: t('admin.reports_page.stop_q_body'), yes: t('admin.reports_page.stop_q_yes') }, () => drop.mutate(s.id))}>{t('admin.reports_page.stop')}</button>
          </div>
        ))}
        <div className="two">
          <SelectField label={t('admin.reports_page.how_often')} value={every} onChange={(v) => { setEvery(v as 'week' | 'month'); setDay('1'); }} options={[{ value: 'week', label: t('admin.reports_page.weekly') }, { value: 'month', label: t('admin.reports_page.monthly') }]} />
          <SelectField label={t('admin.reports_page.on')} value={day} onChange={setDay}
            options={every === 'week' ? [1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: weekday(n) })) : Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} />
        </div>
        <div className="fld">
          <label>{t('admin.reports_page.to_whom')}</label>
          <div className="tgrow">{(staff.data ?? []).filter((p) => p.hasEmail).map((p) => <Checkbox key={p.id} label={p.name} checked={to.includes(p.id)} onChange={(on) => setTo(on ? [...to, p.id] : to.filter((x) => x !== p.id))} />)}</div>
          <div className="help">{t('admin.reports_page.schedule_help')}</div>
        </div>
        {err && <div className="emsg" role="alert">{err}</div>}
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>{t('admin.reports_page.close')}</button>
          <button className="btn pri" disabled={!to.length || add.isPending} onClick={() => add.mutate()}>{t('admin.reports_page.schedule')}</button>
        </div>
      </div>
    </Dialog>
  );
}
