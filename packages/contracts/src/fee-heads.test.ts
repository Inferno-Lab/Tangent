import { describe, expect, it } from 'vitest';
import { FeeHeadsPut, feeHeadStem } from './school.js';

describe('a school’s fee heads', () => {
  it('takes two spellings of one kind of fee as twins, and different fees as different', () => {
    expect(feeHeadStem('Activity')).toBe(feeHeadStem('Activities '));
    expect(feeHeadStem('Tuition fee')).toBe(feeHeadStem('Tuition fees'));
    expect(feeHeadStem('Bus pass')).toBe(feeHeadStem('Bus passes'));
    expect(feeHeadStem('Tuition')).not.toBe(feeHeadStem('Transport'));
    const twins = FeeHeadsPut.safeParse({ heads: [{ name: 'Tuition' }, { name: 'Activity' }, { name: 'Activities' }] });
    expect(twins.success).toBe(false);
    expect(twins.error?.issues[0]?.path).toEqual(['heads', 2, 'name']);
    expect(FeeHeadsPut.safeParse({ heads: [{ name: 'Tuition' }, { name: 'Activity' }, { name: 'Transport' }] }).success).toBe(true);
  });
});
