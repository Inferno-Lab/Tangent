import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Dialog, Field, FilePick, tintFor, Icon, type IconName, t as tr, EmptyNote, currentLanguage, gradeLabel, setSchoolGrades, ErrorLine } from '@tangent/web-ui';
import { useApp } from './context';
import { HttpError, uploadFile } from '@tangent/api-client';
import { fmtDate, gradeChoices, itemName, listLabel, tx, type ListItem, type SubjectRow } from '@tangent/contracts';

export const Ico = ({ d }: { d: IconName }) => <Icon name={d} />;

/**
 * What came in this period for bills that fell due before it. `pct` is only the period's own bills that are paid, so a card
 * that shows both "₹20.6L came in" and "0% paid" must say where the rest went (it paid older bills). 0 when the difference is
 * only the rounding of `pct`.
 */
export const paidOnEarlierBills = (f: { collected: number; due: number; pct: number }) => {
  const rest = f.collected - (f.due * f.pct) / 100;
  return rest > f.due * 0.005 + 1 ? Math.round(rest) : 0;
};
export const PLUS = 'plus';

/** The page's one dark action button, with a plus. */
export function AddBtn({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button className="btn pri" onClick={onClick}><Ico d={PLUS} />{children}</button>;
}

/** Ids waiting for their photo: everyone drawn in one go is asked for in one request. */
let asked: { id: string; done: (url: string | null) => void }[] = [];
const faceOf = (faces: (ids: string[]) => Promise<Record<string, string>>, id: string) => new Promise<string | null>((done) => {
  asked.push({ id, done });
  if (asked.length > 1) return;
  setTimeout(() => {
    const all = asked;
    asked = [];
    for (let i = 0; i < all.length; i += 100) {
      const part = all.slice(i, i + 100);
      // Without an answer the letters stay: a photo is never worth an error on the page.
      void faces([...new Set(part.map((x) => x.id))]).catch(() => ({} as Record<string, string>)).then((urls) => part.forEach((x) => x.done(urls[x.id] ?? null)));
    }
  });
});

/** A person's photo over their letters, inside any `.av`: nothing until it has loaded, and nothing when they have none. `id`: a student, an account or a guardian. */
export function Face({ id }: { id: string | null | undefined }) {
  const app = useApp();
  const url = useQuery({ queryKey: ['face', id], queryFn: () => faceOf(app.api.files.faces, id!), enabled: !!id, staleTime: 50 * 60_000 }).data;
  const [bad, setBad] = useState('');
  return url && url !== bad ? <img src={url} alt="" loading="lazy" onError={() => setBad(url)} /> : null;
}

export function Avatar({ name, id, size = 34 }: { name: string; /** Whose photo to show, when they have one. */ id?: string | null; size?: number }) {
  const t = tintFor(name);
  return <span className="av" style={{ width: size, height: size, fontSize: Math.round(size * 0.33), background: t.bg, color: t.fg, boxShadow: 'none', flex: 'none' }}>{name.split(' ').map((w) => w[0]).slice(0, 2).join('')}<Face id={id} /></span>;
}

/** The shared multi-line field (web-ui), kept importable from here. */
export { AreaField } from '@tangent/web-ui';

/** What a failed call says, by field (web-ui), kept importable from here. */
export { problem } from '@tangent/web-ui';

export const dateLabel = (day: string) => fmtDate(day, 'day');
export const stamp = (iso: string) => fmtDate(iso, 'stamp');

/** The subjects these classes are taught (what a form offers); `keep` stays in the list, for a record made before that changed. */
export function useTaughtSubjects(classIds: string[], keep: string[] = []): SubjectRow[] {
  const { api } = useApp();
  const subjects = useQuery({ queryKey: ['subjects'], queryFn: api.subjects, staleTime: 10 * 60_000 });
  const taught = useQuery({ queryKey: ['taught'], queryFn: api.options.taught, staleTime: 5 * 60_000 });
  const of = classIds.filter(Boolean);
  return (subjects.data ?? []).filter((s) => !of.length || !taught.data || keep.includes(s.id) || taught.data.some((x) => x.subjectId === s.id && of.includes(x.classId)));
}

/** Find a student by name or admission number; the choice shows as a chip that clears with a click. */
export function StudentPick({ label, value, onChange, error, alsoLeft }: { label: string; value: { id: string; name: string; className: string } | null; onChange: (s: { id: string; name: string; className: string } | null) => void; error?: string; /** Also finds students who have left (a leaving certificate). */ alsoLeft?: boolean }) {
  const app = useApp();
  const [q, setQ] = useState('');
  const found = useQuery({ queryKey: ['student-pick', q, !!alsoLeft], enabled: q.trim().length >= 2, staleTime: 30_000, queryFn: async () => {
    const on = await app.api.students.list({ query: q, limit: 6 });
    if (!alsoLeft) return on;
    const left = await app.api.students.list({ query: q, limit: 6, left: true });
    return { ...on, items: [...on.items, ...left.items] };
  } });
  if (value) {
    return (
      <div className="fld">
        <label>{label}</label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="chip v">{value.name} · {value.className}</span>
          <button type="button" className="btn sm" onClick={() => onChange(null)}>{tr('admin.kit.change')}</button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <Field label={label} value={q} onChange={setQ} error={error} placeholder={tr('admin.kit.type_a_name_or_admission')} icon={SEARCH} autoComplete="off" />
      {q.trim().length >= 2 && (
        <div className="tgrow" style={{ marginTop: 8 }}>
          {(found.data?.items ?? []).map((s) => <button key={s.id} type="button" className="chip" onClick={() => { onChange({ id: s.id, name: s.name, className: s.className }); setQ(''); }}>{s.name} · {s.className}</button>)}
          {found.isError && !found.data && <ErrorLine>{(found.error as Error).message}</ErrorLine>}
          {found.data && !found.data.items.length && <EmptyNote icon="search" title={tr('admin.kit.no_student_found')} body={tr('admin.kit.no_student_matches')} />}
        </div>
      )}
    </div>
  );
}

/** Opens a PDF the API makes (a receipt, a report card) in a new tab. */
export async function openPdf(blob: Promise<Blob>): Promise<void> {
  const url = URL.createObjectURL(await blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const SEARCH = 'search';

export const fileSize = (b: number) => (b > 1024 * 1024 ? tr('admin.student_files.mb', { p0: (b / 1024 / 1024).toFixed(1) }) : tr('admin.student_files.kb', { p0: Math.max(1, Math.round(b / 1024)) }));

/** A photo shown from storage: its link is fetched when it appears and lasts a few minutes. */
export function Photo({ id, alt, size, video }: { id: string; alt: string; size?: number; video?: boolean }) {
  const app = useApp();
  const at = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  // Its link is asked for only once it is near the window: a year of topics can hold hundreds of photos.
  useEffect(() => {
    const seen = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setNear(true); }, { rootMargin: '200px' });
    if (at.current) seen.observe(at.current);
    return () => seen.disconnect();
  }, []);
  const q = useQuery({ queryKey: ['file-url', id, 'small'], queryFn: () => app.api.files.small(id), staleTime: 4 * 60_000, enabled: near });
  const box = size ? { width: size, height: size, flex: 'none' } : { width: '100%', aspectRatio: '4 / 3' };
  if (q.isError && !q.data) return <span role="img" aria-label={alt} style={{ ...box, display: 'grid', placeItems: 'center', borderRadius: 12, background: 'var(--s2)', color: 'var(--ink3)' }}><Icon name="camera" size={18} /></span>;
  if (!q.data) return <div ref={at} className="skc" style={{ ...box, borderRadius: 12 }} />;
  const img = q.data.url && <img src={q.data.url} alt={alt} loading="lazy" style={{ ...box, objectFit: 'cover', borderRadius: 12, display: 'block', background: 'var(--s2)' }} />;
  if (!video && img) return img;
  // A video wears a play sign over its picture, or over a plain tile while it has none.
  return (
    <span style={{ ...box, position: 'relative', display: 'grid', placeItems: 'center', borderRadius: 12, background: 'var(--s2)', overflow: 'hidden' }} role={img ? undefined : 'img'} aria-label={img ? undefined : alt}>
      {img}
      <span style={{ position: 'absolute', display: 'grid', placeItems: 'center', width: 40, height: 40, borderRadius: 999, background: 'var(--deep)', color: 'var(--on-deep)' }}><Icon name="play" size={18} /></span>
    </span>
  );
}

/** A photo or a video at its full size, over the page. */
export function MediaDialog({ id, name, video, onClose }: { id: string; name: string; video: boolean; onClose: () => void }) {
  const app = useApp();
  const q = useQuery({ queryKey: ['file-url', id], queryFn: () => app.api.files.url(id), staleTime: 4 * 60_000 });
  const [bad, setBad] = useState(false);
  const box = { width: '100%', maxHeight: '70vh', objectFit: 'contain', borderRadius: 12, display: 'block', background: 'var(--s2)' } as const;
  return (
    <Dialog title={name} onClose={onClose} width={860}>
      {(q.isError && !q.data) || bad ? <EmptyNote icon="camera" title={tr('admin.kit.cannot_be_shown_here')} body={video ? tr('admin.kit.video_cannot_play_here') : tr('admin.kit.open_it_instead')} />
        : !q.data ? <div className="skc" style={{ width: '100%', aspectRatio: '16 / 9', borderRadius: 12 }} />
          : video ? <video src={q.data.url} controls playsInline style={box} onError={() => setBad(true)} /> : <img src={q.data.url} alt={name} style={box} onError={() => setBad(true)} />}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        <button className="btn" onClick={() => void app.api.files.url(id, true).then((u) => window.open(u.url, '_blank', 'noopener'), () => setBad(true))}><Icon name="download" />{tr('admin.kit.download')}</button>
        <button className="btn pri" onClick={onClose}>{tr('admin.kit.close')}</button>
      </div>
    </Dialog>
  );
}

/**
 * Uploads what goes with something not saved yet, so it leaves whole: families hear of a notice or a homework with its files
 * there. One that fails stops the saving, by name, and nothing is sent.
 */
export async function uploadAhead(app: ReturnType<typeof useApp>, kind: 'notice_attachment' | 'homework_attachment', files: File[]): Promise<string[]> {
  const ids: string[] = [];
  for (const file of files) ids.push((await uploadFile(app.api, kind, `new:${app.user.id}`, file).catch((e: Error) => { throw new Error(tr('admin.kit.did_not_upload', { name: file.name, why: e.message })); })).id);
  return ids;
}

/** Files to attach to something not saved yet: picked here, uploaded once it exists (images or PDFs, up to 15 MB each). */
export function Attach({ files, onChange, max = 3, label, images }: { files: File[]; onChange: (f: File[]) => void; max?: number; label?: string; /** Photos only, up to 5 MB each. */ images?: boolean }) {
  const [err, setErr] = useState('');
  const pick = (all: File[]) => {
    const right = all.filter((f) => ['image/jpeg', 'image/png', 'image/webp', ...(images ? [] : ['application/pdf'])].includes(f.type));
    const fit = right.filter((f) => f.size <= (images ? 5 : 15) * 1024 * 1024);
    setErr(right.length < all.length ? tr(images ? 'admin.kit.pick_a_photo' : 'admin.kit.attach_a_pdf_or_a') : fit.length < right.length ? tr(images ? 'admin.kit.that_photo_is_over_5' : 'admin.kit.that_file_is_over_15') : files.length + fit.length > max ? tr('admin.kit.at_most_n_files', { n: max }) : '');
    onChange([...files, ...fit].slice(0, max));
  };
  return (
    <div className="fld">
      <label>{label ?? tr('admin.kit.attachments_optional')}</label>
      <div className="tgrow">
        {files.map((f, i) => <button key={`${f.name}${i}`} type="button" className="chip v" data-tip={tr('admin.kit.remove')} onClick={() => onChange(files.filter((_, j) => j !== i))}>{f.name} ×</button>)}
        {files.length < max && <FilePick accept={`${images ? '' : 'application/pdf,'}image/jpeg,image/png,image/webp`} className="btn sm" multiple onPickAll={pick}>{tr(images ? 'admin.kit.add_photos' : 'admin.kit.attach_a_file')}</FilePick>}
      </div>
      {err && <div className="emsg" role="alert">{err}</div>}
    </div>
  );
}

/** The school's own fee heads, for every place that picks or filters a kind of fee. */
export function useFeeHeads(): { value: string; label: string }[] {
  const { api, user } = useApp();
  const cfg = useSchoolConfig();
  // Only people who see fees read the school's kinds of fee; for anyone else, and in a school without fees, the list is empty.
  const q = useQuery({ queryKey: ['fee-heads'], queryFn: api.fees.heads, staleTime: 5 * 60_000, enabled: !!cfg?.modules.includes('fees') && user.permissions.includes('fees.read') });
  return (q.data ?? []).map((h) => ({ value: h.key, label: tx(h.name) }));
}

/** The school's configuration as the console set it (its lists and rules), shared by every page. */
export const useSchoolConfig = () => useConfig().data;
function useConfig() {
  const { api } = useApp();
  return useQuery({ queryKey: ['config'], queryFn: api.config, staleTime: 60_000 });
}
/** The settings are still to come: until then a page would show what most schools do (their stages, their marks), then change. */
export const useSettingsPending = () => useConfig().isLoading;

/**
 * The languages the school teaches in (classes.mediums), where it has more than one, and a medium's name in the reader's
 * language. An empty list is a school of one medium: nothing asks for or shows one.
 */
export function useMediums(): { list: ListItem[]; name: (key: string | null | undefined) => string } {
  const list = useSetting<ListItem[]>('classes.mediums', []).filter((m) => m.active !== false);
  return { list, name: (key) => (key ? listLabel(list, key, currentLanguage()) : '') };
}

/** The school's houses; a student's house is kept by its name and shown in the reader's language. */
export function useHouses(): { list: ListItem[]; name: (house: string | null | undefined) => string } {
  const list = useSetting<ListItem[]>('people.houses', []);
  return { list, name: (n) => (n ? itemName(list.find((h) => h.name === n) ?? { name: n }) : '') };
}

/** The school's country (ISO 3166-1), for phone numbers typed without their country code. */
export const useCountry = (): string => useSetting<string>('school.country', '');

/** A setting's value from the school's configuration, or the fallback while it loads. */
export function useSetting<T>(key: string, fallback: T): T {
  const cfg = useSchoolConfig();
  return (cfg?.settings[key] as T | undefined) ?? fallback;
}

/** The grades the school teaches, from its classes, each named the way its classes are ("Grade 8", or "Nursery"). */
export function useGrades(): { value: string; label: string; name: string }[] {
  const { api } = useApp();
  const q = useQuery({ queryKey: ['classes'], queryFn: api.classes, staleTime: 5 * 60_000 });
  const own = gradeChoices(q.data ?? []);
  setSchoolGrades(own);
  return own.map((g) => ({ value: String(g.value), label: gradeLabel(g.value), name: g.name }));
}

/** The record a page has open, kept in the address (`?open=<id>`), so a link, a reload or a bookmark lands on it. */
export function useOpenParam(key = 'open'): [string | null, (id: string | null) => void] {
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(window.location.search).get(key));
  const set = (id: string | null) => {
    setOpen(id);
    const q = new URLSearchParams(window.location.search);
    if (id) q.set(key, id); else q.delete(key);
    history.replaceState(null, '', `${window.location.pathname}${q.size ? `?${q}` : ''}`);
  };
  return [open, set];
}

/** A form's field errors and its message, from an API error. */
export const fieldsOf = (e: unknown): Record<string, string> => (e instanceof HttpError ? e.fields : {});
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : tr('admin.kit.something_went_wrong_try_again'));

/** Cancel and the form's submit button, at the foot of a dialog's form. */
export function DialogActions({ onClose, busy, ready = true, label, danger }: { onClose: () => void; /** Working: it spins. */ busy: boolean; /** What it needs is filled in. */ ready?: boolean; label: string; danger?: boolean }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
      <button type="button" className="btn" onClick={onClose}>{tr('admin.kit.cancel')}</button>
      <button type="submit" className={`btn ${danger ? 'dngf' : 'pri'}`} disabled={busy || !ready}>{busy && <span className="spin" aria-hidden="true" />}{label}</button>
    </div>
  );
}
