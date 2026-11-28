import { localized, tx } from './i18n.js';
import { phoneExample, phoneProblem } from './phones.js';

/**
 * The shapes a typed value must have that depend on the school's country, checked the same way in the browser and on the
 * server: a phone number, an email address and the school's tax registration. Each also gives the example a field shows.
 */
export const TEXT_FORMATS = ['phone', 'email', 'taxNumber'] as const;
export type TextFormat = (typeof TEXT_FORMATS)[number];

/** Tax registration numbers by country: the shape, an example and what to say when one does not fit. */
export const TAX_NUMBERS: Record<string, { pattern: string; example: string; hint: string }> = localized({
  IN: { pattern: '^\\d{2}[A-Z]{5}\\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$', example: '22AAAAA0000A1Z5', hint: 'A GSTIN has 15 characters, like 22AAAAA0000A1Z5.' },
  GB: { pattern: '^(GB)?(\\d{9}|\\d{12})$', example: 'GB123456789', hint: 'A VAT number has 9 digits, with or without GB in front.' },
  IE: { pattern: '^(IE)?\\d{7}[A-Z]{1,2}$', example: 'IE1234567T', hint: 'A VAT number has 7 digits and one or two letters.' },
  AE: { pattern: '^\\d{15}$', example: '100123456700003', hint: 'A TRN has 15 digits.' },
  SA: { pattern: '^3\\d{13}3$', example: '310123456700003', hint: 'A VAT number has 15 digits, starting and ending with 3.' },
  US: { pattern: '^\\d{9}$', example: '12-3456789', hint: 'An EIN has 9 digits, like 12-3456789.' },
  AU: { pattern: '^\\d{11}$', example: '51 824 753 556', hint: 'An ABN has 11 digits.' },
  NZ: { pattern: '^\\d{8,9}$', example: '123-456-789', hint: 'A GST number has 8 or 9 digits.' }, // india-pack: GST is New Zealand's own tax name too
  SG: { pattern: '^([STFGM]\\d{7}[A-Z]|\\d{8,9}[A-Z]|[TSR]\\d{2}[A-Z]{2}\\d{4}[A-Z])$', example: '201912345K', hint: 'A GST registration number is the UEN, like 201912345K.' }, // india-pack: GST is Singapore's own tax name too
});

// What an email address looks like to every server it will be sent through: one @, a dot in the domain, no spaces.
export const EMAIL_SHAPE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** How a value is compared with a shape: without the spaces, dashes and dots people type between groups, in capitals. */
export const squashed = (value: string): string => value.replace(/[\s.-]/g, '').toUpperCase();

/** The example a field of this format shows, for a school in `country`. */
export function formatExample(format: TextFormat, country: string): string {
  if (format === 'phone') return phoneExample(country);
  if (format === 'email') return 'office@example.org';
  return TAX_NUMBERS[country]?.example ?? '';
}

/** What is wrong with a value of this format for a school in `country`, or null when it fits (an empty value always fits). */
export function formatProblem(format: TextFormat, value: string, country: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (format === 'phone') return phoneProblem(v, country);
  if (format === 'email') return EMAIL_SHAPE.test(v) ? null : tx('That is not a whole email address. Check it, like name@example.org.');
  const rule = TAX_NUMBERS[country];
  return !rule || new RegExp(rule.pattern).test(squashed(v)) ? null : rule.hint;
}
