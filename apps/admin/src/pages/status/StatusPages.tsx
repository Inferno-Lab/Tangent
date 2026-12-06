import { useContext } from 'react';
import { NotFoundTile, useTheme } from '@tangent/web-ui';
import { AppContext } from '../../app/context';

export function NotFoundPage() {
  const app = useContext(AppContext);
  const theme = useTheme(); // this page is outside the shell, so it takes the theme itself
  return (
    <div className={`nest ${theme.cls}`} style={{ minHeight: '100dvh', padding: 12, display: 'grid', placeItems: 'center' }}>
      <div style={{ maxWidth: 880, width: '100%' }}>
        <NotFoundTile home={app?.base || '/'} onHome={() => app?.go('/') ?? (window.location.href = '/')} onSearch={() => app?.go('/?search=1') ?? (window.location.href = '/')} />
      </div>
    </div>
  );
}
