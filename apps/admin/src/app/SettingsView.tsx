import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HttpError } from '@tangent/api-client';
import { maySetting } from '@tangent/config-engine';
import { SETTINGS_META, SchoolSettingsSchema, TIGHTEN, settingOwner, topicsFor, type SettingKey } from '@tangent/contracts';
import { EmptyCard, EmptyNote, ErrorLine, Field, Icon, Segmented, SettingRow, settingText, useShake, t, useUnsaved, Skeleton, FormError, problem } from '@tangent/web-ui';
import { useApp } from './context';
import { useGrades } from './kit';
import { useShellChrome } from './Layout';
import { Card, Page, useToast } from './Page';
import { usePageTabs } from './tabs';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** What a setting is before a school changes it (its default), when it has one. */
const usual = (k: SettingKey): unknown => { const d = (SchoolSettingsSchema.shape as Record<string, { safeParse: (x: unknown) => { success: boolean; data?: unknown } }>)[k]?.safeParse(undefined); return d?.success ? d.data : undefined; };

/**
 * Settings as the school changes them itself (docs/one-shot-plan.md §3.1), in the parts a school thinks in (SETTING_TOPICS): each
 * part a card that reads its settings in words, with what the school changed from the usual marked, and changes them together
 * (one part at a time, saved with an optional reason). Whoever may change each (`maySetting`: `settings.manage` and sight of the
 * module, or the module's own setup permission) sees Change; a risky one goes to Approvals for a second person; one Tangent locked
 * reads with the reason. A search finds a setting by its words, and "Changed by the school" shows what is not as it came.
 */
export function SettingsEditor({ keys: asked, title = t('admin.settings_view.settings'), say }: { keys: string[]; title?: string; say: (text: string, tone?: 'ok' | 'bad') => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const shake = useShake();
  useGrades(); // a setting for some grades names them the school's way
  // What Tangent sets is not shown at all: a school reads only what it can change (or what Tangent fixed on its own setting).
  const keys = asked.filter((k): k is SettingKey => k in SETTINGS_META && !SETTINGS_META[k as SettingKey].notUsedYet && settingOwner(k) === 'school');
  const q = useQuery({ queryKey: ['settings-edit'], queryFn: app.api.settings.edit });
  const [open, setOpen] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const [note, setNote] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const [find, setFind] = useState('');
  const [only, setOnly] = useState<'all' | 'changed'>('all');
  const v = q.data;
  const may = (k: string) => maySetting(k, app.user.permissions);
  const can = keys.some(may);
  const locked = (k: string) => v?.locks.find((l) => l.key === k);
  // A floor (security, privacy) still lets the school be stricter, so it stays editable.
  const readOnly = (k: SettingKey) => !may(k) || (!!locked(k) && !TIGHTEN[k]);
  const value = (k: string) => (k in edits ? edits[k] : v?.values[k]);
  const parts = topicsFor(keys, title);
  const part = parts.find((p) => p.key === open);
  const changed = v && part ? part.keys.filter((k) => k in edits && !same(edits[k], v.values[k])) : [];
  useUnsaved(changed.length > 0, false, changed.map((k) => SETTINGS_META[k].label));
  const close = () => { setOpen(null); setEdits({}); setNote(''); setErr({}); };
  const save = useMutation({
    mutationFn: () => app.api.settings.change({ expectedVersion: v!.version, changes: Object.fromEntries(changed.map((k) => [k, edits[k]])), note: note.trim() }),
    onSuccess: (r) => {
      close();
      void qc.invalidateQueries({ queryKey: ['settings-edit'] });
      void qc.invalidateQueries({ queryKey: ['config'] });
      void qc.invalidateQueries({ queryKey: ['settings'] });
      say('pending' in r ? t('admin.settings_view.sent_for_a_second_person') : t('admin.settings_view.saved_the_admin_and_the'));
    },
    onError: (e) => {
      setErr(problem(e));
      if (e instanceof HttpError && e.code === 'conflict') void qc.invalidateQueries({ queryKey: ['settings-edit'] });
      shake.hit();
      // A long editor scrolls its first message into view, and a toast says it wherever the person is looking.
      say((e as Error).message, 'bad');
      requestAnimationFrame(() => document.querySelector('.setpart.on .emsg')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    },
  });
  if (q.isLoading && !v) return <Skeleton kind="form" rows={4} />;
  if (q.isError && !v) return <Card title={title}><ErrorLine>{(q.error as Error).message}</ErrorLine><button className="btn sm" style={{ marginTop: 8 }} onClick={() => void q.refetch()}>{t('admin.settings_view.try_again')}</button></Card>;
  if (!v) return null;
  if (!keys.length) return <EmptyCard title={title} icon="setup" heading={t('admin.settings_view.nothing_to_set_here')} body={t('admin.settings_view.this_part_of_the_school')} />;
  const words = (k: SettingKey) => { const said = settingText(SETTINGS_META[k], v.values[k]);
    return said === settingText(SETTINGS_META[k], undefined) ? (SETTINGS_META[k].kind === 'vocabulary' ? t('admin.settings_view.the_usual_words') : t('admin.settings_view.none_yet')) : said; };
  // Changed from the usual: a default the school moved off. A setting that starts empty (a tax name, a list) is filled, not changed.
  const blank = (x: unknown) => x === undefined || x === null || x === '' || (Array.isArray(x) && !x.length) || (typeof x === 'object' && !Array.isArray(x) && !Object.keys(x as object).length);
  const mine = (k: SettingKey) => { const u = usual(k); return !blank(u) && !same(v.values[k], u); };
  const ours = keys.filter(mine).length;
  const needle = find.trim().toLowerCase();
  const fits = (k: SettingKey) => (only === 'all' || mine(k)) && (!needle || `${SETTINGS_META[k].label} ${SETTINGS_META[k].help ?? ''} ${words(k)}`.toLowerCase().includes(needle));
  const shown = parts.map((p) => ({ ...p, keys: p.key === open ? p.keys : p.keys.filter(fits) })).filter((p) => p.keys.length);
  const lockNote = (k: SettingKey) => { const lock = locked(k); return lock && `${TIGHTEN[k] ? t('admin.settings_view.tangent_sets_the_minimum_here') : t('admin.settings_view.set_by_tangent_for_your_2')}${lock.note ? ` ${lock.note}` : ''}`; };
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="fend" style={{ gap: 12, flexWrap: 'wrap' }}>
        <div style={{ width: 300, maxWidth: '100%' }}><Field label="" icon="search" type="search" aria-label={t('admin.settings_view.find')} placeholder={t('admin.settings_view.find_a_setting')} value={find} onChange={setFind} /></div>
        <Segmented label={t('admin.settings_view.show')} value={only} onChange={setOnly} options={[{ value: 'all', label: t('admin.settings_view.every_setting') }, { value: 'changed', label: t('admin.settings_view.changed_by_school'), count: ours }]} />
      </div>
      {!can && <div className="help" style={{ margin: 0 }}>{t('admin.settings_view.you_can_see_these_settings')}</div>}
      {!shown.length && <EmptyNote icon="search" title={only === 'changed' && !needle ? t('admin.settings_view.nothing_changed') : t('admin.settings_view.no_setting_matches')} body={only === 'changed' && !needle ? t('admin.settings_view.nothing_changed_body') : undefined} />}
      {shown.map((p) => {
        const editing = p.key === open;
        const editable = p.keys.some((k) => !readOnly(k));
        return (
          <section key={p.key} className={`card setpart${editing ? ' on' : ''} ${editing ? shake.cls : ''}`} aria-label={p.title}>
            <div className="ch" style={{ gap: 12, alignItems: 'flex-start' }}>
              <span className="vc grow" style={{ minWidth: 0 }}><h2>{p.title}</h2>{p.help && <small className="help" style={{ margin: 0 }}>{p.help}</small>}</span>
              {editable && !editing && <button className="btn sm" disabled={!!open} data-tip={open ? t('admin.settings_view.finish_the_other_first') : undefined} onClick={() => setOpen(p.key)}>{t('admin.settings_view.change')}</button>}
            </div>
            {editing ? (
              <div className="stack" style={{ gap: 4 }}>
                {p.keys.map((k) => <SettingRow key={k} open meta={SETTINGS_META[k]} value={value(k)} error={err[k]} disabled={readOnly(k)} ctx={{ ...v, previewDocument: app.api.settings.previewDocument }}
                  note={lockNote(k) || SETTINGS_META[k].help} onChange={(x) => { setEdits((e) => ({ ...e, [k]: x })); setErr({}); }} />)}
                <FormError err={err} />
                <div className="fend" style={{ gap: 10, marginTop: 12 }}>
                  <div style={{ flex: 1, minWidth: 220 }}><Field label={t('admin.settings_view.why_optional_kept_in_the')} value={note} onChange={setNote} maxLength={200} placeholder={t('admin.settings_view.for_example_the_board_changed')} /></div>
                  <button className="btn" disabled={save.isPending} onClick={close}>{t('admin.settings_view.cancel')}</button>
                  <button className="btn pri" disabled={!changed.length || save.isPending} onClick={() => save.mutate()}>{save.isPending ? t('admin.settings_view.saving') : changed.length > 1 ? t('admin.settings_view.save_changes', { length: changed.length }) : t('admin.settings_view.save')}</button>
                </div>
              </div>
            ) : (
              <div className="setread">
                {p.keys.map((k) => { const lock = lockNote(k);
                  return (
                    <div key={k} className="setline">
                      <span className="setl">{SETTINGS_META[k].label}{SETTINGS_META[k].risky && <span className="chip a">{t('admin.settings_view.needs_a_second_person')}</span>}</span>
                      <span className="setv"><b>{words(k)}</b>
                        {mine(k) && <span className="chip v">{t('admin.settings_view.changed')}</span>}
                        {lock && <span className="chip" data-tip={lock}><Icon name="lock" size={12} />{t('admin.settings_view.by_tangent')}</span>}
                        {mine(k) && <small className="setwas">{t('admin.settings_view.usual_was', { was: settingText(SETTINGS_META[k], usual(k)) })}</small>}</span>
                    </div>
                  ); })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Any page's Settings tab (`<page>/settings`): the page's own title and tabs, and the settings its module puts there. */
export function SettingsTab({ path }: { path: string }) {
  const { shell } = useShellChrome();
  const { tabs } = usePageTabs(path);
  const { toast, say } = useToast();
  const page = shell?.menu.flatMap((g) => g.pages).find((p) => p.href === path);
  // Only for people whose menu has this Settings tab; anyone else is sent to the page's first tab (usePageTabs).
  if (!page?.tabs.some((x) => x.key === 'settings')) return null;
  return (
    <Page title={page?.label ?? t('admin.settings_view.settings')} sub={t('admin.settings_view.how_this_part_of_the')} toast={toast} tabs={tabs}>
      <SettingsEditor keys={page?.settings ?? []} say={say} />
    </Page>
  );
}
