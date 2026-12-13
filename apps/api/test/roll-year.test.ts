import { describe, expect, it } from 'vitest';
import { rollYear } from '../src/school/year.service.js';

describe('a fee title at year-end', () => {
  it('names the new year in the way the school wrote the old one', () => {
    expect(rollYear('Tuition Q1 2026-27', 2026, 2027)).toBe('Tuition Q1 2027-28');
    expect(rollYear('Annual charges 2026–27', 2026, 2027)).toBe('Annual charges 2027–28');
    expect(rollYear('Bus 2026/2027 term 1', 2026, 2027)).toBe('Bus 2027/2028 term 1');
    expect(rollYear('Uniform 2026', 2026, 2027)).toBe('Uniform 2027');
    expect(rollYear('Tuition 2099-00', 2099, 2100)).toBe('Tuition 2100-01');
    expect(rollYear('Lab fee', 2026, 2027)).toBe('Lab fee');
    expect(rollYear('Room 12026', 2026, 2027)).toBe('Room 12026');
  });
});
