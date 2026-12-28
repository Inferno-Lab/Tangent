import { useEffect, useState, type ReactNode } from 'react';
import { itemName, listOptions, schoolToday, type AddressParts, type ClassInfo, type CustomValues, type FileRow, type ListItem, type StudentCreate, type StudentPaper } from '@tangent/contracts';
import { uploadFile } from '@tangent/api-client';
import { DateField, Dialog, ErrorLine, Field, FilePick, FormError, PhoneField, SelectField, useShake, useUnsaved, t } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { DialogActions, messageOf, problem, useCountry, useSetting } from '../../app/kit';
import { NameFields, RecordFields, checkNames, emptyRec, useFormFields } from './StudentRecord';
import { PaperList, paperLines } from './Papers';
import { SecondParentFields, secondOf, type SecondDraft } from './SecondParent';

const EMPTY = { name: '', givenName: '', familyName: '', nameLocal: '', classId: '', rollNo: '', dob: '', guardianName: '', guardianPhone: '', guardianEmail: '', guardianRelation: '', ...emptyRec };
export type StudentDraft = Partial<typeof EMPTY> & { second?: SecondDraft; custom?: CustomValues; held?: Record<string, string> };

/**
 * The form a child joins the roll with, added by the office or enrolled from an application (which fills in what the family
 * already gave). What it asks, what must be filled in and which papers it wants are the school's (Settings → What you keep
 * about each student).
 */
export function StudentForm({ title, tag, start, classes, label, note, save, onClose }: {
  title: string; tag?: { text: string; tone: 'a' | 'g' | 'v' | 'c' }; start: StudentDraft; classes: ClassInfo[]; label: string; note?: ReactNode; save: (b: StudentCreate) => Promise<void>; onClose: () => void;
}) {
  const { api, user } = useApp();
  const shake = useShake();
  const order = useSetting<string>('people.nameOrder', 'given-family');
  const country = useCountry();
  const rels = useSetting<ListItem[]>('lists.relationships', []);
  const list = useSetting<StudentPaper[]>('students.documents', []);
  const { shown, word } = useFormFields();
  const { second: second0 = null, custom: custom0 = {}, held = {}, ...given } = start;
  const [f, setF] = useState({ ...EMPTY, ...given });
  // Opened before the classes arrived: take the first one when they do, as if it had been there.
  useEffect(() => { if (classes[0]) setF((s) => (s.classId ? s : { ...s, classId: classes[0]!.id })); }, [classes]);
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState(custom0);
  const [address, setAddress] = useState<AddressParts>(f.address ? { line1: f.address } : {});
  const [second, setSecond] = useState(second0);
  const [files, setFiles] = useState<FileRow[]>([]);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [photo, setPhoto] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const clear = (...keys: string[]) => setErr((e) => ({ ...e, ...Object.fromEntries(keys.map((k) => [k, ''])), _: '' }));
  const set = (k: keyof typeof f) => (v: string) => { setF((s) => ({ ...s, [k]: v })); clear(k); };
  useUnsaved(files.length > 0 || !!photo || Object.keys(ticks).length > 0 || (Object.keys(EMPTY) as (keyof typeof EMPTY)[]).some((k) => k !== 'classId' && f[k] !== (given[k] ?? EMPTY[k])));
  const addPhoto = async (file: File) => {
    setPhotoBusy(true); clear('photo');
    try { const r = await uploadFile(api, 'student_photo', `new:${user.id}`, file); setPhoto({ id: r.id, url: URL.createObjectURL(file) }); }
    catch (e) { setErr((x) => ({ ...x, photo: messageOf(e) })); }
    finally { setPhotoBusy(false); }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const named = checkNames(f, order);
    const local: Record<string, string> = { ...named.errors };
    if (!f.classId) local.classId = t('admin.student_dialogs.choose_a_class');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.dob)) local.dob = t('admin.student_dialogs.choose_the_date_of_birth');
    if (f.guardianName.trim().length < 2) local.guardianName = t('admin.student_dialogs.enter_the_guardian_s_name');
    if (!f.guardianPhone.trim()) local.guardianPhone = t('admin.student_dialogs.enter_a_phone_number');
    if (Object.keys(local).length) { setErr(local); shake.hit(); return; }
    setBusy(true);
    const both = !!(f.givenName.trim() && f.familyName.trim());
    const said = (k: keyof typeof f) => f[k].trim() || undefined;
    try {
      await save({
        name: named.name, givenName: both ? said('givenName') : undefined, familyName: both ? said('familyName') : undefined, nameLocal: said('nameLocal'), classId: f.classId, rollNo: said('rollNo'), dob: f.dob,
        gender: said('gender'), house: said('house'), admissionNo: said('admissionNo'), bloodGroup: said('bloodGroup'), address: said('address'), feeCategory: said('feeCategory'), addressParts: address, custom,
        guardianName: f.guardianName.trim(), guardianPhone: f.guardianPhone.trim(), guardianEmail: said('guardianEmail'), guardianRelation: said('guardianRelation'), second: secondOf(second),
        papers: ticks, files: files.map((x) => ({ doc: x.doc, fileId: x.id })), photoId: photo?.id,
      });
    } catch (x) { setBusy(false); setErr(problem(x)); shake.hit(); }
  };
  const relation = shown('guardianRelation') && <SelectField label={word('guardianRelation', t('admin.second_parent.relation'))} value={f.guardianRelation} onChange={set('guardianRelation')} error={err.guardianRelation}
    options={[{ value: '', label: t('admin.second_parent.not_said') }, ...listOptions(rels).map((r) => ({ value: r.key, label: itemName(r) }))]} />;
  const guardian = <Field placeholder={t('admin.student_dialogs.guardian_example')} label={t('admin.student_dialogs.guardian')} value={f.guardianName} onChange={set('guardianName')} error={err.guardianName} maxLength={80} />;
  const cls = <SelectField label={t('admin.student_dialogs.class')} value={f.classId} onChange={set('classId')} options={classes.map((c) => ({ value: c.id, label: c.name }))} error={err.classId} />;
  return (
    <Dialog title={title} tag={tag} onClose={onClose} shake={shake.cls} width={560}>
      <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {note}
        <NameFields f={f} set={set} err={err} />
        {shown('rollNo') ? <div className="two">{cls}
          <Field placeholder={t('admin.student_dialogs.roll_no_optional_example')} label={word('rollNo', t('admin.student_record.roll_number'))} value={f.rollNo} onChange={set('rollNo')} error={err.rollNo} maxLength={10} /></div> : cls}
        <DateField label={t('admin.student_dialogs.date_of_birth')} value={f.dob} onChange={set('dob')} error={err.dob} max={schoolToday()} />
        <RecordFields f={f} set={set} err={err} adding custom={custom} onCustom={(v) => { setCustom(v); clear(...Object.keys(v).map((k) => `custom.${k}`)); }} address={address} onAddress={(v) => { setAddress(v); clear('address'); }} />
        {relation ? <div className="two">{guardian}{relation}</div> : guardian}
        <PhoneField country={country} label={t('admin.student_dialogs.guardian_s_phone')} value={f.guardianPhone} onChange={set('guardianPhone')} error={err.guardianPhone} hint={t('admin.student_dialogs.they_sign_in_to_the')} />
        {shown('guardianEmail') && <Field label={word('guardianEmail', t('admin.papers.guardian_email'))} type="email" value={f.guardianEmail} onChange={set('guardianEmail')} error={err.guardianEmail} maxLength={120} />}
        {shown('second') && <SecondParentFields value={second} onChange={(v) => { setSecond(v); clear('second.name', 'second.phone', 'second.relation'); }} err={err} country={country} relations={rels} label={t('admin.second_parent.add')} />}
        {shown('second') && !second && err['second.name'] && <ErrorLine>{err['second.name']}</ErrorLine>}
        {shown('photo') && <div className="fld" role="group" aria-label={t('admin.papers.photo')}>
          <label>{word('photo', t('admin.papers.photo'))}</label>
          <div className="tgrow">
            {photo && <img src={photo.url} alt={t('admin.student_files.student_photo')} style={{ width: 56, height: 56, borderRadius: 12, objectFit: 'cover' }} />}
            <FilePick accept="image/jpeg,image/png,image/webp" className="btn sm" disabled={photoBusy} onPick={(file) => void addPhoto(file)}>{photoBusy ? t('admin.papers.uploading') : photo ? t('admin.student_files.change_photo') : t('admin.student_files.add_a_photo')}</FilePick>
          </div>
          {err.photo && <ErrorLine>{err.photo}</ErrorLine>}
        </div>}
        <PaperList papers={paperLines(list)} files={files} held={held} ticks={ticks} onTick={(k, on) => { setTicks((x) => ({ ...x, [k]: on })); clear(`papers.${k}`); }} owner={`new:${user.id}`}
          onAdded={(x) => { setFiles((all) => [...all, x]); clear(`papers.${x.doc}`); }} canWrite err={err} />
        <FormError err={err} />
        <DialogActions onClose={onClose} busy={busy || photoBusy} label={label} />
      </form>
    </Dialog>
  );
}
