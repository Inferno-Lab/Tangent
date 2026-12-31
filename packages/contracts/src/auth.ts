import { z } from 'zod';
import { Permission } from './permissions.js';
import { tx } from './i18n.js';

export const ClientKind = z.enum(['web', 'mobile']);
export type ClientKind = z.infer<typeof ClientKind>;

export const LoginRequest = z.object({
  identifier: z.string().trim().min(3, 'Enter your email or phone').max(120),
  password: z.string().min(1, 'Enter your password').max(200).optional(),
  /** The app's 6-digit PIN instead of the password, where the school's app signs in with PINs (app.signIn). */
  pin: z.string().regex(/^\d{6}$/, 'Enter your 6-digit PIN').optional(),
  client: ClientKind.optional(),
}).refine((b) => !!b.password !== !!b.pin, { message: 'Enter your password', path: ['password'] });

/** A new app PIN: six digits, not an easy one to guess (all the same, a run like 123456, or a repeated pair). */
export const PinSet = z.object({
  pin: z.string().regex(/^\d{6}$/, 'Use six digits').refine((p) => !easyPin(p), 'That PIN is easy to guess. Choose another.'),
  /** The PIN it replaces (not asked within fifteen minutes of signing in). */
  current: z.string().regex(/^\d{6}$/).optional(),
});
export type PinSet = z.infer<typeof PinSet>;

/** A PIN anyone would try first: one digit six times, a run up or down, or a pair or three digits repeated. */
export function easyPin(pin: string): boolean {
  const d = [...pin].map(Number);
  const step = d[1]! - d[0]!;
  if (Math.abs(step) <= 1 && d.every((x, i) => i === 0 || x - d[i - 1]! === step)) return true;
  return pin.slice(0, 2).repeat(3) === pin || pin.slice(0, 3).repeat(2) === pin;
}
export type LoginRequest = z.infer<typeof LoginRequest>;

/** Who the school makes passwords and PINs for (security.schoolGivesSecrets): each parent, each student with an app of their own, staff. */
export const SIGN_IN_WHO = ['family', 'student', 'staff'] as const;
export type SignInWho = (typeof SIGN_IN_WHO)[number];
export interface SignInPerson {
  /** A guardian's, a student's or a staff member's id. */
  id: string;
  name: string;
  /** Whose parent, which class, what they do. */
  about: string;
  /** The phone or email they sign in with. */
  signsInWith: string;
  /** They already have the password or PIN they need. */
  has: boolean;
  signedIn: boolean;
  /** Why none can be made for them; empty when one can. */
  why: string;
}
export const SignInsGive = z.object({ who: z.enum(SIGN_IN_WHO), ids: z.array(z.string().min(1).max(60)).min(1).max(40) });
export type SignInsGive = z.infer<typeof SignInsGive>;
/** What was made, said once: the school keeps only a hash of it. */
export interface SignInGiven { id: string; name: string; about: string; signsInWith: string; password: string | null; pin: string | null }

/** Step one succeeds with a challenge; the code goes to the user's phone or email (or the sandbox inbox on test). */
export const LoginChallenge = z.object({
  challengeId: z.string(),
  /** sms or email: a code was sent there; app: the code is in the person's authenticator app. */
  channel: z.enum(['sms', 'email', 'app']),
  maskedTo: z.string(),
  expiresInSeconds: z.number().int(),
  /** When another code may be asked for: a short wait, longer once several were sent. */
  resendInSeconds: z.number().int().optional(),
  /**
   * Staff who run the school, at their first sign-in with an authenticator: add this key to the app, then type its code. `qr` is
   * the key's QR code as rows of 0 and 1 (1 dark), for the phone app to draw without a QR library of its own.
   */
  enroll: z.object({ secret: z.string(), uri: z.string(), qr: z.array(z.string()).optional() }).optional(),
});
export type LoginChallenge = z.infer<typeof LoginChallenge>;

/** A new phone number or email for one's own account: confirmed by a code sent to it. */
export const ContactStart = z.object({ phone: z.string().trim().min(6).max(24).optional(), email: z.string().trim().email('Enter an email address').max(120).optional() })
  .refine((b) => !!b.phone !== !!b.email, { message: 'Give a phone number or an email.' });
export type ContactStart = z.infer<typeof ContactStart>;
export const ContactFinish = z.object({ challengeId: z.string().min(1), code: z.string().regex(/^\d{6}$/, 'The code is 6 digits') });
export type ContactFinish = z.infer<typeof ContactFinish>;
/** A place someone is signed in: the app or a browser, since when, and whether it is this one. */
export interface SessionRow { id: string; client: string; device: string; since: string; current: boolean; /** Where it signed in from (the console shows it). */ ip?: string }

/** A device in plain words from its user agent: the app on a phone (by its name: a school's app is named after the school), or a browser. */
export function deviceOf(ua: string | null, appName = 'Tangent app'): string {
  const a = ua ?? '';
  const os = /Android/i.test(a) ? 'Android' : /iPhone|iPad|iOS/i.test(a) ? 'iPhone or iPad' : /Windows/i.test(a) ? 'Windows' : /Mac OS|Macintosh/i.test(a) ? 'Mac' : /Linux/i.test(a) ? 'Linux' : '';
  const app = /Dart|okhttp|Tangent/i.test(a) ? appName : /Edg\//.test(a) ? 'Edge' : /Chrome\//.test(a) ? 'Chrome' : /Firefox\//.test(a) ? 'Firefox' : /Safari\//.test(a) ? 'Safari' : '';
  return [app, os].filter(Boolean).join(', ') || tx('Unknown device');
}

export type LoginResponse =
  | { step: 'otp'; challenge: LoginChallenge }
  | { step: 'done'; tokens: TokenPair };

export const VerifyRequest = z.object({
  challengeId: z.string().min(1),
  code: z.string().regex(/^\d{6}$/, 'The code is 6 digits'),
  client: ClientKind.optional(),
});
export type VerifyRequest = z.infer<typeof VerifyRequest>;

/** Families sign in with a code alone: no password to forget. Staff always need their password first. */
export const CodeRequest = z.object({
  identifier: z.string().trim().min(3, 'Enter your phone number or email').max(120),
  client: ClientKind.optional(),
});
export type CodeRequest = z.infer<typeof CodeRequest>;

export const ResetStart = z.object({ identifier: z.string().trim().min(3, 'Enter your email or phone').max(120) });
export type ResetStart = z.infer<typeof ResetStart>;

/** A signed-in person changes their own password. */
export const PasswordChange = z.object({ current: z.string().min(1, 'Type your current password').max(200), next: z.string().min(8, 'Use at least 8 characters').max(200) });
export type PasswordChange = z.infer<typeof PasswordChange>;

/** A forgotten (or a first) password, or app PIN, set with the code that was sent: one of the two. */
export const ResetFinish = z.object({
  challengeId: z.string().min(1),
  code: z.string().regex(/^\d{6}$/, 'The code is 6 digits'),
  password: z.string().min(8, 'Use at least 8 characters').max(200).optional(),
  pin: PinSet.shape.pin.optional(),
}).refine((b) => !!b.password !== !!b.pin, { message: 'Choose a new password', path: ['password'] });
export type ResetFinish = z.infer<typeof ResetFinish>;

export const RefreshRequest = z.object({
  refreshToken: z.string().min(20).optional(),
  client: ClientKind.optional(),
});
export type RefreshRequest = z.infer<typeof RefreshRequest>;

export interface SessionUser {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  initials: string;
  roles: string[];
  roleNames: string[];
  permissions: Permission[];
}

export interface TokenPair {
  accessToken: string;
  /** Present for the phone app. The websites keep the refresh token in an httpOnly cookie instead. */
  refreshToken?: string;
  expiresInSeconds: number;
  user: SessionUser;
}

export interface AccessClaims {
  sub: string;
  /** School slug (school tokens) or "console" for control-plane tokens. */
  aud: string;
  sid: string;
  name: string;
  perms: string[];
  /** users.token_version at issue time. A bump (role, password, logout-all) ends the token. */
  ver?: number;
  support?: boolean;
  /** "guardian" tokens may only use the family app's routes. Absent on older tokens and console tokens. */
  kind?: 'staff' | 'guardian' | 'student';
}
