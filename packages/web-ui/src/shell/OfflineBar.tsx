import { useEffect, useState } from 'react';
import { Icon } from '../Icon';
import { t } from '../i18n';

/** Says so when the connection drops (a save or a refresh would fail), and goes by itself when it returns. Mounted once by Shell. */
export function OfflineBar() {
  const [off, setOff] = useState(typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => {
    const down = () => setOff(true);
    const up = () => setOff(false);
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => { window.removeEventListener('offline', down); window.removeEventListener('online', up); };
  }, []);
  if (!off) return null;
  return <div className="offbar" role="status"><Icon name="warning" size={16} />{t('ui.offline.message')}</div>;
}
