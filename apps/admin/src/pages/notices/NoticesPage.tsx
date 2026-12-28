import { useState, type CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, fmtNumber, itemName, schoolToday, tx, type Category, type NoticeRow } from '@tangent/contracts';
import { Checkbox, DateField, Dialog, EmptyNote, Field, Segmented, Select, SelectField, Skeleton, TimeField, TypeInField, useShake, Icon, EmptyState, t, tintFor, currentLanguage, FormError, problem } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { useShellChrome } from '../../app/Layout';
import { Page, useToast } from '../../app/Page';
import { Attach, useGrades, useSetting, MediaDialog, Photo, uploadAhead } from '../../app/kit';
import { usePageTabs } from '../../app/tabs';
import { fmtDate, schoolInstant, schoolNow, type NoticeTargets } from '@tangent/contracts';

const LABEL: Record<NoticeRow['status'], string> = { draft: t('admin.notices_page.draft'), pending: t('admin.notices_page.waiting_for_approval'), scheduled: t('admin.notices_page.scheduled'), published: t('admin.notices_page.sent') };
const AUDIENCE: Record<string, string> = { everyone: t('admin.notices_page.everyone'), parents: t('admin.notices_page.parents'), students: t('admin.notices_page.students'), staff: t('admin.notices_page.staff'), class: t('admin.notices_page.one_class') };
const isPhoto = (f: { mime: string }) => f.mime.startsWith('image/');
const when = (iso: string | null) => (iso ? fmtDate(iso, 'stamp') : '');

/**
 * What the school tells families, students and staff: written here or by teachers in the app, sent now or at a set time,
 * approved where the school asks, corrected or taken down later. Each sent notice shows how many opened it and, when it asked,
 * who has not acknowledged it yet.
 */
type Show = 'all' | 'published' | 'scheduled' | 'draft' | 'pending';
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
/** The first two sentences of a notice, for the list: the whole of it shows when it is opened. */
const lead = (body: string) => body.split(/\n/)[0]!.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ');

export function NoticesPage() {
  const { tabs } = usePageTabs('/notices');
  const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const [dlg, setDlg] = useState<{ kind: 'new' } | { kind: 'edit'; n: NoticeRow } | { kind: 'down'; n: NoticeRow } | { kind: 'acks'; n: NoticeRow } | null>(() =>
    new URLSearchParams(window.location.search).get('new') ? { kind: 'new' } : null);
  const [show, setShow] = useState<Show>('all');
  const [find, setFind] = useState('');
  const [kind, setKind] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [allClasses, setAllClasses] = useState(false);
  const [photo, setPhoto] = useState<{ id: string; name: string } | null>(null);
  const list = useQuery({ queryKey: ['notices'], queryFn: app.api.notices.list });
  const cats = useSetting<Category[]>('notices.categories', []);
  const rows = list.data ?? [];
  const canWrite = app.user.permissions.includes('notices.write');
  const canPin = app.user.permissions.includes('notices.pin');
  const mayChange = (n: NoticeRow) => canWrite && (n.authorId === app.user.id || app.user.permissions.includes('notices.publish'));
  const done = (msg: string) => { setDlg(null); void qc.invalidateQueries({ predicate: (q) => ['notices', 'dashboard', 'shell', 'notice-classes'].includes(String(q.queryKey[0])) }); say(msg); };
  const words = find.trim().toLowerCase();
  const shown = rows.filter((n) => (show === 'all' || n.status === show) && (!kind || n.category === kind) && (!words || `${n.number ?? ''} ${n.title} ${n.body}`.toLowerCase().includes(words)));
  const n = shown.find((x) => x.id === picked) ?? shown[0];
  const byClass = useQuery({ queryKey: ['notice-classes', n?.id], queryFn: () => app.api.notices.byClass(n!.id), enabled: n?.status === 'published' && n.audience !== 'staff' && n.audience !== 'students' });
  const pin = useMutation({
    mutationFn: (x: NoticeRow) => app.api.notices.update(x.id, { title: x.title, body: x.body, audience: x.audience as 'everyone', classId: x.classId ?? undefined, category: x.category, pinned: !x.pinned, needsAck: x.needsAck, publish: true, publishAt: null, fileIds: [], targets: x.targets, tellAgain: false }),
    onSuccess: (x) => done(x.pinned ? t('admin.notices_page.pinned_to_the_top') : t('admin.notices_page.unpinned')), onError: (e) => say((e as Error).message, 'bad'),
  });
  // The list in groups: pinned first, then this week, then month by month.
  const weekAgo = addDays(schoolToday(), -6);
  const groupOf = (x: NoticeRow) => {
    if (x.pinned) return t('admin.notices_page.pinned');
    const day = (x.publishedAt ?? x.publishAt ?? x.createdAt).slice(0, 10);
    return day >= weekAgo ? t('admin.notices_page.this_week') : fmtDate(day, 'month');
  };
  const groups = [...new Set(shown.map(groupOf))].map((g) => ({ name: g, rows: shown.filter((x) => groupOf(x) === g) }));
  const count = (st: NoticeRow['status']) => rows.filter((x) => x.status === st).length || undefined;
  const catOf = (x: NoticeRow) => cats.find((c) => c.key === x.category);
  const tint = (name: string) => { const c = tintFor(name); return { background: c.bg, color: c.fg }; };
  const whom = (x: NoticeRow) => (x.audience === 'class' ? t('admin.notices_page.class', { p0: x.className ?? '' }) : AUDIENCE[x.audience] ?? x.audience);
  const state = (x: NoticeRow) => x.status === 'published' ? <small className="num">{t('admin.notices_page.n_of_m_opened', { read: fmtNumber(x.reach.read), of: fmtNumber(x.reach.audience) })}</small>
    : x.status === 'scheduled' ? <span className="tag xs info">{t('admin.notices_page.later_at', { when: when(x.publishAt) })}</span>
    : x.status === 'pending' ? <span className="tag xs warn">{LABEL.pending}</span> : <span className="tag xs">{LABEL.draft}</span>;
  const classes = byClass.data ?? [];
  const classRows = allClasses ? classes : [...classes].sort((a, b) => pct(b.read, b.families) - pct(a.read, a.families)).filter((_, i, all) => i < 4 || i === all.length - 1);
  const left = n ? n.reach.audience - n.reach.acked : 0;
  return (
    <Page title={t('admin.notices_page.notices')} sub={t('admin.notices_page.what_the_school_tells_families')} tabs={tabs} toast={toast} loading={list.isLoading}
      error={list.isError && !list.data ? { message: (list.error as Error).message, retry: () => void list.refetch() } : null}
      actions={canWrite ? <button className="btn pri" onClick={() => setDlg({ kind: 'new' })}><Icon name="plus" />{t('admin.notices_page.new_notice')}</button> : undefined}
      overlays={<>
        {photo && <MediaDialog id={photo.id} name={photo.name} video={false} onClose={() => setPhoto(null)} />}
        {(dlg?.kind === 'new' || dlg?.kind === 'edit') && <Compose n={dlg.kind === 'edit' ? dlg.n : undefined} onClose={() => setDlg(null)} onDone={done} />}
        {dlg?.kind === 'down' && <TakeDown n={dlg.n} onClose={() => setDlg(null)} onDone={done} />}
        {dlg?.kind === 'acks' && <NotAcked n={dlg.n} onClose={() => setDlg(null)} say={say} />}
      </>}>
      {rows.length === 0 ? (
        <div><EmptyState scene="notices" onAction={canWrite ? () => setDlg({ kind: 'new' }) : undefined} /></div>
      ) : (
        <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="split" style={{ '--sc': '480px minmax(0,1fr)', alignItems: 'stretch' } as CSSProperties}>
            <section className="card" style={{ padding: 16, gap: 12 }}>
              <Segmented label={t('admin.notices_page.show')} value={show} onChange={(v) => { setShow(v); setPicked(null); }} options={[
                { value: 'all', label: t('admin.notices_page.all'), count: rows.length },
                { value: 'published', label: t('admin.notices_page.sent') },
                { value: 'scheduled', label: t('admin.notices_page.later'), count: count('scheduled') },
                { value: 'draft', label: t('admin.notices_page.drafts'), count: count('draft') },
                { value: 'pending', label: t('admin.notices_page.waiting'), count: count('pending'), countTone: 'a' },
              ]} />
              <div className="fbar">
                <div style={{ flex: 1, minWidth: 0 }}><Field label="" icon="search" type="search" aria-label={t('admin.notices_page.find')} placeholder={t('admin.notices_page.find_a_notice')} value={find} onChange={setFind} /></div>
                <Select style={{ width: 150 }} aria-label={t('admin.notices_page.category')} value={kind} onChange={setKind} options={[{ value: '', label: t('admin.notices_page.every_kind') }, ...cats.map((c) => ({ value: c.key, label: c.name }))]} />
              </div>
              {!shown.length ? <EmptyNote icon="search" title={t('admin.notices_page.nothing_matches')} body={t('admin.notices_page.nothing_matches_body')} /> : (
                <div className="vc lscroll" style={{ flex: '1 1 300px', minHeight: 240, maxHeight: 'none', gap: 2 }}>
                  {groups.map((g) => (
                    <div key={g.name} className="vc" style={{ gap: 2 }}>
                      <div className="gh">{g.name === t('admin.notices_page.pinned') && <Icon name="pin" size={14} />}<span>{g.name}</span></div>
                      {g.rows.map((x) => (
                        <div key={x.id} className={`li ${n?.id === x.id ? 'on' : ''}`} role="button" tabIndex={0} aria-current={n?.id === x.id || undefined} style={{ cursor: 'pointer' }}
                          onClick={() => setPicked(x.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(x.id); } }}>
                          <span className="grow"><b style={{ overflowWrap: 'anywhere' }}>{x.title}</b><small style={{ overflowWrap: 'anywhere' }}>{lead(x.body)}</small>
                            <span className="fx" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                              {catOf(x) && <span className="tag xs" style={tint(catOf(x)!.name)}>{catOf(x)!.name}</span>}
                              {x.number && <span className="tag xs">{x.number}</span>}
                              <span className="tag xs">{whom(x)}</span><span className="sp"></span>{state(x)}
                            </span></span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {n ? (
              <div className="vc" style={{ gap: 20 }}>
                <section className="card" style={{ gap: 18 }}>
                  <div className="fx" style={{ gap: 10, flexWrap: 'wrap' }}>
                    <span className={`tag ${n.status === 'published' ? 'ok' : n.status === 'pending' ? 'warn' : n.status === 'scheduled' ? 'info' : ''}`}>{n.status === 'published' && <Icon name="check" size={14} />}{LABEL[n.status]}</span>
                    {catOf(n) && <span className="tag" style={tint(catOf(n)!.name)}>{catOf(n)!.name}</span>}
                    {n.number && <span className="tag">{n.number}</span>}
                    <span className="tag">{whom(n)}</span>
                    <span className="fx" style={{ gap: 8, flexWrap: 'wrap', marginInlineStart: 'auto' }}>
                    {canPin && n.status === 'published' && <button className="btn sm" disabled={pin.isPending} onClick={() => pin.mutate(n)}><Icon name="pin" size={16} />{n.pinned ? t('admin.notices_page.unpin') : t('admin.notices_page.pin')}</button>}
                    {mayChange(n) && <button className="btn sm" onClick={() => setDlg({ kind: 'edit', n })}>{n.status === 'published' ? t('admin.notices_page.correct') : t('admin.notices_page.change')}</button>}
                    {mayChange(n) && <button className="btn sm" onClick={() => setDlg({ kind: 'down', n })}>{n.status === 'published' ? t('admin.notices_page.take_down') : t('admin.notices_page.delete')}</button>}
                    </span>
                  </div>
                  <div className="vc" style={{ gap: 6 }}><h2 className="d" style={{ fontSize: 30, lineHeight: '36px', overflowWrap: 'anywhere' }}>{n.title}</h2>
                    <span className="meta"><span>{t('admin.notices_page.by')} <b>{n.author}</b></span><span>{n.status === 'scheduled' ? t('admin.notices_page.goes_out', { when: when(n.publishAt) }) : when(n.publishedAt ?? n.createdAt)}{n.editedAt ? t('admin.notices_page.edited') : ''}</span>{n.needsAck && <span>{t('admin.notices_page.asked_to_say_read')}</span>}</span></div>
                  <p className="body" style={{ maxWidth: '68ch', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: 0 }} dir="auto">{n.body}</p>
                  {n.files.some(isPhoto) && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 12 }}>
                    {n.files.filter(isPhoto).map((f) => <button key={f.id} type="button" onClick={() => setPhoto(f)} aria-label={t('admin.notices_page.open_photo', { name: f.name })} style={{ border: 0, padding: 0, background: 'none', cursor: 'pointer', borderRadius: 12 }}><Photo id={f.id} alt={f.name} /></button>)}
                  </div>}
                  {n.files.some((f) => !isPhoto(f)) && <div className="fx" style={{ gap: 8, flexWrap: 'wrap' }}>
                    {n.files.filter((f) => !isPhoto(f)).map((f) => <button key={f.id} type="button" className="att" onClick={() => void app.api.files.url(f.id, true).then((u) => window.open(u.url, '_blank', 'noopener'), (e: Error) => say(e.message, 'bad'))}><Icon name={f.mime === 'application/pdf' ? 'pdf' : 'file'} />{f.name}<small className="num">{fileSize(f.bytes)}</small></button>)}
                  </div>}
                </section>
                <div className="g" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }} data-even>
                  <section className="card">
                    <div className="ch"><h2>{t('admin.notices_page.who_has_seen_it')}</h2>{n.status === 'published' && n.needsAck && left > 0 && <button type="button" className="lnk" onClick={() => { setDlg({ kind: 'acks', n }); }}>{t('admin.notices_page.see_who')}<Icon name="next" size={14} /></button>}</div>
                    {n.status !== 'published' ? <EmptyNote icon="send" title={t('admin.notices_page.not_sent_yet')} body={t('admin.notices_page.not_sent_yet_body')} /> : <>
                      <div className="vc" style={{ gap: 14 }}>
                        <div className="vc" style={{ gap: 8 }}><div className="vc" style={{ gap: 2 }}><b className="d num" style={{ fontSize: 40, lineHeight: '44px' }}>{pct(n.reach.read, n.reach.audience)}%</b><span className="note">{t('admin.notices_page.opened_it_n_of', { read: fmtNumber(n.reach.read), of: fmtNumber(n.reach.audience) })}</span></div><span className="track"><i style={{ width: `${pct(n.reach.read, n.reach.audience)}%` }}></i></span></div>
                        {n.needsAck ? <div className="vc" style={{ gap: 8 }}><div className="vc" style={{ gap: 2 }}><b className="d num" style={{ fontSize: 40, lineHeight: '44px' }}>{pct(n.reach.acked, n.reach.audience)}%</b><span className="note">{t('admin.notices_page.said_read_n_of', { acked: fmtNumber(n.reach.acked), of: fmtNumber(n.reach.audience) })}</span></div><span className="track"><i style={{ width: `${pct(n.reach.acked, n.reach.audience)}%`, background: 'var(--ok)' }}></i></span></div>
                          // a notice that asks nobody to say they read it: who has not opened it yet is the figure that matters
                          : <div className="vc" style={{ gap: 8 }}><div className="vc" style={{ gap: 2 }}><b className="d num" style={{ fontSize: 40, lineHeight: '44px' }}>{pct(n.reach.audience - n.reach.read, n.reach.audience)}%</b><span className="note">{t('admin.notices_page.not_opened_n_of', { n: fmtNumber(n.reach.audience - n.reach.read), of: fmtNumber(n.reach.audience) })}</span></div><span className="track"><i style={{ width: `${pct(n.reach.audience - n.reach.read, n.reach.audience)}%`, background: 'var(--warn)' }}></i></span></div>}
                      </div>
                      {n.needsAck && left > 0 && canWrite && <div className="fx" style={{ gap: 10, marginTop: 'auto' }}><button className="btn pri" onClick={() => setDlg({ kind: 'acks', n })}><Icon name="remind" />{t('admin.notices_page.remind_n', { n: fmtNumber(left) })}</button></div>}
                    </>}
                  </section>
                  <section className="card">
                    <div className="ch"><h2>{t('admin.notices_page.opened_by_class')}</h2><small>{t('admin.notices_page.families')}</small></div>
                    {n.status !== 'published' ? <EmptyNote icon="send" title={t('admin.notices_page.not_sent_yet')} body={t('admin.notices_page.by_class_after')} />
                      : n.audience === 'staff' || n.audience === 'students' ? <EmptyNote icon="people" title={t('admin.notices_page.no_families')} body={t('admin.notices_page.no_families_body')} />
                      : byClass.isLoading ? <Skeleton kind="rows" rows={4} />
                      : !classes.length ? <EmptyNote icon="people" title={t('admin.notices_page.no_families')} body={t('admin.notices_page.no_families_body')} /> : <>
                        <div className={`vc ${allClasses ? 'lscroll' : ''}`} style={{ '--mc': `max(52px, ${Math.min(14, Math.max(...classRows.map((c) => c.className.length)))}ch) minmax(0,1fr) 44px` } as CSSProperties}>
                          {classRows.map((c) => { const p = pct(c.read, c.families); return <div key={c.classId} className="mrow"><b>{c.className}</b><span className="track"><i style={{ width: `${p}%`, ...(p < 30 ? { background: 'var(--warn)' } : {}) }}></i></span><span className="r num">{p}%</span></div>; })}
                        </div>
                        {classes.length > classRows.length || allClasses ? <button type="button" className="lnk" onClick={() => { setAllClasses(!allClasses); }}>{allClasses ? t('admin.notices_page.fewer_classes') : t('admin.notices_page.every_class')}</button> : null}
                      </>}
                  </section>
                </div>
              </div>
            ) : <div><EmptyNote icon="search" title={t('admin.notices_page.nothing_matches')} body={t('admin.notices_page.nothing_matches_body')} /></div>}
          </div>
        </div>
      )}
    </Page>
  );
}

/** The school's today, for the earliest day a notice can be scheduled. */
const today = () => schoolToday();

function Compose({ n, onClose, onDone }: { n?: NoticeRow; onClose: () => void; onDone: (msg: string) => void }) {
  const app = useApp();
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes, staleTime: 5 * 60_000 });
  // The categories this person's roles post in (Notices → Settings can keep one to some roles).
  const cats = useSetting<Category[]>('notices.categories', []).filter((c) => !c.roles?.length || c.roles.some((r) => app.user.roles.includes(r)) || c.key === n?.category);
  const canPublish = app.user.permissions.includes('notices.publish');
  const canPin = app.user.permissions.includes('notices.pin');
  const at = n?.publishAt ? schoolNow(new Date(n.publishAt)).toISOString() : ''; // the time on the school's clock
  const [f, setF] = useState({
    title: n?.title ?? '', body: n?.body ?? '', audience: n?.audience ?? (canPublish ? 'everyone' : 'class'), classId: n?.classId ?? n?.targets?.classes?.[0] ?? '', category: n?.category ?? cats[0]?.key ?? 'academic',
    pinned: n?.pinned ?? false, needsAck: n?.needsAck ?? false, later: !!n?.publishAt, day: at.slice(0, 10), time: at.slice(11, 16) || '08:00', tellAgain: false,
  });
  const [err, setErr] = useState<Record<string, string>>({});
  // Narrowing who it reaches (someone who publishes to the school): year groups, houses, and staff roles.
  const grades = useGrades();
  const houses = useSetting<{ name: string }[]>('people.houses', []);
  const roles = useQuery({ queryKey: ['roles'], queryFn: app.api.roles.list, staleTime: 60_000, enabled: canPublish });
  const [targets, setTargets] = useState<NoticeTargets>(n?.targets ?? {});
  const toggle = <K extends keyof NoticeTargets>(k: K, v: NonNullable<NoticeTargets[K]>[number], on: boolean) => {
    const cur = (targets[k] ?? []) as (typeof v)[];
    setTargets({ ...targets, [k]: on ? [...cur, v] : cur.filter((x) => x !== v) });
  };
  const shake = useShake();
  const [files, setFiles] = useState<File[]>([]);
  const [gone, setGone] = useState<string[]>([]);
  const kept = (n?.files ?? []).filter((x) => !gone.includes(x.id));
  const withFiles = !!useShellChrome().shell?.features.includes('notices.attachments');
  const published = n?.status === 'published';
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => { setF((x) => ({ ...x, [k]: v })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const save = useMutation({
    mutationFn: async (publish: boolean) => {
      const body = {
        fileIds: await uploadAhead(app, 'notice_attachment', files),
        title: f.title.trim(), body: f.body.trim(), audience: f.audience as 'everyone', classId: f.audience === 'class' ? f.classId : undefined, category: f.category || cats[0]?.key || 'academic',
        pinned: f.pinned, needsAck: f.needsAck, publish, publishAt: f.later && !published ? schoolInstant(f.day, f.time).toISOString() : null,
        // Roles only narrow a notice to staff; year groups and houses only one to families and students.
        targets: canPublish && f.audience !== 'class' ? {
          grades: f.audience === 'staff' ? [] : targets.grades ?? [], houses: f.audience === 'staff' ? [] : targets.houses ?? [],
          roles: f.audience === 'staff' || f.audience === 'everyone' ? targets.roles ?? [] : [],
        // A teacher's notice to only the families or only the students of their class.
        } : f.audience !== 'class' ? { classes: [f.classId] } : {},
      };
      const saved = n ? await app.api.notices.update(n.id, { ...body, tellAgain: f.tellAgain }) : await app.api.notices.create(body);
      // Files taken out of a notice being changed go once the change is kept.
      for (const id of gone) await app.api.files.remove(id);
      return saved;
    },
    onSuccess: (saved) => onDone(`${published ? (saved.status === 'pending' ? t('admin.notices_page.changes_sent_for_approval') : f.tellAgain ? t('admin.notices_page.corrected_and_everyone_it_is') : t('admin.notices_page.corrected_it_shows_as_edited'))
      : saved.status === 'published' ? t('admin.notices_page.sent_to_everyone_it_is') : saved.status === 'pending' ? t('admin.notices_page.saved_and_sent_for_approval') : saved.status === 'scheduled' ? t('admin.notices_page.scheduled_for', { when: when(saved.publishAt) }) : t('admin.notices_page.saved_as_a_draft')}`),
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  const go = (publish: boolean) => {
    const p: Record<string, string> = {};
    if (f.title.trim().length < 3) p.title = t('admin.notices_page.give_the_notice_a_title');
    if (f.body.trim().length < 3) p.body = t('admin.notices_page.write_the_notice');
    if ((f.audience === 'class' || !canPublish) && !f.classId) p.classId = t('admin.notices_page.pick_the_class');
    if (f.later && !published && (!f.day || schoolInstant(f.day, f.time) <= new Date())) p.day = t('admin.notices_page.choose_a_time_that_has');
    setErr(p);
    if (Object.keys(p).length) shake.hit(); else save.mutate(publish);
  };
  // A teacher writes to a class they teach: all of it, only its families, or only its students.
  const audiences = canPublish ? Object.entries(AUDIENCE)
    : [['class', t('admin.notices_page.class_everyone')], ['parents', t('admin.notices_page.class_families')], ['students', t('admin.notices_page.class_students')]];
  return (
    <Dialog title={n ? (published ? t('admin.notices_page.correct_a_notice') : t('admin.notices_page.change_a_notice')) : t('admin.notices_page.new_notice')} onClose={onClose} width={600} shake={shake.cls}>
      <div className="stack">
        {/* Written in any language, whatever the admin's own: by sound in English letters, or a keyboard's own script. */}
        <TypeInField>
          <Field placeholder={t('admin.notices_page.title_example')} label={t('admin.notices_page.title')} value={f.title} onChange={set('title')} error={err.title} maxLength={120} dir="auto" />
          <div className="fld">
            <label htmlFor="ntc-body">{t('admin.notices_page.notice')}</label>
            <div className={`inp ${err.body ? 'err shake' : ''}`} style={{ height: 'auto' }}>
              <textarea id="ntc-body" className="ta" dir="auto" placeholder={t('admin.notices_page.body_example')} value={f.body} onChange={(e) => set('body')(e.target.value)} maxLength={4000} aria-invalid={!!err.body} />
            </div>
            {err.body && <div className="emsg" role="alert">{err.body}</div>}
          </div>
        </TypeInField>
        <div className="two">
          <SelectField label={t('admin.notices_page.who_it_is_for')} value={f.audience} onChange={set('audience')} options={audiences.map(([value, label]) => ({ value, label }))} />
          {(f.audience === 'class' || !canPublish) && <SelectField label={t('admin.notices_page.class_2')} value={f.classId} onChange={set('classId')} options={[{ value: '', label: t('admin.notices_page.pick_a_class') }, ...(classes.data ?? []).map((c) => ({ value: c.id, label: t('admin.notices_page.class_3', { name: c.name }) }))]} error={err.classId} />}
        </div>
        {!canPublish && <div className="help">{t('admin.notices_page.you_write_to_the_classes')}</div>}
        {canPublish && f.audience !== 'class' && (
          <div className="fld">
            <label>{t('admin.notices_page.only_some_of_them')}</label>
            <div className="help" style={{ marginTop: 0 }}>{t('admin.notices_page.none_ticked_everyone')}</div>
            {f.audience !== 'staff' && grades.length > 1 && <div className="tgrow">{grades.map((g) => <Checkbox key={g.value} label={g.label} checked={!!targets.grades?.includes(Number(g.value))} onChange={(on) => toggle('grades', Number(g.value), on)} />)}</div>}
            {f.audience !== 'staff' && houses.length > 0 && <div className="tgrow">{houses.map((h) => <Checkbox key={h.name} label={itemName(h)} checked={!!targets.houses?.includes(h.name)} onChange={(on) => toggle('houses', h.name, on)} />)}</div>}
            {(f.audience === 'staff' || f.audience === 'everyone') && (roles.data?.length ?? 0) > 0 && <div className="tgrow">{roles.data!.map((r) => <Checkbox key={r.key} label={tx(r.name)} checked={!!targets.roles?.includes(r.key)} onChange={(on) => toggle('roles', r.key, on)} />)}</div>}
            {err.targets && <div className="emsg" role="alert">{err.targets}</div>}
          </div>
        )}
        <SelectField label={t('admin.notices_page.category')} value={f.category} onChange={set('category')} error={err.category} options={cats.map((c) => ({ value: c.key, label: c.name }))} />
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
          {canPin && <Checkbox checked={f.pinned} onChange={set('pinned')} label={t('admin.notices_page.pin_to_the_top')} />}
          <Checkbox checked={f.needsAck} onChange={set('needsAck')} label={t('admin.notices_page.ask_families_to_acknowledge_it')} />
          {!published && <Checkbox checked={f.later} onChange={set('later')} label={t('admin.notices_page.send_it_later')} />}
          {published && <Checkbox checked={f.tellAgain} onChange={set('tellAgain')} label={t('admin.notices_page.tell_everyone_again')} />}
        </div>
        {f.later && !published && <div className="two"><DateField label={t('admin.notices_page.day')} value={f.day} min={today()} onChange={set('day')} error={err.day} /><TimeField label={t('admin.notices_page.time')} value={f.time} onChange={set('time')} /></div>}
        {withFiles && <Attach files={files} onChange={setFiles} max={5 - kept.length} label={t('admin.notices_page.photos_or_files')} />}
        {kept.length > 0 && <div className="fld"><label>{t('admin.notices_page.already_attached')}</label><div className="tgrow">{kept.map((x) => <button key={x.id} type="button" className="chip v" data-tip={t('admin.notices_page.take_it_out')} onClick={() => setGone([...gone, x.id])}>{x.name} ×</button>)}</div></div>}
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        <button className="btn" onClick={onClose}>{t('admin.notices_page.cancel')}</button>
        {!published && <button className="btn" disabled={save.isPending} onClick={() => go(false)}>{t('admin.notices_page.save_as_draft')}</button>}
        <button className="btn pri" disabled={save.isPending} onClick={() => go(true)}>{published ? t('admin.notices_page.save_the_correction') : f.later ? (canPublish ? t('admin.notices_page.schedule') : t('admin.notices_page.schedule_after_approval')) : canPublish ? t('admin.notices_page.send_now') : t('admin.notices_page.send_for_approval')}</button>
      </div>
    </Dialog>
  );
}

function TakeDown({ n, onClose, onDone }: { n: NoticeRow; onClose: () => void; onDone: (msg: string) => void }) {
  const app = useApp();
  const go = useMutation({ mutationFn: () => app.api.notices.remove(n.id), onSuccess: () => onDone(n.status === 'published' ? t('admin.notices_page.was_taken_down_it_no', { title: n.title }) : t('admin.notices_page.was_deleted', { title: n.title })) });
  return (
    <Dialog title={n.status === 'published' ? t('admin.notices_page.take_this_notice_down') : t('admin.notices_page.delete_this_notice')} onClose={onClose} width={460}>
      <p className="help" style={{ margin: 0 }}>{n.status === 'published' ? t('admin.notices_page.it_leaves_every_phone_at') : t('admin.notices_page.it_was_never_sent_so')}</p>
      {go.isError && <div className="emsg" role="alert" style={{ marginTop: 12 }}>{(go.error as Error).message}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{t('admin.notices_page.keep_it')}</button>
        <button className="btn dng" disabled={go.isPending} onClick={() => go.mutate()}>{n.status === 'published' ? t('admin.notices_page.take_down') : t('admin.notices_page.delete')}</button>
      </div>
    </Dialog>
  );
}

function NotAcked({ n, onClose, say }: { n: NoticeRow; onClose: () => void; say: (m: string, tone?: 'bad') => void }) {
  const app = useApp();
  const q = useQuery({ queryKey: ['notice-acks', n.id], queryFn: () => app.api.notices.notAcknowledged(n.id) });
  const remind = useMutation({ mutationFn: () => app.api.notices.remind(n.id), onSuccess: (r) => { onClose(); say(t('admin.notices_page.reminded_n', { n: r.sent })); }, onError: (e) => say((e as Error).message, 'bad') });
  return (
    <Dialog title={t('admin.notices_page.who_has_not_acknowledged')} tag={{ text: t('admin.notices_page.people', { length: (q.data ?? []).length }), tone: 'a' }} onClose={onClose} width={480}>
      <div className="help" style={{ marginTop: 0 }}>{n.title}</div>
      <div style={{ maxHeight: 360, overflow: 'auto' }}>
        {q.isLoading ? <div className="help">{t('admin.notices_page.loading')}</div> : (q.data ?? []).map((p) => <div key={p.id} className="kv">{p.name}<b className="num">{p.phone ?? '–'}</b></div>)}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
        <button className="btn" onClick={onClose}>{t('admin.notices_page.close')}</button>
        {app.user.permissions.includes('notices.write') && !!q.data?.length && <button className="btn pri" disabled={remind.isPending} onClick={() => remind.mutate()}>{t('admin.notices_page.remind_them')}</button>}
      </div>
    </Dialog>
  );
}

/** A file's size in the reader's language (180 KB, 1.2 MB). */
function fileSize(bytes: number): string {
  const mb = bytes >= 1024 * 1024;
  return new Intl.NumberFormat(currentLanguage(), { style: 'unit', unit: mb ? 'megabyte' : 'kilobyte', unitDisplay: 'short', maximumFractionDigits: mb ? 1 : 0 }).format(mb ? bytes / (1024 * 1024) : Math.max(1, bytes / 1024));
}
