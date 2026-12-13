/**
 * Numbers and dates written out in words, as certificates print them beside the figures ("born on 12 May 2016, Twelfth May
 * Two Thousand and Sixteen"). The grouping follows how the school writes numbers: lakh and crore where 1,00,000 is the form,
 * thousand and million elsewhere; "and" after the hundreds except in American English.
 *
 * shortcut: English words only; a document in another language prints these in English. Add a language's number names
 * here when a school prints its certificates in it.
 */
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen',
  'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ORDINAL: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

export interface WordStyle { indian: boolean; and: boolean }
/** How a locale writes big numbers and joins hundreds: en-IN → lakh and crore with "and"; en-US → million without "and". */
export const wordStyle = (locale: string): WordStyle => ({
  indian: new Intl.NumberFormat(locale).format(100000).replace(/\D/g, ' ').trim().split(' ').length === 3,
  and: !/^en-US$/i.test(locale),
});

const under100 = (n: number) => (n < 20 ? ONES[n]! : TENS[Math.floor(n / 10)]! + (n % 10 ? `-${ONES[n % 10]}` : ''));
const under1000 = (n: number, s: WordStyle) => {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? `${ONES[h]} hundred` : '', r ? `${h && s.and ? 'and ' : ''}${under100(r)}` : ''].filter(Boolean).join(' ');
};

/** A whole number in words, lower case: 125000 → "one lakh twenty-five thousand" (Indian) or "one hundred and twenty-five thousand". */
export function numberInWords(value: number, s: WordStyle): string {
  const n = Math.floor(Math.abs(value));
  if (n === 0) return 'zero';
  const parts: string[] = [];
  // india-pack: lakh and crore are how South Asian locales (en-IN, en-PK, en-NP) name big numbers; the school's locale picks them, not its country.
  const scales: [number, string][] = s.indian ? [[1e7, 'crore'], [1e5, 'lakh'], [1e3, 'thousand']] : [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];
  let rest = n;
  for (const [size, name] of scales) {
    const k = Math.floor(rest / size);
    if (k) { parts.push(`${numberInWords(k, s)} ${name}`); rest %= size; }
  }
  // "and" before a last part under a hundred that follows a bigger one: one thousand and five.
  if (rest) parts.push(rest < 100 && parts.length && s.and ? `and ${under100(rest)}` : under1000(rest, s));
  return `${value < 0 ? 'minus ' : ''}${parts.join(' ')}`;
}

/** The ordinal of a number in words: 12 → "twelfth", 21 → "twenty-first". */
export function ordinalInWords(n: number, s: WordStyle): string {
  const w = numberInWords(n, s);
  const last = w.split(/[ -]/).at(-1)!;
  const ord = ORDINAL[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`);
  return w.slice(0, w.length - last.length) + ord;
}

/** Each word with a capital, as certificates write amounts and dates out: "Twenty-First May". */
export const titleCase = (s: string): string => s.replace(/(^|[ -])([a-z]+)/g, (_, a: string, w: string) => a + (w === 'and' && a ? w : w[0]!.toUpperCase() + w.slice(1)));

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** A day (2016-05-12) in words, as a leaving certificate writes the date of birth: "Twelfth May Two Thousand and Sixteen". */
export function dateInWords(day: string, s: WordStyle): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!m) return '';
  return titleCase(`${ordinalInWords(Number(m[3]), s)} ${MONTHS[Number(m[2]) - 1]!.toLowerCase()} ${numberInWords(Number(m[1]), s)}`);
}
