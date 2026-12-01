import { describe, expect, it } from 'vitest';
import { typeIn, typeWord } from './typeIn';

describe('typing a language by its sound', () => {
  it('writes Hindi and Marathi words from English letters', () => {
    expect(typeWord('namaste', 'hi')).toBe('नमस्ते');
    expect(typeWord('bachche', 'hi')).toBe('बच्चे');
    expect(typeWord('khel', 'hi')).toBe('खेल');
    expect(typeWord('shukravaar', 'hi')).toBe('शुक्रवार');
    expect(typeWord('divas', 'mr')).toBe('दिवस');
    expect(typeWord('priya', 'hi')).toBe('प्रिय');
  });

  it('serves the other Indian scripts from the same table, with the nearest letter where one is missing', () => {
    expect(typeWord('kal', 'gu')).toBe('કલ');
    expect(typeWord('namaste', 'te')).toBe('నమస్తే');
    // Tamil has one k: kh and g fall back to it.
    expect(typeWord('ghar', 'ta')).toBe('கர');
    expect(typeWord('amma', 'ta')).toBe('அம்ம');
  });

  it('turns the word before the caret when a space or a full stop ends it, and the last word at the end', () => {
    expect(typeIn('kal ', 4, 'hi')).toEqual({ text: 'कल ', caret: 3 });
    expect(typeIn('school band hai.', 16, 'hi')).toEqual({ text: 'school band है।', caret: 15 });
    expect(typeIn('kal', 3, 'hi')).toBeNull();
    expect(typeIn('kal', 3, 'hi', true)).toEqual({ text: 'कल', caret: 2 });
    // A word in the middle, with the caret after it: the rest of the text stays.
    expect(typeIn('aaj  hai', 4, 'hi')).toEqual({ text: 'आज  hai', caret: 3 });
    // A language without a sound table, or text already in the script, is left alone.
    expect(typeIn('hello ', 6, 'fr')).toBeNull();
    expect(typeIn('नमस्ते ', 7, 'hi')).toBeNull();
  });
});
