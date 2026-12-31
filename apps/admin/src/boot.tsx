import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { clearBusy, hasUnsaved, markBusy, markDone, markSaved, onStale, quietFields, schoolTab } from '@tangent/web-ui';
import { readSupportHash } from './app/client';
import { resolveSchool } from './app/school';
import { makeRouter } from './router';
import { SchoolPicker } from './pages/status/SchoolPicker';
import { StatusBoard } from './pages/status/StatusBoard';

// After any change that worked, every query on screen is fetched again (the rest go stale), so a page never keeps a row
// it just approved because its mutation named the wrong keys. It runs after the page's own refresh and skips what is
// already loading, so nothing is asked for twice. Not returned: the button stops spinning at once.
// Coming back to the tab fetches what went stale, unless a page holds unsaved edits a fresh copy would overwrite.
const queryClient: QueryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: () => !hasUnsaved() } },
  mutationCache: new MutationCache({
    onSuccess: (_d, _v, _c, m) => { markSaved(); markDone(m); setTimeout(() => void queryClient.invalidateQueries(undefined, { cancelRefetch: false })); },
    // The button that started a change shows a spinner until it is done (every change, however its page wrote it).
    onMutate: (_v, m) => markBusy(m),
    onSettled: (_d, _e, _v, _c, m) => clearBusy(m),
  }),
});
// A change refused because the screen was out of date (gone, or someone got there first: the HTTP client's onStale, however
// the page made the call): the same refresh, so the stale row goes and is not pressed again.
onStale(() => setTimeout(() => void queryClient.invalidateQueries(undefined, { cancelRefetch: false })));
const { slug, basepath } = resolveSchool();
if (slug) schoolTab(`${(import.meta.env.VITE_API_URL as string | undefined) ?? ''}/v1/brand/icon/${slug}`);

quietFields();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {window.location.pathname.replace(/\/$/, '') === '/status' ? (
      <QueryClientProvider client={queryClient}><StatusBoard /></QueryClientProvider>
    ) : slug ? (
      <QueryClientProvider client={queryClient}>
        <Boot slug={slug} basepath={basepath} />
      </QueryClientProvider>
    ) : <SchoolPicker />}
  </StrictMode>,
);

function Boot({ slug, basepath }: { slug: string; basepath: string }) {
  readSupportHash(slug);
  const router = useRouterOnce(slug, basepath);
  return <RouterProvider router={router} />;
}

let cached: ReturnType<typeof makeRouter> | null = null;
function useRouterOnce(slug: string, basepath: string) {
  cached ??= makeRouter(slug, basepath);
  return cached;
}
