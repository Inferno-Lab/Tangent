import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fmtDate, itemName, listOptions, schoolToday, type CommitteeMeeting, type CommitteeMember, type CommitteePage, type ListItem } from '@tangent/contracts';
import { AreaField, Checkbox, DateField, EmptyNote, EmptyState, Field, PhoneField, SelectField, TimeField, busyFor, confirmFirst, t, useMore } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { AddBtn, Attach, useCountry, useSetting } from '../../app/kit';
import { Card, Page, useToast } from '../../app/Page';
import { FileChips, FormDialog, ListRow, filesOnto } from '../../app/parts';

type Say = (m: string, tone?: 'ok' | 'bad') => void;
const SIDE = () => ({ parent: t('admin.committee.parent'), staff: t('admin.committee.staff'), other: t('admin.committee.other') });

/** The parent committee: who is on it, whether it is made up as the school's rule asks, and every meeting with what was decided. */
export function Committee({ tabs }: { tabs: ReactNode }) { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const manages = app.user.permissions.includes('meetings.manage');
  const q = useQuery({ queryKey: ['committee'], queryFn: app.api.committee.page });
  const [member, setMember] = useState<CommitteeMember | 'new' | null>(null);
  const [meeting, setMeeting] = useState<CommitteeMeeting | 'new' | null>(null);
  const done = (r: CommitteePage) => { qc.setQueryData(['committee'], r); setMember(null); setMeeting(null); say(t('admin.kit.saved')); };
  const d = q.data, today = schoolToday();
  const now = d?.members.filter((m) => m.from <= today && (!m.to || m.to >= today)) ?? [];
  const short = d ? [d.mix.parents < d.mix.needParents && t('admin.committee.need_parents', { n: d.mix.parents, need: d.mix.needParents }), d.mix.women < d.mix.needWomen && t('admin.committee.need_women', { n: d.mix.women, need: d.mix.needWomen })].filter(Boolean) : [];
  return (
    <Page title={t('admin.meetings.meetings')} sub={t('admin.committee.sub')} tabs={tabs} toast={toast} loading={q.isLoading} error={q.isError && !d ? { message: q.error.message, retry: () => void q.refetch() } : null}
      actions={manages && d?.members.length ? <><button className="btn" onClick={() => setMember('new')}>{t('admin.committee.add_member')}</button><AddBtn onClick={() => setMeeting('new')}>{t('admin.committee.add_meeting')}</AddBtn></> : undefined}
      overlays={<>
        {member && <MemberDialog member={member === 'new' ? null : member} onClose={() => setMember(null)} onDone={done} />}
        {meeting && <MeetingDialog meeting={meeting === 'new' ? null : meeting} members={d?.members ?? []} onClose={() => setMeeting(null)} onDone={done} />}
      </>}>
      {!d?.members.length ? <EmptyState scene="committee" onAction={manages ? () => setMember('new') : undefined} /> : <>
        {(short.length > 0 || (d.dueOn && d.dueOn <= today)) && <Card><div className="tgrow">{short.map((s) => <span key={String(s)} className="chip a">{s}</span>)}{d.dueOn && d.dueOn <= today && <span className="chip a">{t('admin.committee.meeting_due')}</span>}</div></Card>}
        <Members rows={d.members} now={now} manages={manages} onEdit={setMember} say={say} />
        <Meetings rows={d.meetings} dueOn={d.dueOn} of={now.length} manages={manages} onAdd={() => setMeeting('new')} onEdit={setMeeting} say={say} />
      </>}
    </Page>
  );
}

function Members({ rows, now, manages, onEdit, say }: { rows: CommitteeMember[]; now: CommitteeMember[]; manages: boolean; onEdit: (m: CommitteeMember) => void; say: Say }) { const app = useApp();
  const qc = useQueryClient();
  const remove = useMutation({ mutationFn: (id: string) => app.api.committee.removeMember(id), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['committee'] }); say(t('admin.kit.removed')); }, onError: (e) => say(e.message, 'bad') });
  const [shown, more] = useMore(rows, 20);
  return <Card style={{ padding: 0 }} title={t('admin.committee.members')} chip={<span className="chip">{now.length}</span>}>{shown.map((m) => <ListRow key={m.id} title={m.name} sub={[m.roleName, SIDE()[m.side], m.phone, t('admin.committee.since', { date: fmtDate(m.from, 'dayYear') })]}>
    {!now.includes(m) && <span className="chip">{m.to && m.to < schoolToday() ? t('admin.committee.until', { date: fmtDate(m.to, 'dayYear') }) : t('admin.committee.not_yet')}</span>}
    {manages && <><button className="btn sm" onClick={() => onEdit(m)}>{t('admin.kit.edit')}</button><button className="btn sm" disabled={busyFor(remove, m.id)} onClick={() => confirmFirst({ title: t('admin.committee.remove_q'), body: m.name, yes: t('admin.kit.remove') }, () => remove.mutate(m.id))}>{t('admin.kit.remove')}</button></>}
  </ListRow>)}{more}</Card>;
}

function Meetings({ rows, dueOn, of, manages, onAdd, onEdit, say }: { rows: CommitteeMeeting[]; dueOn: string | null; of: number; manages: boolean; onAdd: () => void; onEdit: (m: CommitteeMeeting) => void; say: Say }) { const app = useApp();
  const qc = useQueryClient();
  const remove = useMutation({ mutationFn: (id: string) => app.api.committee.removeMeeting(id), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['committee'] }); say(t('admin.kit.removed')); }, onError: (e) => say(e.message, 'bad') });
  const [shown, more] = useMore(rows, 10);
  return <Card style={{ padding: 0 }} title={t('admin.committee.meetings')} chip={dueOn && dueOn > schoolToday() ? <span className="chip">{t('admin.committee.next_by', { date: fmtDate(dueOn, 'dayYear') })}</span> : undefined}>
    {!rows.length ? <div style={{ padding: 20 }}><EmptyNote icon="meetings" title={t('admin.committee.no_meetings')} body={t('admin.committee.no_meetings_body')} action={manages ? <button className="btn sm" onClick={onAdd}>{t('admin.committee.add_meeting')}</button> : undefined} /></div>
      : shown.map((m) => <ListRow key={m.id} title={fmtDate(m.on, 'long')} sub={[m.at, m.place]} note={[m.agenda, m.minutes].filter(Boolean).join('\n\n')}>
        <FileChips files={m.files} onError={(x) => say(x, 'bad')} />
        <span className={`chip ${m.on > schoolToday() ? 'v' : m.came.length ? 'g' : 'a'}`}>{m.on > schoolToday() ? t('admin.committee.planned') : m.came.length ? t('admin.committee.came_n', { n: m.came.length, of: Math.max(of, m.came.length) }) : t('admin.committee.not_recorded')}</span>
        {manages && <><button className="btn sm" onClick={() => onEdit(m)}>{t('admin.kit.edit')}</button><button className="btn sm" disabled={busyFor(remove, m.id)} onClick={() => confirmFirst({ title: t('admin.committee.remove_meeting_q'), body: fmtDate(m.on, 'long'), yes: t('admin.kit.remove') }, () => remove.mutate(m.id))}>{t('admin.kit.remove')}</button></>}
      </ListRow>)}{more}</Card>;
}

function MemberDialog({ member, onClose, onDone }: { member: CommitteeMember | null; onClose: () => void; onDone: (r: CommitteePage) => void }) { const app = useApp();
  const roles = listOptions(useSetting<ListItem[]>('ptm.committeeRoles', []), member?.role), country = useCountry();
  const [f, setF] = useState({ name: member?.name ?? '', role: member?.role ?? '', side: member?.side ?? 'parent' as const, woman: member?.woman ?? false, phone: member?.phone ?? '', from: member?.from ?? schoolToday(), to: member?.to ?? '' });
  return <FormDialog title={member ? member.name : t('admin.committee.add_member')} form={f} ready={f.name.trim().length > 1} label={t('admin.kit.save')} onClose={onClose} onDone={onDone} run={() => app.api.committee.saveMember({ ...f, to: f.to || null }, member?.id)}>
    {(err) => <><Field label={t('admin.committee.name')} placeholder={t('admin.committee.name_example')} maxLength={120} value={f.name} error={err.name} onChange={(name) => setF({ ...f, name })} />
      <div className="two"><SelectField label={t('admin.committee.is_a')} value={f.side} error={err.side} onChange={(side) => setF({ ...f, side: side as CommitteeMember['side'] })} options={Object.entries(SIDE()).map(([value, label]) => ({ value, label }))} />
        <SelectField label={t('admin.committee.role')} value={f.role} error={err.role} onChange={(role) => setF({ ...f, role })} options={[{ value: '', label: t('admin.committee.member') }, ...roles.map((r) => ({ value: r.key, label: itemName(r) }))]} />
        <DateField label={t('admin.kit.from')} value={f.from} error={err.from} onChange={(from) => from && setF({ ...f, from })} /><DateField label={t('admin.committee.to_optional')} value={f.to} error={err.to} onChange={(to) => setF({ ...f, to })} /></div>
      <PhoneField label={t('admin.committee.phone')} country={country} value={f.phone} error={err.phone} onChange={(phone) => setF({ ...f, phone })} />
      {f.side === 'parent' && <Checkbox label={t('admin.committee.mother')} checked={f.woman} onChange={(woman) => setF({ ...f, woman })} />}</>}
  </FormDialog>;
}

function MeetingDialog({ meeting, members, onClose, onDone }: { meeting: CommitteeMeeting | null; members: CommitteeMember[]; onClose: () => void; onDone: (r: CommitteePage) => void }) { const app = useApp();
  const [f, setF] = useState({ on: meeting?.on ?? schoolToday(), at: meeting?.at ?? '', place: meeting?.place ?? '', agenda: meeting?.agenda ?? '', minutes: meeting?.minutes ?? '', came: meeting?.came ?? [], files: meeting?.files ?? [], add: [] as File[], tell: false });
  const held = f.on <= schoolToday(), who = members.filter((m) => f.came.includes(m.id) || (m.from <= f.on && (!m.to || m.to >= f.on)));
  return <FormDialog title={meeting ? fmtDate(meeting.on, 'long') : t('admin.committee.add_meeting')} width={600} form={f} label={f.tell ? t('admin.committee.save_and_tell') : t('admin.kit.save')} onClose={onClose} onDone={onDone}
    run={async () => app.api.committee.saveMeeting({ on: f.on, at: f.at || null, place: f.place, agenda: f.agenda, minutes: f.minutes, came: held ? f.came : [], tell: f.tell, fileIds: await filesOnto(app, 'committee_paper', 'committee', f.files.map((x) => x.id), f.add) }, meeting?.id)}>
    {(err) => <><div className="two"><DateField label={t('admin.kit.day')} value={f.on} error={err.on} onChange={(on) => on && setF({ ...f, on, tell: on >= schoolToday() && f.tell })} /><TimeField label={t('admin.kit.time')} value={f.at} error={err.at} onChange={(at) => setF({ ...f, at })} /></div>
      <Field label={t('admin.committee.place')} placeholder={t('admin.committee.place_example')} maxLength={120} value={f.place} error={err.place} onChange={(place) => setF({ ...f, place })} />
      <AreaField label={t('admin.committee.agenda')} placeholder={t('admin.committee.agenda_example')} rows={3} maxLength={2000} value={f.agenda} error={err.agenda} onChange={(agenda) => setF({ ...f, agenda })} />
      {held && <><div className="fld" role="group" aria-label={t('admin.committee.who_came')}><label>{t('admin.committee.who_came')}</label><div className="tgrow">{who.map((m) => <Checkbox key={m.id} label={m.name} checked={f.came.includes(m.id)} onChange={(on) => setF({ ...f, came: on ? [...f.came, m.id] : f.came.filter((x) => x !== m.id) })} />)}</div></div>
        <AreaField label={t('admin.committee.decided')} placeholder={t('admin.committee.decided_example')} rows={5} maxLength={8000} value={f.minutes} error={err.minutes} onChange={(minutes) => setF({ ...f, minutes })} /></>}
      <FileChips files={f.files} onRemove={(id) => setF({ ...f, files: f.files.filter((x) => x.id !== id) })} />
      <Attach files={f.add} max={Math.max(0, 5 - f.files.length)} onChange={(add) => setF({ ...f, add })} />
      {f.on >= schoolToday() && <Checkbox label={t('admin.committee.tell')} checked={f.tell} onChange={(tell) => setF({ ...f, tell })} />}</>}
  </FormDialog>;
}
