import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fmtMoney, fmtDate, importKind, listLabel, listOptions, type ImportColumn, type ListItem, type SetupSection } from '@tangent/contracts';
import { DateField, Select, Dialog, EmptyCard, Field, SelectField, TimeField, useShake, EmptyState, EmptyNote, type EmptyScene, type IconName, t, Skeleton, confirmFirst, currentLanguage, FormError } from '@tangent/web-ui';

// The lists that have a scene of their own; the rest show an EmptyNote.
const SCENE: Record<string, EmptyScene> = { classes: 'year', holidays: 'holidays', subjects: 'subjects', periods: 'bells' };
const KIND_ICON: Record<string, IconName> = { years: 'year', terms: 'calendar', holidays: 'calendar', subjects: 'homework', periods: 'time', fee_heads: 'fees', fee_structures: 'invoices' };
import { maySetUp } from '@tangent/config-engine';
import { useApp } from '../../app/context';
import { AddBtn, problem, useFeeHeads, useGrades, useSchoolConfig } from '../../app/kit';

type Row = SetupSection['rows'][number];
const PERIOD_KINDS = ['period', 'break', 'lunch', 'recess', 'assembly'];
/** What people call a row: the fee's title, the subject's or holiday's name, the class, the period's label. */
const nameOf = (r: Record<string, string>) => r.title || r.name || r.class || r.label || r.choice || (r.for && r.subject ? `${r.subject} · ${r.for}` : '') || t('admin.setup_sections.it');
const isDay = (key: string) => /_on$/.test(key);
const isTime = (key: string) => /_at$/.test(key);
/** Whether a column is shown: one from a list the school left empty (a school of one medium, no fee categories) is not. */
const hasList = (c: ImportColumn, settings: Record<string, unknown>) => !c.list || (Array.isArray(settings[c.list]) && (settings[c.list] as unknown[]).length > 0);

function shown(col: ImportColumn, v: string): string {
  if (!v) return '–';
  if (isDay(col.key)) return fmtDate(String(v), 'dayYear');
  if (col.key === 'amount') return fmtMoney(Number(v));
  if (col.key === 'current') return v ? t('admin.setup_sections.current') : '';
  return v;
}

/**
 * The school's own records of one part of its setup (years and terms, holidays, classes, subjects, bells, fee structures), as
 * lists to read and, where Tangent lets the school change them (console switches like calendar.schoolEdits), to edit.
 */
export function useSetupSections(kinds: readonly string[], say: (text: string, tone?: 'bad') => void): { view: React.ReactNode; overlay: React.ReactNode } {
  const app = useApp();
  const { list, overlay, open } = useSetupEditor(say);
  const sections = list.data ?? [];
  if (list.isLoading) return { view: <Skeleton kind="rows" rows={4} />, overlay: null };
  if (list.isError) return { view: <EmptyCard error title={t('admin.setup_sections.setup')} chip={{ text: t('admin.setup_sections.couldn_t_load'), tone: 'c' }} icon="warning" heading={t('admin.setup_sections.that_didn_t_load')} body={(list.error as Error).message} actions={<button className="btn pri" onClick={() => void list.refetch()}>{t('admin.setup_sections.try_again')}</button>} />, overlay: null };
  const view = (
    <div className="stack" style={{ gap: 16 }}>
      {sections.filter((s) => kinds.includes(s.kind)).map((s) => <SectionCard key={s.kind} section={s} years={sections.find((x) => x.kind === 'years')?.rows ?? []} canWrite={maySetUp(s.kind, app.user.permissions)} onOpen={(row) => open(s.kind, row)} />)}
    </div>
  );
  return { view, overlay };
}

/** The school's setup rows, for a tab that draws them in its own way, and the one dialog that adds or changes a row. */
export function useSetupEditor(say: (text: string, tone?: 'bad') => void) {
  const app = useApp();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<{ section: SetupSection; row: Row | null } | null>(null);
  const list = useQuery({ queryKey: ['setup'], queryFn: app.api.setup.sections });
  const sections = list.data ?? [];
  const section = (kind: string) => sections.find((x) => x.kind === kind);
  const rows = (kind: string) => section(kind)?.rows ?? [];
  // Whether this person may add or change a kind of row here (Tangent can lock an area for the school).
  const can = (kind: string) => { const x = section(kind); return !!x && !x.locked && maySetUp(kind, app.user.permissions); };
  const open = (kind: string, row: Row | null = null) => { const x = section(kind); if (x && can(kind)) setEditing({ section: x, row }); };
  const overlay = editing && <RowDialog section={editing.section} row={editing.row} all={sections} onClose={() => setEditing(null)}
    onDone={(msg, next) => { setEditing(null); if (next) qc.setQueryData(['setup'], next); void qc.invalidateQueries({ predicate: (q) => ['classes', 'subjects', 'timetable', 'events', 'shell', 'year'].includes(String(q.queryKey[0])) }); say(msg); }} />;
  return { list, section, rows, can, open, overlay };
}

function SectionCard({ section: s, years, canWrite, onOpen }: { section: SetupSection; years: Row[]; canWrite: boolean; onOpen: (row: Row | null) => void }) {
  const app = useApp();
  const edit = canWrite && !s.locked;
  // A class teacher is kept by email (as files bring them) and shown by name.
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes, staleTime: 5 * 60_000, enabled: s.kind === 'classes' });
  // A setup row names its class in `class` (the import's column), not `name`.
  const teacherOf = (r: Row) => classes.data?.find((c) => c.name === r.class)?.classTeacherName;
  // A class's grade and section come from its name (8 A), so the list shows the name only.
  // A fee head and a choice from one of the school's lists are kept by key and shown by name; a fee with no grade is every grade's.
  const heads = useFeeHeads();
  const settings = useSchoolConfig()?.settings ?? {};
  // A column from a list the school left empty (a school of one medium) is not shown.
  const cols = s.columns.filter((c) => (s.kind !== 'classes' || (c.key !== 'grade' && c.key !== 'section')) && hasList(c, settings) && !(s.kind === 'fee_structures' && (c.key === 'year' || (c.key === 'option_choice' && !s.rows.some((r) => r.option_choice)))));
  // Fees are kept for each year: one year shows at a time, this one first.
  const labels = s.kind === 'fee_structures' ? [...new Set(s.rows.map((r) => r.year ?? ''))] : [];
  const now = years.find((y) => y.current)?.label ?? '';
  const [picked, setPicked] = useState('');
  const year = labels.includes(picked) ? picked : labels.includes(now) ? now : labels[0] ?? '';
  const rows = labels.length > 1 ? s.rows.filter((r) => (r.year ?? '') === year) : s.rows;
  const cell = (c: ImportColumn, r: Row): string => {
    const v = r[c.key] ?? '';
    if (c.key === 'class_teacher') return teacherOf(r) ?? shown(c, v);
    if (c.key === 'to' && r.to === r.from) return '–';
    if (c.key === 'head' && v) return heads.find((h) => h.value === v)?.label ?? v;
    if (c.list && v) return listLabel(settings[c.list] as ListItem[] | undefined, v, currentLanguage());
    if (s.kind === 'fee_structures' && c.key === 'grade' && !v) return t('admin.setup_sections.every_grade');
    if (s.kind === 'fee_structures' && c.key === 'fee_category' && !v) return t('admin.setup_sections.everyone');
    return shown(c, v);
  };
  const grid = { '--cols': cols.map((c) => (c.key === 'name' || c.key === 'title' || c.key === 'label' ? 'minmax(0,1.6fr)' : 'minmax(0,1fr)')).join(' ') } as React.CSSProperties;
  return (
    <section className="card tbl rise" style={{ padding: 0 }}>
      <div className="ch" style={{ padding: '24px 24px 16px', flexWrap: 'wrap', gap: 10 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}><h2>{s.label}</h2><span className="chip">{rows.length}</span></span>
        {labels.length > 1 && <Select style={{ width: 160 }} aria-label={t('admin.setup_sections.year')} value={year} onChange={setPicked} options={labels.map((l) => ({ value: l, label: l || '–' }))} />}
        {edit && <span style={{ marginInlineStart: 'auto' }}><AddBtn onClick={() => onOpen(null)}>{t('admin.setup_sections.add')}</AddBtn></span>}
      </div>
      {s.locked && <div className="help" style={{ padding: '0 24px 16px' }}>{t('admin.setup_sections.tangent_keeps_these_for_your')}</div>}
      {s.rows.length === 0 && SCENE[s.kind] ? (
        <div style={{ padding: '0 24px 24px' }}><EmptyState scene={SCENE[s.kind]!} label={s.kind === 'classes' ? t('admin.setup_sections.add_the_first_class') : undefined} onAction={edit ? () => onOpen(null) : undefined} /></div>
      ) : s.rows.length === 0 ? (
        <div style={{ padding: '0 24px 24px' }}><EmptyNote icon={KIND_ICON[s.kind] ?? 'setup'} title={t('admin.setup_sections.no_yet', { p0: s.label.toLowerCase() })}
          body={`${importKind(s.kind)?.blurb ?? ''} ${edit ? t('admin.setup_sections.add_the_first_or_send') : s.locked ? t('admin.setup_sections.tangent_adds_them_for_your') : t('admin.setup_sections.whoever_sets_this_up')}`} /></div>
      ) : (
        <div className="scroll-x lscroll">
          <div style={{ minWidth: 120 * cols.length }}>
            <div className="grd th" style={grid}>{cols.map((c) => <span key={c.key}>{c.key === 'class_teacher' ? t('admin.setup_sections.class_teacher') : c.label.replace(/ \(.*\)$/, '')}</span>)}</div>
            {rows.map((r) => {
              const cells = cols.map((c, i) => <span key={c.key} style={{ minWidth: 0, overflowWrap: 'anywhere', font: i === 0 ? '700 14px var(--fb)' : '600 13px var(--fb)', color: i === 0 ? 'var(--ink)' : 'var(--ink2)' }}>{cell(c, r)}</span>);
              return edit
                ? <button className="rowbtn" key={r.id} onClick={() => onOpen(r)} aria-label={t('admin.setup_sections.open', { nameOf: nameOf(r) })}><div className="grd rw" style={grid}>{cells}</div></button>
                : <div className="grd rw" key={r.id} style={grid}>{cells}</div>;
            })}
          </div>
        </div>
      )}
    </section>
  );
}

function RowDialog({ section: s, row, all, onClose, onDone }: { section: SetupSection; row: Row | null; all: SetupSection[]; onClose: () => void; onDone: (msg: string, next?: SetupSection[]) => void }) {
  const app = useApp();
  const shake = useShake();
  const kind = importKind(s.kind)!;
  const years = all.find((x) => x.kind === 'years')?.rows ?? [];
  const heads = useFeeHeads();
  const grades = useGrades();
  const choices = (all.find((x) => x.kind === 'options')?.rows ?? []).map((o) => `${o.option}: ${o.choice}`);
  const start: Record<string, string> = { head: heads[0]?.value ?? '', kind: 'period', year: (years.find((y) => y.current) ?? years[years.length - 1])?.label ?? '' };
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(s.columns.map((c) => [c.key, row?.[c.key] ?? start[c.key] ?? ''])));
  const [err, setErr] = useState<Record<string, string>>({});
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => app.api.staff.list(), enabled: s.kind === 'classes' });
  const settings = useSchoolConfig()?.settings ?? {};
  const set = (k: string) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setErr((x) => ({ ...x, [k]: '', _: '' })); };
  const fail = (e: unknown) => { setErr(problem(e)); shake.hit(); };
  const save = useMutation({ mutationFn: () => app.api.setup.save(s.kind, f), onSuccess: (next) => onDone(t('admin.setup_sections.was_saved', { nameOf: nameOf(f) }), next), onError: fail });
  const remove = useMutation({ mutationFn: () => app.api.setup.remove(s.kind, row!.id), onSuccess: (next) => onDone(t('admin.setup_sections.was_removed', { nameOf: nameOf(row!) }), next), onError: fail });
  const bill = useMutation({ mutationFn: () => app.api.setup.applyFee(row!.id), onSuccess: (r) => onDone(r.created ? t('admin.setup_sections.was_added_to_students_fees', { title: row!.title, created: r.created }) : t('admin.setup_sections.every_student_already_has_this')), onError: fail });
  const field = (c: ImportColumn) => {
    // The columns that say which row this is stay fixed once it exists: a new name is a new row.
    const fixed = !!row && kind.matchOn.includes(c.key);
    const name = c.required || c.label.includes('(') ? c.label : t('admin.setup_sections.optional', { label: c.label });
    const pick = (options: { value: string; label: string }[]) => <SelectField key={c.key} label={name} value={f[c.key] ?? ''} onChange={set(c.key)} options={options} disabled={fixed} error={err[c.key]} />;
    if (c.key === 'class_teacher') return pick([{ value: '', label: t('admin.setup_sections.no_class_teacher') }, ...(staff.data ?? []).filter((p) => p.status === 'active' && p.email).map((p) => ({ value: p.email!, label: p.name }))]);
    if (c.key === 'option_choice') return choices.length ? pick([{ value: '', label: t('admin.setup_sections.everyone') }, ...choices.map((v) => ({ value: v, label: v }))]) : null;
    if (c.key === 'year' && (s.kind === 'terms' || s.kind === 'reporting_periods' || s.kind === 'fee_structures')) return pick(years.map((y) => ({ value: y.label!, label: y.label! })));
    if (c.key === 'head') return pick(heads);
    // A fee's grade is one the school teaches, by its name.
    if (c.key === 'grade' && s.kind === 'fee_structures') return pick([{ value: '', label: t('admin.setup_sections.every_grade') }, ...grades.map((g) => ({ value: g.name, label: g.label }))]);
    // A choice from one of the school's lists (a class's medium, a fee's category): picked from it, kept by its key.
    if (c.list) return pick([{ value: '', label: t('admin.setup_sections.none') }, ...listOptions(settings[c.list] as ListItem[] | undefined, f[c.key]).map((i) => ({ value: i.key, label: listLabel(settings[c.list!] as ListItem[], i.key, currentLanguage()) }))]);
    if (c.key === 'kind') return pick(PERIOD_KINDS.map((k) => ({ value: k, label: k[0]!.toUpperCase() + k.slice(1) })));
    if (c.options && (s.kind === 'class_subjects' || s.kind === 'options')) return pick([{ value: '', label: t('admin.setup_sections.the_usual') }, ...c.options.map((v) => ({ value: v, label: t(`admin.setup_sections.choice_${v}`) }))]);
    if (c.key === 'current') return pick([{ value: '', label: t('admin.setup_sections.no') }, { value: 'yes', label: t('admin.setup_sections.yes_the_year_the_school') }]);
    if (isDay(c.key)) return <DateField key={c.key} error={err[c.key]} label={name} value={f[c.key] ?? ''} onChange={set(c.key)} disabled={fixed} />;
    if (isTime(c.key)) return <TimeField key={c.key} error={err[c.key]} label={name} value={f[c.key] ?? ''} onChange={set(c.key)} disabled={fixed} />;
    return <Field key={c.key} error={err[c.key]} label={name} value={f[c.key] ?? ''} onChange={set(c.key)} disabled={fixed} placeholder={c.example} maxLength={120} />;
  };
  const busy = save.isPending || remove.isPending || bill.isPending;
  return (
    <Dialog title={row ? nameOf(row) : t('admin.setup_sections.add_to', { p0: kind.label.toLowerCase() })} onClose={onClose} width={560} shake={shake.cls}>
      <div className="stack">
        {s.columns.filter((c) => hasList(c, settings)).map(field)}
        {row && kind.matchOn.length > 0 && <div className="help">{t('admin.setup_sections.to_rename_it_remove_it')}</div>}
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        <span style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {row && <button className="btn dng" disabled={busy} onClick={() => confirmFirst({ title: t('admin.setup_sections.remove_q'), body: t('admin.setup_sections.remove_q_body'), yes: t('admin.setup_sections.remove_q_yes') }, () => remove.mutate())}>{t('admin.setup_sections.remove')}</button>}
          {row && s.kind === 'fee_structures' && app.user.permissions.includes('fees.collect') && <button className="btn" disabled={busy} onClick={() => bill.mutate()}>{bill.isPending ? t('admin.setup_sections.adding') : t('admin.setup_sections.add_to_students_fees')}</button>}
        </span>
        <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <button className="btn" onClick={onClose}>{t('admin.setup_sections.cancel')}</button>
          <button className="btn pri" disabled={busy} onClick={() => save.mutate()}>{save.isPending ? t('admin.setup_sections.saving') : t('admin.setup_sections.save')}</button>
        </span>
      </div>
    </Dialog>
  );
}
