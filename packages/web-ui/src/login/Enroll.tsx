import { useState } from 'react';
import { Qr } from '../Qr';
import { Icon } from '../Icon';
import { t } from '../i18n';

/**
 * Adding an authenticator at the first sign-in, as three steps: scan the code, or type the key (in groups of four, copied with
 * one press) into an app that cannot scan, then type the code it shows into the boxes below. On a phone or tablet, where the
 * code on its own screen cannot be scanned, a button opens the authenticator app with the key.
 */
export function Enroll({ secret, uri }: { secret: string; uri: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => void navigator.clipboard?.writeText(secret).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => undefined);
  return (
    <section className="enr" aria-label={t('ui.login.enroll.title')}>
      <div className="enr-qr"><Qr value={uri} size={136} label={t('ui.login.enroll.qr_label')} /></div>
      <ol className="enr-s">
        <li>
          <span className="n" aria-hidden="true">1</span>
          <div><b>{t('ui.login.enroll.scan')}</b>
            <a className="btn sm enr-open" href={uri}><Icon name="next" size={16} />{t('ui.login.enroll.open_app')}</a></div>
        </li>
        <li>
          <span className="n" aria-hidden="true">2</span>
          <div><b>{t('ui.login.enroll.or_type')}</b>
            <div className="enr-k">
              <code aria-label={secret}>{(secret.match(/.{1,4}/g) ?? []).map((g, i) => <span key={i}>{g}</span>)}</code>
              <button type="button" className="btn sm" onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={16} />{copied ? t('ui.login.enroll.copied') : t('ui.login.enroll.copy')}</button>
            </div>
          </div>
        </li>
        <li>
          <span className="n" aria-hidden="true">3</span>
          <div><b>{t('ui.login.enroll.then_type')}</b></div>
        </li>
      </ol>
    </section>
  );
}
