import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { uploadFile } from '@tangent/api-client';
import { fmtDate, tx } from '@tangent/contracts';
import { EmptyNote, Field, FilePick, LanguageField, Segmented, confirmFirst, useShake, useTheme, useToast, t, FormError } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { useGivesSecrets } from '../../app/GiveSignIns';
import { Avatar, problem, useSchoolConfig } from '../../app/kit';
import { Card, Page } from '../../app/Page';

/** The signed-in person's own account: who they are here, how the admin reads for them, their password and where they are signed in. */
export function AccountPage() {
  const app = useApp();
  const theme = useTheme();
  const { toast, say } = useToast();
  const [f, setF] = useState({ current: '', next: '', again: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const shake = useShake();
  const gives = useGivesSecrets();
  const office = useSchoolConfig()?.school;
  const contact = [office?.phone, office?.email].filter(Boolean).join(' · ');
  const change = useMutation({
    mutationFn: () => app.api.changePassword({ current: f.current, next: f.next }),
    onSuccess: () => { setF({ current: '', next: '', again: '' }); say(t('admin.account_page.password_changed_every_other_device')); void sessions.refetch(); },
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  const qc = useQueryClient();
  const photo = useMutation({
    mutationFn: (file: File) => uploadFile(app.api, 'staff_photo', app.user.id, file),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['face', app.user.id] }); say(t('admin.student_files.photo_saved')); },
    onError: (e) => say((e as Error).message, 'bad'),
  });
  const sessions = useQuery({ queryKey: ['my-sessions'], queryFn: app.api.sessions });
  const end = useMutation({ mutationFn: (id: string) => app.api.endSession(id), onSuccess: () => void sessions.refetch(), onError: (e) => say((e as Error).message, 'bad') });
  const everywhere = useMutation({ mutationFn: app.api.logoutAll, onSuccess: app.signOut, onError: (e) => say((e as Error).message, 'bad') });
  const go = () => {
    // The button stays pressable and says what is missing, then puts the cursor there (a greyed button said nothing).
    const missing: Record<string, string> | null = !f.current ? { current: t('admin.account_page.enter_your_current_password') } : !f.next ? { next: t('admin.account_page.enter_a_new_password') } : null;
    if (missing) { setErr(missing); shake.hit(); requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.mn .fld .inp.err input')?.focus()); return; }
    if (f.next !== f.again) { setErr({ again: t('admin.account_page.the_two_new_passwords_are') }); shake.hit(); return; }
    change.mutate();
  };
  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); setErr({}); };
  const others = (sessions.data ?? []).filter((s) => !s.current).length;
  return (
    <Page title={t('admin.account_page.my_account')} sub={app.user.name} toast={toast}>
      <section className="grid" data-even="">
        <Card span="s6" title={t('admin.account_page.you_at_the_school')}>
          <div className="tgrow fx" style={{ marginBottom: 12 }}>
            <Avatar name={app.user.name} id={app.user.id} size={56} />
            <FilePick accept="image/jpeg,image/png,image/webp" className="btn sm" disabled={photo.isPending} onPick={(file) => photo.mutate(file)}>{t('admin.account_page.your_photo')}</FilePick>
          </div>
          <div className="kv"><span>{t('admin.account_page.name')}</span><b>{app.user.name}</b></div>
          <div className="kv"><span>{t('admin.account_page.signs_in_with')}</span><b>{app.user.email || app.user.phone || '–'}</b></div>
          <div className="kv" style={{ alignItems: 'flex-start' }}><span>{t('admin.account_page.roles', { n: app.user.roleNames.length })}</span><b style={{ textAlign: 'end' }}>{app.user.roleNames.map((r) => tx(r)).join(' · ') || t('admin.account_page.staff')}</b></div>
          <p className="help">{t('admin.account_page.the_office_changes_your_name')}</p>
          <div className="tgrow" style={{ alignItems: 'flex-start' }}>
            {/* The language is kept with the account too, so messages reach this person in it. */}
            <LanguageField onPick={(code) => app.api.prefs.put('language', code)} />
            <div className="fld">
              <label>{t('admin.account_page.theme')}</label>
              <Segmented label={t('admin.account_page.theme')} value={theme.theme} onChange={(v) => { if (v !== theme.theme) theme.toggle(); }} options={[{ value: 'light', label: t('admin.account_page.light') }, { value: 'dark', label: t('admin.account_page.dark') }]} />
            </div>
          </div>
        </Card>
        <Card span="s6" title={t('admin.account_page.password')}>
          {gives ? <EmptyNote icon="lock" title={t('admin.give.kept_by_school')} body={t('admin.give.ask_for_new', { who: contact || t('admin.give.the_office') })} /> : <div className={`stack ${shake.cls}`}>
            <Field label={t('admin.account_page.current_password')} type="password" value={f.current} onChange={set('current')} error={err.current} autoComplete="current-password" />
            <Field label={t('admin.account_page.new_password')} type="password" value={f.next} onChange={set('next')} error={err.next} hint={t('admin.account_page.at_least_8_characters')} autoComplete="new-password" />
            <Field label={t('admin.account_page.new_password_again')} type="password" value={f.again} onChange={set('again')} error={err.again} autoComplete="new-password" />
            <FormError err={err} />
            <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
              <button className="btn pri" disabled={change.isPending} onClick={go}>{change.isPending ? t('admin.account_page.changing') : t('admin.account_page.change_password')}</button>
            </div>
          </div>}
        </Card>
        <Card span="s12" title={t('admin.account_page.where_you_are_signed_in')}
          chip={others > 0 ? <button className="btn sm" disabled={everywhere.isPending} onClick={() => confirmFirst({ title: t('admin.account_page.sign_out_everywhere_q'), body: t('admin.account_page.every_device_signs_in_again'), yes: t('admin.account_page.sign_out_on_every_device') }, () => everywhere.mutate())}>{t('admin.account_page.sign_out_on_every_device')}</button> : undefined}>
          {sessions.isError && <div className="emsg" role="alert">{(sessions.error as Error).message}</div>}
          {sessions.data?.length === 0 && <EmptyNote icon="phone" title={t('admin.account_page.no_devices')} body={t('admin.account_page.devices_appear_here')} />}
          {(sessions.data ?? []).map((s) => (
            <div key={s.id} className="kv" style={{ alignItems: 'center' }}>
              <span style={{ minWidth: 0 }}>
                <b style={{ display: 'block', color: 'var(--ink)' }}>{s.device}{s.current && <span className="chip g" style={{ marginInlineStart: 8 }}>{t('admin.account_page.this_device')}</span>}</b>
                <small>{t('admin.account_page.since', { when: fmtDate(s.since, 'stamp') })}</small>
              </span>
              {!s.current && <button className="btn sm" disabled={end.isPending} onClick={() => confirmFirst({ title: t('admin.account_page.sign_this_device_out_q'), body: t('admin.account_page.it_signs_in_again'), yes: t('admin.account_page.sign_it_out') }, () => end.mutate(s.id))}>{t('admin.account_page.sign_out')}</button>}
            </div>
          ))}
        </Card>
      </section>
    </Page>
  );
}
