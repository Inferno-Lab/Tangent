import { useEffect, useState } from 'react';

// What is open with unsaved work: a page's edits, a popup someone typed in. Closing or reloading the tab asks first.
const open = new Set<object>();
// What each holds, in words, for the question asked before leaving (the settings being edited).
const what = new Map<object, string[]>();
// Of those, the popups: a change saved from one means what was typed in it is no longer at risk.
const bySave = new Set<object>();
const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };

/** Counts [key] as holding unsaved work; [releasedBySave]: any change saved releases it (a popup). */
export function holdUnsaved(key: object, releasedBySave: boolean): void {
  if (!open.size && typeof window !== 'undefined') window.addEventListener('beforeunload', warn);
  open.add(key);
  if (releasedBySave) bySave.add(key);
}

/** [key] holds no unsaved work any more; releasing it again does nothing. */
export function releaseUnsaved(key: object): void {
  bySave.delete(key);
  what.delete(key);
  if (open.delete(key) && !open.size && typeof window !== 'undefined') window.removeEventListener('beforeunload', warn);
}

// Popups that hear when a change was saved (what was typed in them is no longer at risk).
const savers = new Set<() => void>();

/**
 * A change was saved (MutationCache onSuccess, which runs before the change's own onSuccess): popups stop counting as
 * unsaved now, not at their next render, so a save that moves the page on is not stopped by the popup it was made in.
 */
export function markSaved(): void {
  for (const k of [...bySave]) releaseUnsaved(k);
  for (const f of savers) f();
}

/** Calls [f] each time a change is saved, while the component is mounted. */
export function useOnSaved(f: () => void): void {
  useEffect(() => {
    savers.add(f);
    return () => { savers.delete(f); };
  }, [f]);
}

/** The names of what is unsaved, where the page gave them (the settings being edited). */
export const unsavedNames = (): string[] => [...what.values()].flat();

/** Whether anything on the page holds work that is not saved (the app's router asks before it leaves the page). */
export const hasUnsaved = (): boolean => open.size > 0;

/** Marks this page or popup as holding unsaved work while [dirty] is true; [releasedBySave]: a popup, which any save releases. */
export function useUnsaved(dirty: boolean, releasedBySave = false, names: string[] = []): void {
  const [key] = useState(() => ({}));
  const named = names.join('');
  useEffect(() => {
    if (!dirty) return;
    holdUnsaved(key, releasedBySave);
    if (named) what.set(key, named.split(''));
    return () => releaseUnsaved(key);
  }, [dirty, key, releasedBySave, named]);
}
