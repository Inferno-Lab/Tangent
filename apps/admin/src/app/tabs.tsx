import { useEffect } from 'react';
import { useNavigate, useParams } from '@tanstack/react-router';
import { Segmented, t as tr } from '@tangent/web-ui';
import { useApp } from './context';
import { useShellChrome } from './Layout';

/**
 * A page's tabs, as its module defines them (config-engine `pages[].tabs`, already filtered by the school's features and the
 * person's permissions). Each tab has its own address (`/attendance/leave`), so a link or a reload lands on it.
 */
export function usePageTabs(path: string, counts?: Record<string, number>): { tab: string; tabs: React.ReactNode } {
  const app = useApp();
  const { shell } = useShellChrome();
  const { tab: asked } = useParams({ strict: false }) as { tab?: string };
  const page = shell?.menu.flatMap((g) => g.pages).find((p) => p.href === path);
  const list = page?.tabs ?? [];
  const tab = list.find((t) => t.key === asked)?.key ?? list[0]?.key ?? asked ?? '';
  // A tab the person's menu does not have (their permissions, the school's features, a paused feature) is not opened by its
  // address either: they land on the page's first tab (or the page itself, left with none), and the address says so.
  const navigate = useNavigate();
  const missing = !!page && !!asked && !list.some((t) => t.key === asked);
  useEffect(() => { if (missing) void navigate({ to: path as never, replace: true }); }, [missing, path, navigate]);
  const tabs = list.length > 1
    ? <Segmented label={tr('admin.tabs.sections')} value={tab} onChange={(k) => app.go(k === list[0]!.key ? path : `${path}/${k}`)} options={list.map((t) => ({ value: t.key, label: t.label, count: counts?.[t.key] }))} />
    : null;
  return { tab, tabs };
}
