import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { STARTER_FEE_HEADS, feeHeadStem, tx, fmtMoney, fmtNumber, type FeeHead, type LateRule } from '@tangent/contracts';
import { Checkbox, Field, useToast, t, currentLanguage, NotYet } from '@tangent/web-ui';
import { maySetUp } from '@tangent/config-engine';
import { useApp } from '../../app/context';
import { Ico, problem, useSetting } from '../../app/kit';
import { useShellChrome } from '../../app/Layout';
import { Card, Page } from '../../app/Page';
import { useSetupSections } from '../year/SetupSections';

type Draft = { key?: string; name: string; concession: boolean; refundable: boolean };

/** The kinds of fee the school charges (fee heads) and what each class pays (fee structures). */
export function FeeStructure({ tabs }: { tabs: React.ReactNode }) { const { toast, say } = useToast();
  const setup = useSetupSections(['fee_structures'], say);
  return (
    <Page title={t('admin.fee_structure.fees')} sub={t('admin.fee_structure.the_kinds_of_fee_the')} toast={toast} tabs={tabs} overlays={setup.overlay}>
      <div className="stack" style={{ gap: 16 }}>
        <Rules />
        <Heads say={say} />
        {setup.view}
      </div>
    </Page>
  );
}

function Heads({ say }: { say: (text: string, tone?: 'bad') => void }) { const app = useApp();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['fee-heads'], queryFn: app.api.fees.heads });
  // The school edits its own fee heads unless Tangent keeps them (console: Fees → the school edits its fee structures).
  const open = useSetting<boolean>('feeStructures.schoolEdits', true);
  const may = open && maySetUp('fee_heads', app.user.permissions);
  const [draft, setDraft] = useState<Draft[]>([]);
  const [err, setErr] = useState<Record<string, string>>({});
  const reset = (h: FeeHead[]) => { setDraft(h.map((x) => ({ key: x.key, name: x.name, concession: x.concession, refundable: x.refundable }))); setErr({}); };
  // The heads the country's schools usually bill, offered until the school has each (by key, or a name the server counts as the same).
  const country = useSetting<string>('school.country', '');
  const starter = (STARTER_FEE_HEADS[country] ?? []).filter((s) => !draft.some((d) => d.key === s.key || feeHeadStem(d.name) === feeHeadStem(s.name)));
  useEffect(() => { if (q.data) reset(q.data); }, [q.data]);
  const save = useMutation({ mutationFn: () => app.api.fees.setHeads({ heads: draft.map((d) => ({ ...(d.key ? { key: d.key } : {}), name: d.name.trim(), concession: d.concession, refundable: d.refundable })) }),
    onSuccess: (next) => { qc.setQueryData(['fee-heads'], next); void qc.invalidateQueries({ queryKey: ['fee-summary'] }); say(t('admin.fee_structure.fee_heads_saved')); },
    onError: (e) => { const p = problem(e); setErr(p); say(Object.values(p)[0] ?? t('admin.fee_structure.could_not_save'), 'bad'); } });
  const changed = JSON.stringify(draft) !== JSON.stringify((q.data ?? []).map((x) => ({ key: x.key, name: x.name, concession: x.concession, refundable: x.refundable })));
  const set = (i: number, p: Partial<Draft>) => setDraft(draft.map((d, j) => (j === i ? { ...d, ...p } : d)));
  const move = (i: number, by: -1 | 1) => { const n = [...draft]; const j = i + by; [n[i], n[j]] = [n[j]!, n[i]!]; setDraft(n); };
  // The rows are filled in just after the heads come (a school's last head cannot be removed, so none yet means that).
  if (!q.data || (q.data.length > 0 && !draft.length)) return <Card title={t('admin.fee_structure.fee_heads')}><NotYet q={q} kind="table" rows={4} /></Card>;
  return (
    <Card title={t('admin.fee_structure.fee_heads')} chip={<span className="chip">{draft.length}</span>}>
      <p className="help" style={{ margin: '0 0 12px' }}>{may
        ? t('admin.fee_structure.the_kinds_of_fee_on')
        : open ? t('admin.fee_structure.the_kinds_of_fee_on_3') : t('admin.fee_structure.the_kinds_of_fee_on_2')}</p>
      {draft.map((d, i) => (
        // A fixed slot for the number, so every row's field starts on one line (1 is narrower than 2).
        <div key={d.key ?? `new-${i}`} className="frow" style={{ gridTemplateColumns: may ? '24px minmax(180px,1fr) auto auto auto' : '24px minmax(0,1fr)', ...(may ? {} : { alignItems: 'baseline' }), padding: '12px 0', borderTop: i ? '1px solid var(--line)' : 0 }}>
          <span className="rn num">{i + 1}</span>
          {may ? <Field placeholder={t('admin.fee_structure.fee_head_example')} label={t('admin.fee_structure.fee_head', { p0: i + 1 })} value={d.name} onChange={(name) => set(i, { name })} error={err[`heads.${i}.name`]} maxLength={40} /> : <span style={{ minWidth: 0 }}><b style={{ font: '700 14px var(--fb)' }}>{tx(d.name)}</b>
            {(d.concession || d.refundable) && <span className="tgrow" style={{ flexWrap: 'wrap', marginTop: 6 }}>{d.concession && <span className="chip v">{t('admin.fee_structure.concessions_apply')}</span>}{d.refundable && <span className="chip">{t('admin.fee_structure.paid_back')}</span>}</span>}</span>}
          {may ? <>
            <Checkbox checked={d.concession} onChange={(concession) => set(i, { concession })} label={t('admin.fee_structure.concessions_apply')} />
            <Checkbox checked={d.refundable} onChange={(refundable) => set(i, { refundable })} label={t('admin.fee_structure.deposit')} />
          </> : null}
          {may && (
            <span className="tgrow">
              <button className="btn sm ico" aria-label={t('admin.fee_structure.move_up', { name: d.name })} disabled={i === 0} onClick={() => move(i, -1)}><Ico d='caretUp' /></button>
              <button className="btn sm ico" aria-label={t('admin.fee_structure.move_down', { name: d.name })} disabled={i === draft.length - 1} onClick={() => move(i, 1)}><Ico d='caretDown' /></button>
              <button className="btn sm ico" aria-label={t('admin.fee_structure.remove', { name: d.name })} disabled={draft.length === 1} data-tip={t('admin.fee_structure.a_head_used_by_invoices')} onClick={() => setDraft(draft.filter((_, j) => j !== i))}><Ico d='close' /></button>
            </span>
          )}
        </div>
      ))}
      {may && (
        <div className="tgrow" style={{ marginTop: 12 }}>
          <button className="btn sm" disabled={draft.length >= 30} onClick={() => setDraft([...draft, { name: '', concession: false, refundable: false }])}>{t('admin.fee_structure.add_a_fee_head')}</button>
          {starter.length > 0 && <button className="btn sm" disabled={draft.length + starter.length > 30} data-tip={starter.map((s) => s.name).join(', ')} onClick={() => setDraft([...draft, ...starter.map((s) => ({ key: s.key, name: s.name, concession: s.concession, refundable: s.refundable }))])}>{t('admin.fee_structure.add_usual_heads', { n: starter.length })}</button>}
          <span className="grow"></span>
          {changed && <button className="btn" onClick={() => q.data && reset(q.data)}>{t('admin.fee_structure.discard_changes')}</button>}
          <button className="btn pri" disabled={!changed || save.isPending} onClick={() => save.mutate()}>{save.isPending ? t('admin.fee_structure.saving') : t('admin.fee_structure.save_fee_heads')}</button>
        </div>
      )}
    </Card>
  );
}

/** The school's late-fee and reminder rules as the server applies them (fees.service: lateRule, else lateFeePct monthly; reminderDays, else remindDaysBefore). */
function Rules() { const { shell } = useShellChrome();
  const rule = useSetting<LateRule | null>('fees.lateRule', null);
  const pct = useSetting<number>('fees.lateFeePct', 0);
  const days = useSetting<number[]>('fees.reminderDays', []);
  const before = useSetting<number>('fees.remindDaysBefore', 3);
  const late = shell?.features.includes('fees.lateFines') ? rule ?? (pct ? { kind: 'percent' as const, amount: pct, every: 'month' as const, graceDays: 0, cap: 0, heads: [] } : null) : null;
  const when = days.length ? days : [-before];
  const every = { once: 'ui.settings.once', day: 'ui.settings.every_day', week: 'ui.settings.every_week_late', month: 'ui.settings.every_month' } as const;
  const day = (d: number) => (d < 0 ? t('ui.settings.days_before', { n: -d }) : d === 0 ? t('ui.settings.on_the_day') : t('ui.settings.days_after', { n: d }));
  return (
    <Card title={t('admin.fee_structure.rules')}>
      <div className="kv"><span>{t('admin.fee_structure.late_fine')}</span><b>{!late || !late.amount ? t('admin.fee_structure.none') : late.kind === 'percent' ? t('admin.fee_structure.percent_of_what_is_owed', { late: late.amount }) : fmtMoney(late.amount)}</b></div>
      {late && late.amount > 0 && <div className="kv"><span>{t('admin.fee_structure.charged')}</span><b>{t(every[late.every])}</b></div>}
      {late && late.amount > 0 && late.graceDays > 0 && <div className="kv"><span>{t('ui.settings.grace_days')}</span><b>{fmtNumber(late.graceDays)}</b></div>}
      {late && late.amount > 0 && late.cap > 0 && <div className="kv"><span>{t('admin.fee_structure.at_most')}</span><b>{fmtMoney(late.cap)}</b></div>}
      <div className="kv"><span>{t('admin.fee_structure.reminders')}</span><b>{shell?.features.includes('fees.reminders') ? new Intl.ListFormat(currentLanguage(), { type: 'unit' }).format(when.map(day)) : t('admin.fee_structure.not_sent')}</b></div>
      <p className="help" style={{ marginBottom: 0 }}>{t('admin.fee_structure.change_them_in_fees_settings')}</p>
    </Card>
  );
}
