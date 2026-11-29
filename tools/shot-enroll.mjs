// The first-sign-in authenticator step, as a person sees it: opens the console's sign-in page, answers its sign-in with an
// "add your authenticator" challenge (no account is touched) and shoots it at a phone and a desktop width, light and dark.
//   node tools/shot-enroll.mjs <dir>        (CONSOLE defaults to http://localhost:4000/console)
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const out = process.argv[2] ?? 'shots-enroll';
mkdirSync(out, { recursive: true });
const CONSOLE = process.env.CONSOLE ?? 'http://localhost:4000/console';
const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const challenge = { step: 'otp', challenge: { challengeId: 'shot', channel: 'app', maskedTo: 'your authenticator app', expiresInSeconds: 600,
  enroll: { secret, uri: `otpauth://totp/Tangent:owner@example.org?secret=${secret}&issuer=Tangent` } } };
const browser = await chromium.launch();
for (const [w, h] of [[1440, 900], [390, 844]]) {
  for (const dark of [false, true]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: dark ? 'dark' : 'light', hasTouch: w < 600, isMobile: w < 600 });
    await page.route('**/auth/login', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(challenge) }));
    await page.goto(`${CONSOLE}/login`);
    await page.locator('input').first().fill('owner@example.org');
    await page.locator('input[type=password]').first().fill('placeholder-not-a-password');
    await page.locator('button.go').first().click();
    await page.waitForSelector('.enr', { timeout: 15000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/enroll-${w}-${dark ? 'dark' : 'light'}.png`, fullPage: true });
    await page.close();
  }
}
await browser.close();
console.log(`shots in ${out}`);
