import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EmptyNote, EmptyState, Field, Icon, t, tintFor } from '@tangent/web-ui';
import type { MigrationRow } from '@tangent/contracts';
import { Page, useToast } from '../../app/Page';
import { useApp } from '../../app/context';
import { url } from '../../app/base';

const KIND_TONE: Record<MigrationRow['kind'], string> = { expand: 'ok', backfill: 'info', contract: 'warn' };
const KIND_WORD: Record<MigrationRow['kind'], string> = { expand: t('console.migrations_tab.adds'), backfill: t('console.migrations_tab.fills_in'), contract: t('console.migrations_tab.removes') };
const KIND_HELP: Record<MigrationRow['kind'], string> = { expand: t('console.migrations_tab.adds_something_new_safe_to'), backfill: t('console.migrations_tab.fills_in_old_rows'), contract: t('console.migrations_tab.removes_something_old_runs_last') };
/** The newest changes the table always shows; older ones that every school has fold into one row. */
const NEWEST = 5;

/** A migration's file name can break after each underscore, so a long one wraps on a phone instead of running past its card. */
const breakable = (tag: string) => tag.replace(/_/g, '_​');
/** "0086_staff_machine_id" → "Staff machine id". */
const named = (tag: string) => { const w = tag.replace(/^\d+_/, '').replace(/_/g, ' '); return w.charAt(0).toUpperCase() + w.slice(1); };
const initials = (name: string) => name.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const number = (tag: string) => tag.match(/^\d+/)?.[0] ?? tag;

/** Releases → Database changes (design/hue/src/RvMigrations.html): where the schools are, any school that stopped on a change
 * and why, and each change, newest first, with how many schools have it. */
export function MigrationsTab({ tabs }: { tabs: React.ReactNode }) {
  const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const q = useQuery({ queryKey: ['migrations'], queryFn: app.api.releases.migrations, refetchInterval: 15_000 });
  const [find, setFind] = useState('');
  const [all, setAll] = useState(false);
  const retry = useMutation({
    mutationFn: (schoolId: string) => app.api.actions.request({ action: 'migration.run', schoolId, params: {}, dryRun: false }),
    onSuccess: (r) => { void qc.invalidateQueries({ queryKey: ['migrations'] }); say(r.status === 'pending_approval' ? t('console.migrations_tab.sent_for_a_second_person') : r.summary, r.status === 'failed' ? 'bad' : 'ok'); },
    onError: (e) => say((e as Error).message, 'bad'),
  });
  const rows = q.data ?? [];
  const schools = rows[0]?.schools ?? [];
  const total = schools.length;
  const stateOf = (id: string) => {
    const states = rows.map((m) => m.schools.find((s) => s.id === id)?.state);
    return states.includes('failed') ? 'failed' : states.includes('pending') ? 'pending' : 'applied';
  };
  const upToDate = schools.filter((s) => stateOf(s.id) === 'applied').length;
  const stopped = schools.filter((s) => stateOf(s.id) === 'failed').length;
  const waiting = total - upToDate - stopped;
  const stops = rows.flatMap((m) => m.schools.filter((s) => s.state === 'failed').map((s) => ({ ...s, tag: m.tag })));
  const latest = rows.at(-1)?.tag ?? '';
  const pct = (n: number) => `${total ? (n / total) * 100 : 0}%`;
  const newest = [...rows].reverse();
  const everywhere = (m: MigrationRow) => m.schools.every((s) => s.state === 'applied');
  const words = find.trim().toLowerCase();
  const shown = words ? newest.filter((m) => m.tag.toLowerCase().includes(words) || named(m.tag).toLowerCase().includes(words))
    : all ? newest : newest.filter((m, i) => i < NEWEST || !everywhere(m));
  const folded = words || all ? [] : newest.filter((m, i) => i >= NEWEST && everywhere(m));
  const canRun = app.can('schools.write');
  const open = (id: string) => app.go(`/schools/${id}/technical`);
  return (
    <Page title={t('console.migrations_tab.releases')} sub={t('console.migrations_tab.sub')} tabs={tabs} toast={toast} loading={q.isLoading}
      error={q.isError ? { message: (q.error as Error).message, retry: () => void q.refetch() } : null}>
      {rows.length === 0 ? (
        <div><EmptyState scene="migrations" onAction={() => app.go('/releases')} /></div>
      ) : (
        <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="card deep" style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: 40, padding: 28 }}>
            <div className="vc" style={{ gap: 10, flex: '1 1 320px', minWidth: 0 }}>
              <span className="lbl">{t('console.migrations_tab.where_the_schools_are')}</span>
              <div className="fig" style={{ fontSize: 56, lineHeight: '60px' }}>{t('console.migrations_tab.n_of_m', { n: upToDate, m: total })}</div>
              <span className="note">{t('console.migrations_tab.have_every_change')} <b className="mono" style={{ color: 'var(--on-deep)', overflowWrap: 'anywhere' }}>{breakable(latest)}</b></span>
              <div className="bar" style={{ height: 12, marginTop: 6 }}>{upToDate > 0 && <i style={{ width: pct(upToDate), background: 'var(--ok-d)' }}></i>}{waiting > 0 && <i style={{ width: pct(waiting), background: 'var(--bright)' }}></i>}{stopped > 0 && <i style={{ width: pct(stopped), background: 'var(--bad-d)' }}></i>}</div>
              <div className="meta" style={{ color: 'var(--on-deep2)' }}>
                <span><span className="dot" style={{ '--c': 'var(--ok-d)' } as React.CSSProperties}></span> {t('console.migrations_tab.up_to_date_n', { n: upToDate })}</span>
                <span><span className="dot" style={{ '--c': 'var(--bright)' } as React.CSSProperties}></span> {t('console.migrations_tab.still_to_get_n', { n: waiting })}</span>
                <span><span className="dot" style={{ '--c': 'var(--bad-d)' } as React.CSSProperties}></span> {t('console.migrations_tab.stopped_n', { n: stopped })}</span>
              </div>
            </div>
            <div className="vc" style={{ gap: 14, flex: '1.5 1 440px', minWidth: 0 }}>
              <span className="lbl">{t('console.migrations_tab.the_order')}</span>
              <div className="steps" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))' }}>
                {(['expand', 'backfill', 'contract'] as const).map((k) => (
                  <div key={k} className="ystep" style={{ boxShadow: 'inset 0 0 0 1px var(--deep3)' }}>
                    <span className={`tag xs ${KIND_TONE[k]}`} style={{ alignSelf: 'flex-start' }}>{KIND_WORD[k]}</span>
                    <b style={{ color: 'var(--on-deep)' }}>{t(`console.migrations_tab.step_${k}`)}</b>
                    <p style={{ color: 'var(--on-deep2)' }}>{t(`console.migrations_tab.step_${k}_body`)}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {stops.length > 0 && (
            <section className="card" style={{ gap: 12, boxShadow: 'inset 0 0 0 1.5px var(--bad)' }}>
              <div className="ch"><span className="ht bad"><Icon name="warning" /></span><h2>{t('console.migrations_tab.n_stopped', { n: stops.length })}</h2><small>{t('console.migrations_tab.keeps_running')}</small></div>
              <div className="rows" style={{ margin: 0 }}>
                {stops.map((s) => {
                  const tint = tintFor(s.name);
                  return (
                    <div key={`${s.id}-${s.tag}`} className="row" style={{ flexWrap: 'wrap' }}>
                      <span className="av" style={{ background: tint.bg, color: tint.fg }} aria-hidden="true">{initials(s.name)}</span>
                      <span className="grow"><b>{s.name} · <span className="mono" style={{ overflowWrap: 'anywhere' }}>{breakable(s.tag)}</span></b><small>{s.error ?? t('console.migrations_tab.no_reason')}</small></span>
                      <a className="btn sm" href={url(`/schools/${s.id}/technical`)} onClick={(e) => { e.preventDefault(); open(s.id); }}>{t('console.migrations_tab.open_the_school')}</a>
                      {canRun && <button className="btn sm pri" disabled={retry.isPending} onClick={() => retry.mutate(s.id)}>{t('console.migrations_tab.try_again')}</button>}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="card flush">
            <div className="ch" style={{ padding: '20px 24px 12px', flexWrap: 'wrap', gap: 10 }}>
              <h2>{t('console.migrations_tab.newest_first')}</h2><span className="sp"></span>
              <div style={{ width: 260, maxWidth: '100%' }}><Field label="" icon="search" type="search" aria-label={t('console.migrations_tab.find_a_change')} placeholder={t('console.migrations_tab.find_a_change')} value={find} onChange={setFind} /></div>
            </div>
            {shown.length === 0 ? <div style={{ padding: '0 24px 24px' }}><EmptyNote icon="search" title={t('console.migrations_tab.no_change_found')} body={t('console.migrations_tab.no_change_found_body', { q: find.trim() })} /></div> : (
              <div className="tscroll"><div style={{ '--cols': 'minmax(0,1.4fr) 110px minmax(0,1.6fr) 240px', minWidth: 760 } as React.CSSProperties}>
                <div className="trow h"><span>{t('console.migrations_tab.change')}</span><span>{t('console.migrations_tab.kind')}</span><span>{t('console.migrations_tab.what_that_kind_does')}</span><span>{t('console.migrations_tab.schools_with_it')}</span></div>
                <div className={shown.length > 25 ? 'lscroll' : undefined}>
                  {shown.map((m, i) => {
                    const applied = m.schools.filter((s) => s.state === 'applied').length;
                    const bad = m.schools.filter((s) => s.state === 'failed').length;
                    const left = m.schools.length - applied - bad;
                    const last = i === shown.length - 1 && folded.length === 0;
                    return (
                      <div key={m.tag} className="trow" style={last ? { borderRadius: '0 0 24px 24px' } : undefined}>
                        <span><b>{named(m.tag)}</b><small className="mono" style={{ overflowWrap: 'anywhere' }}>{breakable(m.tag)}</small></span>
                        <span><span className={`tag xs ${KIND_TONE[m.kind]}`}>{KIND_WORD[m.kind]}</span></span>
                        <span className="note-c">{KIND_HELP[m.kind]}</span>
                        <span className="vc" style={{ gap: 6 }}>
                          <span className="fx" style={{ gap: 8, fontSize: 13 }}><b className="num">{applied}</b><span className="t2">{t('console.migrations_tab.of_n', { n: m.schools.length })}</span><span className="sp"></span>
                            {bad ? <span className="tag xs bad">{t('console.migrations_tab.n_stopped_short', { n: bad })}</span> : left ? <span className="tag xs info">{t('console.migrations_tab.n_to_go', { n: left })}</span> : <span className="tag xs ok">{t('console.migrations_tab.everywhere')}</span>}
                          </span>
                          <span className="track"><i style={{ width: `${m.schools.length ? (applied / m.schools.length) * 100 : 0}%`, ...(applied === m.schools.length ? { background: 'var(--ok)' } : {}) }}></i></span>
                        </span>
                      </div>
                    );
                  })}
                </div>
                {folded.length > 0 && (
                  <div className="trow" style={{ minHeight: 56, background: 'var(--s2)', borderRadius: '0 0 24px 24px' }}>
                    <span className="fx" style={{ gap: 10 }}><span className="ht" style={{ width: 32, height: 32, borderRadius: 10, background: 'var(--ok-s)', color: 'var(--ok-i)' }}><Icon name="check" /></span><b>{t('console.migrations_tab.a_to_b', { a: number(folded.at(-1)!.tag), b: number(folded[0]!.tag) })}</b></span>
                    <span></span>
                    <span className="note-c">{t('console.migrations_tab.n_earlier', { n: folded.length })}</span>
                    <span className="r"><a href="#all" onClick={(e) => { e.preventDefault(); setAll(true); }} style={{ color: 'var(--brand-ink)', font: '600 13px/18px var(--ft)' }}>{t('console.migrations_tab.show_them')}</a></span>
                  </div>
                )}
              </div></div>
            )}
          </section>
        </div>
      )}
    </Page>
  );
}
