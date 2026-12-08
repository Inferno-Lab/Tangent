import { setTextSource } from '@tangent/contracts';
import { afterAll, describe, expect, it } from 'vitest';
import { approvalText, keep } from './approval-text.js';

afterAll(() => setTextSource(() => undefined));

describe('a request kept in English', () => {
  it('reads the same in English and in the language of whoever decides', () => {
    const waiver = { kind: 'fee_waiver' as const, title: keep('waive', { amount: '₹500', title: 'Tuition for April (late)', name: 'Asha Rao' }), subtitle: 'Father lost his job', payload: {} };
    const leave = { kind: 'staff_leave' as const, title: keep('staffLeave', { name: 'Neha Rao', type: 'Casual leave' }), subtitle: 'anything', payload: { from: '2026-12-18', to: '2026-12-18', days: 1 } };
    expect(approvalText(waiver)).toEqual({ title: waiver.title, subtitle: waiver.subtitle });
    setTextSource(() => ({ lang: 'hi', words: {}, cat: { 'Waive {amount} of {title} for {name}': '{name} के {title} में {amount} माफ़', '{name}: {type}': '{name}: {type}', 'Casual leave': 'कैज़ुअल छुट्टी', '{n, plural, one {# day} other {# days}}': '{n} दिन' } }));
    expect(approvalText(waiver).title).toBe('Asha Rao के Tuition for April (late) में ₹500 माफ़');
    expect(approvalText(leave).title).toBe('Neha Rao: कैज़ुअल छुट्टी');
    expect(approvalText(leave).subtitle).toMatch(/ · 1 दिन$/);
  });
});
