import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { fmtDate, type StudentDetail } from '@tangent/contracts';
import { Dialog, EmptyNote, FormError, Presence, t, useShake } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { StudentPick, problem } from '../../app/kit';

/**
 * A student's brothers and sisters (sharing a guardian, or linked by hand when their guardians are kept apart) and the classes
 * they moved through. A link counts in fee concessions by child order, as a shared guardian does.
 */
export function StudentFamily({ s, say }: { s: StudentDetail; say: (m: string, tone?: 'ok' | 'bad') => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const canWrite = app.user.permissions.includes('students.write');
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<{ id: string; name: string; className: string } | null>(null);
  const [err, setErr] = useState<Record<string, string>>({});
  const shake = useShake();
  const done = () => void qc.invalidateQueries({ queryKey: ['student', s.id] });
  const link = useMutation({
    mutationFn: () => app.api.students.linkSibling(s.id, { otherId: pick!.id }),
    onSuccess: () => { done(); setOpen(false); setPick(null); setErr({}); say(t('admin.student_family.linked', { name: pick!.name })); },
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  const unlink = useMutation({
    mutationFn: (o: { id: string; name: string }) => app.api.students.unlinkSibling(s.id, o.id),
    onSuccess: (_r, o) => { done(); say(t('admin.student_family.unlinked', { name: o.name })); },
    onError: (e) => say((e as Error).message, 'bad'),
  });
  const save = () => { if (!pick) { setErr({ otherId: t('admin.student_family.choose_a_student') }); shake.hit(); return; } link.mutate(); };
  return (
    <>
      <div>
        <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{t('admin.student_family.brothers_and_sisters')}
          {canWrite && <button className="btn sm" style={{ marginInlineStart: 'auto' }} onClick={() => { setErr({}); setPick(null); setOpen(true); }}>{t('admin.student_family.link')}</button>}</h3>
        {s.siblings.length === 0 && <EmptyNote icon="students" title={t('admin.student_family.none_at_school')} body={t('admin.student_family.none_body')} />}
        {s.siblings.map((o) => (
          <div key={o.id} className="kv" style={{ alignItems: 'center' }}>
            <span>{o.name}<small style={{ display: 'block', color: 'var(--ink3)' }}>{o.linked ? t('admin.student_family.linked_by_hand') : t('admin.student_family.same_guardian')}</small></span>
            <b style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{o.className}
              {canWrite && o.linked && <button className="btn sm" disabled={unlink.isPending} onClick={() => unlink.mutate(o)}>{t('admin.student_family.unlink')}</button>}</b>
          </div>
        ))}
      </div>
      <div>
        <h3>{t('admin.student_family.class_history')}</h3>
        {s.classHistory.length === 0 && <EmptyNote icon="year" title={t('admin.student_family.no_moves')} body={t('admin.student_family.no_moves_body')} />}
        {s.classHistory.map((m, i) => (
          <div key={i} className="kv"><span>{t('admin.student_family.moved', { from: m.from ?? '–', to: m.to ?? '–' })}</span><b className="num">{fmtDate(m.on)}</b></div>
        ))}
      </div>
      <Presence>{open && (
        <Dialog title={t('admin.student_family.link_title', { name: s.name })} onClose={() => setOpen(false)} width={520} shake={shake.cls}>
          <p className="help">{t('admin.student_family.link_help')}</p>
          <StudentPick label={t('admin.student_family.brother_or_sister')} value={pick} onChange={setPick} error={err.otherId} />
          <FormError err={err} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
            <button className="btn" onClick={() => setOpen(false)}>{t('admin.student_family.cancel')}</button>
            <button className="btn pri" disabled={link.isPending} onClick={save}>{link.isPending ? t('admin.student_family.linking') : t('admin.student_family.link')}</button>
          </div>
        </Dialog>)}
      </Presence>
    </>
  );
}
