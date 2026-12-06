import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HttpError } from '@tangent/api-client';
import { VAULT_FILE_MAX, VAULT_KINDS, VAULT_KIND_INFO, fmtDate, type VaultField, type VaultItem, type VaultItemInput, type VaultKind, type VaultRow, type VaultView } from '@tangent/contracts';
import { AreaField, Checkbox, DateField, Dialog, EmptyCard, EmptyNote, EmptyState, Field, FilePick, Icon, Menu, NumberField, Select, SelectField, Skeleton, busyFor, confirmFirst, t, useShake, type IconName } from '@tangent/web-ui';
import { Card, Page, useToast } from '../../app/Page';
import { useApp } from '../../app/context';
import { ago, when } from '../../app/format';
import { usePageTabs } from '../../app/tabs';

type Say = (text: string, tone?: 'ok' | 'bad') => void;
const KIND_OPTIONS = VAULT_KINDS.map((k) => ({ value: k, label: VAULT_KIND_INFO[k].label }));
const today = () => new Date().toISOString().slice(0, 10);
const daysTo = (day: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / 86_400_000);

/** A strong password made here, in the browser: 22 characters from letters, digits and signs, every kind present. */
export function makePassword(length = 22): string {
  const sets = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!@#$%^&*-_=+?'];
  const all = sets.join('');
  const pick = (s: string) => { const r = new Uint32Array(1); crypto.getRandomValues(r); return s[r[0]! % s.length]!; };
  const out = [...sets.map(pick), ...Array.from({ length: length - sets.length }, () => pick(all))];
  for (let i = out.length - 1; i > 0; i--) { const r = new Uint32Array(1); crypto.getRandomValues(r); const j = r[0]! % (i + 1); [out[i], out[j]] = [out[j]!, out[i]!]; }
  return out.join('');
}

/** A file picked in the browser as base64 (no data: prefix), or its text. */
const readAs = (f: File, text: boolean) => new Promise<string>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(text ? String(r.result) : String(r.result).replace(/^data:[^,]*,/, ''));
  r.onerror = () => no(new Error(t('console.vault_page.that_file_could_not_be_read')));
  if (text) r.readAsText(f); else r.readAsDataURL(f);
});
const saveBlob = (blob: Blob, name: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

const KIND_ICON: Record<VaultKind, IconName> = {
  login: 'person', key: 'key', database: 'database', server: 'layers', certificate: 'shield', signing: 'mobile', bank: 'card', recovery: 'lock', bundle: 'columns', document: 'file', note: 'edit',
};
const initials = (who: string) => who.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/**
 * The vault: every password, key, code and secret file Tangent depends on. Every super admin opens it as any page (nothing more
 * to type); each item is sealed before it is stored, every look and copy is recorded, earlier versions are kept, and a deleted
 * item waits thirty days in the bin.
 */
export function VaultPage() {
  const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const [find, setFind] = useState('');
  const [folder, setFolder] = useState('');
  const [kind, setKind] = useState('');
  const [starred, setStarred] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [older, setOlder] = useState<string | null>(null);
  const [dlg, setDlg] = useState<'import' | 'export' | 'restore' | null>(null);
  const q = useQuery({ queryKey: ['vault'], queryFn: app.api.vault.view, enabled: app.can('vault.use') });
  // Opening an item is a look the vault records, so nothing opens until someone picks it, and it is read again only after a change.
  const item = useQuery({ queryKey: ['vault-item', open], queryFn: () => app.api.vault.get(open!), enabled: !!open && app.can('vault.use'), staleTime: Infinity, refetchOnWindowFocus: false });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['vault'] });
  const reload = () => { void qc.invalidateQueries({ queryKey: ['vault-item', open] }); refresh(); };
  const v = q.data;
  const h = v?.health;
  const flagged = h ? new Set([...h.weak, ...h.reused.flat(), ...h.due, ...h.expiring, ...h.expired, ...h.old, ...h.noOwner, ...h.noAuthenticator]).size : undefined;
  const { tab, tabs } = usePageTabs('/vault', { items: v?.items.length, health: flagged, bin: v?.bin.length });
  if (!app.can('vault.use')) {
    return (
      <Page title={t('console.vault_page.vault')} sub={t('console.vault_page.sub')}>
        <div><EmptyCard title={t('console.vault_page.vault')} chip={{ text: t('console.vault_page.super_admins_only'), tone: 'a' }} icon="lock" heading={t('console.vault_page.the_vault_is_for_super')} body={t('console.vault_page.ask_a_super_admin')} /></div>
      </Page>
    );
  }
  const items = v?.items ?? [];
  const needle = find.trim().toLowerCase();
  const shown = items.filter((r) => (!folder || r.folder === folder) && (!kind || r.kind === kind) && (!starred || r.favorite)
    && (!needle || [r.title, r.url, r.username, r.folder, VAULT_KIND_INFO[r.kind].label].some((x) => x.toLowerCase().includes(needle))))
    .sort((a, b) => Number(!a.folder) - Number(!b.folder) || a.folder.localeCompare(b.folder) || Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title));
  const groups = [...new Set(shown.map((r) => r.folder))].map((f) => ({ folder: f, rows: shown.filter((r) => r.folder === f) }));
  const reused = new Set(h?.reused.flat() ?? []);
  const tag = (r: VaultRow) => {
    if (h?.expired.includes(r.id)) return <span className="tag xs bad">{t('console.vault_page.expired')}</span>;
    if (h?.weak.includes(r.id)) return <span className="tag xs bad">{t('console.vault_page.weak')}</span>;
    if (reused.has(r.id)) return <span className="tag xs bad">{t('console.vault_page.used_twice')}</span>;
    if (r.expiresOn && h?.expiring.includes(r.id)) return <span className="tag xs warn">{t('console.vault_page.n_days', { n: daysTo(r.expiresOn) })}</span>;
    if (h?.due.includes(r.id)) return <span className="tag xs warn">{t('console.vault_page.due')}</span>;
    return null;
  };
  const sub = (r: VaultRow) => [r.username, VAULT_KIND_INFO[r.kind].label, r.expiresOn ? t('console.vault_page.expires_day', { day: fmtDate(r.expiresOn, 'day') }) : r.files ? t('console.vault_page.n_files', { n: r.files }) : t('console.vault_page.changed_ago', { ago: ago(r.updatedAt) })].filter(Boolean).join(' · ');
  const cards: { key: string; icon: IconName; bad: boolean; n: number; title: string; help: string; none: string }[] = h ? [
    { key: 'weak', icon: 'warning', bad: true, n: h.weak.length, title: t('console.vault_page.weak'), help: t('console.vault_page.weak_card'), none: t('console.vault_page.weak_none') },
    { key: 'reused', icon: 'copy', bad: true, n: h.reused.length, title: t('console.vault_page.used_twice'), help: t('console.vault_page.used_twice_card'), none: t('console.vault_page.used_twice_none') },
    { key: 'due', icon: 'time', bad: false, n: h.due.length, title: t('console.vault_page.due_to_change_2'), help: t('console.vault_page.due_card'), none: t('console.vault_page.due_none') },
    { key: 'expiring', icon: 'calendarEnd', bad: false, n: h.expiring.length + h.expired.length, title: t('console.vault_page.expiring_soon'), help: t('console.vault_page.expiring_card'), none: t('console.vault_page.expiring_none') },
    { key: 'noOwner', icon: 'person', bad: false, n: h.noOwner.length, title: t('console.vault_page.nobody_looks_after'), help: t('console.vault_page.nobody_card'), none: t('console.vault_page.nobody_none') },
  ] : [];
  const r = open ? item.data : undefined;
  return (
    <Page title={t('console.vault_page.vault')} sub={t('console.vault_page.sub')} toast={toast} tabs={tabs} loading={q.isLoading}
      error={q.isError ? { message: (q.error as Error).message, retry: () => void q.refetch() } : null}
      actions={<span className="tgrow">
        <button className="btn" onClick={() => setDlg('import')}><Icon name="upload" />{t('console.vault_page.import')}</button>
        <button className="btn pri" onClick={() => setAdding(true)}><Icon name="plus" />{t('console.vault_page.add_an_item')}</button>
      </span>}
      overlays={<>
        {adding && v && <Editor view={v} onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); refresh(); say(t('console.vault_page.saved_sealed')); setOpen(id); app.go('/vault'); }} />}
        {editing && v && r && <Editor view={v} item={r} onClose={() => setEditing(false)} onDone={() => { setEditing(false); reload(); say(t('console.vault_page.saved_sealed')); }} />}
        {older && r && <VersionDialog item={r} versionId={older} onClose={() => setOlder(null)} onDone={() => { setOlder(null); reload(); say(t('console.vault_page.earlier_version_back')); }} />}
        {dlg === 'import' && <ImportDialog folders={v?.folders ?? []} onClose={() => setDlg(null)} onDone={(m) => { setDlg(null); refresh(); say(m); }} />}
        {dlg === 'export' && <ExportDialog onClose={() => setDlg(null)} onDone={(m) => { setDlg(null); say(m); }} />}
        {dlg === 'restore' && <RestoreDialog onClose={() => setDlg(null)} onDone={(m) => { setDlg(null); refresh(); say(m); }} />}
      </>}>
      {tab === 'items' && (items.length === 0 ? <div><EmptyState scene="vault" onAction={() => setAdding(true)} /></div> : (
        <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="ccs" style={{ '--cn': 5 } as CSSProperties}>
            {cards.map((c) => (
              <button key={c.key} type="button" className="cc" style={{ textAlign: 'start', cursor: 'pointer' }} onClick={() => app.go('/vault/health')}>
                <span className="fx" style={{ gap: 10 }}><span className={`ht ${!c.n ? 'info' : c.bad ? 'bad' : 'warn'}`} style={{ width: 32, height: 32, borderRadius: 10 }}><Icon name={c.icon} size={16} /></span><b className="d num" style={{ fontSize: 26, lineHeight: '30px' }}>{c.n}</b></span>
                <span className="vc"><b>{c.title}</b><small className="t2" style={{ fontSize: 12, lineHeight: '16px' }}>{c.n ? c.help : c.none}</small></span>
              </button>
            ))}
          </section>

          <div className="split" style={{ '--sc': '400px minmax(0,1fr)', alignItems: 'stretch' } as CSSProperties}>
            <section className="card" style={{ padding: 16, gap: 12 }}>
              <Field label="" icon="search" type="search" aria-label={t('console.vault_page.find')} placeholder={t('console.vault_page.find_example')} value={find} onChange={setFind} />
              <div className="fbar">
                <div style={{ flex: 1, minWidth: 0 }}><Select aria-label={t('console.vault_page.folder')} value={folder} onChange={setFolder} options={[{ value: '', label: t('console.vault_page.every_folder') }, ...(v?.folders ?? []).map((f) => ({ value: f, label: f }))]} /></div>
                <div style={{ flex: 1, minWidth: 0 }}><Select aria-label={t('console.vault_page.kind')} value={kind} onChange={setKind} options={[{ value: '', label: t('console.vault_page.every_kind') }, ...KIND_OPTIONS]} /></div>
                <button type="button" className="ib" aria-pressed={starred} aria-label={t('console.vault_page.starred_only')} data-tip={t('console.vault_page.starred_only')} onClick={() => setStarred(!starred)} style={starred ? { color: 'var(--brand-ink)' } : undefined}><Icon name={starred ? 'starred' : 'star'} /></button>
              </div>
              {shown.length === 0 ? <EmptyNote icon="search" title={t('console.vault_page.nothing_matches')} body={t('console.vault_page.try_another_word')} /> : (
                <div className="vc lscroll" style={{ flex: '1 1 200px', minHeight: 200, maxHeight: 'none' }}>
                  {groups.map((g) => (
                    <div key={g.folder} className="vc">
                      <div className="gh"><span>{g.folder || t('console.vault_page.no_folder')}</span><span className="num">· {g.rows.length}</span></div>
                      {g.rows.map((x) => (
                        <div key={x.id} className={`li ${open === x.id ? 'on' : ''}`} role="button" tabIndex={0} aria-current={open === x.id || undefined} style={{ cursor: 'pointer' }}
                          onClick={() => setOpen(x.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(x.id); } }}>
                          <span className="ht" style={{ width: 36, height: 36, borderRadius: 12 }}><Icon name={KIND_ICON[x.kind]} /></span>
                          <span className="grow"><b>{x.title}</b><small>{sub(x)}</small></span>
                          {x.favorite && <Icon name="starred" size={16} style={{ color: 'var(--brand-ink)' }} />}
                          {tag(x)}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <div className="vc" style={{ gap: 20 }}>
              {!open ? <EmptyCard title={t('console.vault_page.nothing_open')} icon="lock" heading={t('console.vault_page.pick_an_item')} body={t('console.vault_page.pick_an_item_body')} />
                : item.isLoading ? <section className="card"><Skeleton kind="form" rows={5} /></section>
                : item.isError || !r ? <section className="card"><EmptyNote icon="warning" title={t('console.vault_page.it_did_not_open')} body={(item.error as Error)?.message ?? ''} /></section>
                : <ItemPanel r={r} view={v!} say={say} onEdit={() => setEditing(true)} onOlder={setOlder} onChanged={reload} onBinned={() => { setOpen(null); refresh(); say(t('console.vault_page.moved_to_the_bin')); }} />}
            </div>
          </div>
        </div>
      ))}
      {tab === 'health' && v && <Health view={v} onOpen={(id) => { setOpen(id); app.go('/vault'); }} onCopy={setDlg} />}
      {tab === 'bin' && v && <Bin rows={v.bin} say={say} onChanged={refresh} />}
    </Page>
  );
}

function Health({ view, onOpen, onCopy }: { view: VaultView; onOpen: (id: string) => void; onCopy: (d: 'export' | 'restore') => void }) {
  const byId = new Map(view.items.map((i) => [i.id, i]));
  const h = view.health;
  const groups: { key: string; title: string; help: string; ids: string[] }[] = [
    { key: 'expired', title: t('console.vault_page.expired'), help: t('console.vault_page.expired_help'), ids: h.expired },
    { key: 'expiring', title: t('console.vault_page.expiring_soon'), help: t('console.vault_page.expiring_help'), ids: h.expiring },
    { key: 'due', title: t('console.vault_page.due_to_change_2'), help: t('console.vault_page.due_help'), ids: h.due },
    { key: 'reused', title: t('console.vault_page.reused'), help: t('console.vault_page.reused_help'), ids: h.reused.flat() },
    { key: 'weak', title: t('console.vault_page.weak'), help: t('console.vault_page.weak_help'), ids: h.weak },
    { key: 'old', title: t('console.vault_page.old'), help: t('console.vault_page.old_help'), ids: h.old },
    { key: 'noAuthenticator', title: t('console.vault_page.no_authenticator'), help: t('console.vault_page.no_authenticator_help'), ids: h.noAuthenticator },
    { key: 'noOwner', title: t('console.vault_page.no_owner'), help: t('console.vault_page.no_owner_help'), ids: h.noOwner },
  ];
  const any = groups.some((g) => g.ids.length);
  if (!view.items.length) return <div><EmptyState scene="vault" /></div>;
  return (
    <section className="grid">
      <Card title={t('console.vault_page.a_locked_copy')} span="s12">
        <div className="help" style={{ marginTop: 0 }}>{t('console.vault_page.a_locked_copy_help')}</div>
        <div className="tgrow"><button className="btn" onClick={() => onCopy('export')}><Icon name="download" />{t('console.vault_page.download_a_locked_copy')}</button><button className="btn" onClick={() => onCopy('restore')}><Icon name="upload" />{t('console.vault_page.restore_a_locked_copy')}</button></div>
      </Card>
      {!any && <div className="card s12 rise"><EmptyNote icon="checkCircle" title={t('console.vault_page.nothing_needs_a_look')} body={t('console.vault_page.nothing_needs_a_look_body')} /></div>}
      {groups.filter((g) => g.ids.length).map((g) => (
        <Card key={g.key} title={g.title} chip={<span className={`chip ${['expired', 'reused', 'weak'].includes(g.key) ? 'c' : 'a'}`}>{g.ids.length}</span>} span="s12">
          <div className="help" style={{ marginTop: 0 }}>{g.help}</div>
          {g.ids.map((id, i) => {
            const r = byId.get(id);
            return r ? <div key={`${id}${i}`} className="kv"><span style={{ overflowWrap: 'anywhere' }}>{r.title}</span><button className="btn sm" onClick={() => onOpen(id)}>{t('console.vault_page.open')}</button></div> : null;
          })}
        </Card>
      ))}
    </section>
  );
}

function Bin({ rows, say, onChanged }: { rows: VaultRow[]; say: Say; onChanged: () => void }) {
  const app = useApp();
  const back = useMutation({ mutationFn: (id: string) => app.api.vault.restore(id), onSuccess: () => { onChanged(); say(t('console.vault_page.restored')); }, onError: (e) => say((e as Error).message, 'bad') });
  const purge = useMutation({ mutationFn: (id: string) => app.api.vault.purge(id), onSuccess: () => { onChanged(); say(t('console.vault_page.deleted_for_good')); }, onError: (e) => say((e as Error).message, 'bad') });
  if (!rows.length) return <div><EmptyState scene="vaultbin" onAction={() => app.go('/vault')} /></div>;
  return (
    <Card title={t('console.vault_page.bin')} chip={<span className="chip">{rows.length}</span>}>
      <div className="help" style={{ marginTop: 0 }}>{t('console.vault_page.bin_help')}</div>
      {rows.map((r) => {
        const left = Math.max(0, 30 - Math.floor((Date.now() - Date.parse(r.deletedAt!)) / 86_400_000));
        return (
          <div key={r.id} className="kv" style={{ alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ minWidth: 0, flex: '1 1 220px' }}><b style={{ color: 'var(--ink)', overflowWrap: 'anywhere' }}>{r.title}</b><br /><small style={{ color: 'var(--ink3)' }}>{t('console.vault_page.deleted_ago_left', { ago: ago(r.deletedAt), n: left })}</small></span>
            <span className="tgrow">
              <button className="btn sm" disabled={busyFor(back, r.id)} onClick={() => back.mutate(r.id)}>{t('console.vault_page.restore')}</button>
              <button className="btn sm dng" disabled={busyFor(purge, r.id)} onClick={() => confirmFirst({ title: t('console.vault_page.delete_for_good_q'), body: t('console.vault_page.delete_for_good_q_body'), yes: t('console.vault_page.delete_for_good_q_yes') }, () => purge.mutate(r.id))}>{t('console.vault_page.delete_for_good')}</button>
            </span>
          </div>
        );
      })}
    </Card>
  );
}

/** One item opened beside the list: each value hidden until shown, copied with one click, its live code, files, who looked and earlier versions. */
function ItemPanel({ r, view, say, onEdit, onOlder, onChanged, onBinned }: { r: VaultItem; view: VaultView; say: Say; onEdit: () => void; onOlder: (id: string) => void; onChanged: () => void; onBinned: () => void }) {
  const app = useApp();
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState(false);
  const [allLooks, setAllLooks] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const star = useMutation({ mutationFn: () => app.api.vault.favorite(r.id, !r.favorite), onSuccess: onChanged, onError: (e) => say((e as Error).message, 'bad') });
  const bin = useMutation({ mutationFn: () => app.api.vault.bin(r.id), onSuccess: onBinned, onError: (e) => say((e as Error).message, 'bad') });
  const upload = useMutation({
    mutationFn: async (f: File) => {
      if (f.size > VAULT_FILE_MAX) throw new Error(t('console.vault_page.a_file_can_be_at_most', { mb: VAULT_FILE_MAX / 1024 / 1024 }));
      return app.api.vault.addFile(r.id, { name: f.name, mime: f.type || 'application/octet-stream', data: await readAs(f, false) });
    },
    onSuccess: () => { onChanged(); say(t('console.vault_page.file_kept')); }, onError: (e) => say((e as Error).message, 'bad'),
  });
  const dropFile = useMutation({ mutationFn: (fid: string) => app.api.vault.removeFile(fid), onSuccess: () => { onChanged(); say(t('console.vault_page.file_removed')); }, onError: (e) => say((e as Error).message, 'bad') });
  const copy = async (field: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      say(t('console.vault_page.copied_cleared_in_30'));
      void app.api.vault.copied(r.id, field).catch(() => undefined);
      // The clipboard is cleared after half a minute, unless something else was copied since.
      setTimeout(() => void navigator.clipboard.readText().then((now) => (now === value ? navigator.clipboard.writeText('') : undefined)).catch(() => undefined), 30_000);
    } catch { say(t('console.vault_page.the_browser_did_not_copy'), 'bad'); }
  };
  const download = (f: VaultItem['attachments'][number]) => void app.api.vault.file(f.id).then((b) => saveBlob(b, f.name), (e: Error) => say(e.message, 'bad'));
  const info = VAULT_KIND_INFO[r.kind];
  const weak = view.health.weak.includes(r.id), old = view.health.old.includes(r.id);
  const copyBtn = (label: string, value: string) => <button className="ib sm" aria-label={t('console.vault_page.copy')} data-tip={t('console.vault_page.copy')} onClick={() => void copy(label, value)}><Icon name="copy" size={16} /></button>;
  const showBtn = (key: string) => <button className="ib sm" aria-label={shown[key] ? t('console.vault_page.hide') : t('console.vault_page.show')} data-tip={shown[key] ? t('console.vault_page.hide') : t('console.vault_page.show')} onClick={() => setShown((s) => ({ ...s, [key]: !s[key] }))}><Icon name={shown[key] ? 'hide' : 'show'} size={16} /></button>;
  const secret = (key: string, label: string, value: string, multiline = false, extra?: ReactNode) => (
    <div key={key} className="vf"><span>{label}</span>
      <span className="vc" style={{ gap: 6, padding: '8px 0' }}><span className="mono" style={{ overflowWrap: 'anywhere', whiteSpace: multiline && shown[key] ? 'pre-wrap' : undefined, ...(shown[key] ? {} : { letterSpacing: '.18em' }) }}>{shown[key] ? value : '••••••••••••••••'}</span>{extra}</span>
      <span className="acts">{showBtn(key)}{copyBtn(label, value)}</span></div>
  );
  const plain = (label: string, value: string) => <div key={label} className="vf"><span>{label}</span><span className="mono" style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', padding: '8px 0' }}>{value}</span><span className="acts">{copyBtn(label, value)}</span></div>;
  const strength = r.password && (
    <span className="fx" style={{ gap: 8, flexWrap: 'wrap' }}>
      <span className="track" style={{ width: 120 }}><i style={{ width: weak ? '30%' : old ? '70%' : '100%', background: weak ? 'var(--bad)' : old ? 'var(--warn)' : 'var(--ok)' }}></i></span>
      <small className="t2" style={{ fontSize: 12 }}>{[weak ? t('console.vault_page.weak') : t('console.vault_page.strong'), r.rotateDays && r.rotateDue ? (daysTo(r.rotateDue) > 0 ? t('console.vault_page.change_every_due_in', { n: r.rotateDays, d: daysTo(r.rotateDue) }) : t('console.vault_page.change_every_due_now', { n: r.rotateDays })) : ''].filter(Boolean).join(' · ')}</small>
    </span>
  );
  const looks = allLooks ? r.activity : r.activity.slice(0, 3);
  return (
    <>
      <section className="card" style={{ gap: 6 }}>
        <div className="fx" style={{ gap: 14, paddingBottom: 10, flexWrap: 'wrap' }}>
          <span className="ht" style={{ width: 48, height: 48, borderRadius: 16 }}><Icon name={KIND_ICON[r.kind]} /></span>
          <span className="grow" style={{ minWidth: 200 }}><b className="d" style={{ fontSize: 22, lineHeight: '28px', display: 'block', overflowWrap: 'anywhere' }}>{r.title}</b>
            <span className="meta">{r.folder && <span>{r.folder}</span>}<span>{info.label}</span><span>{t('console.vault_page.changed_ago_by', { ago: ago(r.updatedAt) })} <b>{r.updatedBy}</b></span></span></span>
          <button className="ib" aria-pressed={r.favorite} aria-label={r.favorite ? t('console.vault_page.unstar') : t('console.vault_page.star')} data-tip={r.favorite ? t('console.vault_page.unstar') : t('console.vault_page.star')} disabled={star.isPending} onClick={() => star.mutate()} style={r.favorite ? { color: 'var(--brand-ink)' } : undefined}><Icon name={r.favorite ? 'starred' : 'star'} /></button>
          <button className="btn" onClick={onEdit}>{t('console.vault_page.change')}</button>
          <button ref={more} className="ib" aria-haspopup="menu" aria-expanded={menu} aria-label={t('console.vault_page.more')} data-tip={t('console.vault_page.more')} onClick={() => setMenu(!menu)}><Icon name="more" /></button>
          <Menu open={menu} anchor={more} onClose={() => setMenu(false)} label={t('console.vault_page.more')}>
            <button role="menuitem" className="dng" onClick={() => { setMenu(false); confirmFirst({ title: t('console.vault_page.move_to_bin_q'), body: t('console.vault_page.move_to_bin_q_body'), yes: t('console.vault_page.move_to_bin_q_yes') }, () => bin.mutate()); }}>{t('console.vault_page.move_to_the_bin')}</button>
          </Menu>
        </div>
        <div className="vc">
          {r.username && plain(t('console.vault_page.username'), r.username)}
          {r.password && secret('password', info.secret ?? t('console.vault_page.secret'), r.password, false, strength)}
          {r.url && plain(t('console.vault_page.address'), r.url)}
          {r.totp && <TotpRow id={r.id} onCopy={(c) => void copy(t('console.vault_page.authenticator_code'), c)} />}
          {r.fields.map((f, i) => (f.secret ? secret(`f${i}`, f.label, f.value, f.multiline) : f.value ? plain(f.label, f.value) : null))}
          {r.expiresOn && <div className="vf"><span>{t('console.vault_page.expires')}</span><span>{fmtDate(r.expiresOn, 'day')}</span><span></span></div>}
          {r.notes && <div className="vf"><span>{t('console.vault_page.notes')}</span><span className="note-c" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: '8px 0' }}>{r.notes}</span><span></span></div>}
          <div className="vf"><span>{t('console.vault_page.files')}</span>
            <span className="fx" style={{ gap: 8, flexWrap: 'wrap', padding: '8px 0' }}>
              {r.attachments.map((f) => (
                <span key={f.id} className="att"><Icon name="file" size={16} /><button type="button" className="lnk" style={{ font: 'inherit', overflowWrap: 'anywhere' }} onClick={() => download(f)} data-tip={t('console.vault_page.download')}>{f.name}</button><small className="num">{size(f.size)}</small>
                  <button type="button" className="ib sm" style={{ width: 26, height: 26, boxShadow: 'none', background: 'transparent' }} aria-label={t('console.vault_page.remove_file', { name: f.name })} data-tip={t('console.vault_page.remove')} disabled={busyFor(dropFile, f.id)}
                    onClick={() => confirmFirst({ title: t('console.vault_page.remove_file_q'), body: t('console.vault_page.remove_file_q_body'), yes: t('console.vault_page.remove_file_q_yes') }, () => dropFile.mutate(f.id))}><Icon name="close" size={14} /></button></span>
              ))}
              <FilePick className="btn sm quiet" disabled={upload.isPending} onPick={(f) => upload.mutate(f)}><Icon name="plus" size={16} />{upload.isPending ? t('console.vault_page.keeping') : t('console.vault_page.add_a_file')}</FilePick>
            </span><span></span></div>
        </div>
        <div className="meta" style={{ paddingTop: 12, borderTop: '1px solid var(--line)' }}>
          <span>{r.ownerName ? <>{t('console.vault_page.looked_after_by_label')} <b>{r.ownerName}</b></> : t('console.vault_page.nobody_looks_after_it')}</span>
          <span>{t('console.vault_page.version')} <b className="num">{r.version}</b></span>
          <span>{t('console.vault_page.opened_this_month', { n: r.openedThisMonth })}</span>
        </div>
      </section>
      <div className="g" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }} data-even>
        <section className="card">
          <div className="ch"><h2>{t('console.vault_page.who_looked')}</h2>{r.activity.length > 3 && <button type="button" className="lnk" onClick={() => { setAllLooks(!allLooks); }}>{allLooks ? t('console.vault_page.fewer') : t('console.vault_page.all_n', { n: r.activity.length })}<Icon name={allLooks ? 'caretUp' : 'next'} size={16} /></button>}</div>
          {!r.activity.length ? <EmptyNote icon="show" title={t('console.vault_page.first_look')} body={t('console.vault_page.first_look_body')} /> : (
            <div className={`rows ${allLooks ? 'lscroll' : ''}`}>
              {looks.map((a, i) => <div key={i} className="row"><span className="av sm" aria-hidden="true">{initials(a.actor)}</span><span className="grow"><b style={{ overflowWrap: 'anywhere' }}>{did(a)}</b><small>{when(a.at)}</small></span></div>)}
            </div>
          )}
        </section>
        <section className="card">
          <div className="ch"><h2>{t('console.vault_page.earlier_versions')}</h2><small className="num">{r.versions.length}</small></div>
          {!r.versions.length ? <EmptyNote icon="layers" title={t('console.vault_page.no_earlier_version')} body={t('console.vault_page.no_earlier_version_body')} /> : (
            <div className="rows lscroll">
              {r.versions.map((x) => <div key={x.id} className="row"><span className="grow"><b>{t('console.vault_page.version_n', { n: x.version })}</b><small>{fmtDate(x.at.slice(0, 10), 'day')} · {x.changedBy}</small></span><button className="btn sm" onClick={() => onOlder(x.id)}>{t('console.vault_page.look')}</button></div>)}
            </div>
          )}
        </section>
      </div>
    </>
  );
}

/** One line of an item's history as a sentence: who did what. */
function did(a: VaultItem['activity'][number]): string {
  const who = a.actor, what = a.detail;
  switch (a.action) {
    case 'vault.opened': return t('console.vault_page.did_opened', { who });
    case 'vault.copied': return t('console.vault_page.did_copied', { who, what });
    case 'vault.added': return t('console.vault_page.did_added', { who });
    case 'vault.changed': return t('console.vault_page.did_changed', { who });
    case 'vault.imported': return t('console.vault_page.did_imported', { who });
    case 'vault.binned': return t('console.vault_page.did_binned', { who });
    case 'vault.restored': return t('console.vault_page.did_restored', { who });
    case 'vault.file_added': return t('console.vault_page.did_file_added', { who, what });
    case 'vault.file_opened': return t('console.vault_page.did_file_opened', { who, what });
    case 'vault.file_removed': return t('console.vault_page.did_file_removed', { who, what });
    case 'vault.version_opened': return t('console.vault_page.did_version_opened', { who });
    case 'vault.version_restored': return t('console.vault_page.did_version_restored', { who });
    case 'vault.restored_from_copy': return t('console.vault_page.did_restored_from_copy', { who });
    default: return `${who} · ${a.action}`;
  }
}

/** The account's six-digit code, worked out by the server each half minute, with the seconds it has left. */
function TotpRow({ id, onCopy }: { id: string; onCopy: (code: string) => void }) {
  const app = useApp();
  const q = useQuery({ queryKey: ['vault-code', id], queryFn: () => app.api.vault.code(id) });
  const [left, setLeft] = useState(0);
  useEffect(() => { if (q.data) setLeft(q.data.secondsLeft); }, [q.data]);
  useEffect(() => {
    const timer = setInterval(() => setLeft((s) => { if (s <= 1) { void q.refetch(); return 30; } return s - 1; }), 1000);
    return () => clearInterval(timer);
  }, [q.refetch]);
  return (
    <div className="vf"><span>{t('console.vault_page.authenticator')}</span>
      <span className="fx" style={{ gap: 12 }}><span className="mono d" style={{ fontSize: 24, letterSpacing: '.12em' }}>{q.data ? `${q.data.code.slice(0, 3)} ${q.data.code.slice(3)}` : '··· ···'}</span>
        <span className="ring" role="img" aria-label={t('console.vault_page.seconds_left', { n: left })}><svg viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="14" fill="none" stroke="var(--s3)" strokeWidth="3"></circle><circle cx="17" cy="17" r="14" fill="none" stroke="var(--brand)" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(left / 30) * 88} 88`}></circle></svg>{left}</span></span>
      <span className="acts"><button className="ib sm" aria-label={t('console.vault_page.copy')} data-tip={t('console.vault_page.copy')} disabled={!q.data} onClick={() => q.data && onCopy(q.data.code)}><Icon name="copy" size={16} /></button></span></div>
  );
}

function VersionDialog({ item, versionId, onClose, onDone }: { item: VaultItem; versionId: string; onClose: () => void; onDone: () => void }) {
  const app = useApp();
  const q = useQuery({ queryKey: ['vault-version', versionId], queryFn: () => app.api.vault.version(item.id, versionId) });
  const [show, setShow] = useState(false);
  const back = useMutation({ mutationFn: () => app.api.vault.restoreVersion(item.id, versionId, item.version), onSuccess: onDone });
  const x = q.data;
  return (
    <Dialog title={x ? t('console.vault_page.version_of', { n: x.version, title: item.title }) : t('console.vault_page.opening')} onClose={onClose} width={560}>
      {q.isLoading ? <Skeleton kind="form" rows={3} /> : !x ? <EmptyNote icon="warning" title={t('console.vault_page.it_did_not_open')} body={(q.error as Error)?.message ?? ''} /> : (
        <div className="stack">
          <div className="help" style={{ marginTop: 0 }}>{t('console.vault_page.as_it_was_before', { by: x.changedBy, when: when(x.at) })}</div>
          {[[t('console.vault_page.name'), x.title], [t('console.vault_page.address'), x.url], [t('console.vault_page.username'), x.username]].filter(([, v]) => v).map(([k, v]) => <div key={k} className="kv"><span>{k}</span><b style={{ overflowWrap: 'anywhere' }}>{v}</b></div>)}
          {x.password && <div className="kv"><span>{t('console.vault_page.secret')}</span><b className="num" style={{ overflowWrap: 'anywhere' }}>{show ? x.password : '••••••••••••'}</b></div>}
          {x.fields.filter((f) => f.value).map((f, i) => <div key={i} className="kv"><span>{f.label}</span><b style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{f.secret && !show ? '••••••••' : f.value}</b></div>)}
          {back.isError && <div className="emsg" role="alert">{(back.error as Error).message}</div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn" onClick={() => setShow(!show)}><Icon name={show ? 'hide' : 'show'} />{show ? t('console.vault_page.hide') : t('console.vault_page.show')}</button>
            <span className="tgrow"><button className="btn" onClick={onClose}>{t('console.vault_page.back')}</button><button className="btn pri" disabled={back.isPending} onClick={() => back.mutate()}>{t('console.vault_page.put_this_version_back')}</button></span>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** Adding or changing an item: the kind's own fields, then any more; a change is saved against the version that was opened. */
function Editor({ view, item, onClose, onDone }: { view: VaultView; item?: VaultItem; onClose: () => void; onDone: (id: string) => void }) {
  const app = useApp();
  const shake = useShake();
  const start = (k: VaultKind): VaultItemInput => ({ kind: k, title: '', folder: '', url: '', username: '', password: '', totp: '', notes: '', fields: VAULT_KIND_INFO[k].fields.map((f) => ({ label: f.label, value: '', secret: !!f.secret, multiline: !!f.multiline })), expiresOn: null, rotateDays: null, ownerId: app.user.id, favorite: false });
  const [f, setF] = useState<VaultItemInput>(() => (item ? { kind: item.kind, title: item.title, folder: item.folder, url: item.url, username: item.username, password: item.password, totp: item.totp, notes: item.notes, fields: item.fields, expiresOn: item.expiresOn, rotateDays: item.rotateDays, ownerId: item.ownerId, favorite: item.favorite } : start('login')));
  const [reveal, setReveal] = useState(false);
  const [err, setErr] = useState<Record<string, string>>({});
  const [stale, setStale] = useState(false);
  const info = VAULT_KIND_INFO[f.kind];
  const set = (patch: Partial<VaultItemInput>) => { setF((x) => ({ ...x, ...patch })); setErr({}); };
  const setField = (i: number, patch: Partial<VaultField>) => set({ fields: (f.fields ?? []).map((x, j) => (j === i ? { ...x, ...patch } : x)) as VaultField[] });
  const save = useMutation({
    mutationFn: async () => (item ? (await app.api.vault.save(item.id, { ...f, expectedVersion: item.version })).id : (await app.api.vault.create(f)).id),
    onSuccess: (id) => onDone(id),
    onError: (e) => { if (e instanceof HttpError && e.code === 'conflict') setStale(true); setErr(e instanceof HttpError && Object.keys(e.fields).length ? e.fields : { _: (e as Error).message }); shake.hit(); },
  });
  const owners = useMemo(() => [{ value: '', label: t('console.vault_page.nobody_yet') }, ...view.owners.map((o) => ({ value: o.id, label: o.name }))], [view.owners]);
  return (
    <Dialog title={item ? t('console.vault_page.change_item', { title: item.title }) : t('console.vault_page.add_an_item')} onClose={onClose} width={680} shake={shake.cls}>
      <div className="stack">
        {!item && <SelectField label={t('console.vault_page.kind')} value={f.kind} onChange={(k) => setF((x) => ({ ...start(k as VaultKind), title: x.title, folder: x.folder }))} options={KIND_OPTIONS} />}
        <div className="help" style={{ marginTop: 0 }}>{info.help}</div>
        <div className="two">
          <Field label={t('console.vault_page.name')} value={f.title} onChange={(title) => set({ title })} error={err.title} maxLength={120} placeholder={t('console.vault_page.name_example')} />
          <Field label={t('console.vault_page.folder')} value={f.folder ?? ''} onChange={(folder) => set({ folder })} error={err.folder} maxLength={60} placeholder={view.folders[0] ?? t('console.vault_page.folder_example')} hint={view.folders.length ? t('console.vault_page.folders_so_far', { list: view.folders.join(', ') }) : undefined} />
        </div>
        {(info.url || info.username) && <div className="two">
          {info.url && <Field type="url" label={t('console.vault_page.address')} value={f.url ?? ''} onChange={(url) => set({ url })} error={err.url} maxLength={500} placeholder={t('console.vault_page.address_example')} />}
          {info.username && <Field label={t('console.vault_page.username')} value={f.username ?? ''} onChange={(username) => set({ username })} error={err.username} maxLength={200} placeholder={t('console.vault_page.username_example')} autoComplete="off" />}
        </div>}
        {info.secret && (
          <div>
            <Field type={reveal ? 'text' : 'password'} label={info.secret} value={f.password ?? ''} onChange={(password) => set({ password })} error={err.password} maxLength={10_000} placeholder={t('console.vault_page.secret_example')} autoComplete="new-password" />
            <div className="tgrow" style={{ marginTop: 6 }}>
              <button type="button" className="btn sm" onClick={() => setReveal(!reveal)}><Icon name={reveal ? 'hide' : 'show'} />{reveal ? t('console.vault_page.hide') : t('console.vault_page.show')}</button>
              <button type="button" className="btn sm" onClick={() => { set({ password: makePassword() }); setReveal(true); }}><Icon name="key" />{t('console.vault_page.make_a_strong_one')}</button>
            </div>
          </div>
        )}
        {info.totp && <Field spellCheck={false} label={t('console.vault_page.authenticator_key')} value={f.totp ?? ''} onChange={(totp) => set({ totp })} error={err.totp} maxLength={300} placeholder={t('console.vault_page.authenticator_key_example')} hint={t('console.vault_page.authenticator_key_hint')} autoComplete="off" />}
        {(f.fields ?? []).map((x, i) => (
          <div key={i} className="card" style={{ padding: 12, boxShadow: 'none', background: 'var(--s2)' }}>
            <div className="two">
              <Field label={t('console.vault_page.field_name')} value={x.label} onChange={(label) => setField(i, { label })} maxLength={60} placeholder={t('console.vault_page.field_name_example')} error={err[`fields.${i}.label`]} />
              {x.multiline ? <AreaField label={x.label || t('console.vault_page.value')} value={x.value ?? ''} onChange={(value) => setField(i, { value })} rows={3} maxLength={8_000} placeholder={t('console.vault_page.value_example')} />
                : <Field type={x.secret && !reveal ? 'password' : 'text'} label={x.label || t('console.vault_page.value')} value={x.value ?? ''} onChange={(value) => setField(i, { value })} maxLength={8_000} placeholder={t('console.vault_page.value_example')} autoComplete="off" />}
            </div>
            <div className="tgrow" style={{ marginTop: 8 }}>
              <Checkbox checked={!!x.secret} onChange={(secret) => setField(i, { secret })} label={t('console.vault_page.hidden_until_shown')} />
              <Checkbox checked={!!x.multiline} onChange={(multiline) => setField(i, { multiline })} label={t('console.vault_page.several_lines')} />
              <button type="button" className="btn sm" onClick={() => confirmFirst({ title: t('console.vault_page.remove_field_q'), body: t('console.vault_page.remove_field_q_body'), yes: t('console.vault_page.remove_field_q_yes'), danger: false }, () => set({ fields: (f.fields ?? []).filter((_, j) => j !== i) }))}>{t('console.vault_page.remove_field')}</button>
            </div>
          </div>
        ))}
        {(f.fields ?? []).length < 24 && <div><button type="button" className="btn sm" onClick={() => set({ fields: [...(f.fields ?? []), { label: '', value: '', secret: true, multiline: false }] })}><Icon name="plus" />{t('console.vault_page.add_a_field')}</button></div>}
        <AreaField label={t('console.vault_page.notes')} value={f.notes ?? ''} onChange={(notes) => set({ notes })} rows={3} maxLength={20_000} placeholder={t('console.vault_page.notes_example')} />
        <div className="two">
          <DateField label={t('console.vault_page.expires_on_field')} value={f.expiresOn ?? ''} onChange={(d) => set({ expiresOn: d || null })} error={err.expiresOn} hint={t('console.vault_page.expires_hint')} />
          <NumberField label={t('console.vault_page.change_every')} value={f.rotateDays ? String(f.rotateDays) : ''} onChange={(n) => set({ rotateDays: n ? Number(n) : null })} min={1} max={3650} error={err.rotateDays} hint={t('console.vault_page.change_every_hint')} />
        </div>
        <SelectField label={t('console.vault_page.looked_after_by_field')} value={f.ownerId ?? ''} onChange={(o) => set({ ownerId: o || null })} options={owners} error={err.ownerId} />
        <Checkbox checked={!!f.favorite} onChange={(favorite) => set({ favorite })} label={t('console.vault_page.starred')} />
        {err._ && <div className="emsg" role="alert">{err._}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button className="btn" onClick={onClose}>{stale ? t('console.vault_page.close_and_open_again') : t('console.vault_page.cancel')}</button>
          <button className="btn pri" disabled={save.isPending || stale} onClick={() => save.mutate()}>{save.isPending ? t('console.vault_page.saving') : t('console.vault_page.save')}</button>
        </div>
      </div>
    </Dialog>
  );
}

function ImportDialog({ folders, onClose, onDone }: { folders: string[]; onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const shake = useShake();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [folder, setFolder] = useState('');
  const [err, setErr] = useState('');
  const go = useMutation({
    mutationFn: () => app.api.vault.importCsv(file!.text, folder.trim()),
    onSuccess: (r) => onDone(t('console.vault_page.imported', { added: r.added, skipped: r.skipped }) + (r.totpDropped ? ` ${t('console.vault_page.keys_left_out', { n: r.totpDropped })}` : '')),
    onError: (e) => { setErr((e as Error).message); shake.hit(); },
  });
  return (
    <Dialog title={t('console.vault_page.import_a_list')} onClose={onClose} width={520} shake={shake.cls}>
      <div className="stack">
        <p style={{ marginTop: 0 }}>{t('console.vault_page.import_help')}</p>
        <div className="tgrow"><FilePick accept=".csv,text/csv" onPick={(f) => void readAs(f, true).then((text) => { setFile({ name: f.name, text }); setErr(''); }, (e: Error) => setErr(e.message))}><Icon name="upload" />{file ? file.name : t('console.vault_page.choose_the_file')}</FilePick></div>
        <Field label={t('console.vault_page.into_folder')} value={folder} onChange={setFolder} maxLength={60} placeholder={folders[0] ?? t('console.vault_page.folder_example')} hint={t('console.vault_page.into_folder_hint')} />
        <div className="help">{t('console.vault_page.delete_the_file_after')}</div>
        {err && <div className="emsg" role="alert">{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}><button className="btn" onClick={onClose}>{t('console.vault_page.cancel')}</button><button className="btn pri" disabled={!file || go.isPending} onClick={() => go.mutate()}>{go.isPending ? t('console.vault_page.importing') : t('console.vault_page.import')}</button></div>
      </div>
    </Dialog>
  );
}

function ExportDialog({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const shake = useShake();
  const [p, setP] = useState({ a: '', b: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const go = useMutation({
    mutationFn: () => app.api.vault.exportAll(p.a),
    onSuccess: (r) => { saveBlob(new Blob([r.file], { type: 'application/json' }), r.name); onDone(t('console.vault_page.locked_copy_downloaded')); },
    onError: (e) => { setErr(e instanceof HttpError && Object.keys(e.fields).length ? { a: Object.values(e.fields)[0]! } : { _: (e as Error).message }); shake.hit(); },
  });
  const check = () => {
    if (p.a.length < 12) setErr({ a: t('console.vault_page.at_least_12') });
    else if (p.a !== p.b) setErr({ b: t('console.vault_page.the_two_differ') });
    else { go.mutate(); return; }
    shake.hit();
  };
  return (
    <Dialog title={t('console.vault_page.download_a_locked_copy')} onClose={onClose} width={520} shake={shake.cls}>
      <div className="stack">
        <p style={{ marginTop: 0 }}>{t('console.vault_page.export_help')}</p>
        <div className="two">
          <Field type="password" label={t('console.vault_page.passphrase')} value={p.a} onChange={(a) => { setP({ ...p, a }); setErr({}); }} error={err.a} maxLength={200} placeholder={t('console.vault_page.passphrase_example')} autoComplete="new-password" />
          <Field type="password" label={t('console.vault_page.passphrase_again')} value={p.b} onChange={(b) => { setP({ ...p, b }); setErr({}); }} error={err.b} maxLength={200} placeholder={t('console.vault_page.passphrase_example')} autoComplete="new-password" />
        </div>
        <div className="help">{t('console.vault_page.export_warning')}</div>
        {err._ && <div className="emsg" role="alert">{err._}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}><button className="btn" onClick={onClose}>{t('console.vault_page.cancel')}</button><button className="btn pri" disabled={go.isPending} onClick={check}>{go.isPending ? t('console.vault_page.locking') : t('console.vault_page.download')}</button></div>
      </div>
    </Dialog>
  );
}

function RestoreDialog({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const shake = useShake();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [pass, setPass] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const go = useMutation({
    mutationFn: () => app.api.vault.restoreCopy(file!.text, pass),
    onSuccess: (r) => onDone(t('console.vault_page.restored_from_copy', { added: r.added, skipped: r.skipped })),
    onError: (e) => { setErr(e instanceof HttpError && Object.keys(e.fields).length ? { pass: Object.values(e.fields)[0]! } : { _: (e as Error).message }); shake.hit(); },
  });
  return (
    <Dialog title={t('console.vault_page.restore_a_locked_copy')} onClose={onClose} width={520} shake={shake.cls}>
      <div className="stack">
        <p style={{ marginTop: 0 }}>{t('console.vault_page.restore_help')}</p>
        <div className="tgrow"><FilePick accept=".tangentvault,application/json" onPick={(f) => void readAs(f, true).then((text) => { setFile({ name: f.name, text }); setErr({}); }, (e: Error) => setErr({ _: e.message }))}><Icon name="upload" />{file ? file.name : t('console.vault_page.choose_the_copy')}</FilePick></div>
        <Field type="password" label={t('console.vault_page.passphrase')} value={pass} onChange={(v) => { setPass(v); setErr({}); }} error={err.pass} maxLength={200} placeholder={t('console.vault_page.passphrase_example')} autoComplete="off" />
        {err._ && <div className="emsg" role="alert">{err._}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}><button className="btn" onClick={onClose}>{t('console.vault_page.cancel')}</button><button className="btn pri" disabled={!file || pass.length < 12 || go.isPending} onClick={() => go.mutate()}>{go.isPending ? t('console.vault_page.restoring') : t('console.vault_page.restore')}</button></div>
      </div>
    </Dialog>
  );
}
