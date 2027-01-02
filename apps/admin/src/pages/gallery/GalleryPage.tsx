import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { uploadFile } from '@tangent/api-client';
import { firstName, fmtDate, type AlbumRow, type GalleryReportRow, type PhotoRow } from '@tangent/contracts';
import { Dialog, Field, FilePick, Panel, Presence, SelectField, useShake, Icon, EmptyState, EmptyNote, t, busyFor, FormError, NotYet } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { useHas } from '../../app/parts';
import { Page, useToast } from '../../app/Page';
import { useShellChrome } from '../../app/Layout';
import { AddBtn, MediaDialog, Photo, StudentPick, problem, stamp, useSetting } from '../../app/kit';

const isVideo = (p: { mime: string }) => p.mime.startsWith('video/');
/** "12 photos, 2 videos", leaving out what the album has none of (an empty one says "0 photos"). */
const holds = (all: number, videos: number) => [all > videos || !all ? t('admin.gallery_page.n_photos', { n: all - videos }) : '', videos ? t('admin.gallery_page.n_videos', { n: videos }) : ''].filter(Boolean).join(', ');

export function GalleryPage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const [edit, setEdit] = useState<AlbumRow | 'new' | null>(null);
  const [open, setOpen] = useState<AlbumRow | null>(null);
  const albums = useQuery({ queryKey: ['gallery'], queryFn: app.api.gallery.albums });
  const canWrite = app.user.permissions.includes('gallery.write');
  const canShare = app.user.permissions.includes('gallery.publish');
  const list = albums.data ?? [];
  const done = (m: string) => { setEdit(null); void qc.invalidateQueries({ queryKey: ['gallery'] }); say(m); };
  return (
    <Page title={t('admin.gallery_page.gallery')} sub={t('admin.gallery_page.albums_by_class_and_event')} toast={toast}
      loading={albums.isLoading && !albums.data} error={albums.isError && !albums.data ? { message: (albums.error as Error).message, retry: () => void albums.refetch() } : null}
      actions={canWrite ? <AddBtn onClick={() => setEdit('new')}>{t('admin.gallery_page.new_album')}</AddBtn> : undefined}
      overlays={<>
        {edit && <AlbumDialog album={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={done} />}
      </>}>
      <Reported say={say} />
      {!list.length ? (
        <div><EmptyState scene="gallery" onAction={canWrite ? () => setEdit('new') : undefined} /></div>
      ) : (
        // Albums are rows of cover and words that share each line (.flow), so one album or seven fill their rows with no hole.
        <section className="flow" style={{ '--min': '360px' } as React.CSSProperties}>
          {list.map((a, i) => (
            <button key={a.id} className="card rise" onClick={() => setOpen(a)} style={{ '--d': `${Math.min(i, 8) * 0.04}s`, textAlign: 'start', cursor: 'pointer', border: 0, font: 'inherit', color: 'inherit', display: 'flex', gap: 16, alignItems: 'center' } as React.CSSProperties} aria-label={t('admin.gallery_page.open', { title: a.title })}>
              <div style={{ width: 128, flex: 'none' }}>{a.coverFileId ? <Photo id={a.coverFileId} alt={a.title} /> : <div style={{ width: '100%', aspectRatio: '4 / 3', borderRadius: 12, background: 'var(--s2)', display: 'grid', placeItems: 'center', color: 'var(--ink3)' }} data-tip={t('admin.gallery_page.no_photos_yet')}><Icon name="image" size={24} /></div>}</div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="ch" style={{ flexWrap: 'wrap', rowGap: 4 }}><h2 style={{ flex: '1 1 90px', minWidth: 0, overflowWrap: 'anywhere' }}>{a.title}</h2><span className={`chip ${a.published ? 'g' : ''}`}>{a.published ? t('admin.gallery_page.shared') : t('admin.gallery_page.draft')}</span></div>
                <div className="help" style={{ marginTop: 4 }}>{a.className ?? t('admin.gallery_page.whole_school')} · {holds(a.photos, a.videos)} · {stamp(a.createdAt)}</div>
              </div>
            </button>
          ))}
        </section>
      )}
      <Presence>{open && <AlbumPanel album={list.find((a) => a.id === open.id) ?? open} canWrite={canWrite && (canShare || !(list.find((a) => a.id === open.id) ?? open).published)} canShare={canShare} say={say} onEdit={() => setEdit(open)} onClose={() => setOpen(null)} />}</Presence>
    </Page>
  );
}

function AlbumPanel({ album, canWrite, canShare, say, onEdit, onClose }: { album: AlbumRow; /** Whoever does not share albums changes one only until it is shared. */ canWrite: boolean; canShare: boolean; say: (m: string, tone?: 'bad') => void; onEdit: () => void; onClose: () => void }) { const app = useApp();
  const qc = useQueryClient();
  const [tagging, setTagging] = useState<PhotoRow | null>(null);
  const [full, setFull] = useState<PhotoRow | null>(null);
  const videos = !!useShellChrome().shell?.features.includes('gallery.videos');
  const biggest = useSetting<number>('gallery.videoMb', 100);
  const photos = useQuery({ queryKey: ['gallery', album.id, 'photos'], queryFn: () => app.api.gallery.photos(album.id) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['gallery'] });
  // Many photos at once, one after the other; any that fail are named and the rest stay.
  const add = useMutation({ mutationFn: async (files: File[]) => { const failed: string[] = [];
      // Too big is said at once, by name, not after a long upload.
      for (const f of files) await (isVideo({ mime: f.type }) && f.size > biggest * 1024 * 1024 ? Promise.reject(new Error()) : uploadFile(app.api, 'gallery', album.id, f)).catch(() => failed.push(f.name));
      return { added: files.length - failed.length, failed };
    },
    onSuccess: ({ added, failed }) => { refresh(); say(failed.length ? t('admin.gallery_page.added_could_not_be_added', { added, p1: failed.join(', ') }) : t('admin.gallery_page.added_tag_the_children_in', { added }), failed.length ? 'bad' : undefined); },
    onError: (e) => say((e as Error).message, 'bad') });
  const [removing, setRemoving] = useState<string | null>(null);
  const share = useMutation({ mutationFn: () => app.api.gallery.publish(album.id, !album.published), onSuccess: (a) => { refresh(); say(a.published ? t('admin.gallery_page.is_shared_with_families', { title: a.title }) : t('admin.gallery_page.is_hidden_from_families', { title: a.title })); }, onError: (e) => say((e as Error).message, 'bad') });
  const remove = useMutation({ mutationFn: app.api.files.remove, onSuccess: () => { setRemoving(null); refresh(); say(t('admin.gallery_page.photo_removed')); }, onError: (e) => say((e as Error).message, 'bad') });
  const list = photos.data ?? [];
  const hidden = list.filter((p) => p.students.some((s) => s.consent !== true)).length;
  return (
    <Panel label={album.title} onClose={onClose}>
      <div className="dh">
        <div className="dtop">
          <div style={{ minWidth: 0 }}>
            <div className="fd" style={{ fontSize: 30, letterSpacing: '-.03em', lineHeight: 1.1 }}>{album.title}</div>
            <div className="help" style={{ marginTop: 4 }}>{album.className ?? t('admin.gallery_page.whole_school')} · {holds(list.length, list.filter(isVideo).length)}</div>
          </div>
          <button className="xbtn" aria-label={t('admin.gallery_page.close')} onClick={onClose}><Icon name="close" size={20} /></button>
        </div>
        {(canWrite || canShare) && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {canWrite && <FilePick accept={`image/jpeg,image/png,image/webp${videos ? ',video/mp4,video/quicktime,video/webm' : ''}`} multiple className="btn sm pri" disabled={add.isPending} onPickAll={(files) => add.mutate(files)}>{add.isPending ? t('admin.gallery_page.uploading') : videos ? t('admin.gallery_page.add_photos_and_videos') : t('admin.gallery_page.add_photos')}</FilePick>}
          {canShare && <button className="btn sm" disabled={share.isPending} onClick={() => share.mutate()}>{album.published ? t('admin.gallery_page.hide_from_families') : t('admin.gallery_page.share_with_families')}</button>}
          {canWrite && <button className="btn sm" onClick={onEdit}>{t('admin.gallery_page.edit_album')}</button>}
        </div>}
        {canWrite && videos && <div className="help">{t('admin.gallery_page.a_video_up_to', { mb: biggest })}</div>}
        {canWrite && !canShare && <div className="help">{t('admin.gallery_page.the_office_shares_it')}</div>}
      </div>
      <div className="db">
        {hidden > 0 && <div className="chip a" role="status" style={{ height: 'auto', padding: '8px 12px', whiteSpace: 'normal', lineHeight: 1.4 }}>{t('admin.gallery_page.a_child_whose_family_has', { n: hidden })}</div>}
        {!photos.data ? <NotYet q={photos} kind="grid" rows={6} /> : !list.length ? <EmptyNote icon="camera" title={t('admin.gallery_page.no_photos_in_this_album')} body={t('admin.gallery_page.add_the_first_ones_families')} /> : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 12 }}>
            {list.map((p) => (
              <div key={p.id}>
                <button type="button" onClick={() => setFull(p)} aria-label={t('admin.gallery_page.open', { title: p.name })} style={{ border: 0, padding: 0, background: 'none', cursor: 'pointer', display: 'block', width: '100%', borderRadius: 12 }}><Photo id={p.id} alt={p.name} video={isVideo(p)} /></button>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                  {p.students.map((s) => <span key={s.id} className={`chip ${s.consent === true ? 'g' : 'c'}`} data-tip={s.consent === true ? t('admin.gallery_page.family_agreed') : s.consent === false ? t('admin.gallery_page.family_said_no') : t('admin.gallery_page.family_has_not_answered')}>{firstName(s.name)}</span>)}
                </div>
                {canWrite && <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <button className="btn sm" onClick={() => setTagging(p)}>{t('admin.gallery_page.tag')}</button>
                  {removing === p.id
                    ? <><button className="btn sm dngf" disabled={busyFor(remove, p.id)} onClick={() => remove.mutate(p.id)}>{t('admin.gallery_page.yes_remove')}</button><button className="btn sm" onClick={() => setRemoving(null)}>{t('admin.gallery_page.keep')}</button></>
                    : <button className="btn sm" onClick={() => setRemoving(p.id)}>{t('admin.gallery_page.remove')}</button>}
                </div>}
              </div>
            ))}
          </div>
        )}
      </div>
      <Presence>{full && <MediaDialog id={full.id} name={full.name} video={isVideo(full)} onClose={() => setFull(null)} />}</Presence>
      <Presence>{tagging && <TagDialog photo={tagging} onClose={() => setTagging(null)} onDone={() => { setTagging(null); refresh(); say(t('admin.gallery_page.tags_saved')); }} />}</Presence>
    </Panel>
  );
}

function TagDialog({ photo, onClose, onDone }: { photo: PhotoRow; onClose: () => void; onDone: () => void }) { const app = useApp();
  const [kids, setKids] = useState(photo.students.map((s) => ({ id: s.id, name: s.name })));
  const save = useMutation({ mutationFn: () => app.api.gallery.tag(photo.id, kids.map((k) => k.id)), onSuccess: onDone });
  return (
    <Dialog title={t('admin.gallery_page.who_is_in_this_photo')} onClose={onClose} width={480}>
      <div className="stack">
        <div className="tgrow">{kids.length ? kids.map((k) => <button key={k.id} type="button" className="chip v" onClick={() => setKids((l) => l.filter((x) => x.id !== k.id))} data-tip={t('admin.gallery_page.remove')}>{k.name} ×</button>) : <EmptyNote icon="people" title={t('admin.gallery_page.nobody_tagged_yet')} />}</div>
        <StudentPick label={t('admin.gallery_page.add_a_child')} value={null} onChange={(s) => s && setKids((l) => (l.some((x) => x.id === s.id) ? l : [...l, { id: s.id, name: s.name }]))} />
        {save.isError && <div className="emsg" role="alert">{(save.error as Error).message}</div>}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{t('admin.gallery_page.cancel')}</button>
        <button className="btn pri" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? t('admin.gallery_page.saving') : t('admin.gallery_page.save')}</button>
      </div>
    </Dialog>
  );
}

function AlbumDialog({ album, onClose, onDone }: { album: AlbumRow | null; onClose: () => void; onDone: (m: string) => void }) { const app = useApp();
  const shake = useShake();
  const classes = useQuery({ queryKey: ['classes'], queryFn: app.api.classes });
  const [title, setTitle] = useState(album?.title ?? '');
  const [classId, setClassId] = useState(album?.classId ?? '');
  const [eventId, setEventId] = useState(album?.eventId ?? '');
  const canShare = app.user.permissions.includes('gallery.publish');
  const [confirm, setConfirm] = useState(false);
  const has = useHas();
  const events = useQuery({ queryKey: ['events'], queryFn: app.api.events.list, enabled: has('events') && app.user.permissions.includes('events.read') });
  const [err, setErr] = useState<Record<string, string>>({});
  const body = () => ({ title: title.trim(), classId: classId || null, eventId: eventId || null });
  const save = useMutation({ mutationFn: () => (album ? app.api.gallery.save(album.id, body()) : app.api.gallery.add(body())), onSuccess: (a) => onDone(t('admin.gallery_page.was_saved', { title: a.title })), onError: (e) => { setErr(problem(e)); shake.hit(); } });
  const del = useMutation({ mutationFn: () => app.api.gallery.remove(album!.id), onSuccess: () => onDone(t('admin.gallery_page.and_its_photos_were_deleted', { title: album!.title })), onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={album ? t('admin.gallery_page.edit_album') : t('admin.gallery_page.new_album')} onClose={onClose} width={480} shake={shake.cls}>
      <div className="stack">
        <Field label={t('admin.gallery_page.title')} value={title} onChange={(x) => { setTitle(x); setErr({}); }} error={err.title} placeholder={t('admin.gallery_page.sports_day_2026')} />
        <SelectField label={t('admin.gallery_page.shared_with')} value={classId} onChange={setClassId} error={err.classId} options={[canShare ? { value: '', label: t('admin.gallery_page.the_whole_school') } : { value: '', label: t('admin.gallery_page.choose_a_class') }, ...(classes.data ?? []).map((c) => ({ value: c.id, label: t('admin.gallery_page.class', { name: c.name }) }))]} />
        {(events.data?.length ?? 0) > 0 && <SelectField label={t('admin.gallery_page.from_the_event_optional')} value={eventId} onChange={setEventId} options={[{ value: '', label: t('admin.gallery_page.not_linked_to_an_event') }, ...(events.data ?? []).filter((e) => e.kind !== 'holiday').map((e) => ({ value: e.id, label: `${e.title} · ${fmtDate(e.startsAt, 'day')}` }))]} />}
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        {album && (confirm
          ? <span style={{ marginInlineEnd: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}><span className="help">{t('admin.gallery_page.delete_it_and_its', { n: holds(album.photos, album.videos) })}</span><button className="btn sm dngf" disabled={del.isPending} onClick={() => del.mutate()}>{t('admin.gallery_page.yes_delete')}</button><button className="btn sm" onClick={() => setConfirm(false)}>{t('admin.gallery_page.keep')}</button></span>
          : <button className="btn dng" style={{ marginInlineEnd: 'auto' }} onClick={() => setConfirm(true)}>{t('admin.gallery_page.delete_album')}</button>)}
        <button className="btn" onClick={onClose}>{t('admin.gallery_page.cancel')}</button>
        <button className="btn pri" disabled={save.isPending || title.trim().length < 2} onClick={() => save.mutate()}>{save.isPending ? t('admin.gallery_page.saving') : album ? t('admin.gallery_page.save') : t('admin.gallery_page.create_album')}</button>
      </div>
    </Dialog>
  );
}

/** Photos families reported from the app, oldest first: each is kept or taken down, which closes every report of it. */
function Reported({ say }: { say: (m: string, tone?: 'bad') => void }) { const app = useApp();
  const qc = useQueryClient();
  const canWrite = app.user.permissions.includes('gallery.publish');
  const q = useQuery({ queryKey: ['gallery', 'reports'], queryFn: app.api.gallery.reports });
  const act = useMutation({ mutationFn: (a: { r: GalleryReportRow; remove: boolean }) => app.api.gallery.resolve(a.r.id, a.remove),
    onSuccess: (_, a) => { void qc.invalidateQueries({ queryKey: ['gallery'] }); say(a.remove ? t('admin.gallery_page.the_photo_was_taken_down') : t('admin.gallery_page.the_photo_stays_the_report')); },
    onError: (e) => say((e as Error).message, 'bad') });
  const rows = q.data ?? [];
  if (q.isError && !q.data) return <div className="card" style={{ marginBottom: 16 }}><div className="ch"><h2>{t('admin.gallery_page.reported_by_families')}</h2></div><NotYet q={q} /></div>;
  if (!rows.length) return null;
  return (
    <div className="card rise" style={{ marginBottom: 16 }}>
      <div className="ch"><h2>{t('admin.gallery_page.reported_by_families')}</h2><span className="chip a">{rows.length}</span></div>
      <section className="grid" style={{ marginTop: 12 }}>
        {rows.map((r) => (
          <div key={r.id} className="s4" style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            <Photo id={r.fileId} alt={t('admin.gallery_page.reported_photo_in', { p0: r.album ?? t('admin.gallery_page.an_album') })} />
            <b style={{ font: '700 14px var(--fb)', overflowWrap: 'anywhere' }}>“{r.reason}”</b>
            <small className="help">{r.by} · {r.album ?? t('admin.gallery_page.an_album')} · {stamp(r.createdAt)}</small>
            {canWrite && (
              <span className="tgrow">
                <button className="btn sm dng" disabled={busyFor(act, r)} onClick={() => act.mutate({ r, remove: true })}>{t('admin.gallery_page.take_it_down')}</button>
                <button className="btn sm" disabled={busyFor(act, r)} onClick={() => act.mutate({ r, remove: false })}>{t('admin.gallery_page.keep_it')}</button>
              </span>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
