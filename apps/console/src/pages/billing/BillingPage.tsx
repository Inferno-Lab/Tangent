import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HttpError } from '@tangent/api-client';
import { fmtDate, fmtMoney, schoolToday, type InvoiceRowC } from '@tangent/contracts';
import { AreaField, DateField, EmptyCard, Field, MonthField, NumberField, Select, useShake, EmptyState, EmptyNote, Icon, t as tr, confirmFirst } from '@tangent/web-ui';
import { PRICE_CURRENCY } from '@tangent/config-engine';
import { Page, useToast } from '../../app/Page';
import { useApp } from '../../app/context';
import { count, price, when } from '../../app/format';

const TONE: Record<InvoiceRowC['status'], string> = { draft: '', sent: 'info', part: 'warn', paid: 'ok', overdue: 'bad', cancelled: '' };
const WORDS: Record<InvoiceRowC['status'], string> = { draft: tr('console.billing_page.not_sent'), sent: tr('console.billing_page.sent'), paid: tr('console.billing_page.paid'), overdue: tr('console.billing_page.overdue'), part: tr('console.billing_page.partly_paid'), cancelled: tr('console.billing_page.cancelled') };
const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** One invoice per live school each month: students times the plan's yearly price, divided by twelve, plus modules added on top. */
export function BillingPage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [school, setSchool] = useState(() => new URLSearchParams(window.location.search).get('school') ?? '');
  const [month, setMonth] = useState('');
  const [tab, setTab] = useState('collect');
  const [open, setOpen] = useState('');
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
  const live = (l: InvoiceRowC[]) => l.filter((r) => r.status !== 'cancelled');
  // Invoices in different contract currencies are never added together: one total per currency.
  const sum = (l: InvoiceRowC[], pick: (r: InvoiceRowC) => number = (r) => r.amount) => {
    const by = new Map<string, number>();
    for (const r of l) by.set(r.currency, (by.get(r.currency) ?? 0) + pick(r));
    const parts = [...by].filter(([, v]) => v !== 0).map(([c, v]) => fmtMoney(v, c));
    return parts.length ? parts.join(' + ') : fmtMoney(0, PRICE_CURRENCY);
  };
  // The figures are for the newest month, with all time beside them.
  const shownMonth = all[0]?.period ?? '';
  const inMonth = live(all.filter((r) => r.period === shownMonth));
  const toCollect = live(all).filter((r) => r.left > 0 && r.status !== 'draft');
  const unsent = all.filter((r) => r.status === 'draft');
  const overdue = all.filter((r) => r.status === 'overdue');
  const inList = all.filter((r) => (!school || r.schoolId === school) && (!month || r.period === month));
  const counts = Object.fromEntries(LISTS.map((l) => [l.key, inList.filter(l.has).length]));
  // Opens on what is left to collect; with nothing to collect, on every invoice.
  const list = LISTS.find((l) => l.key === tab && (tab !== 'collect' || counts.collect)) ?? LISTS[0]!;
  const rows = inList.filter(list.has);
  const pick = rows.find((r) => r.id === open) ?? rows[0];
  const months = [...new Set(all.map((r) => r.period))];
  const schools = [...new Map(all.map((r) => [r.schoolId, r.schoolName])).entries()];
  const canWrite = app.can('billing.write');
  const part = (s: InvoiceRowC['status']) => inMonth.filter((r) => r.status === s).length;
  const sent = usageFor(usage.data ?? [], slug);
  return (
    <Page title={tr('console.billing_page.billing')} sub={tr('console.billing_page.one_invoice_per_live_school')} toast={toast} loading={inv.isLoading} error={inv.isError ? { message: (inv.error as Error).message, retry: () => void inv.refetch() } : null}
      actions={canWrite ? (
        <span className="tgrow">
          <MonthField label={tr('console.billing_page.month')} value={period} onChange={setPeriod} />
          <button className="btn pri" onClick={() => gen.mutate()} disabled={gen.isPending || !period}>{tr('console.billing_page.create_months_invoices', { month: monthName(period) })}</button>
        </span>
      ) : undefined}>
      {all.length === 0 ? (
        <div><EmptyState scene="billing" label={tr('console.billing_page.make_this_month_s_invoices')} onAction={canWrite ? () => gen.mutate() : undefined} /></div>
      ) : (
        <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="card deep" style={{ padding: '24px 28px', gap: 20 }}>
            <div className="kpis">
              <div className="kpi"><span className="lbl">{tr('console.billing_page.invoiced_in', { month: monthName(shownMonth) })}</span><b className="num">{sum(inMonth)}</b><small>{tr('console.billing_page.n_invoices_all_time', { n: inMonth.length, all: sum(live(all)) })}</small></div>
              <div className="kpi"><span className="lbl">{tr('console.billing_page.paid')}</span><b className="num">{sum(inMonth, (r) => r.paid)}</b><small>{tr('console.billing_page.paid_full_part', { full: part('paid'), part: part('part') })}</small></div>
              <div className="kpi"><span className="lbl">{tr('console.billing_page.still_to_collect')}</span><b className="num">{sum(toCollect, (r) => r.left)}</b><small>{tr('console.billing_page.n_invoices', { n: toCollect.length })}{overdue.length > 0 && <> · <span className="down">{tr('console.billing_page.n_overdue', { n: overdue.length })}</span></>}</small></div>
              <div className="kpi"><span className="lbl">{tr('console.billing_page.not_sent_yet_lbl')}</span><b className="num">{unsent.length}</b><small>{unsent.length ? tr('console.billing_page.made_send_them') : tr('console.billing_page.every_invoice_sent')}</small></div>
            </div>
            {inMonth.length > 0 && (
              <div className="vc" style={{ gap: 10 }}>
                <div className="bar" style={{ height: 12 }}>{BAR.filter((b) => part(b.s) > 0).map((b) => <i key={b.s} style={{ width: `${(part(b.s) / inMonth.length) * 100}%`, background: b.c }}></i>)}</div>
                <div className="meta" style={{ color: 'var(--on-deep2)' }}>{BAR.map((b) => <span key={b.s}><span className="dot" style={{ '--c': b.c } as React.CSSProperties}></span> {WORDS[b.s]} · {part(b.s)}</span>)}</div>
              </div>
            )}
          </section>

          <div className="split" data-even style={{ '--sc': 'minmax(0,1fr) 460px' } as React.CSSProperties}>
            <section className="card flush">
              <div className="ch" style={{ padding: '16px 20px 12px' }}>
                <nav className="seg wide" aria-label={tr('console.billing_page.invoices_2')}>{LISTS.map((l) => <button key={l.key} type="button" aria-pressed={l.key === list.key} onClick={() => { setTab(l.key); setOpen(''); }}>{tr(`console.billing_page.list_${l.key}`)} <em>{counts[l.key]}</em></button>)}</nav>
              </div>
              {/* The filters on a line of their own: beside five tabs they would wrap under them on most screens. */}
              {(schools.length > 1 || months.length > 1) && <div className="fx" style={{ padding: '0 20px 12px', gap: 10, flexWrap: 'wrap' }}>
                {schools.length > 1 && <Select style={{ width: 180 }} aria-label={tr('console.billing_page.school')} value={school} onChange={(v) => { setSchool(v); setOpen(''); }} options={[{ value: '', label: tr('console.billing_page.every_school') }, ...schools.map(([value, label]) => ({ value, label }))]} />}
                {months.length > 1 && <Select style={{ width: 170 }} aria-label={tr('console.billing_page.month')} value={month} onChange={(v) => { setMonth(v); setOpen(''); }} options={[{ value: '', label: tr('console.billing_page.every_month') }, ...months.map((m) => ({ value: m, label: monthName(m) }))]} />}
              </div>}
              {rows.length === 0 ? <div style={{ padding: '0 20px 20px' }}><EmptyNote icon="search" title={tr('console.billing_page.no_invoice_matches')} body={tr('console.billing_page.try_another_month_or_school')} /></div> : (
                <div className="tscroll"><div style={{ '--cols': 'minmax(0,1.4fr) 110px minmax(0,1fr)', minWidth: 520 } as React.CSSProperties} className={rows.length > 25 ? 'lscroll' : undefined}>
                  <div className="trow h"><span>{tr('console.billing_page.school')}</span><span className="r">{tr('console.billing_page.amount')}</span><span>{tr('console.billing_page.where_it_stands')}</span></div>
                  {rows.map((r, i) => (
                    <button key={r.id} type="button" className={`trow ${r.id === pick?.id ? 'sel' : ''}`} aria-pressed={r.id === pick?.id} onClick={() => { setOpen(r.id); if (window.innerWidth < 900) requestAnimationFrame(() => document.getElementById('invoice')?.scrollIntoView({ block: 'start' })); }}
                      style={{ width: '100%', textAlign: 'start', ...(i === rows.length - 1 ? { borderRadius: '0 0 24px 24px' } : {}) }}>
                      <span style={{ minWidth: 0 }}><b style={{ overflowWrap: 'anywhere' }}>{r.schoolName}</b><small>{monthName(r.period)}</small></span>
                      <b className="r num">{fmtMoney(r.amount, r.currency)}</b>
                      <span className="vc" style={{ gap: 4 }}><span className={`tag xs ${TONE[r.status]}`} style={{ alignSelf: 'flex-start' }}>{r.status === 'overdue' ? tr('console.billing_page.overdue_days', { n: daysLate(r) }) : r.dispute && r.status !== 'paid' ? tr('console.billing_page.disputed') : WORDS[r.status]}</span><small style={{ overflowWrap: 'anywhere' }}>{stands(r)}</small></span>
                    </button>
                  ))}
                </div></div>
              )}
              {rows.length > 0 && rows.length < 6 && <p className="help" style={{ padding: '16px 20px 20px', margin: 0 }}>{tr('console.billing_page.short_list_hint')}</p>}
            </section>
            {pick ? <InvoicePanel key={pick.id} r={pick} can={canWrite} onDone={(m) => { refresh(); say(m); }} /> : <section className="card"><EmptyNote icon="billing" title={tr('console.billing_page.no_invoice_open')} body={tr('console.billing_page.no_invoice_open_body')} /></section>}
          </div>

          <section className="card">
            <div className="ch" style={{ flexWrap: 'wrap' }}><h2>{tr('console.billing_page.messages_each_school_sent')}</h2><small>{tr('console.billing_page.messages_note', { month: sent.month ? monthName(sent.month) : '' })}</small></div>
            {!sent.rows.length ? <EmptyNote icon="send" title={tr('console.billing_page.no_messages_sent_yet')} body={tr('console.billing_page.texts_whatsapp_and_email_each')} /> : (
              <div className="tscroll"><div className="vc" style={{ '--mc': 'minmax(0,220px) minmax(0,1fr) 110px 90px', minWidth: 560 } as React.CSSProperties}>
                <div className="mrow" style={{ minHeight: 28, border: 0, font: '600 12px/16px var(--fb)', color: 'var(--t3)' }}><span>{tr('console.billing_page.school')}</span><span>{tr('console.billing_page.texts_whatsapp_email')}</span><span className="r">{tr('console.billing_page.messages')}</span><span className="r">{tr('console.billing_page.cost')}</span></div>
                {sent.rows.map((s) => (
                  <div key={s.slug} className="mrow">
                    <b style={{ overflowWrap: 'anywhere' }}>{fleet.data?.find((x) => x.slug === s.slug)?.name ?? s.slug}</b>
                    <span className="track" style={{ gap: 2 }} aria-label={tr('console.billing_page.by_channel', { sms: count(s.sms), whatsapp: count(s.whatsapp), email: count(s.email) })}>
                      {s.sms > 0 && <i style={{ width: `${(s.sms / sent.most) * 100}%` }}></i>}{s.whatsapp > 0 && <i style={{ width: `${(s.whatsapp / sent.most) * 100}%`, background: 'var(--ok)' }}></i>}{s.email > 0 && <i style={{ width: `${(s.email / sent.most) * 100}%`, background: 'var(--t3)' }}></i>}
                    </span>
                    <span className="r num">{count(s.total)}</span><span className="r num">{price(s.cost / 100)}</span>
                  </div>
                ))}
              </div></div>
            )}
          </section>
        </div>
      )}
    </Page>
  );
}

/** The lists the invoices are read in, each with what puts an invoice on it. */
const LISTS: { key: string; has: (r: InvoiceRowC) => boolean }[] = [
  { key: 'all', has: () => true },
  { key: 'collect', has: (r) => r.status === 'sent' || r.status === 'part' || r.status === 'overdue' },
  { key: 'unsent', has: (r) => r.status === 'draft' },
  { key: 'paid', has: (r) => r.status === 'paid' },
  { key: 'disputed', has: (r) => !!r.dispute && r.status !== 'paid' && r.status !== 'cancelled' },
];
/** The month's bar: each state and its colour on the deep card. */
const BAR: { s: InvoiceRowC['status']; c: string }[] = [
  { s: 'paid', c: 'var(--ok-d)' }, { s: 'part', c: 'color-mix(in srgb,var(--ok-d) 50%,var(--deep3))' }, { s: 'sent', c: 'var(--bright)' }, { s: 'draft', c: 'var(--deep3)' }, { s: 'overdue', c: 'var(--bad-d)' },
];
const monthName = (p: string) => (/^\d{4}-\d{2}$/.test(p) ? new Date(`${p}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : p);
const daysLate = (r: InvoiceRowC) => Math.max(0, Math.round((Date.parse(schoolToday()) - Date.parse(r.dueOn)) / 86_400_000));
const STAGE_KEY: Record<string, string> = { before3: 'console.billing_page.reminder_before', after3: 'console.billing_page.reminder_after3', after10: 'console.billing_page.reminder_after10', call20: 'console.billing_page.reminder_call' };
/** The small line under an invoice's state: what was last done about it, or what to do. */
function stands(r: InvoiceRowC): string {
  if (r.status === 'cancelled') return r.cancelNote ?? '';
  if (r.status === 'paid') return tr('console.billing_page.paid_on_short', { on: r.paidOn ? fmtDate(r.paidOn) : '' });
  if (r.dispute) return `“${r.dispute}”`;
  if (r.status === 'part') return tr('console.billing_page.paid_of', { paid: fmtMoney(r.paid, r.currency), amount: fmtMoney(r.amount, r.currency) });
  if (r.status === 'draft') return tr('console.billing_page.not_sent_yet_short');
  const last = r.reminders.at(-1);
  if (last) return tr('console.billing_page.last_reminder', { what: tr(STAGE_KEY[last.stage] ?? last.stage), when: when(last.at) });
  return tr('console.billing_page.due', { dueOn: fmtDate(r.dueOn) });
}
/** What each school sent in the newest month, by channel, largest first. */
function usageFor(rows: { schoolSlug: string; channel: string; month: string; count: number; costPaise: number }[], slug?: string) {
  const month = rows.map((t) => t.month).sort().at(-1) ?? '';
  const by = new Map<string, { slug: string; sms: number; whatsapp: number; email: number; total: number; cost: number }>();
  for (const t of rows.filter((x) => x.month === month && (!slug || x.schoolSlug === slug))) {
    const s = by.get(t.schoolSlug) ?? { slug: t.schoolSlug, sms: 0, whatsapp: 0, email: 0, total: 0, cost: 0 };
    if (t.channel === 'sms' || t.channel === 'whatsapp' || t.channel === 'email') s[t.channel] += t.count;
    s.total += t.count;
    s.cost += t.costPaise;
    by.set(t.schoolSlug, s);
  }
  const list = [...by.values()].sort((a, b) => b.total - a.total);
  return { month, rows: list, most: Math.max(1, ...list.map((s) => s.sms + s.whatsapp + s.email)) };
}

/** One invoice: its lines and payments, sending it, recording a payment (or part of one), a credit note, a dispute, and printing. */
function InvoicePanel({ r, can, onDone }: { r: InvoiceRowC; can: boolean; onDone: (m: string) => void }) { const app = useApp();
  const shake = useShake();
  const [mode, setMode] = useState<'pay' | 'cancel' | 'dispute' | null>(null);
  const [f, setF] = useState({ paidOn: schoolToday(), reference: '', amount: '', note: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const finish = (m: string) => { setMode(null); setF({ paidOn: schoolToday(), reference: '', amount: '', note: '' }); onDone(m); };
  const fail = (e: unknown) => { setErr(e instanceof HttpError && Object.keys(e.fields).length ? e.fields : { _: (e as Error).message }); shake.hit(); };
  const set = (patch: Partial<typeof f>) => { setF({ ...f, ...patch }); setErr({}); };
  const send = useMutation({ mutationFn: () => app.api.billing.send(r.id), onSuccess: (x) => finish(tr('console.billing_page.sent_to', { to: x.to })), onError: fail });
  const pay = useMutation({ mutationFn: () => app.api.billing.paid(r.id, { amount: f.amount ? Number(f.amount) : null, paidOn: f.paidOn, reference: f.reference.trim() }), onSuccess: () => finish(tr('console.billing_page.payment_recorded')), onError: fail });
  const undo = useMutation({ mutationFn: () => app.api.billing.unpaid(r.id), onSuccess: () => finish(tr('console.billing_page.payment_taken_back')), onError: fail });
  const credit = useMutation({ mutationFn: () => app.api.billing.cancel(r.id, f.note.trim()), onSuccess: () => finish(tr('console.billing_page.cancelled_with_a_credit_note')), onError: fail });
  const dispute = useMutation({ mutationFn: (note: string | null) => app.api.billing.dispute(r.id, note), onSuccess: (_, note) => finish(note ? tr('console.billing_page.marked_disputed') : tr('console.billing_page.dispute_closed')), onError: fail });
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
  const done = new Set(r.reminders.map((x) => x.stage));
  return (
    <section className="card" id="invoice" style={{ gap: 16 }}>
      <div className="ch" style={{ flexWrap: 'wrap' }}><span className="vc" style={{ gap: 2, minWidth: 0, flex: '1 1 220px' }}><h2 style={{ overflowWrap: 'anywhere' }}>{r.schoolName} · {monthName(r.period)}</h2>
        <small style={{ overflowWrap: 'anywhere' }}>{tr('console.billing_page.due_on_short', { on: fmtDate(r.dueOn) })}{r.sentAt ? ` · ${tr('console.billing_page.sent_to_short', { to: r.sentTo ?? '' })}` : ` · ${tr('console.billing_page.not_sent_yet_short')}`}</small></span>
        <span className={`tag ${TONE[r.status]}`}>{WORDS[r.status]}</span></div>
      <div className="vc">
        {r.lines.map((l) => <div key={l.label} className="vf" style={{ gridTemplateColumns: 'minmax(0,1fr) auto', minHeight: 48 }}><span style={{ font: '500 14px/20px var(--fb)', color: 'var(--t1)' }}>{l.label}</span><b className="num">{fmtMoney(l.amount, r.currency)}</b></div>)}
        {r.payments.map((p) => <div key={p.id} className="vf" style={{ gridTemplateColumns: 'minmax(0,1fr) auto', minHeight: 48 }}><span style={{ font: '500 14px/20px var(--fb)', color: 'var(--t1)' }}>{tr('console.billing_page.paid_on_ref', { on: fmtDate(p.paidOn), ref: p.reference })}<small className="t3" style={{ display: 'block', fontSize: 12 }}>{p.by}</small></span><b className="num" style={{ color: 'var(--ok-i)' }}>−{fmtMoney(p.amount, r.currency)}</b></div>)}
        <div className="vf" style={{ gridTemplateColumns: 'minmax(0,1fr) auto', minHeight: 52, borderTop: '1.5px solid var(--line2)' }}><b style={{ fontSize: 15, color: 'var(--t1)' }}>{r.status === 'paid' || r.status === 'cancelled' ? tr('console.billing_page.total') : r.paid > r.amount ? tr('console.billing_page.paid_more_by') : tr('console.billing_page.left_to_pay')}</b>
          <b className="num" style={{ font: '700 22px/26px var(--fd)' }}>{fmtMoney(r.status === 'paid' || r.status === 'cancelled' ? r.amount : r.paid > r.amount ? r.paid - r.amount : r.left, r.currency)}</b></div>
      </div>
      {r.sentAt && r.status !== 'paid' && r.status !== 'cancelled' && (
        <div className="vc" style={{ gap: 8 }}>
          <span className="lbl">{tr('console.billing_page.reminders')}</span>
          <div className="fx" style={{ gap: 8, flexWrap: 'wrap' }}>{Object.keys(STAGE_KEY).map((s) => <span key={s} className={`tag xs ${done.has(s) ? 'ok' : ''}`}>{done.has(s) && <Icon name="check" />}{tr(STAGE_KEY[s]!)}</span>)}</div>
        </div>
      )}
      {r.dispute && <p className="note-c" style={{ color: 'var(--warn-i)', margin: 0 }}>{tr('console.billing_page.disputed_note', { note: r.dispute })}</p>}
      {r.status === 'cancelled' && <p className="note-c" style={{ margin: 0 }}>{tr('console.billing_page.cancelled_note', { note: r.cancelNote ?? '' })}</p>}
      {mode === 'pay' && <div className="stack">
        <div className="two">
          <NumberField label={tr('console.billing_page.amount_paid')} value={f.amount} onChange={(amount) => set({ amount })} min={0} decimals placeholder={tr('console.billing_page.all_that_is_left')} error={err.amount} hint={tr('console.billing_page.amount_paid_hint', { left: fmtMoney(r.left, r.currency) })} />
          <DateField label={tr('console.billing_page.paid_on')} value={f.paidOn} max={schoolToday()} onChange={(v) => set({ paidOn: v })} error={err.paidOn} />
        </div>
        <Field label={tr('console.billing_page.payment_reference')} value={f.reference} onChange={(v) => set({ reference: v })} error={err.reference} maxLength={80} placeholder={tr('console.billing_page.bank_transfer_reference')} />
      </div>}
      {(mode === 'cancel' || mode === 'dispute') && <AreaField rows={2} label={mode === 'cancel' ? tr('console.billing_page.why_cancel') : tr('console.billing_page.what_they_dispute')} value={f.note} onChange={(note) => set({ note })} error={err.note} maxLength={300} placeholder={mode === 'cancel' ? tr('console.billing_page.why_cancel_example') : tr('console.billing_page.what_they_dispute_example')} />}
      {err._ && <div className="emsg" role="alert">{err._}</div>}
      <div className={`fx ${shake.cls}`} style={{ gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
        {mode ? <>
          {mode === 'pay' && <button className="btn sm pri" disabled={pay.isPending} onClick={() => pay.mutate()}>{tr('console.billing_page.record_the_payment')}</button>}
          {mode === 'cancel' && <button className="btn sm dngf" disabled={credit.isPending} onClick={() => credit.mutate()}>{tr('console.billing_page.cancel_the_invoice')}</button>}
          {mode === 'dispute' && <button className="btn sm pri" disabled={dispute.isPending} onClick={() => dispute.mutate(f.note.trim())}>{tr('console.billing_page.mark_disputed')}</button>}
          <button className="btn sm" onClick={() => { setMode(null); setErr({}); }}>{tr('console.billing_page.back')}</button>
        </> : can && <>
          {open && <button className="btn sm pri" onClick={() => setMode('pay')}>{tr('console.billing_page.record_a_payment')}</button>}
          {open && <button className="btn sm" disabled={send.isPending} onClick={() => send.mutate()}>{r.sentAt ? tr('console.billing_page.send_again') : tr('console.billing_page.send_by_email')}</button>}
          {open && !r.dispute && <button className="btn sm" onClick={() => setMode('dispute')}>{tr('console.billing_page.disputed')}</button>}
          {open && r.dispute && <button className="btn sm" disabled={dispute.isPending} onClick={() => dispute.mutate(null)}>{tr('console.billing_page.close_the_dispute')}</button>}
          {r.status !== 'cancelled' && !r.payments.length && <button className="btn sm dng" onClick={() => setMode('cancel')}>{tr('console.billing_page.credit_note')}</button>}
          {r.payments.length > 0 && r.status !== 'cancelled' && <button className="btn sm" disabled={undo.isPending} onClick={() => confirmFirst({ title: tr('console.billing_page.unpaid_q'), body: tr('console.billing_page.unpaid_q_body'), yes: tr('console.billing_page.unpaid_q_yes'), danger: false }, () => undo.mutate())}>{tr('console.billing_page.take_back_the_last_payment')}</button>}
        </>}
        <span className="sp"></span>
        <button className="btn sm" onClick={print}><Icon name="print" />{tr('console.billing_page.print')}</button>
      </div>
      <p className="note-c" style={{ margin: 0 }}>{tr('console.billing_page.credit_note_help')}</p>
    </section>
  );
}
