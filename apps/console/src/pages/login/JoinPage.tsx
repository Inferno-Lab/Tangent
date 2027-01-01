import { useState } from 'react';
import { Field, FormError, Icon, LoginFrame, problem, t, useShake } from '@tangent/web-ui';
import { url } from '../../app/base';
import { makeClient } from '../../app/client';

const client = makeClient(() => undefined);

/** The invitation link: the new team member chooses their password, then signs in and adds an authenticator. */
export function JoinPage() {
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [f, setF] = useState({ password: '', again: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const shake = useShake();
  const go = async () => {
    const p: Record<string, string> = {};
    if (f.password.length < 10) p.password = t('console.join_page.use_at_least_10_characters');
    else if (f.password !== f.again) p.again = t('console.join_page.the_two_do_not_match');
    setErr(p);
    if (Object.keys(p).length) { shake.hit(); return; }
    setBusy(true);
    try { const r = await client.api.join({ token, password: f.password }); setDone(r.email); }
    catch (e) { setErr(problem(e)); shake.hit(); }
    finally { setBusy(false); }
  };
  const signIn = <a className="btn pri go" href={url('/login')}>{t('console.join_page.sign_in')}<Icon name="next" /></a>;
  return (
    <LoginFrame scene="fleet" brand={t('console.login_route.tangent_console')} label={t('console.join_page.join_the_tangent_console')} shake={shake.cls}>
      {done ? (
        <div className="fw">
          <div className="done">
            <span className="okt"><Icon name="check" size={24} /></span>
            <h1>{t('console.join_page.your_password_is_set')}</h1>
            <p className="sub">{t('console.join_page.sign_in_with_and_your', { email: done })}</p>
          </div>
          {signIn}
        </div>
      ) : !token ? (
        <div className="fw">
          <div><h1>{t('console.join_page.this_link_is_incomplete')}</h1><p className="sub">{t('console.join_page.open_the_whole_link')}</p></div>
          {signIn}
        </div>
      ) : (
        <form className="fw" onSubmit={(e) => { e.preventDefault(); if (!busy) void go(); }}>
          <div className="stp" aria-hidden="true"><i className="on" /><i /></div>
          <div><h1>{t('console.join_page.join_the_tangent_console')}</h1><p className="sub">{t('console.join_page.choose_the_password_you')}</p></div>
          <Field icon="lock" label={t('console.join_page.choose_a_password')} type="password" value={f.password} onChange={(password) => { setF({ ...f, password }); setErr({}); }} error={err.password} autoComplete="new-password" hint={t('console.join_page.at_least_10_characters')} />
          <Field icon="lock" label={t('console.join_page.the_same_password_again')} type="password" value={f.again} onChange={(again) => { setF({ ...f, again }); setErr({}); }} error={err.again} autoComplete="new-password" />
          <FormError err={err} />
          <button className="btn pri go" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('console.join_page.saving')}</> : t('console.join_page.set_my_password')}</button>
        </form>
      )}
    </LoginFrame>
  );
}
