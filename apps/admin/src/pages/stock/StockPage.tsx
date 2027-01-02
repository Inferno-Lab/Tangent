import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, fmtMoney, fmtNumber, itemName, listOptions, schoolToday, type ListItem, type StockItem, type StockMove } from '@tangent/contracts';
import { AreaField, Checkbox, DateField, EmptyNote, EmptyState, Field, NumberField, Segmented, SelectField, busyFor, confirmFirst, t, useMore, NotYet } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { AddBtn, StudentPick, stamp, useSetting } from '../../app/kit';
import { Card, Page, useToast } from '../../app/Page';
import { FormDialog, ListRow, useClassFilter, useFind, useHas } from '../../app/parts';
import { usePageTabs } from '../../app/tabs';

type Say = (m: string, tone?: 'ok' | 'bad') => void;
type Open = { do: 'item' | 'count' | 'give'; item: StockItem | null };
const many = (i: { unit: string }, n: number) => (i.unit ? t('admin.stock.n_unit', { n: fmtNumber(n), unit: i.unit }) : fmtNumber(n));

/** Kits, uniforms and books: how many are left, who was given what, and what of it is on their fees. */
export function StockPage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const { tab, tabs } = usePageTabs('/stock');
  const manages = app.user.permissions.includes('stock.manage');
  const items = useQuery({ queryKey: ['stock', 'items'], queryFn: app.api.stock.items });
  const moves = useQuery({ queryKey: ['stock', 'moves'], queryFn: () => app.api.stock.moves(), enabled: tab === 'given' });
  const [open, setOpen] = useState<Open | null>(null);
  const q = tab === 'given' ? moves : items, rows = items.data ?? [], live = rows.filter((i) => i.active);
  const done = (m: string) => { setOpen(null); void qc.invalidateQueries({ queryKey: ['stock'] }); say(m); };
  const give = useHas()('inventory.issue') && manages && live.some((i) => i.left > 0) ? () => setOpen({ do: 'give', item: null }) : undefined;
  return (
    <Page title={t('admin.stock.title')} sub={t('admin.stock.sub')} toast={toast} tabs={tabs} loading={q.isLoading}
      error={q.isError && !q.data ? { message: q.error.message, retry: () => void q.refetch() } : null}
      actions={manages && rows.length ? <>{give && <button className="btn" onClick={give}>{t('admin.stock.give')}</button>}{tab !== 'given' && <AddBtn onClick={() => setOpen({ do: 'item', item: null })}>{t('admin.stock.add_item')}</AddBtn>}</> : undefined}
      overlays={<>
        {open?.do === 'item' && <ItemDialog item={open.item} onClose={() => setOpen(null)} onDone={() => done(t('admin.kit.saved'))} />}
        {open?.do === 'count' && open.item && <CountDialog item={open.item} onClose={() => setOpen(null)} onDone={() => done(t('admin.kit.saved'))} />}
        {open?.do === 'give' && <GiveDialog items={live} first={open.item} onClose={() => setOpen(null)} onDone={(n) => done(t('admin.stock.given_n', { n }))} />}
      </>}>
      {tab === 'given' ? <Given rows={moves.data ?? []} manages={manages} onAdd={give} say={say} />
        : !rows.length ? <EmptyState scene="stock" onAction={manages ? () => setOpen({ do: 'item', item: null }) : undefined} />
          : <Items rows={rows} manages={manages} gives={!!give} open={setOpen} />}
    </Page>
  );
}

function Items({ rows, manages, gives, open }: { rows: StockItem[]; manages: boolean; gives: boolean; open: (o: Open) => void }) {
  const { found, box } = useFind(rows, (i) => [i.name, i.kindName]);
  const [shown, more] = useMore(found, 25);
  return <Card style={{ padding: 0 }}>{box}{shown.map((i) => <ListRow key={i.id} title={i.name} sub={[i.kindName, i.price > 0 && fmtMoney(i.price), i.given > 0 && t('admin.stock.given_out', { n: i.given })]}>
    {!i.active && <span className="chip">{t('admin.stock.not_used')}</span>}
    <span className={`chip ${i.low ? 'c' : 'g'}`}>{t('admin.stock.left', { n: many(i, i.left) })}</span>
    {manages && <>{gives && i.active && i.left > 0 && <button className="btn sm" onClick={() => open({ do: 'give', item: i })}>{t('admin.stock.give')}</button>}
      <button className="btn sm" onClick={() => open({ do: 'count', item: i })}>{t('admin.stock.count')}</button><button className="btn sm" onClick={() => open({ do: 'item', item: i })}>{t('admin.kit.edit')}</button></>}
  </ListRow>)}{more}</Card>;
}

function ItemDialog({ item, onClose, onDone }: { item: StockItem | null; onClose: () => void; onDone: () => void }) { const app = useApp();
  const kinds = listOptions(useSetting<ListItem[]>('inventory.kinds', []), item?.kind);
  const [f, setF] = useState({ name: item?.name ?? '', kind: item?.kind ?? kinds[0]?.key ?? '', unit: item?.unit ?? '', price: item?.price ? String(item.price) : '', lowAt: item?.lowAt ? String(item.lowAt) : '', active: item?.active ?? true });
  return <FormDialog title={item ? item.name : t('admin.stock.add_item')} form={f} ready={!!f.name.trim()} label={t('admin.kit.save')} onClose={onClose} onDone={onDone} run={() => app.api.stock.saveItem({ ...f, price: Number(f.price) || 0, lowAt: Number(f.lowAt) || 0 }, item?.id)}>
    {(err) => <><Field label={t('admin.stock.item')} placeholder={t('admin.stock.item_example')} maxLength={120} value={f.name} error={err.name} onChange={(name) => setF({ ...f, name })} />
      <div className="two">{kinds.length > 0 && <SelectField label={t('admin.stock.kind')} value={f.kind} error={err.kind} onChange={(kind) => setF({ ...f, kind })} options={kinds.map((k) => ({ value: k.key, label: itemName(k) }))} />}
        <Field label={t('admin.stock.unit')} placeholder={t('admin.stock.unit_example')} maxLength={20} value={f.unit} error={err.unit} onChange={(unit) => setF({ ...f, unit })} />
        <NumberField label={t('admin.stock.price')} value={f.price} error={err.price} onChange={(price) => setF({ ...f, price })} decimals min={0} max={1000000} />
        <NumberField label={t('admin.stock.low_at')} hint={t('admin.stock.low_help')} value={f.lowAt} error={err.lowAt} onChange={(lowAt) => setF({ ...f, lowAt })} min={0} max={100000} /></div>
      {item && <Checkbox label={t('admin.stock.in_use')} checked={f.active} onChange={(active) => setF({ ...f, active })} />}</>}
  </FormDialog>;
}

/** What came in, or what is gone (lost, broken): never more than is there. */
function CountDialog({ item, onClose, onDone }: { item: StockItem; onClose: () => void; onDone: () => void }) { const app = useApp();
  const [f, setF] = useState({ way: 'in' as 'in' | 'out', qty: '', note: '' });
  return <FormDialog title={t('admin.stock.count')} tag={{ text: `${item.name} · ${t('admin.stock.left', { n: many(item, item.left) })}`, tone: 'v' }} width={460} form={f} ready={Number(f.qty) > 0} label={t('admin.kit.save')} onClose={onClose} onDone={onDone}
    run={() => app.api.stock.count({ itemId: item.id, qty: f.way === 'in' ? Number(f.qty) : -Number(f.qty), note: f.note })}>
    {(err) => <><Segmented label={t('admin.stock.count')} value={f.way} onChange={(way) => setF({ ...f, way })} options={[{ value: 'in', label: t('admin.stock.came_in') }, { value: 'out', label: t('admin.stock.gone') }]} />
      <NumberField label={t('admin.stock.how_many')} value={f.qty} error={err.qty} onChange={(qty) => setF({ ...f, qty })} min={1} max={f.way === 'in' ? 100000 : item.left} />
      <AreaField label={t('admin.kit.note_optional')} placeholder={f.way === 'in' ? t('admin.stock.in_example') : t('admin.stock.out_example')} rows={2} maxLength={200} value={f.note} error={err.note} onChange={(note) => setF({ ...f, note })} /></>}
  </FormDialog>;
}

/** To one child or a whole class; a price can go on their fees. */
function GiveDialog({ items, first, onClose, onDone }: { items: StockItem[]; first: StockItem | null; onClose: () => void; onDone: (n: number) => void }) { const app = useApp();
  const fees = useHas()('fees');
  const cls = useClassFilter();
  const there = items.filter((i) => i.left > 0);
  const [f, setF] = useState({ itemId: first?.id ?? there[0]?.id ?? '', to: 'one' as 'one' | 'class', who: null as { id: string; name: string; className: string } | null, off: [] as string[], qty: '1', charge: true, dueOn: addDays(schoolToday(), 7), note: '' });
  const kids = useQuery({ queryKey: ['class-students', cls.classId], queryFn: () => app.api.students.list({ classId: cls.classId, limit: 100, sort: 'name' }), enabled: f.to === 'class' && !!cls.classId });
  const item = items.find((i) => i.id === f.itemId), all = kids.data?.items ?? [];
  const ids = f.to === 'one' ? (f.who ? [f.who.id] : []) : all.filter((s) => !f.off.includes(s.id)).map((s) => s.id);
  const paid = fees && !!item?.price, need = ids.length * (Number(f.qty) || 0);
  return <FormDialog title={t('admin.stock.give')} width={600} form={f} ready={!!item && ids.length > 0 && Number(f.qty) > 0} label={t('admin.stock.give_n', { n: ids.length })} onClose={onClose} onDone={(r) => onDone(r.given)}
    run={() => app.api.stock.give({ itemId: f.itemId, studentIds: ids, qty: Number(f.qty), charge: paid && f.charge, dueOn: paid && f.charge ? f.dueOn : null, note: f.note })}>
    {(err) => <><div className="two"><SelectField label={t('admin.stock.item')} value={f.itemId} error={err.itemId} onChange={(itemId) => setF({ ...f, itemId })} options={there.map((i) => ({ value: i.id, label: `${i.name} · ${t('admin.stock.left', { n: many(i, i.left) })}` }))} />
        <NumberField label={t('admin.stock.each')} value={f.qty} error={err.qty} onChange={(qty) => setF({ ...f, qty })} min={1} max={100} /></div>
      <Segmented label={t('admin.stock.who')} value={f.to} onChange={(to) => setF({ ...f, to })} options={[{ value: 'one', label: t('admin.stock.one_child') }, { value: 'class', label: t('admin.stock.a_class') }]} />
      {f.to === 'one' ? <StudentPick label={t('admin.kit.child')} value={f.who} error={err.studentIds} onChange={(who) => setF({ ...f, who })} /> : <>
        <SelectField label={t('admin.kit.class')} value={cls.classId} onChange={(id) => { cls.choose(id); setF({ ...f, off: [] }); }} options={cls.classes.map((c) => ({ value: c.id, label: c.name }))} />
        {cls.error ? <NotYet q={{ error: new Error(cls.error.message), refetch: cls.error.retry }} /> : !kids.data && (cls.classId || cls.loading) ? <NotYet q={kids} rows={3} /> : !all.length ? <EmptyNote icon="students" title={t('admin.health.no_children')} />
          : <div className="lscroll" style={{ maxHeight: 220 }}>{all.map((s) => <div key={s.id} style={{ padding: '6px 0' }}><Checkbox label={s.name} checked={!f.off.includes(s.id)} onChange={(on) => setF({ ...f, off: on ? f.off.filter((x) => x !== s.id) : [...f.off, s.id] })} /></div>)}</div>}</>}
      {item && need > item.left && <p className="help" role="alert">{t('admin.stock.not_enough', { need: fmtNumber(need), left: many(item, item.left) })}</p>}
      {paid && <><Checkbox label={t('admin.stock.charge', { amount: fmtMoney(item!.price * (Number(f.qty) || 0)) })} checked={f.charge} onChange={(charge) => setF({ ...f, charge })} />
        {f.charge && <DateField label={t('admin.kit.due_on')} value={f.dueOn} min={schoolToday()} error={err.dueOn} onChange={(dueOn) => dueOn && setF({ ...f, dueOn })} />}</>}
      <AreaField label={t('admin.kit.note_optional')} placeholder={t('admin.stock.give_example')} rows={2} maxLength={200} value={f.note} error={err.note} onChange={(note) => setF({ ...f, note })} /></>}
  </FormDialog>;
}

function Given({ rows, manages, onAdd, say }: { rows: StockMove[]; manages: boolean; onAdd?: () => void; say: Say }) { const app = useApp();
  const qc = useQueryClient();
  const { found, box } = useFind(rows, (m) => [m.student, m.className, m.itemName]);
  const [shown, more] = useMore(found, 25);
  const back = useMutation({ mutationFn: (id: string) => app.api.stock.takeBack(id), onSuccess: (r) => { void qc.invalidateQueries({ queryKey: ['stock'] }); say(r.stillCharged ? t('admin.stock.back_still_charged') : t('admin.stock.back_done')); }, onError: (e) => say(e.message, 'bad') });
  if (!rows.length) return <EmptyState scene="given" onAction={onAdd} />;
  return <Card style={{ padding: 0 }}>{box}{shown.map((m) => { const given = m.qty < 0 && !!m.student;
    return <ListRow key={m.id} title={given ? `${m.student} · ${m.itemName}` : m.itemName} sub={[m.className, stamp(m.at), m.by, m.note]}>
      <span className="chip">{given ? t('admin.stock.gave', { n: -m.qty }) : m.qty > 0 ? t('admin.stock.in_n', { n: m.qty }) : t('admin.stock.out_n', { n: -m.qty })}</span>
      {m.charged > 0 && <span className={`chip ${m.paid ? 'g' : 'a'}`}>{m.paid ? t('admin.stock.paid', { amount: fmtMoney(m.charged) }) : t('admin.stock.on_fees', { amount: fmtMoney(m.charged) })}</span>}
      {m.back ? <span className="chip">{t('admin.stock.came_back')}</span> : given && manages && <button className="btn sm" disabled={busyFor(back, m.id)} onClick={() => confirmFirst({ title: t('admin.stock.back_q'), body: `${m.student} · ${m.itemName}`, yes: t('admin.stock.back'), danger: false }, () => back.mutate(m.id))}>{t('admin.stock.back')}</button>}
    </ListRow>; })}{more}</Card>;
}
