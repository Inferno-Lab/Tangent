import { describe, expect, it } from 'vitest';
import { dateInWords, numberInWords, ordinalInWords, titleCase, wordStyle } from './words.js';

const IN = wordStyle('en-IN'), GB = wordStyle('en-GB'), US = wordStyle('en-US');

describe('numbers and dates in words', () => {
  it('knows how each locale groups and joins', () => {
    expect(IN).toEqual({ indian: true, and: true });
    expect(GB).toEqual({ indian: false, and: true });
    expect(US).toEqual({ indian: false, and: false });
  });
  it('writes numbers the way each country reads them', () => {
    expect(numberInWords(0, IN)).toBe('zero');
    expect(numberInWords(7, IN)).toBe('seven');
    expect(numberInWords(45, GB)).toBe('forty-five');
    expect(numberInWords(105, GB)).toBe('one hundred and five');
    expect(numberInWords(105, US)).toBe('one hundred five');
    expect(numberInWords(1005, GB)).toBe('one thousand and five');
    expect(numberInWords(125000, IN)).toBe('one lakh twenty-five thousand');
    expect(numberInWords(125000, GB)).toBe('one hundred and twenty-five thousand');
    expect(numberInWords(23456789, IN)).toBe('two crore thirty-four lakh fifty-six thousand seven hundred and eighty-nine');
    expect(numberInWords(2_500_000, US)).toBe('two million five hundred thousand');
  });
  it('writes ordinals and dates', () => {
    expect([1, 2, 3, 5, 8, 9, 12, 20, 21, 30, 31].map((n) => ordinalInWords(n, GB)))
      .toEqual(['first', 'second', 'third', 'fifth', 'eighth', 'ninth', 'twelfth', 'twentieth', 'twenty-first', 'thirtieth', 'thirty-first']);
    expect(dateInWords('2016-05-12', IN)).toBe('Twelfth May Two Thousand and Sixteen');
    expect(dateInWords('2009-11-21', US)).toBe('Twenty-First November Two Thousand Nine');
    expect(dateInWords('not a day', IN)).toBe('');
    expect(titleCase('one hundred and five')).toBe('One Hundred and Five');
  });
});
