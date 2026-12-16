import { useContext } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RouteNotFound, closest, t, useTheme } from '@tangent/web-ui';
import { AppContext } from '../../app/context';
import { session } from '../../app/client';
import { path as inConsole, url } from '../../app/base';
import { PAGES } from '../../app/nav';

/** A page that does not exist: a status board whose code flips from 200 to 404, beside the closest routes that answer. */
export function NotFoundPage({ about }: { about: () => Promise<{ environment: string }> }) {
  const app = useContext(AppContext);
  const theme = useTheme(); // this page is outside the shell, so it takes the theme itself
  const env = useQuery({ queryKey: ['about'], queryFn: about, staleTime: Infinity, retry: false }).data?.environment;
  const go = (to: string) => (app ? app.go(to) : (window.location.href = url(to)));
  // Only the routes this person may open; before sign-in, the ones everyone may.
  const can = (p?: string) => !p || (session.read()?.user.permissions as string[] | undefined)?.includes(p) === true;
  const asked = inConsole(window.location.pathname);
  const routes = closest(asked, PAGES.filter((p) => p.to !== '/' && can(p.needs)).map((p) => ({ label: p.label, path: p.to })))
    .map((r) => ({ ...r, href: url(r.path), onOpen: () => go(r.path) }));
  const fleet = PAGES.find((p) => p.to === '/')!;
  return (
    <div className={`nest nf ${theme.cls}`}>
      <RouteNotFound path={asked} env={env} routes={routes} home={url('/')} homeLabel={t('ui.not_found.back_to', { page: fleet.label })}
        onHome={() => go('/')} onSearch={() => go('/?search=1')} />
    </div>
  );
}
