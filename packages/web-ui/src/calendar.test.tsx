import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Calendar } from './fields';

// A month arrow that cannot move (every day that way is outside min or max) is shown off, not left pressable to do nothing.
const arrows = (html: string) => [...html.matchAll(/<button[^>]*class="mini"[^>]*>/g)].map((m) => m[0].includes('disabled'));

describe('Calendar month arrows', () => {
  it('turns the previous arrow off when the month before is all before min', () => {
    expect(arrows(renderToStaticMarkup(<Calendar value="2026-12-14" min="2026-12-01" onPick={() => undefined} />))).toEqual([true, false]);
  });
  it('turns the next arrow off when the month after is all after max', () => {
    expect(arrows(renderToStaticMarkup(<Calendar value="2026-12-14" max="2026-12-31" onPick={() => undefined} />))).toEqual([false, true]);
  });
  it('keeps both on when the next and previous months still have days to pick', () => {
    expect(arrows(renderToStaticMarkup(<Calendar value="2026-12-14" min="2026-11-30" max="2027-01-01" onPick={() => undefined} />))).toEqual([false, false]);
  });
});
