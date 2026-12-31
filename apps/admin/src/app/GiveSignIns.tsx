import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SignInGiven, SignInPerson, SignInWho } from '@tangent/contracts';
import { Checkbox, Dialog, EmptyNote, FormError, Segmented, Skeleton, confirmFirst, printDoc, t, useMore } from '@tangent/web-ui';
import { useApp } from './context';
import { problem, useSchoolConfig, useSetting } from './kit';

/** Whether the school hands out passwords and PINs itself (the console's security.schoolGivesSecrets). */
export const useGivesSecrets = (): boolean => useSetting<boolean>('security.schoolGivesSecrets', false);

/** How many are made in one call: each is hashed, which is slow on purpose. */
const AT_ONCE = 25;

/**
 * Makes passwords and PINs for families, students or staff, to print and hand over: choose who, make them, print the slips.
 * They are said once, here; the school keeps nothing that can be read back. `only`: one person, from their own record.
 */
export function GiveSignIns({ who, title, classId, only, onClose }: { who: SignInWho; title: string; classId?: string; only?: string; onClose: () => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const school = useSchoolConfig()?.school.name ?? '';
  const [show, setShow] = useState<'without' | 'all'>('without');
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [on, setOn] = useState<ReadonlySet<string>>(new Set());
  const [made, setMade] = useState<SignInGiven[]>([]);
  const [kept, setKept] = useState(false);
  const list = useQuery({ queryKey: ['sign-ins', who, classId ?? ''], queryFn: () => app.api.signIns.list(who, classId), staleTime: 0 });
  const all = (list.data ?? []).filter((p) => !only || p.id === only);
  const shown = only || show === 'all' ? all : all.filter((p) => !p.has);
  // Someone without one yet is chosen from the start; someone who has one only when they are ticked, as it stops working.
  const chosen = (p: SignInPerson) => !p.why && (only ? true : p.has ? on.has(p.id) : !off.has(p.id));
  const picked = shown.filter(chosen);
  const again = picked.filter((p) => p.has);
  const [rows, more] = useMore(shown, 25);
  const make = useMutation({
    mutationFn: async () => {
      for (let i = 0; i < picked.length; i += AT_ONCE) {
        const part = await app.api.signIns.give({ who, ids: picked.slice(i, i + AT_ONCE).map((p) => p.id) });
        setMade((m) => [...m, ...part]);
      }
    },
    onSettled: () => void qc.invalidateQueries({ predicate: (q) => ['activation', 'staff', 'student', 'sign-ins'].includes(String(q.queryKey[0])) }),
  });
  const flip = (p: SignInPerson) => (p.has ? setOn : setOff)((s) => { const n = new Set(s); if (!n.delete(p.id)) n.add(p.id); return n; });
  const secret = (g: SignInGiven) => [g.password && { label: t('admin.give.password'), value: g.password }, g.pin && { label: t('admin.give.pin'), value: g.pin }].filter((x): x is { label: string; value: string } => !!x);
  const print = () => {
    setKept(true);
    printDoc({ title, by: school, notes: [t('admin.give.print_note')], head: [t('admin.give.for'), t('admin.give.signs_in_with'), t('admin.give.with_this')],
      rows: made.map((g) => [{ text: g.name, sub: g.about }, g.signsInWith, secret(g).map((x) => `${x.label}: ${x.value}`).join(' · ')]) });
  };
  const close = () => {
    if (made.length && !kept) confirmFirst({ title: t('admin.give.close_q'), body: t('admin.give.close_body'), yes: t('admin.give.close_yes') }, onClose);
    else onClose();
  };
  const start = () => {
    if (again.length && !only) confirmFirst({ title: t('admin.give.again_q', { n: again.length }), body: t('admin.give.again_body'), yes: t('admin.give.make_n', { n: picked.length }) }, () => make.mutate());
    else make.mutate();
  };

  if (made.length || make.isPending) {
    return (
      <Dialog title={title} tag={{ text: t('admin.give.made_n', { n: made.length }), tone: 'g' }} onClose={make.isPending ? () => undefined : close} width={640}>
        <p className="help" role="status" style={{ marginTop: 0 }}>{make.isPending ? t('admin.give.making', { done: made.length, all: Math.max(picked.length, made.length) }) : t('admin.give.shown_once')}</p>
        <div className="lscroll">
          {made.map((g) => (
            <div key={g.id} className="kv" style={{ alignItems: 'center', gap: 16 }}>
              <span style={{ minWidth: 0 }}><b style={{ display: 'block', color: 'var(--ink)' }}>{g.name}</b><small>{[g.about, g.signsInWith].filter(Boolean).join(' · ')}</small></span>
              <span style={{ display: 'grid', gap: 4, justifyItems: 'end' }}>
                {secret(g).map((x) => <span key={x.label}><small>{x.label}</small> <b style={{ color: 'var(--ink)' }}>{x.value}</b></span>)}
              </span>
            </div>
          ))}
        </div>
        {make.isError && <FormError err={problem(make.error)} />}
        <div className="tgrow" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
          {made.length === 1 && <button className="btn" onClick={() => { setKept(true); void navigator.clipboard.writeText([made[0]!.signsInWith, ...secret(made[0]!).map((x) => `${x.label}: ${x.value}`)].join('\n')); }}>{t('admin.give.copy')}</button>}
          <button className="btn" disabled={make.isPending} onClick={close}>{t('admin.give.done')}</button>
          <button className="btn pri" disabled={make.isPending || !made.length} onClick={print}>{t('admin.give.print', { n: made.length })}</button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title={title} onClose={onClose} width={640}>
      <p className="help" style={{ marginTop: 0 }}>{only && again.length ? t('admin.give.again_body') : t('admin.give.intro')}</p>
      {!only && all.length > 0 && <Segmented label={t('admin.give.show')} value={show} onChange={(v) => setShow(v as 'without' | 'all')} options={[{ value: 'without', label: t('admin.give.without') }, { value: 'all', label: t('admin.give.everyone') }]} style={{ alignSelf: 'flex-start', marginBottom: 12 }} />}
      {list.isLoading ? <Skeleton kind="table" rows={4} />
        : list.isError ? <div className="emsg" role="alert">{(list.error as Error).message}</div>
          : !shown.length ? <EmptyNote icon="check" title={all.length ? t('admin.give.all_have') : t('admin.give.nobody')} body={all.length ? t('admin.give.all_have_body') : t('admin.give.nobody_body')} />
            : (
              <div className="lscroll">
                {rows.map((p) => (
                  <div key={p.id} className="kv" style={{ alignItems: 'center', gap: 12 }}>
                    <span style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
                      {!only && <Checkbox checked={chosen(p)} disabled={!!p.why} onChange={() => flip(p)} aria-label={p.name} />}
                      <span style={{ minWidth: 0 }}><b style={{ display: 'block', color: 'var(--ink)' }}>{p.name}</b><small>{[p.about, p.why || p.signsInWith].filter(Boolean).join(' · ')}</small></span>
                    </span>
                    {p.why ? null : <span className={`chip ${p.has ? 'g' : 'n'}`}>{p.has ? (p.signedIn ? t('admin.give.signed_in') : t('admin.give.has_one')) : t('admin.give.none_yet')}</span>}
                  </div>
                ))}
                {more}
              </div>
            )}
      {make.isError && <FormError err={problem(make.error)} />}
      <div className="tgrow" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{t('admin.give.cancel')}</button>
        {shown.some((p) => !p.why) && <button className="btn pri" disabled={!picked.length} onClick={start}>{only ? t('admin.give.make_one') : t('admin.give.make_n', { n: picked.length })}</button>}
      </div>
    </Dialog>
  );
}
