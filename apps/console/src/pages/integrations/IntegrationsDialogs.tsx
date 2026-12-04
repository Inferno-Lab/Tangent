import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { HttpError } from '@tangent/api-client';
import {
  CAPABILITIES, CAPABILITY_LABELS, INTEGRATION_PROVIDERS, LANGUAGES, MESSAGE_EVENTS, PLATFORM_CAPABILITIES, SUGGESTED_PROVIDERS, SYSTEM_MESSAGES, fieldProblem, providerDef, suggestedFirst,
  type Capability, type ConnectionRow, type IntegrationsView, type ProviderField, type RouteRow, type SchoolRow, type TemplateRow,
} from '@tangent/contracts';
import { Checkbox, Dialog, Field, FilePick, NumberField, Segmented, SelectField, useShake, EmptyNote, t as tr, confirmFirst, type IconName } from '@tangent/web-ui';
import { useApp } from '../../app/context';

/** The Integrations page's dialogs (adding and changing a connection, testing it, routing, mapping a template, the allow list) and what its tabs share. */
export type Say = (m: string, tone?: 'ok' | 'bad') => void;

/** The picture each kind of connection gets in its row. */
export const CAP_ICON: Record<Capability, IconName> = {
  sms: 'messages', whatsapp: 'messages', email: 'mail', push: 'notifications', payments: 'payments', storage: 'archive', maps: 'map', holidays: 'calendar',
  scanning: 'shield', alerts: 'alert', tracking: 'route', webhook: 'link', builds: 'builds', stores: 'mobile', databases: 'database', hosting: 'globe', translation: 'languages', clocks: 'staffTime',
};
/** The connection's state as a tag (design/hue/src/RvIntegrations.html). */
export const STATE_TAG: Record<ConnectionRow['state'], { key: string; tone: string }> = {
  draft: { key: 'console.integrations_page.draft', tone: '' }, test: { key: 'console.integrations_hb.testing', tone: 'info' },
  live: { key: 'console.integrations_page.live', tone: 'ok' }, paused: { key: 'console.integrations_page.paused', tone: '' },
};
export const capOf = (c: ConnectionRow): Capability => providerDef(c.provider)?.capabilities[0] ?? 'email';
const fields = (e: unknown): Record<string, string> => (e instanceof HttpError && Object.keys(e.fields).length ? e.fields : { _: (e as Error).message });
export const STATE: Record<ConnectionRow['state'], { text: string; tone: string }> = { draft: { text: tr('console.integrations_page.draft'), tone: '' }, test: { text: tr('console.integrations_page.test'), tone: 'a' }, live: { text: tr('console.integrations_page.live'), tone: 'g' }, paused: { text: tr('console.integrations_page.paused'), tone: 'c' } };
/** Route settings a capability uses, on top of its connection's own. */
const ROUTE_FIELDS: Partial<Record<Capability, { key: string; label: string; placeholder: string }[]>> = {
  sms: [{ key: 'senderId', label: tr('console.integrations_page.sender_id_for_this_route'), placeholder: 'GRNFLD' }],
  email: [{ key: 'from', label: tr('console.integrations_page.from_address_for_this_route'), placeholder: tr('console.integrations_page.your_school_office_yourschool_org') }],
  storage: [{ key: 'prefix', label: tr('console.integrations_page.folder_prefix_in_the_bucket'), placeholder: 'tangent/' }],
};
/** Every message a text or WhatsApp connection may need a template for: who gets it, and the area it comes from. */
export const MESSAGE_KEYS = [...SYSTEM_MESSAGES.map((m) => ({ key: m.key, label: m.label, text: m.text, to: 'everyone' as const, area: 'sign in' })),
  ...MESSAGE_EVENTS.map((m) => ({ key: m.key, label: m.label, text: m.text, to: m.to, area: m.key.split('.')[0]! }))];

function SecretOrField({ f, value, onChange, error, set }: { f: ProviderField; value: string; onChange: (v: string) => void; error?: string; set?: string }) {
  const label = `${f.label}${f.required ? '' : ' (optional)'}`;
  if (f.kind === 'bool') return <div className="fld"><Checkbox checked={value === 'true'} onChange={(b) => onChange(String(b))} label={f.label} /></div>;
  if (f.kind === 'select') return <div><SelectField label={label} value={value || f.options?.[0]?.[0] || ''} onChange={onChange} error={error} options={(f.options ?? []).map(([value, label]) => ({ value, label }))} />{f.help && !error && <div className="help" style={{ marginTop: 6 }}>{f.help}</div>}</div>;
  if (f.kind === 'number') return <NumberField placeholder={f.placeholder} label={label} value={value} onChange={onChange} error={error} min={0} hint={f.help} />;
  if (f.kind === 'file') return <FileField f={f} label={label} onChange={onChange} error={error} set={set} />;
  if (f.kind === 'json' || f.kind === 'template') {
    return (
      <div className="fld">
        <label htmlFor={`f-${f.key}`}>{label}</label>
        <div className={`inp ${error ? 'err shake' : ''}`} style={{ height: 'auto' }}>
          <textarea id={`f-${f.key}`} className="mono" rows={4} value={value} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} spellCheck={false}
            style={{ width: '100%', border: 0, outline: 0, background: 'none', padding: '12px 0', color: 'var(--ink)', resize: 'vertical' }} />
        </div>
        {(error || f.help) && <div className={error ? 'emsg' : 'help'} style={{ marginTop: 6 }}>{error || f.help}</div>}
      </div>
    );
  }
  return <Field label={label} type={f.kind === 'secret' ? 'password' : f.kind === 'url' ? 'url' : 'text'} value={value} onChange={onChange} error={error} autoComplete="off"
    placeholder={f.kind === 'secret' && set ? tr('console.integrations_page.set_ending_type_to_replace', { set }) : f.placeholder} hint={f.help} />;
}

/** Files are read in the browser and sealed with the connection's keys; only "set" and the last characters ever come back. */
function FileField({ f, label, onChange, error, set }: { f: ProviderField; label: string; onChange: (v: string) => void; error?: string; set?: string }) {
  const [picked, setPicked] = useState('');
  const [tooBig, setTooBig] = useState(false);
  return (
    <div className="fld">
      <label>{label}</label>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className={`chip ${picked || set ? 'g' : ''}`}>{picked ? tr('console.integrations_page.added', { picked }) : set ? tr('console.integrations_page.set_ending', { set }) : tr('console.integrations_page.no_file_yet')}</span>
        <FilePick accept={f.accept} className="btn sm" onPick={(file) => {
          setTooBig(file.size > 512 * 1024);
          if (file.size > 512 * 1024) return;
          const r = new FileReader();
          r.onload = () => { onChange(String(r.result).split(',')[1] ?? ''); setPicked(file.name); };
          r.readAsDataURL(file);
        }}>{picked || set ? tr('console.integrations_page.replace_file') : tr('console.integrations_page.add_the_file')}</FilePick>
      </div>
      {(error || tooBig || f.help) && <div className={error || tooBig ? 'emsg' : 'help'} style={{ marginTop: 6 }}>{error || (tooBig ? tr('console.integrations_page.that_file_is_larger_than') : f.help)}</div>}
    </div>
  );
}

/** Copies a value and says so on the button for a moment. */
export function CopyButton({ text, label = tr('console.integrations_page.copy') }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="btn sm" onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>{done ? tr('console.integrations_page.copied') : label}</button>;
}

/**
 * Adding a connection is a template to fill in, like a credential in n8n: choose the service, then follow its steps beside the
 * form. A new connection is saved as a draft first, so its webhook address can be pasted at the provider before the keys are typed.
 */
export function ConnectionDialog({ c: initial, schools, onClose, onDone }: { c?: ConnectionRow; schools: SchoolRow[]; onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const shake = useShake();
  const [c, setC] = useState<ConnectionRow | undefined>(initial);
  const [cap, setCap] = useState<Capability>(c ? (providerDef(c.provider)?.capabilities[0] ?? 'sms') : 'sms');
  const [provider, setProvider] = useState(c?.provider ?? INTEGRATION_PROVIDERS.find((p) => p.key !== 'sandbox' && p.capabilities.includes(cap))?.key ?? '');
  const def = providerDef(provider);
  const platformOnly = !!def && def.capabilities.every((k) => PLATFORM_CAPABILITIES.includes(k));
  const [name, setName] = useState(c?.name ?? '');
  const [scope, setScope] = useState<'platform' | 'school'>(c?.scope ?? 'platform');
  const [schoolId, setSchoolId] = useState(c?.schoolId ?? schools[0]?.id ?? '');
  // For one school, its country's usual providers come first.
  const country = scope === 'school' ? schools.find((x) => x.id === schoolId)?.country : undefined;
  const providers = suggestedFirst(INTEGRATION_PROVIDERS.filter((p) => p.key !== 'sandbox' && p.capabilities.includes(cap)), country);
  const suggested = new Set((SUGGESTED_PROVIDERS[country ?? ''] ?? []));
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(c?.settings ?? {}).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])));
  const [err, setErr] = useState<Record<string, string>>({});
  const set = (k: string) => (x: string) => { setVals((o) => ({ ...o, [k]: x })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const secretsSet = new Map((c?.secretsSet ?? []).map((s) => [s.key, s.ending]));
  const start = useMutation({
    mutationFn: async () => {
      const r = await app.api.integrations.create({ provider, name: name.trim(), scope: platformOnly ? 'platform' : scope, schoolId: !platformOnly && scope === 'school' ? schoolId : undefined, settings: {}, secrets: {}, draft: true });
      // staleTime 0: the cached list predates the new connection.
      const view = await qc.fetchQuery({ queryKey: ['integrations'], queryFn: app.api.integrations.view, staleTime: 0 });
      return view.connections.find((x) => x.id === r.id)!;
    },
    onSuccess: (row) => setC(row), onError: (e) => { setErr(fields(e)); shake.hit(); },
  });
  const save = useMutation({
    mutationFn: async () => {
      const settings: Record<string, unknown> = {};
      const secrets: Record<string, string> = {};
      const problems: Record<string, string> = {};
      for (const f of def?.fields ?? []) {
        // A dropdown shows its first option until changed: that is the value it saves.
        const raw = vals[f.key] || (f.kind === 'select' ? f.options?.[0]?.[0] ?? '' : '');
        const sealed = f.kind === 'secret' || f.kind === 'file';
        const problem = sealed && !raw && secretsSet.has(f.key) ? null : fieldProblem(f, raw);
        if (problem) problems[f.key] = problem;
        if (sealed) { if (raw) secrets[f.key] = raw; continue; }
        if (raw === '' && f.kind !== 'bool') continue;
        settings[f.key] = f.kind === 'number' ? Number(raw) : f.kind === 'bool' ? raw === 'true' : raw;
      }
      if (Object.keys(problems).length) throw Object.assign(new Error(tr('console.integrations_page.some_fields_need_a_look')), { problems });
      await app.api.integrations.update(c!.id, { name: name.trim(), settings, secrets });
      return c!.state === 'draft' ? tr('console.integrations_page.is_set_up_run_test', { p0: name.trim() }) : tr('console.integrations_page.was_saved', { p0: name.trim(), p1: c!.state === 'live' ? tr('console.integrations_page.its_keys_changed_so_it') : '' });
    },
    onSuccess: onDone,
    onError: (e) => { setErr((e as { problems?: Record<string, string> }).problems ?? fields(e)); shake.hit(); },
  });

  // First: which service, what to call it, who it serves.
  if (!c) {
    return (
      <Dialog title={tr('console.integrations_page.add_a_connection')} onClose={onClose} width={560} shake={shake.cls}>
        <div className="stack">
          <div className="two">
            <SelectField label={tr('console.integrations_page.what_it_does')} value={cap} onChange={(x) => { setCap(x as Capability); setProvider(INTEGRATION_PROVIDERS.find((p) => p.key !== 'sandbox' && p.capabilities.includes(x as Capability))?.key ?? ''); }}
              options={CAPABILITIES.filter((k) => INTEGRATION_PROVIDERS.some((p) => p.key !== 'sandbox' && p.capabilities.includes(k))).map((k) => ({ value: k, label: CAPABILITY_LABELS[k] }))} />
            <SelectField label={tr('console.integrations_page.provider')} value={provider} onChange={setProvider} options={providers.map((p) => ({ value: p.key, label: suggested.has(p.key) ? tr('console.integrations_page.suggested', { name: p.name }) : p.name }))} />
          </div>
          <Field label={tr('console.integrations_page.name')} value={name} onChange={(x) => { setName(x); setErr((e) => ({ ...e, name: '' })); }} error={err.name} placeholder={def ? tr('console.integrations_page.for_every_school', { name: def.name }) : ''} />
          {!platformOnly && <>
            <Segmented label={tr('console.integrations_page.who_it_serves')} value={scope} onChange={setScope} options={[{ value: 'platform', label: tr('console.integrations_page.every_school_tangent_wide') }, { value: 'school', label: tr('console.integrations_page.one_school') }]} />
            {scope === 'school' && <SelectField label={tr('console.integrations_page.school')} value={schoolId} onChange={setSchoolId} error={err.schoolId} options={schools.map((s) => ({ value: s.id, label: s.name }))} />}
          </>}
          {platformOnly && <div className="help">{tr('console.integrations_page.tangent_itself_uses_this_so')}</div>}
          {def && <div className="help">{tr('console.integrations_page.next_the_steps', { n: def.steps.length, name: def.name })}</div>}
          {err._ && <div className="emsg" role="alert">{err._}</div>}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
          <button className="btn" onClick={onClose}>{tr('console.integrations_page.cancel')}</button>
          <button className="btn pri" disabled={start.isPending || name.trim().length < 2 || !provider} onClick={() => start.mutate()}>{start.isPending ? tr('console.integrations_page.starting') : tr('console.integrations_page.continue')}</button>
        </div>
      </Dialog>
    );
  }

  // Then: the steps, the webhook address to paste back, and the form.
  return (
    <Dialog title={c.state === 'draft' ? tr('console.integrations_page.set_up', { name: c.name }) : tr('console.integrations_page.change_2', { name: c.name })} tag={def ? { text: def.name, tone: 'v' } : undefined} onClose={onClose} width={860} shake={shake.cls}>
      <div className="grid" style={{ gap: 20 }}>
        <div className="s5" style={{ minWidth: 0 }}>
          <div className="lbl">{tr('console.integrations_page.how_to_get_these_from')}{' '}{def?.name}</div>
          <ol style={{ margin: '8px 0 0', paddingInlineStart: 20, display: 'grid', gap: 8, font: '400 13px/1.5 var(--fb)', color: 'var(--ink2)' }}>
            {def?.steps.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
          {def?.docs && <div className="help" style={{ marginTop: 10 }}><a href={def.docs} target="_blank" rel="noreferrer">{def.name} {tr('console.integrations_page.documentation')}</a></div>}
          {def?.webhooks && c.webhookUrl && (
            <div style={{ marginTop: 16 }}>
              <div className="lbl">{tr('console.integrations_page.webhook_address_to_paste_at')}{' '}{def.name}</div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
                <code className="mono" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', font: '400 12px/1.4 var(--fm)' }}>{c.webhookUrl}</code>
                <CopyButton text={c.webhookUrl} />
              </div>
              <div className="help" style={{ marginTop: 6 }}>{tr('console.integrations_page.events')}{' '}{def.webhooks.events}{tr('console.integrations_page.checked_by')}{' '}{def.webhooks.verifies}.</div>
            </div>
          )}
        </div>
        <div className="s7 stack" style={{ minWidth: 0 }}>
          <Field placeholder={tr('console.integrations_page.name_example')} label={tr('console.integrations_page.name')} value={name} onChange={(x) => { setName(x); setErr((e) => ({ ...e, name: '' })); }} error={err.name} />
          {def?.fields.map((f) => <SecretOrField key={f.key} f={f} value={vals[f.key] ?? ''} onChange={set(f.key)} error={err[f.key]} set={secretsSet.get(f.key)} />)}
          {err._ && <div className="emsg" role="alert">{err._}</div>}
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{c.state === 'draft' ? tr('console.integrations_page.finish_later') : tr('console.integrations_page.cancel')}</button>
        <button className="btn pri" disabled={save.isPending || !name.trim()} onClick={() => save.mutate()}>{save.isPending ? tr('console.integrations_page.saving') : tr('console.integrations_page.save')}</button>
      </div>
    </Dialog>
  );
}

export function TestDialog({ c, onClose }: { c: ConnectionRow; onClose: () => void }) {
  const app = useApp();
  const def = providerDef(c.provider);
  const [to, setTo] = useState('');
  const run = useMutation({ mutationFn: () => app.api.integrations.test(c.id, to.trim() || undefined) });
  const needsTo = def?.capabilities.some((k) => k === 'sms' || k === 'whatsapp' || k === 'email');
  return (
    <Dialog title={tr('console.integrations_page.test_2', { name: c.name })} tag={{ text: def?.name ?? c.provider, tone: 'v' }} onClose={onClose} width={500}>
      <div className="stack">
        <div className="help">{def?.testAction}</div>
        {needsTo && <Field label={def?.capabilities.includes('email') ? tr('console.integrations_page.send_to_email') : tr('console.integrations_page.send_to_phone_number')} value={to} onChange={setTo} placeholder={def?.capabilities.includes('email') ? 'you@example.com' : '98220 11002'} />}
        {run.data && <div className={`chip ${run.data.ok ? 'g' : 'c'}`} role="status" style={{ height: 'auto', padding: '10px 12px', whiteSpace: 'normal', lineHeight: 1.45, overflowWrap: 'anywhere' }}>{run.data.detail}</div>}
        {run.isError && <div className="emsg" role="alert">{(run.error as Error).message}</div>}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{tr('console.integrations_page.close')}</button>
        <button className="btn pri" disabled={run.isPending} onClick={() => run.mutate()}>{run.isPending ? tr('console.integrations_page.testing') : run.data ? tr('console.integrations_page.test_again') : tr('console.integrations_page.run_the_test')}</button>
      </div>
    </Dialog>
  );
}

export function DeleteDialog({ c, onClose, onDone }: { c: ConnectionRow; onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const del = useMutation({ mutationFn: () => app.api.integrations.remove(c.id), onSuccess: () => onDone(tr('console.integrations_page.was_deleted', { name: c.name })) });
  return (
    <Dialog title={tr('console.integrations_page.delete_2', { name: c.name })} onClose={onClose} width={460}>
      <p className="help" style={{ margin: 0 }}>{tr('console.integrations_page.its_keys_are_forgotten_and')}</p>
      {del.isError && <div className="emsg" role="alert" style={{ marginTop: 12 }}>{(del.error as Error).message}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{tr('console.integrations_page.cancel')}</button>
        <button className="btn dngf" disabled={del.isPending} onClick={() => del.mutate()}>{del.isPending ? tr('console.integrations_page.deleting') : tr('console.integrations_page.delete')}</button>
      </div>
    </Dialog>
  );
}

export function RouteDialog({ view, schools, capability, schoolId, route, onClose, onDone }: { view: IntegrationsView; schools: SchoolRow[]; capability: Capability; schoolId: string | null; route?: RouteRow; onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const shake = useShake();
  const fit = view.connections.filter((c) => providerDef(c.provider)?.capabilities.includes(capability) && (c.scope === 'platform' || c.schoolId === schoolId));
  const [conn, setConn] = useState(route?.connectionId ?? fit[0]?.id ?? '');
  const [fallback, setFallback] = useState(route?.fallbackId ?? '');
  const [settings, setSettings] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(route?.settings ?? {}).map(([k, x]) => [k, String(x)])));
  const [err, setErr] = useState<Record<string, string>>({});
  const who = schoolId ? schools.find((s) => s.id === schoolId)?.name ?? tr('console.integrations_page.this_school') : tr('console.integrations_page.tangent_default');
  const save = useMutation({
    mutationFn: () => app.api.integrations.route({ capability, schoolId, connectionId: conn, fallbackId: fallback || null, settings: Object.fromEntries(Object.entries(settings).filter(([, x]) => x.trim())) }),
    onSuccess: () => onDone(tr('console.integrations_page.for_now_goes_through', { p0: CAPABILITY_LABELS[capability], who, name: fit.find((c) => c.id === conn)?.name })), onError: (e) => { setErr(fields(e)); shake.hit(); },
  });
  const unroute = useMutation({ mutationFn: () => app.api.integrations.unroute(route!.id), onSuccess: () => onDone(tr('console.integrations_page.no_longer_has_its_own', { who, p1: CAPABILITY_LABELS[capability].toLowerCase() })), onError: (e) => setErr(fields(e)) });
  return (
    <Dialog title={`${CAPABILITY_LABELS[capability]} · ${who}`} onClose={onClose} width={520} shake={shake.cls}>
      {!fit.length ? <EmptyNote icon="integrations" title={`${tr('console.integrations_page.no_connection_can_do_this')} ${who} ${tr('console.integrations_page.yet_add_one_under_connections')}`} /> : (
        <div className="stack">
          <SelectField label={tr('console.integrations_page.connection')} value={conn} onChange={setConn} error={err.connectionId} options={fit.map((c) => ({ value: c.id, label: `${c.name} · ${STATE[c.state].text}` }))} />
          <SelectField label={tr('console.integrations_page.when_it_fails_try')} value={fallback} onChange={setFallback} error={err.fallbackId} options={[{ value: '', label: tr('console.integrations_page.nothing_retry_later') }, ...fit.filter((c) => c.id !== conn).map((c) => ({ value: c.id, label: c.name }))]} />
          {(ROUTE_FIELDS[capability] ?? []).map((f) => <Field key={f.key} label={tr('console.integrations_page.optional', { label: f.label })} value={settings[f.key] ?? ''} onChange={(x) => setSettings((o) => ({ ...o, [f.key]: x }))} placeholder={f.placeholder} />)}
          {err._ && <div className="emsg" role="alert">{err._}</div>}
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        {route && <button className="btn" style={{ marginInlineEnd: 'auto' }} disabled={unroute.isPending} onClick={() => confirmFirst({ title: tr('console.integrations_page.unroute_q'), body: tr('console.integrations_page.unroute_q_body'), yes: tr('console.integrations_page.unroute_q_yes') }, () => unroute.mutate())}>{schoolId ? tr('console.integrations_page.use_the_tangent_default') : tr('console.integrations_page.remove_route')}</button>}
        <button className="btn" onClick={onClose}>{tr('console.integrations_page.cancel')}</button>
        {fit.length > 0 && <button className="btn pri" disabled={save.isPending || !conn} onClick={() => save.mutate()}>{save.isPending ? tr('console.integrations_page.saving') : tr('console.integrations_page.save_route')}</button>}
      </div>
    </Dialog>
  );
}

export function TemplateDialog({ connectionId, messageKey, t, onClose, onDone }: { connectionId: string; messageKey: string; t?: TemplateRow; onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const shake = useShake();
  const m = MESSAGE_KEYS.find((x) => x.key === messageKey)!;
  const [f, setF] = useState({ providerTemplateId: t?.providerTemplateId ?? '', dltTemplateId: t?.dltTemplateId ?? '', approvedText: t?.approvedText ?? m.text, language: t?.language ?? 'en' });
  const [err, setErr] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (x: string) => { setF((o) => ({ ...o, [k]: x })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const save = useMutation({ mutationFn: () => app.api.integrations.template({ connectionId, messageKey, ...f }), onSuccess: () => onDone(tr('console.integrations_page.is_mapped', { label: m.label })), onError: (e) => { setErr(fields(e)); shake.hit(); } });
  const unmap = useMutation({ mutationFn: () => app.api.integrations.untemplate(t!.id), onSuccess: () => onDone(tr('console.integrations_page.is_no_longer_mapped', { label: m.label })) });
  return (
    <Dialog title={m.label} onClose={onClose} width={560} shake={shake.cls}>
      <div className="stack">
        <div className="two">
          <Field label={tr('console.integrations_page.provider_template_id')} value={f.providerTemplateId} onChange={set('providerTemplateId')} error={err.providerTemplateId} placeholder="65f1c…" />
          <Field label={tr('console.integrations_page.dlt_template_id_optional')} value={f.dltTemplateId} onChange={set('dltTemplateId')} error={err.dltTemplateId} placeholder="1107169…" />
        </div>
        <SelectField label={tr('console.integrations_page.language')} value={f.language} onChange={set('language')} options={LANGUAGES.map(([value, label]) => ({ value, label }))} />
        <div className="fld">
          <label htmlFor="tpl-text">{tr('console.integrations_page.approved_wording')}</label>
          <div className={`inp ${err.approvedText ? 'err shake' : ''}`} style={{ height: 'auto' }}>
            <textarea id="tpl-text" rows={4} placeholder={tr('console.integrations_page.approved_text_example')} value={f.approvedText} onChange={(e) => set('approvedText')(e.target.value)} style={{ width: '100%', border: 0, outline: 0, background: 'none', padding: '12px 0', color: 'var(--ink)', resize: 'vertical', font: 'inherit' }} />
          </div>
          <div className={err.approvedText ? 'emsg' : 'help'} style={{ marginTop: 6 }}>{err.approvedText || tr('console.integrations_page.paste_it_exactly_as_approved')}</div>
        </div>
        {err._ && <div className="emsg" role="alert">{err._}</div>}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        {t && <button className="btn" style={{ marginInlineEnd: 'auto' }} disabled={unmap.isPending} onClick={() => unmap.mutate()}>{tr('console.integrations_page.unmap')}</button>}
        <button className="btn" onClick={onClose}>{tr('console.integrations_page.cancel')}</button>
        <button className="btn pri" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? tr('console.integrations_page.saving') : tr('console.integrations_page.save')}</button>
      </div>
    </Dialog>
  );
}

export function AllowDialog({ list, onClose, onDone }: { list: string[]; onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const [text, setText] = useState(list.join('\n'));
  const save = useMutation({ mutationFn: () => app.api.integrations.allowList(text.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)), onSuccess: (r) => onDone(tr('console.integrations_page.on_the_allow_list', { length: r.allowList.length })) });
  return (
    <Dialog title={tr('console.integrations_page.allow_list')} tag={{ text: tr('console.integrations_page.sandbox_mode'), tone: 'a' }} onClose={onClose} width={480}>
      <div className="fld">
        <label htmlFor="allow">{tr('console.integrations_page.phone_numbers_and_email_addresses')}</label>
        <div className="inp" style={{ height: 'auto' }}>
          <textarea id="allow" className="mono" rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={tr('console.integrations_page.9822011002_you_tangent_app')} style={{ width: '100%', border: 0, outline: 0, background: 'none', padding: '12px 0', color: 'var(--ink)', resize: 'vertical' }} />
        </div>
        <div className="help" style={{ marginTop: 6 }}>{tr('console.integrations_page.for_trying_real_providers_on')}</div>
      </div>
      {save.isError && <div className="emsg" role="alert" style={{ marginTop: 12 }}>{(save.error as Error).message}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{tr('console.integrations_page.cancel')}</button>
        <button className="btn pri" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? tr('console.integrations_page.saving') : tr('console.integrations_page.save')}</button>
      </div>
    </Dialog>
  );
}
