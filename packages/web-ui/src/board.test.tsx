import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Board, Stream, pull, type BoardProps } from './Board';

interface Card { id: string; name: string; at: 'one' | 'two' | 'done' | 'out' }
const cards: Card[] = [{ id: 'a', name: 'Asha', at: 'one' }, { id: 'c', name: 'Chitra', at: 'done' }, { id: 'b', name: 'Bela', at: 'one' }];
const draw = (over: Partial<BoardProps<Card, Card['at']>> = {}) => renderToStaticMarkup(
  <Board<Card, Card['at']>
    lanes={[{ key: 'one', label: 'One', head: <small>two cards</small> }, { key: 'two', label: 'Two' }, { key: 'done', label: 'Done' }]}
    items={cards} laneOf={(c) => c.at} name={(c) => c.name} openLabel={(c) => `Open ${c.name}`} card={(c) => <b>{c.name}</b>} onOpen={() => undefined} {...over} />);
const lane = (html: string, key: string) => html.split('<section').find((s) => s.includes(`data-lane="${key}"`)) ?? '';

describe('a board of stages', () => {
  it('draws each lane under its name with its own cards, in the order they came', () => {
    const html = draw();
    expect([...lane(html, 'one').matchAll(/aria-label="(Open \w+)"/g)].map((m) => m[1])).toEqual(['Open Asha', 'Open Bela']);
    expect(lane(html, 'one')).toMatch(/<h2[^>]*>One<\/h2>/);
    expect(lane(html, 'one')).toContain('two cards');
    expect(lane(html, 'done')).toContain('Open Chitra');
  });
  it('says a lane is empty, and that a card can be dropped there only to someone who may move one', () => {
    expect(lane(draw(), 'two')).toContain('Nothing here');
    expect(lane(draw(), 'two')).not.toContain('Drag a card here');
    expect(lane(draw({ onMove: () => undefined }), 'two')).toContain('Drag a card here');
  });
  it('offers a move to someone who may move cards, on the cards that can go somewhere', () => {
    expect(draw()).not.toContain('Move Asha');
    const html = draw({ onMove: () => undefined, refuse: (c) => (c.at === 'done' ? 'Done for good' : undefined) });
    expect(html).toContain('aria-label="Move Asha"');
    expect(html).not.toContain('Move Chitra');
  });
  it('still offers the way off the board when every lane is refused', () => {
    const none = { onMove: () => undefined, refuse: (_c: Card, to: Card['at']) => (to === 'out' ? undefined : 'Not yet') };
    expect(draw(none)).not.toContain('Move Asha');
    expect(draw({ ...none, out: { key: 'out', label: 'Drop it' } })).toContain('Move Asha');
  });
  it('gives a card one id wherever it stands, so focus finds it again once it has moved', () => {
    const id = (at: Card['at']) => / id="([^"]+)"/.exec(/<button[^>]*class="kco"[^>]*>/.exec(draw({ items: [{ ...cards[0]!, at }] }))![0])?.[1];
    expect(id('one')).toBeTruthy();
    expect(id('two')).toBe(id('one'));
  });
  it('keeps every button beside the others, never one inside another', () => {
    const html = draw({ onMove: () => undefined, extra: (c) => <button type="button">Set up {c.name}</button> });
    expect(html).toContain('Set up Asha');
    for (const b of html.split('<button').slice(1)) expect(b.indexOf('</button>'), b.slice(0, 60)).toBeGreaterThan(-1);
  });
});

describe('dragging near an edge', () => {
  it('pulls the board along, harder the nearer the edge, and not at all in the middle', () => {
    expect(pull(400, 0, 800)).toBe(0);
    expect(pull(0, 0, 800)).toBe(-1);
    expect(pull(800, 0, 800)).toBe(1);
    expect(pull(770, 0, 800)).toBeGreaterThan(0);
    expect(pull(770, 0, 800)).toBeLessThan(pull(790, 0, 800));
  });
  it('never pulls harder than the edge itself, however far past it the pointer is', () => {
    expect(pull(-300, 0, 800)).toBe(-1);
    expect(pull(2000, 0, 800)).toBe(1);
  });
});

describe('the stream across the heads', () => {
  const ends = (shares: number[], at: number) => {
    const d = /d="([^"]+)"/.exec(renderToStaticMarkup(<Stream shares={shares} at={at} />))![1]!;
    const n = d.match(/-?[\d.]+/g)!.map(Number);
    // M x,y C …3 points… x,y C …3 points… x,y: where the top line starts and where it ends.
    return { from: n[1], to: n[13] };
  };
  it('joins each stage to the next, so its pieces read as one shape', () => {
    const shares = [1, 0.66, 0.66, 0.2, 0];
    for (let i = 0; i < shares.length - 1; i++) expect(ends(shares, i).to).toBe(ends(shares, i + 1).from);
  });
  it('is as tall as the share that got there', () => {
    expect(ends([1], 0).from).toBeLessThan(ends([0.5], 0).from!);
    expect(ends([0.5], 0).from).toBeLessThan(ends([0], 0).from!);
  });
});
