import { useQuery } from '@tanstack/react-query';
import { useNavigate, useRouteContext } from '@tanstack/react-router';
import { HttpError } from '@tangent/api-client';
import { EmptyCard, LoginPage, SchoolNotFound, useHue, useTheme, t as tr } from '@tangent/web-ui';
import { session } from '../../app/client';
import { resolveSchool } from '../../app/school';

/** Signs in to the school named in the address: password first, then the code. */
export function LoginRoute() {
  const { slug, client } = useRouteContext({ from: '__root__' });
  const navigate = useNavigate();
  // A school that does not exist is final; a server restarting (or waking up on the free tier) is tried again.
  const brand = useQuery({
    queryKey: ['brand', slug], queryFn: client.api.brand, staleTime: 5 * 60_000,
    retry: (n, e) => !(e instanceof HttpError && e.status === 404) && n < 6, retryDelay: (n) => Math.min(1000 * 2 ** n, 8000),
  });
  useHue(brand.data?.hue);
  if (brand.isError && !brand.data) return <NoSchool error={brand.error} retry={() => void brand.refetch()} busy={brand.isFetching} />;
  const b = brand.data;
  return (
    <LoginPage
      controller={{
        product: 'admin', schoolName: b?.name ?? tr('admin.login_route.tangent'), shortName: b?.shortName ?? tr('admin.login_route.tangent'), color: b?.color, logoText: b?.logoText, logoUrl: b?.logoUrl, scene: b?.scene, privacy: b?.privacy, goName: tr('admin.login_route.the_dashboard'),
        initialEmail: (() => { try { return localStorage.getItem(`tangent.admin.${slug}.email`) ?? ''; } catch { return ''; } })(),
        submitCredentials: async (email, password) => {
          const res = await client.api.login({ identifier: email, password });
          try { localStorage.setItem(`tangent.admin.${slug}.email`, email); } catch { /* ignore */ }
          if (res.step === 'otp') return res.challenge;
          session.write(slug, { user: res.tokens.user });
          session.setAccess(slug, res.tokens.accessToken);
          return null;
        },
        submitCode: async (challengeId, code) => {
          const t = await client.api.verify({ challengeId, code, client: 'web' });
          session.write(slug, { user: t.user });
          session.setAccess(slug, t.accessToken);
          return t.user.name;
        },
        askSchool: b?.signIn.teacher.given ? [b.phone, b.email].filter(Boolean).join(' · ') : undefined,
        resetStart: (identifier) => client.api.resetStart(identifier),
        resetFinish: async (challengeId, code, password) => { await client.api.resetFinish({ challengeId, code, password }); },
        enter: () => void navigate({ to: '/' }),
      }}
    />
  );
}

function NoSchool({ error, retry, busy }: { error: Error; retry: () => void; busy: boolean }) {
  const { slug } = useRouteContext({ from: '__root__' });
  const theme = useTheme();
  // No school by that name: the address board, with a field for the right address. A server that does not answer can be tried again.
  if (error instanceof HttpError && error.status === 404) {
    return <div className={`nest nf ${theme.cls}`}><SchoolNotFound slug={slug} host={resolveSchool().own ? { before: '', after: window.location.host.slice(window.location.host.indexOf('.')) } : { before: `${window.location.host}/s/`, after: '' }} onGo={(s) => { window.location.href = `/s/${s}`; }} /></div>;
  }
  return (
    <div className="nest" style={{ minHeight: '100dvh', padding: 12, display: 'grid', placeItems: 'center' }}>
      <div style={{ maxWidth: 440, width: '100%' }}>
        <EmptyCard error title={tr('admin.login_route.sign_in')} chip={{ text: tr('admin.login_route.not_answering'), tone: 'a' }} icon="warning" heading={tr('admin.login_route.the_school_isn_t_answering')} body={error instanceof HttpError ? error.message : tr('admin.login_route.check_your_connection_then_try')} actions={<button className="btn pri" disabled={busy} onClick={retry}>{busy ? tr('admin.login_route.trying') : tr('admin.login_route.try_again')}</button>} />
      </div>
    </div>
  );
}
