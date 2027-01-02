import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { uploadFile } from '@tangent/api-client';
import type { ClassInfo, FileKind, KeptFile } from '@tangent/contracts';
import { Dialog, EmptyNote, Field, FormError, Icon, Presence, Select, t, useShake } from '@tangent/web-ui';
import { useApp } from './context';
import { useShellChrome } from './Layout';
import { DialogActions, MediaDialog, Photo, SEARCH, fileSize, problem } from './kit';

type Tone = 'v' | 'c' | 'a' | 'g';
/** A form in a popup: it saves with [run], says what is wrong under the field that is wrong, and closes itself once saved. */
export function FormDialog<T, R>({ title, tag, width = 520, form, ready = true, label, danger, run, onDone, onClose, children }: {
  title: string; tag?: { text: string; tone: Tone }; width?: number; /** What was typed: a change takes the errors away. */ form: T; ready?: boolean; label: string; danger?: boolean;
  run: () => Promise<R>; onDone: (r: R) => void; onClose: () => void; children: (err: Record<string, string | undefined>) => ReactNode }) {
  const shake = useShake();
  const [err, setErr] = useState<Record<string, string>>({});
  useEffect(() => setErr({}), [form]);
  const save = useMutation({ mutationFn: run, onSuccess: onDone, onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={title} tag={tag} onClose={onClose} width={width} shake={shake.cls}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); if (ready && !save.isPending) save.mutate(); }}>
        <div className="stack">{children(err)}<FormError err={err} /></div>
        <DialogActions onClose={onClose} busy={save.isPending} ready={ready} label={label} danger={danger} />
      </form>
    </Dialog>
  );
}

/** The class a page is on: the first one until another is chosen, and the select that chooses. */
export function useClassFilter(): { classId: string; cls: ClassInfo | undefined; classes: ClassInfo[]; loading: boolean; error: { message: string; retry: () => void } | null; choose: (id: string) => void; picker: ReactNode } {
  const app = useApp();
  const [asked, setAsked] = useState('');
  const all = useQuery({ queryKey: ['classes'], queryFn: app.api.classes });
  const classes = all.data ?? [], cls = classes.find((c) => c.id === asked) ?? classes[0];
  return { classId: cls?.id ?? '', cls, classes, loading: all.isLoading, error: all.isError && !all.data ? { message: all.error.message, retry: () => void all.refetch() } : null, choose: setAsked,
    picker: classes.length > 1 ? <Select compact aria-label={t('admin.kit.class')} value={cls?.id ?? ''} onChange={setAsked} options={classes.map((c) => ({ value: c.id, label: c.name }))} /> : null };
}

/** A search over a list the page already holds: what matches, the box to put at the top of its card, and what is said when nothing does. */
export function useFind<T>(rows: T[], words: (row: T) => (string | null | undefined)[]): { found: T[]; box: ReactNode } {
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const found = term ? rows.filter((r) => words(r).some((w) => w?.toLowerCase().includes(term))) : rows;
  return { found, box: <div style={{ padding: '16px 20px 12px' }}>
    <div style={{ width: 300, maxWidth: '100%' }}><Field label="" icon={SEARCH} type="search" aria-label={t('admin.kit.find')} placeholder={t('admin.kit.find')} value={q} onChange={setQ} /></div>
    {term && !found.length && <div style={{ marginTop: 12 }}><EmptyNote icon="search" title={t('admin.kit.nothing_matches', { q: q.trim() })} body={t('admin.kit.try_another_word')} /></div>}
  </div> };
}

/** Whether the school has a feature on (`health.medicine`) or a module (`fees`). */
export function useHas(): (key: string) => boolean {
  const { shell } = useShellChrome();
  return (key) => !!shell && (shell.modules.includes(key) || shell.features.includes(key));
}

/** One line of a list: what it is, a line or two about it, then its chips and buttons. */
export function ListRow({ title, sub, note, children }: { title: ReactNode; sub?: (string | null | undefined | false)[]; note?: ReactNode; children?: ReactNode }) {
  const line = sub?.filter(Boolean).join(' · ');
  return (
    <div className="rw" style={{ display: 'flex', gap: 10, alignItems: 'center', height: 'auto', minHeight: 56, padding: '10px 20px', flexWrap: 'wrap' }}>
      <span style={{ flex: 1, minWidth: 220, overflowWrap: 'anywhere' }}>
        <b style={{ font: '700 14px/1.3 var(--fb)' }}>{title}</b>
        {line && <small className="help" style={{ display: 'block', margin: 0 }}>{line}</small>}
        {note && <small className="help" style={{ display: 'block', margin: 0, whiteSpace: 'pre-wrap' }}>{note}</small>}
      </span>
      {children}
    </div>
  );
}

/** Opens a file that is no picture in a new tab: its link lasts a few minutes, so it is fetched on the click. */
export const openFile = (app: ReturnType<typeof useApp>, id: string, onError?: (m: string) => void) => void app.api.files.url(id, true).then((u) => window.open(u.url, '_blank', 'noopener')).catch((e: Error) => onError?.(e.message));
export const isPicture = (f: { mime: string }) => f.mime.startsWith('image/');

/**
 * Files already kept with something: a picture is shown, and opens large; any other file is a chip that opens. With [onRemove]
 * each can be taken off before saving. One still being checked (`status`) cannot be opened yet.
 */
export function FileChips({ files, onRemove, onError }: { files: (KeptFile & { status?: string; bytes?: number })[]; onRemove?: (id: string) => void; onError?: (m: string) => void }) {
  const app = useApp();
  const at = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState<KeptFile | null>(null);
  if (!files.length) return null;
  return <div className="tgrow" ref={at} style={{ alignItems: 'center' }}>{files.map((f) => { const ready = !f.status || f.status === 'clean'; return <span key={f.id} style={{ display: 'inline-flex', gap: 4, alignItems: 'center', maxWidth: '100%' }}>
    {ready && isPicture(f)
      ? <button type="button" className="picb" data-tip={f.name} aria-label={t('admin.notices_page.open_photo', { name: f.name })} onClick={() => setFull(f)}><Photo id={f.id} alt="" size={56} /></button>
      : <button type="button" className="chip v" disabled={!ready} data-tip={ready ? t('admin.student_files.open') : t('admin.student_files.being_checked')} onClick={() => openFile(app, f.id, onError)}><Icon name="file" size={14} />{f.name}{f.bytes ? ` · ${fileSize(f.bytes)}` : ''}</button>}
    {onRemove && <button type="button" className="btn sm ico" aria-label={t('admin.kit.remove_named', { name: f.name })} data-tip={t('admin.kit.remove')} onClick={() => onRemove(f.id)}><Icon name="close" size={14} /></button>}
  </span>; })}
    {/* Beside the page, not in the row or the form it was opened from: over it, and its buttons send no form. */}
    {at.current && createPortal(<Presence>{full && <MediaDialog id={full.id} name={full.name} video={false} onClose={() => setFull(null)} />}</Presence>, at.current.closest('.nest') ?? document.body)}
  </div>;
}

/** Uploads the picked files to their owner and gives every id the record keeps. */
export async function filesOnto(app: ReturnType<typeof useApp>, kind: FileKind, owner: string, kept: string[], files: File[]): Promise<string[]> {
  const ids = [...kept];
  for (const f of files) ids.push((await uploadFile(app.api, kind, owner, f)).id);
  return ids;
}
