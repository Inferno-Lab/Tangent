import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { uploadFile } from '@tangent/api-client';
import { fmtDate, itemName, type FileRow, type StudentPaper } from '@tangent/contracts';
import { Checkbox, ErrorLine, FilePick, Icon, currentLanguage, t } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { messageOf } from '../../app/kit';

/** A phone offers its camera for these too. */
const PAPER_TYPES = 'image/jpeg,image/png,image/webp,application/pdf';
export const fileSize = (b: number) => (b > 1024 * 1024 ? t('admin.student_files.mb', { p0: (b / 1024 / 1024).toFixed(1) }) : t('admin.student_files.kb', { p0: Math.max(1, Math.round(b / 1024)) }));

/**
 * A child's papers, a line for each the school asks for (students.documents, or an admission stage's): whether it is here (a
 * file, or seen on paper), and a photo or PDF of it added there. The last line takes any other paper.
 */
export function PaperList({ papers, files, held = {}, ticks = {}, onTick, owner, onAdded, canWrite, err = {} }: {
  papers: { key: string; label: string; needed?: boolean }[]; files: FileRow[]; /** Those the school has already, with the day. */ held?: Record<string, string>;
  /** Changes to what was seen on paper, not saved yet. */ ticks?: Record<string, boolean>; onTick?: (key: string, on: boolean) => void;
  /** Whose files these are: a student, an application, or `new:<me>` for a child not on the roll yet. */ owner: string; onAdded: (f: FileRow) => void; canWrite: boolean; err?: Record<string, string>;
}) {
  const app = useApp();
  const [bad, setBad] = useState<{ key: string; message: string } | null>(null);
  const add = useMutation({ mutationFn: ({ key, file }: { key: string; file: File }) => uploadFile(app.api, 'student_document', owner, file, key), onMutate: () => setBad(null),
    onSuccess: onAdded, onError: (e, v) => setBad({ key: v.key, message: messageOf(e) }) });
  const open = async (f: FileRow) => { try { window.open((await app.api.files.url(f.id, true)).url, '_blank', 'noopener'); } catch (e) { setBad({ key: f.doc, message: messageOf(e) }); } };
  const known = new Set(papers.map((p) => p.key));
  const line = (key: string, label: string, needed: boolean, mine: FileRow[]) => {
    const has = mine.length > 0, seen = ticks[key] ?? !!held[key];
    return (
      <div key={key || '*'} className="kv stk" style={{ rowGap: 8 }}>
        <span style={{ overflowWrap: 'anywhere' }}>{label}{needed && !has && !seen && <> <span className="chip a">{t('admin.papers.needed')}</span></>}</span>
        <b style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {mine.map((f) => <button key={f.id} type="button" className="chip" style={{ overflowWrap: 'anywhere', textAlign: 'start' }} onClick={() => void open(f)} disabled={f.status !== 'clean'}
            data-tip={f.status === 'clean' ? t('admin.student_files.open') : t('admin.student_files.being_checked')}><Icon name="file" size={14} />{f.name} · {fileSize(f.bytes)}</button>)}
          {!has && held[key] && ticks[key] !== false && <span className="chip g">{t('admin.papers.received_on', { date: fmtDate(held[key]!, 'day') })}</span>}
          {!has && !held[key] && !canWrite && <span className="chip">{t('admin.papers.not_yet')}</span>}
          {canWrite && key && onTick && !has && <Checkbox checked={seen} label={t('admin.papers.seen_on_paper')} onChange={(on) => onTick(key, on)} />}
          {canWrite && <FilePick accept={PAPER_TYPES} className="btn sm" disabled={add.isPending} onPick={(file) => add.mutate({ key, file })}>{add.isPending && add.variables?.key === key ? t('admin.papers.uploading') : has ? t('admin.papers.add_another') : t('admin.papers.add_photo_or_pdf')}</FilePick>}
        </b>
        {(err[`papers.${key}`] || bad?.key === key) && <ErrorLine>{err[`papers.${key}`] || bad!.message}</ErrorLine>}
      </div>
    );
  };
  const others = files.filter((f) => !known.has(f.doc));
  return (
    <div className="fld" role="group" aria-label={t('admin.papers.documents')}>
      <label>{t('admin.papers.documents')}</label>
      {papers.map((p) => line(p.key, p.label, !!p.needed, files.filter((f) => f.doc === p.key)))}
      {(canWrite || others.length > 0) && line('', papers.length ? t('admin.papers.any_other') : t('admin.papers.a_document'), false, others)}
    </div>
  );
}

/** The school's own list of papers, as the lines above. */
export const paperLines = (list: StudentPaper[]) => list.map((p) => ({ key: p.key, label: itemName(p, currentLanguage()), needed: p.needed }));
