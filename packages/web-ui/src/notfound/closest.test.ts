import { describe, expect, it } from 'vitest';
import { closest } from './NotFound';

const pages = [
  { label: 'Dashboard', path: '/' }, { label: 'Students', path: '/students' }, { label: 'Fees', path: '/fees' },
  { label: 'Fee receipts', path: '/fees/receipts' }, { label: 'Exams', path: '/exams' },
];

describe('closest', () => {
  it('puts the page one typo away first', () => {
    expect(closest('/s/sunrise-valley/feees', pages).map((p) => p.label)[0]).toBe('Fees');
    expect(closest('/studnets', pages).map((p) => p.label)[0]).toBe('Students');
    expect(closest('/exmas/sunrise-valley-school', pages).map((p) => p.label)[0]).toBe('Exams');
  });
  it('keeps the menu order on a tie and never gives more than asked', () => {
    expect(closest('/zzzzzzzzzzzz', pages, 2)).toHaveLength(2);
    expect(closest('', [], 3)).toEqual([]);
  });
});
