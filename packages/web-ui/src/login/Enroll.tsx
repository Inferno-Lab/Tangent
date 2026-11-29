import { useState } from 'react';
import { Qr } from '../Qr';
import { Icon } from '../Icon';
import { t } from '../i18n';

/**
 * Adding an authenticator at the first sign-in. The QR code and the step that uses it share one row (the code beside its words,
 * so neither leaves a column empty); the key for an app that cannot scan comes under it, in groups of four with Copy; and the
 * last step labels the code boxes that follow, so it sits on what it asks for. On a phone or tablet, where its own screen cannot
 * be scanned, a button opens the authenticator app with the key.
 */
export function Enroll({ secret, uri }: { secret: string; uri: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => void navigator.clipboard?.writeText(secret).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => undefined);
  return (
    <>
      <section className="enr" aria-label={t('ui.login.enroll.title')}>
        <div className="enr-1">
          <div className="enr-qr"><Qr value={uri} size={128} label={t('ui.login.enroll.qr_label')} /></div>
          <div className="enr-st">
            <span className="n" aria-hidden="true">1</span>
            <b>{t('ui.login.enroll.scan')}</b>
            <small>{t('ui.login.enroll.apps')}</small>
            <a className="btn sm enr-open" href={uri}><Icon name="next" size={16} />{t('ui.login.enroll.open_app')}</a>
          </div>
        </div>
        <div className="enr-2">
          <div className="enr-st">
            <span className="n" aria-hidden="true">2</span>
            <b>{t('ui.login.enroll.or_type')}</b>
          </div>
          <div className="enr-k">
            <code aria-label={secret}>{(secret.match(/.{1,4}/g) ?? []).map((g, i) => <span key={i}>{g}</span>)}</code>
            <button type="button" className="btn sm" onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={16} />{copied ? t('ui.login.enroll.copied') : t('ui.login.enroll.copy')}</button>
          </div>
        </div>
      </section>
      <div className="enr-3"><span className="n" aria-hidden="true">3</span><b>{t('ui.login.enroll.code')}</b></div>
    </>
  );
}
