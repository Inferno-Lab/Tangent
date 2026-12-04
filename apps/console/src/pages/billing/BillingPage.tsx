import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HttpError } from '@tangent/api-client';
import { CAPABILITY_LABELS, fmtMoney, schoolToday, type Capability, type InvoiceRowC } from '@tangent/contracts';
import { AreaField, DateField, Dialog, EmptyCard, Field, MonthField, NumberField, Select, useShake, EmptyState, EmptyNote, t as tr, confirmFirst } from '@tangent/web-ui';
import { PRICE_CURRENCY } from '@tangent/config-engine';
import { Card, Page, useToast } from '../../app/Page';
import { useApp } from '../../app/context';
import { count, price, when } from '../../app/format';

const TONE: Record<InvoiceRowC['status'], string> = { draft: 'n', sent: 'v', part: 'a', paid: 'g', overdue: 'c', cancelled: 'n' };
const WORDS: Record<InvoiceRowC['status'], string> = { draft: tr('console.billing_page.not_sent'), sent: tr('console.billing_page.sent'), paid: tr('console.billing_page.paid'), overdue: tr('console.billing_page.overdue'), part: tr('console.billing_page.partly_paid'), cancelled: tr('console.billing_page.cancelled') };
const COLS = 'minmax(0,2fr) 100px 120px 120px 110px';
const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** One invoice per live school each month: students times the plan's yearly price, divided by twelve, plus modules added on top. */
export function BillingPage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [school, setSchool] = useState(() => new URLSearchParams(window.location.search).get('school') ?? '');
  const [month, setMonth] = useState('');
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState<InvoiceRowC | null>(null);
  const inv = useQuery({ queryKey: ['invoices'], queryFn: app.api.billing.invoices, enabled: app.can('billing.read') });
  const usage = useQuery({ queryKey: ['billing-usage'], queryFn: app.api.billing.usage, enabled: app.can('billing.read') });
  const fleet = useQuery({ queryKey: ['schools'], queryFn: () => app.api.schools(), staleTime: 60_000 });
  const slug = fleet.data?.find((x) => x.id === school)?.slug;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['invoices'] });
  const gen = useMutation({ mutationFn: () => app.api.billing.generate(period), onSuccess: (r) => { refresh(); say(r.created ? tr('console.billing_page.created_for', { created: r.created, period }) : tr('console.billing_page.every_live_school_already_has', { period })); }, onError: (e) => say((e as Error).message, 'bad') });
  if (!app.can('billing.read')) { return (
      <Page title={tr('console.billing_page.billing')} sub={tr('console.billing_page.invoices_for_every_school')}>
        <div><EmptyCard title={tr('console.billing_page.billing')} chip={{ text: tr('console.billing_page.not_for_your_role'), tone: 'a' }} icon="lock" heading={tr('console.billing_page.billing_is_for_the_finance')} body={tr('console.billing_page.ask_a_super_admin_to')} /></div>
      </Page>
    );
  }
  const all = inv.data ?? [];
  const rows = all.filter((r) => (!school || r.schoolId === school) && (!month || r.period === month) && (!status || r.status === status));
  // The tiles are for one month (the one filtered, else the latest), with all time beside them.
  const shownMonth = month || all[0]?.period || '';
  const inMonth = all.filter((r) => r.period === shownMonth);
  // Invoices in different contract currencies are never added together: one total per currency.
  const sum = (l: InvoiceRowC[], pick: (r: InvoiceRowC) => number = (r) => r.amount) => {
    const by = new Map<string, number>();
    for (const r of l) by.set(r.currency, (by.get(r.currency) ?? 0) + pick(r));
    const parts = [...by].filter(([, v]) => v !== 0).map(([c, v]) => fmtMoney(v, c));
    return parts.length ? parts.join(' + ') : fmtMoney(0, PRICE_CURRENCY);
  };
  // A cancelled invoice (a credit note) counts nowhere.
  const live = (l: InvoiceRowC[]) => l.filter((r) => r.status !== 'cancelled');
  const months = [...new Set(all.map((r) => r.period))];
  const schools = [...new Map(all.map((r) => [r.schoolId, r.schoolName])).entries()];
  const canWrite = app.can('billing.write');
  return (
    <Page title={tr('console.billing_page.billing')} sub={tr('console.billing_page.one_invoice_per_live_school')} toast={toast} loading={inv.isLoading} error={inv.isError ? { message: (inv.error as Error).message, retry: () => void inv.refetch() } : null}
      actions={canWrite ? (
        <span className="tgrow">
          <MonthField label={tr('console.billing_page.month')} value={period} onChange={setPeriod} />
          <button className="btn pri" onClick={() => gen.mutate()} disabled={gen.isPending || !period}>{tr('console.billing_page.create_invoices')}</button>
        </span>
      ) : undefined}
      overlays={open && <InvoiceDialog r={open} can={canWrite} onClose={() => setOpen(null)} onDone={(m) => { setOpen(null); refresh(); say(m); }} />}>
      {all.length > 0 && (
        <section className="grid">
          <div className="tile t-v s4 rise"><span className="lbl">{tr('console.billing_page.invoiced')}{' '}{shownMonth}</span><div className="fd" style={{ fontSize: 30, letterSpacing: '-.04em', marginTop: 8 }}>{sum(live(inMonth))}</div><div style={{ opacity: .75, font: '600 13px var(--fb)' }}>{tr('console.billing_page.n_invoices', { n: inMonth.length })}{' '}{sum(live(all))} {tr('console.billing_page.all_time')}</div></div>
          <div className="tile t-g s4 rise" style={{ '--d': '.05s' } as React.CSSProperties}><span className="lbl">{tr('console.billing_page.paid_2')}{' '}{shownMonth}</span><div className="fd" style={{ fontSize: 30, letterSpacing: '-.04em', marginTop: 8 }}>{sum(live(inMonth), (r) => r.paid)}</div><div style={{ opacity: .8, font: '600 13px var(--fb)' }}>{sum(live(all), (r) => r.paid)} {tr('console.billing_page.all_time')}</div></div>
          <div className="tile t-a s4 rise" style={{ '--d': '.1s' } as React.CSSProperties}><span className="lbl">{tr('console.billing_page.still_to_collect')}</span><div className="fd" style={{ fontSize: 30, letterSpacing: '-.04em', marginTop: 8 }}>{sum(live(all), (r) => r.left)}</div><div style={{ opacity: .75, font: '600 13px var(--fb)' }}>{tr('console.billing_page.n_overdue_all_time', { n: all.filter((r) => r.status === 'overdue').length })}</div></div>
        </section>
      )}
      {all.length === 0 ? (
        <div><EmptyState scene="billing" label={tr('console.billing_page.make_this_month_s_invoices')} onAction={canWrite ? () => gen.mutate() : undefined} /></div>
      ) : (
        <Card title={tr('console.billing_page.invoices_2')} chip={<span className="chip">{rows.length}</span>} style={{ padding: 0 }}>
          <div className="tgrow" style={{ padding: '0 20px 12px' }}>
            <Select compact aria-label={tr('console.billing_page.school')} value={school} onChange={setSchool} options={[{ value: '', label: tr('console.billing_page.every_school') }, ...schools.map(([value, label]) => ({ value, label }))]} />
            <Select compact aria-label={tr('console.billing_page.month')} value={month} onChange={setMonth} options={[{ value: '', label: tr('console.billing_page.every_month') }, ...months.map((m) => ({ value: m, label: m }))]} />
            <Select compact aria-label={tr('console.billing_page.status')} value={status} onChange={setStatus} options={[{ value: '', label: tr('console.billing_page.every_status') }, ...Object.entries(WORDS).map(([value, label]) => ({ value, label }))]} />
          </div>
          {rows.length === 0 ? <div style={{ padding: '0 20px 20px' }}><EmptyNote icon="search" title={tr('console.billing_page.no_invoice_matches')} body={tr('console.billing_page.try_another_month_or_school')} /></div> : (
            <div className="scroll-x tbl">
              <div style={{ minWidth: 620 }}>
                <div className="grd th" style={{ '--cols': COLS } as React.CSSProperties}><span>{tr('console.billing_page.school')}</span><span>{tr('console.billing_page.month')}</span><span>{tr('console.billing_page.amount')}</span><span>{tr('console.billing_page.status')}</span><span></span></div>
                {rows.map((r) => (
                  <div key={r.id} className="grd rw" style={{ '--cols': COLS } as React.CSSProperties}>
                    <b style={{ font: '700 14px var(--fb)' }}>{r.schoolName}</b><span>{r.period}</span><span className="num" style={{ font: '700 14px var(--fb)' }}>{fmtMoney(r.amount, r.currency)}</span>
                    <span className={`st ${TONE[r.status]}`} data-tip={r.status === 'paid' ? `${r.paidOn} · ${r.paidRef}` : r.status === 'cancelled' ? r.cancelNote ?? '' : r.paid ? tr('console.billing_page.paid_of', { paid: fmtMoney(r.paid, r.currency), amount: fmtMoney(r.amount, r.currency) }) : tr('console.billing_page.due', { dueOn: r.dueOn })}><i></i>{WORDS[r.status]}</span>
                    <span><button className="btn sm" onClick={() => setOpen(r)}>{tr('console.billing_page.open')}</button></span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}
      <Card title={tr('console.billing_page.messages_per_school')} chip={<span className="chip">{tr('console.billing_page.last_12_months')}</span>} style={{ padding: 0 }}>
        {!(usage.data ?? []).length ? <div style={{ padding: '0 20px 20px' }}><EmptyNote icon="send" title={tr('console.billing_page.no_messages_sent_yet')} body={tr('console.billing_page.texts_whatsapp_and_email_each')} /></div> : (
          <div className="tbl scroll-x"><div style={{ minWidth: 480 }}>
            <div className="grd th" style={{ '--cols': 'minmax(0,1fr) 120px 100px 100px 110px' } as React.CSSProperties}><span>{tr('console.billing_page.school')}</span><span>{tr('console.billing_page.channel')}</span><span>{tr('console.billing_page.month')}</span><span>{tr('console.billing_page.messages')}</span><span>{tr('console.billing_page.cost')}</span></div>
            {(usage.data ?? []).filter((t) => !school || t.schoolSlug === slug).map((t) => (
              <div key={`${t.schoolSlug}${t.channel}${t.month}`} className="grd rw" style={{ '--cols': 'minmax(0,1fr) 120px 100px 100px 110px' } as React.CSSProperties}>
                <b style={{ font: '700 13px var(--fb)' }}>{t.schoolSlug}</b><span>{CAPABILITY_LABELS[t.channel as Capability] ?? t.channel}</span><span>{t.month}</span><span className="num">{count(t.count)}</span><span className="num">{price(t.costPaise / 100)}</span>
              </div>
            ))}
          </div></div>
        )}
      </Card>
    </Page>
  );
}

/** One invoice: its lines and payments, sending it, recording a payment (or part of one), a credit note, a dispute, and printing. */
function InvoiceDialog({ r, can, onClose, onDone }: { r: InvoiceRowC; can: boolean; onClose: () => void; onDone: (m: string) => void }) { const app = useApp();
  const shake = useShake();
  const [mode, setMode] = useState<'pay' | 'cancel' | 'dispute' | null>(null);
  const [f, setF] = useState({ paidOn: schoolToday(), reference: '', amount: '', note: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const fail = (e: unknown) => { setErr(e instanceof HttpError && Object.keys(e.fields).length ? e.fields : { _: (e as Error).message }); shake.hit(); };
  const set = (patch: Partial<typeof f>) => { setF({ ...f, ...patch }); setErr({}); };
  const send = useMutation({ mutationFn: () => app.api.billing.send(r.id), onSuccess: (x) => onDone(tr('console.billing_page.sent_to', { to: x.to })), onError: fail });
  const pay = useMutation({ mutationFn: () => app.api.billing.paid(r.id, { amount: f.amount ? Number(f.amount) : null, paidOn: f.paidOn, reference: f.reference.trim() }), onSuccess: () => onDone(tr('console.billing_page.payment_recorded')), onError: fail });
  const undo = useMutation({ mutationFn: () => app.api.billing.unpaid(r.id), onSuccess: () => onDone(tr('console.billing_page.payment_taken_back')), onError: fail });
  const credit = useMutation({ mutationFn: () => app.api.billing.cancel(r.id, f.note.trim()), onSuccess: () => onDone(tr('console.billing_page.cancelled_with_a_credit_note')), onError: fail });
  const dispute = useMutation({ mutationFn: (note: string | null) => app.api.billing.dispute(r.id, note), onSuccess: (_, note) => onDone(note ? tr('console.billing_page.marked_disputed') : tr('console.billing_page.dispute_closed')), onError: fail });
  const STAGE: Record<string, string> = { before3: tr('console.billing_page.reminder_before'), after3: tr('console.billing_page.reminder_after3'), after10: tr('console.billing_page.reminder_after10'), call20: tr('console.billing_page.reminder_call') };
  const open = r.status !== 'paid' && r.status !== 'cancelled';
  // A plain page of the invoice in a new tab, to print or save as PDF from the browser.
  const print = () => { const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<!doctype html><meta charset="utf-8"><title>Invoice ${esc(r.schoolName)} ${r.period}</title><body style="font:15px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px">
      <h1 style="font-size:22px">${r.status === 'cancelled' ? 'Credit note' : 'Tangent invoice'}</h1><p>${esc(r.schoolName)}<br>Month: ${r.period}<br>Due by: ${r.dueOn}</p>
      <table style="width:100%;border-collapse:collapse">${r.lines.map((l) => `<tr><td style="padding:6px 0;border-bottom:1px solid color-mix(in srgb,currentColor 20%,transparent)">${esc(l.label)}</td><td style="text-align:right;border-bottom:1px solid color-mix(in srgb,currentColor 20%,transparent)">${fmtMoney(l.amount, r.currency)}</td></tr>`).join('')}
      <tr><td style="padding:10px 0"><b>Total</b></td><td style="text-align:right"><b>${fmtMoney(r.amount, r.currency)}</b></td></tr>
      ${r.payments.map((p) => `<tr><td style="padding:4px 0">Paid on ${p.paidOn}, ${esc(p.reference)}</td><td style="text-align:right">${fmtMoney(p.amount, r.currency)}</td></tr>`).join('')}
      ${r.payments.length ? `<tr><td style="padding:10px 0"><b>Left to pay</b></td><td style="text-align:right"><b>${fmtMoney(r.left, r.currency)}</b></td></tr>` : ''}</table>
      ${r.status === 'cancelled' ? `<p>This invoice is cancelled: ${esc(r.cancelNote ?? '')}</p>` : ''}</body>`);
    w.document.close();
    w.focus();
    w.print();
  };
  return (
    <Dialog title={`${r.schoolName} · ${r.period}`} tag={{ text: WORDS[r.status], tone: r.status === 'paid' ? 'g' : r.status === 'overdue' || r.status === 'part' ? 'a' : 'v' }} onClose={onClose} width={560} shake={shake.cls}>
      <div className="stack">
        {r.lines.map((l) => <div key={l.label} className="kv">{l.label}<b className="num">{fmtMoney(l.amount, r.currency)}</b></div>)}
        <div className="kv"><b style={{ color: 'var(--ink)' }}>{tr('console.billing_page.total')}</b><b className="num">{fmtMoney(r.amount, r.currency)}</b></div>
        {r.payments.map((p) => <div key={p.id} className="kv"><span>{tr('console.billing_page.paid_on_ref', { on: p.paidOn, ref: p.reference })}<br /><small style={{ color: 'var(--ink3)' }}>{p.by}</small></span><b className="num" style={{ color: 'var(--ok-i)' }}>{fmtMoney(p.amount, r.currency)}</b></div>)}
        {r.payments.length > 0 && <div className="kv"><b style={{ color: 'var(--ink)' }}>{r.paid > r.amount ? tr('console.billing_page.paid_more_by') : tr('console.billing_page.left_to_pay')}</b><b className="num">{fmtMoney(r.paid > r.amount ? r.paid - r.amount : r.left, r.currency)}</b></div>}
        <div className="help">{tr('console.billing_page.due_by')}{' '}{r.dueOn}.{r.sentAt ? tr('console.billing_page.sent_to_on', { sentTo: r.sentTo, when: when(r.sentAt) }) : tr('console.billing_page.not_sent_yet')}</div>
        {r.reminders.length > 0 && <div className="help">{tr('console.billing_page.reminders_sent', { list: r.reminders.map((x) => `${STAGE[x.stage] ?? x.stage} (${when(x.at)})`).join(', ') })}</div>}
        {r.dispute && <div className="help" style={{ color: 'var(--warn-i)' }}>{tr('console.billing_page.disputed_note', { note: r.dispute })}</div>}
        {r.status === 'cancelled' && <div className="help">{tr('console.billing_page.cancelled_note', { note: r.cancelNote ?? '' })}</div>}
        {mode === 'pay' && <>
          <div className="two">
            <NumberField label={tr('console.billing_page.amount_paid')} value={f.amount} onChange={(amount) => set({ amount })} min={0} decimals placeholder={tr('console.billing_page.all_that_is_left')} error={err.amount} hint={tr('console.billing_page.amount_paid_hint', { left: fmtMoney(r.left, r.currency) })} />
            <DateField label={tr('console.billing_page.paid_on')} value={f.paidOn} max={schoolToday()} onChange={(v) => set({ paidOn: v })} error={err.paidOn} />
          </div>
          <Field label={tr('console.billing_page.payment_reference')} value={f.reference} onChange={(v) => set({ reference: v })} error={err.reference} maxLength={80} placeholder={tr('console.billing_page.bank_transfer_reference')} />
        </>}
        {(mode === 'cancel' || mode === 'dispute') && <AreaField rows={2} label={mode === 'cancel' ? tr('console.billing_page.why_cancel') : tr('console.billing_page.what_they_dispute')} value={f.note} onChange={(note) => set({ note })} error={err.note} maxLength={300} placeholder={mode === 'cancel' ? tr('console.billing_page.why_cancel_example') : tr('console.billing_page.what_they_dispute_example')} />}
        {err._ && <div className="emsg" role="alert">{err._}</div>}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        <button className="btn" onClick={print}>{tr('console.billing_page.print_or_save')}</button>
        <span className="tgrow">
          {mode ? <>
            <button className="btn" onClick={() => { setMode(null); setErr({}); }}>{tr('console.billing_page.back')}</button>
            {mode === 'pay' && <button className="btn pri" disabled={pay.isPending} onClick={() => pay.mutate()}>{tr('console.billing_page.record_the_payment')}</button>}
            {mode === 'cancel' && <button className="btn dngf" disabled={credit.isPending} onClick={() => credit.mutate()}>{tr('console.billing_page.cancel_the_invoice')}</button>}
            {mode === 'dispute' && <button className="btn pri" disabled={dispute.isPending} onClick={() => dispute.mutate(f.note.trim())}>{tr('console.billing_page.mark_disputed')}</button>}
          </> : can && <>
            {open && <button className="btn" disabled={send.isPending} onClick={() => send.mutate()}>{r.sentAt ? tr('console.billing_page.send_again') : tr('console.billing_page.send_by_email')}</button>}
            {open && !r.dispute && <button className="btn" onClick={() => setMode('dispute')}>{tr('console.billing_page.disputed')}</button>}
            {open && r.dispute && <button className="btn" disabled={dispute.isPending} onClick={() => dispute.mutate(null)}>{tr('console.billing_page.close_the_dispute')}</button>}
            {r.status !== 'cancelled' && !r.payments.length && <button className="btn dng" onClick={() => setMode('cancel')}>{tr('console.billing_page.credit_note')}</button>}
            {r.payments.length > 0 && r.status !== 'cancelled' && <button className="btn" disabled={undo.isPending} onClick={() => confirmFirst({ title: tr('console.billing_page.unpaid_q'), body: tr('console.billing_page.unpaid_q_body'), yes: tr('console.billing_page.unpaid_q_yes'), danger: false }, () => undo.mutate())}>{tr('console.billing_page.take_back_the_last_payment')}</button>}
            {open && <button className="btn pri" onClick={() => setMode('pay')}>{tr('console.billing_page.record_a_payment')}</button>}
          </>}
        </span>
      </div>
    </Dialog>
  );
}
