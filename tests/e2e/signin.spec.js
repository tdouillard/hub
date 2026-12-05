import { test, expect } from '@playwright/test';
import { fakeHub, signIn } from './fake-hub.js';

/* Every console error and CSP violation fails the test: the hub must run clean under its own policy. */
function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

test('empty fields show errors and send no request', async ({ page }) => {
  const errors = watchErrors(page);
  const db = await fakeHub(page);
  await page.goto('/');
  await expect(page.locator('#signin-slot [data-role="submit"]')).toBeVisible();
  await page.click('#signin-slot [data-role="submit"]');
  await expect(page.locator('#signin-slot [data-role="email-err"]')).toBeVisible();
  await expect(page.locator('#si-email')).toHaveAttribute('aria-invalid', 'true');
  expect(db.requests.filter((r) => r.path.includes('/token'))).toEqual([]);

  await page.fill('#si-email', 'not-an-email');
  await page.click('#signin-slot [data-role="submit"]');
  await expect(page.locator('#signin-slot [data-role="email-err"]')).toBeVisible();

  await page.fill('#si-email', 'me@example.com');
  await page.click('#signin-slot [data-role="submit"]');
  await expect(page.locator('#signin-slot [data-role="pw-err"]')).toBeVisible();
  await expect(page.locator('#signin-slot [data-role="pw-err"]')).toContainText('Enter your password.');
  expect(errors).toEqual([]);
});

test('a wrong password is refused under the password field and nothing is stored', async ({ page }) => {
  await fakeHub(page);
  await page.goto('/');
  await signIn(page, { password: 'wrong-password' });
  await expect(page.locator('#signin-slot [data-role="pw-err"]')).toContainText('The email or password is not right.');
  await expect(page.locator('#view-home')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('hub.session'))).toBeNull();
});

test('a sign-in that cannot reach the service shows the network message in the form', async ({ page }) => {
  await fakeHub(page, { signinOffline: true });
  await page.goto('/');
  await signIn(page);
  await expect(page.locator('#signin-slot [data-role="form-err"]')).toContainText("Can't reach the sign-in service.");
  await expect(page.locator('#signin-slot [data-role="submit"]')).toBeEnabled();
});

test('signing in shows the home view with the account in the menu', async ({ page }) => {
  const errors = watchErrors(page);
  await fakeHub(page);
  await page.goto('/');
  await signIn(page);
  await expect(page.locator('#view-home')).toBeVisible();
  await expect(page.locator('#view-signin')).toBeHidden();
  await expect(page.locator('#avatar')).toHaveText('ME');
  await page.click('#menu-btn');
  await expect(page.locator('#menu-email')).toHaveText('me@example.com');
  expect(errors).toEqual([]);
});

test('the sign-in screen lists what the hub will show, before any sign-in', async ({ page }) => {
  await fakeHub(page);
  await page.goto('/');
  await expect(page.locator('#status-list .status__row')).toHaveCount(2);
  await expect(page.locator('#status-list')).toContainText('Sign in to see your access');
  await expect(page.locator('#status-list .badge')).toHaveCount(0);
});

test('the language saved on the account is used on sign-in', async ({ page }) => {
  await fakeHub(page, { language: 'fr' });
  await page.goto('/');
  await signIn(page);
  await expect(page.locator('#view-home h1')).toHaveText('Vos applis et projets');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
});

test('a second factor is asked after the password, and a wrong code is refused', async ({ page }) => {
  await fakeHub(page, { factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] });
  await page.goto('/');
  await signIn(page);
  await expect(page.locator('#signin-slot [data-role="mfa"]')).toBeVisible();
  await page.fill('#si-code', '000000');
  await page.click('#signin-slot [data-role="mfa-verify"]');
  await expect(page.locator('#signin-slot [data-role="code-err"]')).toBeVisible();
  await expect(page.locator('#view-home')).toBeHidden();

  await page.fill('#si-code', '123456');
  await page.click('#signin-slot [data-role="mfa-verify"]');
  await expect(page.locator('#view-home')).toBeVisible();
});

test('an expired session returns to sign-in with the email filled in and a notice', async ({ page }) => {
  await fakeHub(page, { session: true, refresh: 'rejected' });
  await page.goto('/');
  await expect(page.locator('#view-signin')).toBeVisible();
  await expect(page.locator('#si-email')).toHaveValue('me@example.com');
  await expect(page.locator('#toast')).toContainText('Your session ended. Sign in again.');
  expect(await page.evaluate(() => localStorage.getItem('hub.session'))).toBeNull();
});

test('the language switch on the sign-in screen changes the copy and is remembered', async ({ page }) => {
  await fakeHub(page);
  await page.goto('/');
  await page.selectOption('#lang-select', 'de');
  await expect(page.locator('#signin-slot [data-role="submit"]')).toContainText('Anmelden');
  await page.reload();
  await expect(page.locator('#signin-slot [data-role="submit"]')).toContainText('Anmelden');
});
