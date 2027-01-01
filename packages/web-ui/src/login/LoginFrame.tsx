import type { ReactNode } from 'react';
import { TangentIcon } from '../TangentIcon';
import { t } from '../i18n';
import { useTheme } from '../theme';
import { LoginArt, type LoginScene } from './LoginArt';
import './login.css';

/** The page a person signs in or joins on: a picture of its own on the left, what they fill in on the right. Without a scene (the school is not known yet) the left side waits. */
export function LoginFrame({ scene, brand, mark, label, shake = '', children }: { scene?: LoginScene; brand: string; /** The school's own mark; Tangent's without one. */ mark?: ReactNode; label: string; shake?: string; children: ReactNode }) {
  const { cls } = useTheme();
  const words = scene === 'fleet' ? [t('ui.use_login.run_every_school_from_one'), t('ui.use_login.releases_cells_support_and_billing')]
    : scene === 'blocks' ? [t('ui.use_login.every_childs_day_in_good_hands'), t('ui.use_login.daily_reports_pickups_and')]
    : [t('ui.use_login.everything_the_school_office_needs'), t('ui.use_login.attendance_notices_and_every')];
  return (
    <div className={`pg-login nest ${cls}`} style={{ width: '100%', minHeight: '100dvh', padding: 12 }}>
      <div className={`fr ${shake}`} style={{ minHeight: 'calc(100dvh - 24px)' }}>
        <div className="lgrid">
          <section className={`pnl ${scene ?? ''}`} aria-label={t('ui.login.view.welcome')}>
            {scene && <LoginArt scene={scene} />}
            <div className="pb">{mark ?? <span className="lg" style={{ background: 'none' }}><TangentIcon /></span>}{brand}</div>
            {scene && <div className="ptx"><h2 className="ph1">{words[0]}</h2><p className="ph2">{words[1]}</p></div>}
          </section>
          <section className="form" aria-label={label}>{children}</section>
        </div>
      </div>
    </div>
  );
}
