import { useContext } from 'react';
import { NotFoundTile, useTheme } from '@tangent/web-ui';
import { AppContext } from '../../app/context';
import { url } from '../../app/base';

export function NotFoundPage() {
  const app = useContext(AppContext);
  const theme = useTheme(); // this page is outside the shell, so it takes the theme itself
  const home = () => (app ? app.go('/') : (window.location.href = url('/')));
  return (
    <div className={`nest ${theme.cls}`} style={{ minHeight: '100dvh', padding: 12, display: 'grid', placeItems: 'center' }}>
      <div style={{ maxWidth: 880, width: '100%' }}>
        <NotFoundTile home={url('/')} onHome={home} onSearch={() => (app ? app.go('/?search=1') : (window.location.href = url('/?search=1')))} />
      </div>
    </div>
  );
}
