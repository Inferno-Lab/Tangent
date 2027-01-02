import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatMessage, inOwnWords, languageDir, makeT, messageArgs, ownWords, pluralCategory, wordsFor } from './i18n.js';

describe('messages in any language', () => {
  it('names the values a message uses, not its branch words', () => {
    expect(messageArgs('{n, plural, one {# {@student} has} other {{count} {@students} have}} {who}')).toEqual(['@student', '@students', 'count', 'n', 'who']);
    expect(messageArgs('{n, plural, zero {لا شيء} two {اثنان} other {#}}')).toEqual(['n']);
  });

  it('fills values, and leaves a missing one showing', () => {
    expect(formatMessage('Hello {name}, {missing}', { name: 'Sam' })).toBe('Hello Sam, {missing}');
  });

  it('counts a number already written for reading, and prints it as written', () => {
    const m = '{n, plural, one {# family} other {# families}}';
    expect(formatMessage(m, { n: '1,234' }, 'en', {})).toBe('1,234 families');
    expect(formatMessage(m, { n: '1' }, 'en', {})).toBe('1 family');
    expect(formatMessage(m, { n: 1 }, 'en', {})).toBe('1 family');
  });

  it('counts the way each language does', () => {
    const msg = '{n, plural, =0 {No books} one {# book} other {# books}}';
    expect([0, 1, 2].map((n) => formatMessage(msg, { n }))).toEqual(['No books', '1 book', '2 books']);
    // Arabic has six plural forms: 3 is "few", 11 is "many".
    expect([pluralCategory('ar', 0), pluralCategory('ar', 2), pluralCategory('ar', 3), pluralCategory('ar', 11)]).toEqual(['zero', 'two', 'few', 'many']);
    const ar = '{n, plural, zero {لا كتب} one {كتاب واحد} two {كتابان} few {# كتب} many {# كتابًا} other {# كتاب}}';
    expect(formatMessage(ar, { n: 3 }, 'ar')).toBe('3 كتب');
  });

  it('chooses by value, and nests', () => {
    const msg = '{who, select, parent {Your child has {n, plural, one {# notice} other {# notices}}} other {You have {n} notices}}';
    expect(formatMessage(msg, { who: 'parent', n: 1 })).toBe('Your child has 1 notice');
    expect(formatMessage(msg, { who: 'teacher', n: 4 })).toBe('You have 4 notices');
  });

  it('uses the school’s own words, in the case the sentence needs', () => {
    const words = wordsFor('en', { en: { student: { one: 'Pupil' }, admissionNumber: { one: 'UPN' }, class: { one: 'Form', many: 'Forms' } } });
    expect(formatMessage('{@Students} in this {@class}: add a {@student} or check the {@admissionNumber}', {}, 'en', words))
      .toBe('Pupils in this form: add a pupil or check the UPN');
    expect(words.classes).toBe('Forms');
    expect(wordsFor('en', undefined).guardians).toBe('parents');
  });

  it('falls back to English for a key a language does not have yet, and to the key itself last', () => {
    const t = makeT('fr', { 'a.hi': 'Bonjour {name}' }, { 'a.hi': 'Hello {name}', 'a.bye': 'Goodbye' });
    expect([t('a.hi', { name: 'Léa' }), t('a.bye'), t('a.none')]).toEqual(['Bonjour Léa', 'Goodbye', 'a.none']);
    expect(makeT('de', {}, { n: '{n} items' })('n', { n: 12000 })).toBe('12.000 items');
  });

  it('knows which languages read right to left', () => {
    expect(['ar', 'ur', 'he', 'en', 'hi'].map(languageDir)).toEqual(['rtl', 'rtl', 'rtl', 'ltr', 'ltr']);
  });
});

it('says the school’s own words in a page’s plain English texts, and in the English under another language', () => {
  const vocab = { en: { bus: { one: 'van' } }, hi: { bus: { one: 'वैन' } } }, en = { a: 'Buses live now', b: 'Who rides which bus, {bus}' };
  const t = makeT('en', {}, en, vocab);
  expect(t('a')).toBe('Vans live now');
  expect(t('b', { bus: 'the school bus' })).toBe('Who rides which van, the school bus');
  expect(makeT('hi', {}, en, vocab)('a')).toBe('Vans live now');
  expect(makeT('en', {}, en)('a')).toBe('Buses live now');
});

describe('the school’s own words in a text that carries none', () => {
  const vocab = { en: { bus: { one: 'van' }, class: { one: 'Grade' } }, gu: { bus: { one: 'વાન' } }, mr: { bus: { one: 'व्हॅन' } } };
  const read = (lang: string, text: string, cat = {}) => inOwnWords(text, ownWords(lang, vocab, cat), lang);
  it('changes the word and its plural, and never a value, another word or a language the school left alone', () => {
    expect(read('en', 'Bus {bus}: the buses leave class @class on business.')).toBe('Van {bus}: the vans leave grade @class on business.');
    expect(read('gu', 'બસમાં છે, બસ મોડી છે, બસસ્ટૉપ', { 'vocab.bus.one': 'બસ', 'vocab.bus.many': 'બસ' })).toBe('વાનમાં છે, વાન મોડી છે, બસસ્ટૉપ');
    expect(read('mr', 'बसला उशीर, @n बसलेले', { 'vocab.bus.one': 'बस', 'vocab.bus.many': 'बस' })).toBe('व्हॅनला उशीर, @n बसलेले');
    expect(ownWords('hi', vocab)).toEqual([]);
    const t = makeT('en', { a: '{@Class} {n}: the bus in class' }, {}, vocab);
    expect(t('a', { n: 3 })).toBe('Grade 3: the van in class');
  });
});

describe('dates for a reader', () => {
  it('uses the school’s locale in its own language, the reader’s language in the school’s region otherwise', async () => {
    const { readingLocale } = await import('./i18n.js');
    expect([readingLocale('en', 'en-IN', 'IN'), readingLocale('ar', 'en-AE', 'AE'), readingLocale('hi', 'en-IN', 'IN')]).toEqual(['en-IN', 'ar-AE', 'hi-IN']);
  });
});

describe('shared data in the reader’s language', () => {
  it('says a child’s eyes are fine, never that they are a fine', () => {
    for (const l of ['hi', 'gu', 'mr']) {
      const cat = JSON.parse(readFileSync(new URL(`../i18n/${l}.json`, import.meta.url), 'utf8')) as Record<string, string>;
      expect(cat['Library fine'], l).not.toContain(cat.Fine);
    }
  });
  it('translates labels, help and options as they are read, and leaves keys and values alone', async () => {
    const { localized, localizedLabels, rawOf, setTextSource, tx } = await import('./i18n.js');
    const data = localized({ 'a.b': { group: 'People', label: 'Houses', help: 'Up to {n}', options: [['x', 'Red']] as [string, string][] } });
    const labels = localizedLabels({ present: 'Present' });
    setTextSource(() => ({ lang: 'fr', cat: { Houses: 'Maisons', 'Up to {n}': 'Jusqu’à {n}', Red: 'Rouge', Present: 'Présent' } }));
    try {
      expect([data['a.b'].label, data['a.b'].group, data['a.b'].options[0], labels.present, tx('Up to {n}', { n: 3 })]).toEqual(['Maisons', 'People', ['x', 'Rouge'], 'Présent', 'Jusqu’à 3']);
      expect(rawOf(data)['a.b'].label).toBe('Houses');
      expect(tx('Not translated yet')).toBe('Not translated yet');
    } finally { setTextSource(() => undefined); }
  });
});
