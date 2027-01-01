import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NotYet } from './EmptyCard';

const draw = (error: Error | null) => renderToStaticMarkup(<NotYet q={{ error, refetch: () => undefined }} />);

describe('a list whose data has not come', () => {
  it('shows its skeleton while it loads, never an empty state', () => {
    const html = draw(null);
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain('class="en"');
  });
  it('says what went wrong when it failed, with a way to ask again', () => {
    const html = draw(new Error('The server did not answer'));
    expect(html).toContain('The server did not answer');
    expect(html).toMatch(/<button[^>]*>Try again<\/button>/);
    expect(html).not.toContain('aria-busy');
  });
});
