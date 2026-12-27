import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OptionGroup, OptionStudent } from '@tangent/contracts';
import { Checkbox, Dialog, EmptyNote, EmptyState, FormError, gradeLabel, Select, Skeleton, t, useShake } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { Page, useToast } from '../../app/Page';
import { AddBtn, dateLabel, problem, useGrades } from '../../app/kit';
import { useSetupSections, useSetupEditor } from './SetupSections';

/** Options: what students choose between (a stream, a second language), how full each choice is, and who still has to choose. */
export function OptionsTab({ tabs }: { tabs: React.ReactNode }) { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const ed = useSetupEditor(say);
  useGrades();
  const setup = useSetupSections(['options'], say);
  const list = useQuery({ queryKey: ['options'], queryFn: app.api.options.list });
  const [open, setOpen] = useState<string | null>(null);
  const groups = list.data ?? [];
  const group = groups.find((g) => g.id === open);
  const grades = (g: OptionGroup) => g.grades.map(gradeLabel).join(', ');
  return (
    <Page title={t('admin.year_page.academic_year')} sub={t('admin.options_tab.sub')} toast={toast} tabs={tabs} loading={list.isLoading}
      error={list.isError ? { message: (list.error as Error).message, retry: () => void list.refetch() } : null}
      actions={ed.can('options') && <AddBtn onClick={() => ed.open('options')}>{t('admin.options_tab.add')}</AddBtn>}
      overlays={<>{ed.overlay}{setup.overlay}
        {group && <ChooseDialog group={group} onClose={() => setOpen(null)} onDone={(m) => { setOpen(null); void qc.invalidateQueries({ queryKey: ['options'] }); say(m); }} />}</>}>
      {!groups.length ? <EmptyState scene="options" onAction={ed.can('options') ? () => ed.open('options') : undefined} /> : (
        <div className="stack" style={{ gap: 20 }}>
          <section className="cards">
            {groups.map((g) => (
              <article key={g.id} className="card" style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
                <div className="ch" style={{ flexWrap: 'wrap', gap: 8, margin: 0 }}><h2 style={{ overflowWrap: 'anywhere' }}>{g.name}</h2><span className={`chip ${g.waiting ? 'a' : 'g'}`}>{g.waiting ? t('admin.options_tab.n_waiting', { n: g.waiting }) : t('admin.options_tab.everyone_chose')}</span></div>
                <p className="help" style={{ margin: 0 }}>{[grades(g), t('admin.options_tab.choose_n', { n: g.choose }), g.chosenBy === 'families' ? t('admin.options_tab.families_choose') : t('admin.options_tab.office_chooses'), g.closesOn && t('admin.options_tab.closes', { date: dateLabel(g.closesOn) })].filter(Boolean).join(' · ')}</p>
                <div>{g.choices.map((c) => (
                  <div key={c.id} className="kv" style={{ alignItems: 'center' }}>
                    <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{c.name}{c.subjects.length > 0 && c.subjects.join() !== c.name && <small className="help" style={{ display: 'block', margin: 0 }}>{c.subjects.join(', ')}</small>}</span>
                    <b>{c.places === null ? c.taken : t('admin.options_tab.n_of_places', { n: c.taken, places: c.places })}</b>
                  </div>))}</div>
                <div><button className="btn sm" onClick={() => setOpen(g.id)}>{app.user.permissions.includes('students.write') ? t('admin.options_tab.choose_for_students') : t('admin.options_tab.see_who_chose')}</button></div>
              </article>
            ))}
          </section>
          {setup.view}
        </div>
      )}
    </Page>
  );
}

/** Who chose what in one option, a class at a time; the office picks for anyone. Only the students changed here are saved. */
function ChooseDialog({ group, onClose, onDone }: { group: OptionGroup; onClose: () => void; onDone: (m: string) => void }) { const { api, user } = useApp();
  const shake = useShake();
  const list = useQuery({ queryKey: ['options', group.id, 'students'], queryFn: () => api.options.students(group.id) });
  const [classId, setClassId] = useState('');
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [err, setErr] = useState<Record<string, string>>({});
  const can = user.permissions.includes('students.write');
  const all = list.data ?? [];
  const classes = [...new Map(all.map((s) => [s.classId, s.className])).entries()];
  const rows = all.filter((s) => s.classId === (classId || classes[0]?.[0]));
  const of = (s: OptionStudent) => picked[s.studentId] ?? s.choiceIds;
  const put = (s: OptionStudent, ids: string[]) => { setPicked({ ...picked, [s.studentId]: ids }); setErr({}); };
  const changed = all.filter((s) => picked[s.studentId] && [...picked[s.studentId]!].sort().join() !== [...s.choiceIds].sort().join());
  const save = useMutation({ mutationFn: () => api.options.choose(group.id, { students: changed.map((s) => ({ studentId: s.studentId, choiceIds: picked[s.studentId]! })) }),
    onSuccess: () => onDone(t('admin.options_tab.saved', { n: changed.length })), onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={group.name} onClose={onClose} width={640} shake={shake.cls}>
      <div className="stack">
        {list.isLoading ? <Skeleton kind="rows" rows={5} /> : list.isError ? <div className="emsg" role="alert">{(list.error as Error).message}</div> : !all.length ? <EmptyNote icon="people" title={t('admin.options_tab.no_students')} body={t('admin.options_tab.no_students_body')} /> : <>
          {classes.length > 1 && <Select compact aria-label={t('admin.options_tab.class')} value={classId || classes[0]![0]} onChange={setClassId} options={classes.map(([value, label]) => ({ value, label }))} />}
          <div className="lscroll" style={{ maxHeight: 420 }}>
            {rows.map((s) => (
              <div key={s.studentId} className="kv" style={{ alignItems: 'center' }}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{s.name}<small className="help" style={{ display: 'block', margin: 0 }}>{s.rollNo}</small></span>
                {!can ? <b>{group.choices.filter((c) => s.choiceIds.includes(c.id)).map((c) => c.name).join(', ') || t('admin.options_tab.not_chosen')}</b>
                  : group.choose === 1 ? <Select compact aria-label={s.name} value={of(s)[0] ?? ''} onChange={(v) => put(s, v ? [v] : [])} options={[{ value: '', label: t('admin.options_tab.not_chosen') }, ...group.choices.map((c) => ({ value: c.id, label: c.name }))]} />
                  : <span className="tgrow" role="group" aria-label={s.name}>{group.choices.map((c) => { const on = of(s).includes(c.id);
                      return <Checkbox key={c.id} label={c.name} checked={on} disabled={!on && of(s).length >= group.choose} onChange={(v) => put(s, v ? [...of(s), c.id] : of(s).filter((x) => x !== c.id))} />; })}</span>}
              </div>
            ))}
          </div>
        </>}
        <FormError err={err} />
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>{can ? t('admin.options_tab.cancel') : t('admin.options_tab.close')}</button>
          {can && <button className="btn pri" disabled={save.isPending || !changed.length} onClick={() => save.mutate()}>{save.isPending ? t('admin.options_tab.saving') : t('admin.options_tab.save')}</button>}
        </div>
      </div>
    </Dialog>
  );
}
