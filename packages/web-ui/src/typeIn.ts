/**
 * Typing a language by its sound: a word typed in English letters ("namaste") becomes the language's script ("नमस्ते"), for a
 * school writing a notice in Hindi, Marathi, Tamil… on a keyboard with English letters only. All offline, nothing leaves the
 * page. The Indian scripts share one layout in Unicode (the same letter sits at the same place in each block), so one sound
 * table in Devanagari serves them all; a letter a script lacks (Tamil has one k for k, kh, g and gh) falls back to its nearest.
 *   shortcut: a rule table, not a dictionary; "school" reads स्चूल, not स्कूल. Upgrade with suggestions if schools ask.
 */

/** The languages that can be typed by sound, and the Unicode block of their script. */
export const TYPE_IN: Record<string, number> = {
  hi: 0x0900, mr: 0x0900, ne: 0x0900, sa: 0x0900,
  bn: 0x0980, as: 0x0980, pa: 0x0a00, gu: 0x0a80, or: 0x0b00, ta: 0x0b80, te: 0x0c00, kn: 0x0c80, ml: 0x0d00,
};

// Offsets inside a block (Devanagari's numbers, shared by the others).
const VOWELS: [string, number, number | null][] = [
  // sound, the letter on its own, the sign after a consonant (null: the consonant's own "a")
  ['aa', 0x06, 0x3e], ['ai', 0x10, 0x48], ['au', 0x14, 0x4c], ['ou', 0x14, 0x4c], ['ee', 0x08, 0x40], ['ii', 0x08, 0x40],
  ['oo', 0x0a, 0x42], ['uu', 0x0a, 0x42], ['R', 0x0b, 0x43], ['a', 0x05, null], ['A', 0x06, 0x3e], ['i', 0x07, 0x3f],
  ['I', 0x08, 0x40], ['u', 0x09, 0x41], ['U', 0x0a, 0x42], ['e', 0x0f, 0x47], ['E', 0x10, 0x48], ['o', 0x13, 0x4b], ['O', 0x14, 0x4c],
];
const CONSONANTS: [string, number[]][] = [
  ['chh', [0x1b]], ['ksh', [0x15, 0x4d, 0x37]], ['shh', [0x37]],
  ['kh', [0x16]], ['gh', [0x18]], ['ng', [0x19]], ['ch', [0x1a]], ['jh', [0x1d]], ['ny', [0x1e]], ['Th', [0x20]], ['Dh', [0x22]],
  ['th', [0x25]], ['dh', [0x27]], ['ph', [0x2b]], ['bh', [0x2d]], ['sh', [0x36]], ['Sh', [0x37]], ['gy', [0x1c, 0x4d, 0x1e]],
  ['k', [0x15]], ['g', [0x17]], ['c', [0x1a]], ['j', [0x1c]], ['T', [0x1f]], ['D', [0x21]], ['N', [0x23]], ['t', [0x24]],
  ['d', [0x26]], ['n', [0x28]], ['p', [0x2a]], ['f', [0x2b, 0x3c]], ['b', [0x2c]], ['m', [0x2e]], ['y', [0x2f]], ['r', [0x30]],
  ['l', [0x32]], ['L', [0x33]], ['v', [0x35]], ['w', [0x35]], ['s', [0x38]], ['h', [0x39]], ['z', [0x1c, 0x3c]], ['q', [0x15, 0x3c]],
  ['x', [0x15, 0x4d, 0x37]],
];
const MARKS: [string, number][] = [['M', 0x02], ['~', 0x01], ['H', 0x03]];
const VIRAMA = 0x4d;
// Scripts that end a sentence with a danda (।) rather than a full stop.
const DANDA = new Set([0x0900, 0x0980, 0x0a00, 0x0b00]);

const assigned = (cp: number) => /\p{L}|\p{M}/u.test(String.fromCodePoint(cp));

/** A Devanagari offset in another block: the same place, or the nearest letter before it that the script has. */
function at(base: number, off: number): string {
  for (let o = off; o >= Math.max(0, off - 3); o--) if (assigned(base + o)) return String.fromCodePoint(base + o);
  return '';
}

/** One word typed by its sound, in the script of `lang` (a TYPE_IN code); anything else is left as it is. */
export function typeWord(word: string, lang: string): string {
  const base = TYPE_IN[lang];
  if (base == null) return word;
  let out = '';
  let afterConsonant = false;
  for (let i = 0; i < word.length;) {
    const rest = word.slice(i);
    const v = VOWELS.find(([s]) => rest.startsWith(s));
    if (v) {
      out += afterConsonant ? (v[2] == null ? '' : at(base, v[2])) : at(base, v[1]);
      afterConsonant = false;
      i += v[0].length;
      continue;
    }
    const k = CONSONANTS.find(([s]) => rest.startsWith(s)) ?? CONSONANTS.find(([s]) => rest.toLowerCase().startsWith(s));
    if (k) {
      if (afterConsonant) out += at(base, VIRAMA);
      out += k[1].map((o) => at(base, o)).join('');
      afterConsonant = true;
      i += k[0].length;
      continue;
    }
    const m = MARKS.find(([s]) => rest.startsWith(s));
    out += m ? at(base, m[1]) : rest[0];
    afterConsonant = false;
    i += m ? m[0].length : 1;
  }
  return out;
}

/**
 * Turns the word just typed before the caret into `lang`'s script once a space, Enter or punctuation ends it; at the end of a
 * field (blur), `final` turns the last word too. Returns the new text and caret, or null when nothing changes.
 */
export function typeIn(text: string, caret: number, lang: string, final = false): { text: string; caret: number } | null {
  if (TYPE_IN[lang] == null) return null;
  const before = text.slice(0, caret);
  const m = final ? /([A-Za-z~]+)$/.exec(before) : /([A-Za-z~]+)([\s.,!?;:)\]"'।-])$/.exec(before);
  if (!m) return null;
  const word = m[1]!;
  const end = final ? '' : m[2]!;
  const start = before.length - word.length - end.length;
  const done = typeWord(word, lang) + (end === '.' && DANDA.has(TYPE_IN[lang]!) ? '।' : end);
  return { text: text.slice(0, start) + done + text.slice(caret), caret: start + done.length };
}
