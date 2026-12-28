import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { uploadFile } from '@tangent/api-client';
import type { StudentPaper } from '@tangent/contracts';
import { FilePick, t } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { useSetting } from '../../app/kit';
import { PaperList, paperLines } from './Papers';
import { useFormFields } from './StudentRecord';

/** A student's photo and the papers the school keeps for them (students.documents), kept in the school's storage. */
export function StudentFiles({ id, papers, say }: { id: string; papers: Record<string, string>; say: (m: string, tone?: 'ok' | 'bad') => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const canWrite = app.user.permissions.includes('students.write');
  const list = useSetting<StudentPaper[]>('students.documents', []);
  const { shown } = useFormFields();
  const photos = useQuery({ queryKey: ['files', 'student_photo', id], queryFn: () => app.api.files.list('student_photo', id) });
  const docs = useQuery({ queryKey: ['files', 'student_document', id], queryFn: () => app.api.files.list('student_document', id) });
  const photo = photos.data?.filter((f) => f.status === 'clean').at(-1);
  const url = useQuery({ queryKey: ['file-url', photo?.id], queryFn: () => app.api.files.url(photo!.id), enabled: !!photo, staleTime: 4 * 60_000 });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['files'] }); void qc.invalidateQueries({ queryKey: ['student', id] }); };
  const add = useMutation({ mutationFn: (file: File) => uploadFile(app.api, 'student_photo', id, file), onSuccess: () => { refresh(); say(t('admin.student_files.photo_saved')); }, onError: (e) => say((e as Error).message, 'bad') });
  const tick = useMutation({ mutationFn: (v: Record<string, boolean>) => app.api.students.update(id, { papers: v }), onSuccess: refresh, onError: (e) => say((e as Error).message, 'bad') });
  const files = docs.data ?? [];
  return (
    <div>
      <h3>{t('admin.student_files.photo_and_documents')}</h3>
      {(shown('photo') || url.data) && <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        {url.data ? <img src={url.data.url} alt={t('admin.student_files.student_photo')} style={{ width: 56, height: 56, borderRadius: 12, objectFit: 'cover' }} /> : <span className="help">{t('admin.student_files.no_photo_yet')}</span>}
        {canWrite && <FilePick accept="image/jpeg,image/png,image/webp" className="btn sm" disabled={add.isPending} onPick={(file) => add.mutate(file)}>{photo ? t('admin.student_files.change_photo') : t('admin.student_files.add_a_photo')}</FilePick>}
      </div>}
      {(canWrite || files.length > 0 || list.length > 0) && <PaperList papers={paperLines(list)} files={files} held={papers} ticks={tick.isPending ? tick.variables : {}} onTick={(k, on) => tick.mutate({ [k]: on })} owner={id}
        onAdded={(f) => { refresh(); say(t('admin.student_files.saved', { name: f.name })); }} canWrite={canWrite} />}
    </div>
  );
}
