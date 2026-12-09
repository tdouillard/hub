import { test, expect } from '@playwright/test';
import { fakeHub, signIn, PASSWORD, REAUTH_CODE } from './fake-hub.js';
import { ALPHA } from '../fixtures/registry.js';

/* A 1x1 PNG: the photo picked in the profile section (redrawn as a JPEG by the page). */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const section = (page, id) => page.locator(`#hub-settings-${id}`);

test('the account page loads signed in: the profile, security and delete sections, and the account email', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: {} });
  await page.goto('/account/');
  await expect(page.locator('#view-account')).toBeVisible();
  await expect(page.locator('#view-signin')).toBeHidden();
  await expect(page.locator('hub-settings .pb-settings__title')).toHaveText('Account');
  await expect(section(page, 'profile')).toBeVisible();
  await expect(section(page, 'security')).toContainText('me@example.com');
  await expect(section(page, 'danger')).toBeVisible();
  expect(db.unknown).toEqual([]);
});

test('the username is saved on the account', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: {} });
  await page.goto('/account/');
  await page.fill('#account-username', 'Ada');
  await section(page, 'profile').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(section(page, 'profile')).toContainText('Saved.');
  expect(db.metadataUpdates).toEqual([{ data: { username: 'Ada' } }]);
});

test('the language switch changes the page and is saved on the account', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: {} });
  await page.goto('/account/');
  await page.locator('hub-settings').getByRole('button', { name: 'Français' }).click();
  await expect(page.locator('hub-settings .pb-settings__title')).toHaveText('Compte');
  await expect(section(page, 'profile')).toContainText('Profil');
  expect(db.metadataUpdates).toEqual([{ data: { language: 'fr' } }]);
});

test('the theme switch applies at once and is kept on the device', async ({ page }) => {
  await fakeHub(page, { session: true, access: {} });
  await page.goto('/account/');
  await page.locator('hub-settings').getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => localStorage.getItem('hub.theme'))).toBe('dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('a return to another site, or a script link, is ignored: no back link', async ({ page }) => {
  await fakeHub(page, { session: true, access: {} });
  await page.goto(`/account/?return=${encodeURIComponent('https://evil.example.test/')}`);
  await expect(page.locator('#view-account')).toBeVisible();
  await expect(page.locator('#back-line')).toBeHidden();
  await page.goto(`/account/?return=${encodeURIComponent('javascript:alert(1)')}`);
  await expect(page.locator('#view-account')).toBeVisible();
  await expect(page.locator('#back-line')).toBeHidden();
});

test('a return to a registered app shows a Back link to that app', async ({ page }) => {
  await fakeHub(page, { session: true, access: {} });
  await page.goto(`/account/?return=${encodeURIComponent(ALPHA.url)}`);
  const back = page.locator('#back-link');
  await expect(back).toBeVisible();
  await expect(back).toHaveText('Back to Alpha');
  await expect(back).toHaveAttribute('href', ALPHA.url);
});

test('signed out, the sign-in card is shown on the account page; after signing in the account opens', async ({ page }) => {
  await fakeHub(page, { access: {} });
  await page.goto('/account/');
  await expect(page.locator('#view-signin')).toBeVisible();
  await expect(page.locator('hub-settings')).toHaveCount(0);
  await signIn(page);
  await expect(page.locator('#view-account')).toBeVisible();
  await expect(page.locator('hub-settings .pb-settings__title')).toHaveText('Account');
});

test('delete account: the button stays off until the email is typed, the password is asked, then the account is gone', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: {} });
  await page.goto('/account/');
  const danger = section(page, 'danger');
  const confirm = danger.getByRole('button', { name: 'Delete everywhere' });
  await expect(confirm).toBeDisabled();
  await page.fill('#account-delete-email', 'me@exampl');
  await expect(confirm).toBeDisabled();
  await page.fill('#account-delete-email', 'ME@example.com');
  await expect(confirm).toBeEnabled();
  expect(db.rpcs).toEqual([]);

  await confirm.click();
  await expect(danger).toContainText('Enter your password.');
  expect(db.rpcs).toEqual([]);

  await page.fill('#account-delete-password', 'wrong-password');
  await confirm.click();
  await expect(danger).toContainText('The email or password is not right.');
  expect(db.rpcs).toEqual([]);

  await page.fill('#account-delete-password', PASSWORD);
  await confirm.click();
  await expect(page.locator('#view-signin')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('Your account was deleted.');
  expect(db.deletes).toEqual(['/storage/v1/object/avatars/u1/avatar.jpg']);
  expect(db.rpcs).toEqual([{ path: '/rest/v1/rpc/delete_my_account', profile: 'public' }]);
  expect(await page.evaluate(() => localStorage.getItem('hub.session'))).toBeNull();
});

test('the profile photo is redrawn as a square JPEG and uploaded; it can be removed', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: {} });
  await page.goto('/account/');
  await section(page, 'profile').locator('input[type="file"]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
  await expect(section(page, 'profile')).toContainText('Photo saved.');
  expect(db.uploads).toHaveLength(1);
  expect(db.uploads[0].path).toBe('/storage/v1/object/avatars/u1/avatar.jpg');
  expect(db.uploads[0].type).toBe('image/jpeg');
  expect(db.uploads[0].upsert).toBe('true');
  await expect(section(page, 'profile').locator('.pb-settings__avatar img')).toHaveAttribute('src', /object\/sign\/avatars\/u1\/avatar\.jpg/);

  await section(page, 'profile').getByRole('button', { name: 'Remove photo' }).click();
  await expect(section(page, 'profile')).toContainText('Photo removed.');
  expect(db.deletes).toEqual(['/storage/v1/object/avatars/u1/avatar.jpg']);
});

test('a photo that is not an image is refused before any upload', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: {} });
  await page.goto('/account/');
  await section(page, 'profile').locator('input[type="file"]').setInputFiles({ name: 'a.gif', mimeType: 'image/gif', buffer: PNG });
  await expect(section(page, 'profile')).toContainText('Choose a JPEG, PNG or WebP image.');
  expect(db.uploads).toEqual([]);
});

test('email change: a code is emailed first, then the new address is set with that code', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: {} });
  await page.goto('/account/');
  const security = section(page, 'security');
  await page.fill('#account-new-email', 'new@example.com');
  await security.getByRole('button', { name: 'Send code' }).click();
  await expect(security).toContainText('Code sent to me@example.com.');
  expect(db.reauths).toBe(1);

  await page.fill('#account-code', '000000');
  await security.getByRole('button', { name: 'Change email' }).click();
  await expect(security).toContainText('Could not change the email.');
  expect(db.emailChanges).toEqual([]);

  await page.fill('#account-code', REAUTH_CODE);
  await security.getByRole('button', { name: 'Change email' }).click();
  await expect(security).toContainText('Check your inbox to confirm the new address.');
  expect(db.emailChanges).toEqual(['new@example.com']);
});

test('password reset: the link is sent once, then the button waits a minute', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: {} });
  await page.goto('/account/');
  const security = section(page, 'security');
  await security.getByRole('button', { name: 'Email me a reset link' }).click();
  await expect(security).toContainText('Link sent. Check your inbox.');
  await security.getByRole('button', { name: 'Email me a reset link' }).click();
  await expect(security).toContainText('Wait a minute before asking again.');
  expect(db.recovers).toEqual(['me@example.com']);
});

test('sign out of other devices ends the other sessions and keeps this browser signed in', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: {} });
  await page.goto('/account/');
  await section(page, 'security').getByRole('button', { name: 'Sign out other devices' }).click();
  await expect(section(page, 'security')).toContainText('Other devices are signed out.');
  expect(db.logouts).toEqual(['others']);
  expect(await page.evaluate(() => localStorage.getItem('hub.session'))).not.toBeNull();
});
