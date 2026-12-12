import { describe, expect, it } from 'vitest';
import { busyFor, markStale, onStale } from './Busy';

describe('busyFor', () => {
  it('holds only the row a change is working on', () => {
    const row = { id: 'a' };
    expect(busyFor({ isPending: true, variables: 'a' }, 'a')).toBe(true);
    expect(busyFor({ isPending: true, variables: 'a' }, 'b')).toBe(false);
    expect(busyFor({ isPending: true, variables: { id: 'a', yes: true } }, 'a')).toBe(true);
    expect(busyFor({ isPending: true, variables: { row, decision: 'approve' } }, row)).toBe(true);
    expect(busyFor({ isPending: true, variables: { row, decision: 'approve' } }, { id: 'a' })).toBe(false);
    expect(busyFor({ isPending: false, variables: 'a' }, 'a')).toBe(false);
  });
});

describe('markStale', () => {
  it('reaches every screen that asked to hear it, until it stops listening', () => {
    let heard = 0;
    const stop = onStale(() => { heard++; });
    markStale();
    expect(heard).toBe(1);
    stop();
    markStale();
    expect(heard).toBe(1);
  });
});
