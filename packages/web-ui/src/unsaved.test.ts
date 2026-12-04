import { describe, expect, it } from 'vitest';
import { hasUnsaved, holdUnsaved, markSaved, releaseUnsaved } from './Unsaved';

describe('unsaved work', () => {
  // A save that moves the page on (the vault opening the item it just added) navigates in the same tick: a popup that
  // still counted as unsaved then made the router ask "Leave without saving?" over work that was saved.
  it('lets a save release the popup it came from at once, before the page moves on', () => {
    const popup = {};
    const page = {};
    holdUnsaved(popup, true);
    holdUnsaved(page, false);
    markSaved();
    // A page's own edits are not saved by some other change.
    expect(hasUnsaved()).toBe(true);
    releaseUnsaved(page);
    expect(hasUnsaved()).toBe(false);
    // Releasing twice (the save, then the popup closing) never counts below nothing.
    releaseUnsaved(popup);
    holdUnsaved(page, false);
    expect(hasUnsaved()).toBe(true);
    releaseUnsaved(page);
    expect(hasUnsaved()).toBe(false);
  });
});
