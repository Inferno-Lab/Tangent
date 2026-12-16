import { describe, expect, it } from 'vitest';
import { closedByWeek, closedRules } from './cycles.js';

describe('the week’s rules that close a school', () => {
  const india = closedRules({ 'calendar.weeklyOff': ['sun'], 'calendar.weeksOffDay': 'sat', 'calendar.weeksOff': ['2', '4'] });
  it('closes the 2nd and 4th Saturday and every Sunday, and opens the other Saturdays', () => {
    // December 2026: Saturdays on the 5th, 12th, 19th and 26th.
    expect(['2026-12-05', '2026-12-12', '2026-12-19', '2026-12-26'].map((d) => closedByWeek(india, d))).toEqual([false, true, false, true]);
    expect(closedByWeek(india, '2026-12-13')).toBe(true);
    expect(closedByWeek(india, '2026-12-14')).toBe(false);
  });
  it('reads the last week of a month with five of that day', () => {
    // January 2027: Saturdays on the 2nd, 9th, 16th, 23rd and 30th.
    const last = closedRules({ 'calendar.weeklyOff': [], 'calendar.weeksOffDay': 'sat', 'calendar.weeksOff': ['last'] });
    expect(['2027-01-23', '2027-01-30'].map((d) => closedByWeek(last, d))).toEqual([false, true]);
    expect(closedByWeek(last, '2026-12-26')).toBe(true);
  });
  it('without a day, the weeks close nothing; a school with no settings is closed on Sundays', () => {
    expect(closedByWeek(closedRules({ 'calendar.weeklyOff': [], 'calendar.weeksOff': ['2'] }), '2026-12-12')).toBe(false);
    expect(closedByWeek(closedRules({}), '2026-12-13')).toBe(true);
  });
});
