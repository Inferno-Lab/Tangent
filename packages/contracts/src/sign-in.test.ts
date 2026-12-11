import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SIGN_IN, SchoolSettingsSchema, signInSteps, type AppSignInRule } from './index.js';

const rule = (r: Partial<AppSignInRule>): AppSignInRule => ({ ...DEFAULT_APP_SIGN_IN.parent, ...r });

// The letters home and the invites say how the role signs in as the console set it, never one way written into their words.
describe('how a role signs in, said to the person', () => {
  it('names what the rule takes: the phone, the email or either', () => {
    expect(signInSteps(rule({ with: 'phone' }), '4321')).toMatch(/^Sign in with your phone number ending 4321\./);
    expect(signInSteps(rule({ with: 'phone' }))).toMatch(/^Sign in with the phone number the school has for you\./);
    expect(signInSteps(rule({ with: 'email' }), '4321')).toMatch(/^Sign in with the email the school has for you\./);
    expect(signInSteps(rule({ with: 'both' }), '4321')).toMatch(/^Sign in with your phone number ending 4321 or the email/);
  });

  it('says how the first password or PIN is set, and a code after or instead only where the rule asks', () => {
    const plain = signInSteps(rule({ secret: 'password' }));
    expect(plain).toContain('“Set your password”');
    expect(plain).not.toMatch(/Each time|instead/);
    const pin = signInSteps(rule({ secret: 'pin', codeAfter: true, codeInstead: true }));
    expect(pin).toContain('“Set your PIN”');
    expect(pin).toContain('Each time you sign in, we also send you a code to type.');
    expect(pin).toContain('You can also sign in with a one-time code instead.');
  });

  it('leaves the letters’ own words free of a sign-in method: they use {signIn}', () => {
    for (const key of ['letters.family', 'letters.student'] as const) {
      const words = SchoolSettingsSchema.shape[key].parse(undefined);
      expect(words).toContain('{signIn}');
      expect(words).not.toMatch(/password|type the code|phone number ending/i);
    }
  });
});
