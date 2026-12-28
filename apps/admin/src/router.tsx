import { useQueryClient } from '@tanstack/react-query';
import { PageCrash, keepScrollWithinPage, reportErrors } from '@tangent/web-ui';
import { Outlet, createRootRouteWithContext, createRoute, createRouter, redirect, useParams, useRouter, lazyRouteComponent } from '@tanstack/react-router';
import { useMemo } from 'react';
import { AppContext, type AppCtx } from './app/context';
import { makeClient, session, type Client } from './app/client';
import { SupportBanner } from './app/SupportBanner';
import { LoginRoute } from './pages/login/LoginRoute';
import { ApplyRoute } from './pages/apply/ApplyRoute';
import { FormRoute } from './pages/forms/FormRoute';
import { VerifyRoute } from './pages/certificates/VerifyRoute';
import { NotFoundPage } from './pages/status/StatusPages';
import { PlanGate } from './pages/status/PlanGate';
import { AppLayout } from './app/Layout';
import { SettingsTab } from './app/SettingsView';

export interface RouterCtx {
  slug: string;
  client: Client;
}

const root = createRootRouteWithContext<RouterCtx>()({ component: Outlet, notFoundComponent: NotFoundPage });

const login = createRoute({ getParentRoute: () => root, path: '/login', component: LoginRoute });
// A family's application for a seat, before anyone signs in (the school turns it on).
const apply = createRoute({ getParentRoute: () => root, path: '/apply', component: ApplyRoute });
// A school form anyone with its link fills, before anyone signs in.
const formLink = createRoute({ getParentRoute: () => root, path: '/form/$token', component: FormRoute });
// What a certificate's QR code opens, for anyone.
const verifyLink = createRoute({ getParentRoute: () => root, path: '/verify/$token', component: VerifyRoute });

/** Everything behind sign-in. Without a session the visitor is sent to /login. */
const authed = createRoute({
  getParentRoute: () => root,
  id: 'authed',
  beforeLoad: async ({ context }) => {
    if (session.read(context.slug)?.support) return;
    if (!session.read(context.slug)) throw redirect({ to: '/login' });
    if (!session.access(context.slug)) {
      const ok = await context.client.http.restore();
      if (!ok) {
        session.write(context.slug, null);
        throw redirect({ to: '/login' });
      }
    }
  },
  component: function Authed() {
    const { slug, client } = authed.useRouteContext();
    const router = useRouter();
    const qc = useQueryClient();
    const user = session.read(slug)?.user;
    const ctx = useMemo<AppCtx | null>(() => user ? {
      slug, base: router.basepath === '/' ? '' : router.basepath, api: client.api, user,
      signOut: () => { void client.api.logout().catch(() => undefined).finally(() => { session.write(slug, null); qc.clear(); void router.navigate({ to: '/login' }); }); },
      // A path may carry a query (`/fees?collect=1`): the router takes it as search, so the page still finds it in the address.
      go: (path) => { const [to, q] = path.split('?'); void router.navigate({ to: to as never, search: (q ? Object.fromEntries(new URLSearchParams(q)) : {}) as never }); },
    } : null, [slug, client, user, router, qc]);
    if (!ctx) return null;
    const support = session.read(slug)?.support;
    return (
      <AppContext.Provider value={ctx}>
        <AppLayout><PlanGate><Outlet /></PlanGate></AppLayout>
        {support && <SupportBanner school={slug} until={support.until} onEnd={() => { session.write(slug, null); qc.clear(); window.close(); void router.navigate({ to: '/login' }); }} />}
      </AppContext.Provider>
    );
  },
});

// Each page also answers at `<page>/<tab>`: the tabs its module defines (app/tabs.tsx reads which one).
// Any page's Settings tab (`<page>/settings`) is the one shared settings view, with the page's own title and tabs.
const page = (path: string, load: () => Promise<Record<string, unknown>>, name: string) => {
  const component = lazyRouteComponent(load as never, name);
  const at = createRoute({ getParentRoute: () => authed, path, component });
  const Tabbed = () => {
    const { tab } = useParams({ strict: false }) as { tab?: string };
    const Page = component;
    return tab === 'settings' ? <SettingsTab path={path} /> : <Page />;
  };
  // The router loads a lazy page before drawing only when it is the route's own component; Tabbed draws it inside, so the
  // tab route waits for it (otherwise it suspends mid-render and React reports a misuse of use()).
  return path === '/' ? [at] : [at, createRoute({ getParentRoute: () => authed, path: `${path}/$tab`, component: Tabbed, loader: () => component.preload?.() })];
};

const routeTree = root.addChildren([
  login,
  apply,
  formLink,
  verifyLink,
  authed.addChildren([
    ...page('/', () => import('./pages/dashboard/DashboardPage'), 'DashboardPage'),
    ...page('/approvals', () => import('./pages/approvals/ApprovalsPage'), 'ApprovalsPage'),
    ...page('/students', () => import('./pages/students/StudentsPage'), 'StudentsPage'),
    ...page('/attendance', () => import('./pages/attendance/AttendancePage'), 'AttendancePage'),
    ...page('/fees', () => import('./pages/fees/FeesPage'), 'FeesPage'),
    ...page('/notices', () => import('./pages/notices/NoticesPage'), 'NoticesPage'),
    ...page('/timetable', () => import('./pages/timetable/TimetablePage'), 'TimetablePage'),
    ...page('/homework', () => import('./pages/homework/HomeworkPage'), 'HomeworkPage'),
    ...page('/exams', () => import('./pages/exams/ExamsPage'), 'ExamsPage'),
    ...page('/staff', () => import('./pages/staff/StaffPage'), 'StaffPage'),
    ...page('/admissions', () => import('./pages/admissions/AdmissionsPage'), 'AdmissionsPage'),
    ...page('/reports', () => import('./pages/reports/ReportsPage'), 'ReportsPage'),
    ...page('/forms', () => import('./pages/forms/FormsPage'), 'FormsPage'),
    ...page('/messages', () => import('./pages/messages/MessagesPage'), 'MessagesPage'),
    ...page('/events', () => import('./pages/events/EventsPage'), 'EventsPage'),
    ...page('/profile', () => import('./pages/profile/ProfilePage'), 'ProfilePage'),
    ...page('/privacy', () => import('./pages/privacy/PrivacyPage'), 'PrivacyPage'),
    ...page('/audit', () => import('./pages/audit/AuditPage'), 'AuditPage'),
    ...page('/moving-in', () => import('./pages/moving-in/MovingInPage'), 'MovingInPage'),
    ...page('/library', () => import('./pages/library/LibraryPage'), 'LibraryPage'),
    ...page('/transport', () => import('./pages/transport/TransportPage'), 'TransportPage'),
    ...page('/gallery', () => import('./pages/gallery/GalleryPage'), 'GalleryPage'),
    ...page('/year', () => import('./pages/year/YearPage'), 'YearPage'),
    ...page('/staff-attendance', () => import('./pages/staff-time/StaffTimePage'), 'StaffTimePage'),
    ...page('/payroll', () => import('./pages/payroll/PayrollPage'), 'PayrollPage'),
    ...page('/diary', () => import('./pages/diary/DiaryPage'), 'DiaryPage'),
    ...page('/syllabus', () => import('./pages/syllabus/SyllabusPage'), 'SyllabusPage'),
    ...page('/daily', () => import('./pages/daily/DailyPage'), 'DailyPage'),
    ...page('/progress', () => import('./pages/progress/ProgressPage'), 'ProgressPage'),
    ...page('/health', () => import('./pages/health/HealthPage'), 'HealthPage'),
    ...page('/daycare', () => import('./pages/daycare/DaycarePage'), 'DaycarePage'),
    ...page('/menu', () => import('./pages/menu/MenuPage'), 'MenuPage'),
    ...page('/stock', () => import('./pages/stock/StockPage'), 'StockPage'),
    ...page('/inspection', () => import('./pages/inspection/InspectionPage'), 'InspectionPage'),
    ...page('/branches', () => import('./pages/branches/BranchesPage'), 'BranchesPage'),
    ...page('/meetings', () => import('./pages/meetings/MeetingsPage'), 'MeetingsPage'),
    ...page('/visitors', () => import('./pages/visitors/VisitorsPage'), 'VisitorsPage'),
    ...page('/certificates', () => import('./pages/certificates/CertificatesPage'), 'CertificatesPage'),
    ...page('/account', () => import('./pages/account/AccountPage'), 'AccountPage'),
    ...page('/design', () => import('./design/DesignPage'), 'DesignPage'),
  ]),
]);

export function makeRouter(slug: string, basepath: string) {
  const report = reportErrors(`${(import.meta.env.VITE_API_URL as string | undefined) ?? ''}/v1/errors`, 'admin', () => ({ 'x-school': slug }), String(import.meta.env.VITE_RELEASE ?? ''));
  const router = createRouter({
    routeTree, basepath: basepath || '/', defaultPreload: 'intent', defaultPendingMs: 400,
    context: { slug, client: undefined as never },
    defaultOnCatch: (err) => report(err),
    defaultErrorComponent: ({ error, reset }) => <PageCrash message={error instanceof Error ? error.message : String(error)} onRetry={() => { reset(); void router.invalidate(); }} />,
    scrollRestoration: keepScrollWithinPage(),
  });
  const client = makeClient(slug, () => void router.navigate({ to: '/login' }));
  router.update({ context: { slug, client } });
  return router;
}

declare module '@tanstack/react-router' {
  interface Register { router: ReturnType<typeof makeRouter> }
}
