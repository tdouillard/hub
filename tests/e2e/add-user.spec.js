import { test, expect } from '@playwright/test';
import { fakeHub } from './fake-hub.js';

const ADMIN = { alpha: 'member', beta: 'member', platform: 'admin' };
const NEW = 'new@example.com';
const ROW = `[data-user="${NEW}"]`;
const appChoice = (page, id) => page.locator(`#new-user-apps select[data-id="${id}"]`);
const cell = (page, app) => page.locator(`${ROW} [data-cell="${app}"]`);
const noHorizontalScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/* The button that opens the add-user form. */
const toggle = (page) => page.locator('#new-user-toggle');

test('the add-user form is closed at load; the button opens it and focuses the email; Cancel keeps what was typed', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await expect(page.locator('#new-user-form')).toBeHidden();
  await toggle(page).click();
  await expect(page.locator('#new-user-form')).toBeVisible();
  await expect(page.locator('#new-user-email')).toBeFocused();
  await expect(toggle(page)).toHaveText('Cancel');
  await page.fill('#new-user-email', 'typed@example.com');
  await toggle(page).click();
  await expect(page.locator('#new-user-form')).toBeHidden();
  await expect(toggle(page)).toHaveText('+ Add user');
  await toggle(page).click();
  await expect(page.locator('#new-user-email')).toHaveValue('typed@example.com');
});

test('an administrator adds a user with a group and permissions, and gets the link to send', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  const db = await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await toggle(page).click();
  await expect(appChoice(page, 'beta').locator('option').first()).toHaveText('Default (Member)');
  await page.fill('#new-user-email', NEW);
  await page.getByRole('checkbox', { name: 'family' }).check();
  await appChoice(page, 'beta').selectOption('deny');
  await appChoice(page, 'delta').selectOption('admin');
  await page.click('#new-user-submit');

  await expect(page.locator('#invite')).toContainText(NEW);
  await expect(page.locator('#invite-link')).toHaveValue(/\/welcome\/#token=invite-1&email=new%40example\.com$/);
  // The form closes, and the focus goes to the copy button.
  await expect(page.locator('#new-user-form')).toBeHidden();
  await expect(page.locator('#invite-copy')).toBeFocused();
  // Alpha comes from the family group, Delta from the personal rule, Beta from the personal deny.
  await expect(cell(page, 'alpha')).toContainText('Group: family');
  await expect(cell(page, 'delta')).toContainText('Admin');
  await expect(cell(page, 'beta')).toContainText('Denied');
  // The form is ready for the next user.
  await toggle(page).click();
  await expect(page.locator('#new-user-email')).toHaveValue('');
  await expect(appChoice(page, 'delta')).toHaveValue('');
  await expect(page.getByRole('checkbox', { name: 'family' })).not.toBeChecked();
  expect(db.accessCalls.filter((c) => c.name === 'access_set_user_rule')).toHaveLength(2);
  expect(problems).toEqual([]);
});

test('Copy link puts the link in the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await toggle(page).click();
  await page.fill('#new-user-email', NEW);
  await page.click('#new-user-submit');
  await page.click('#invite-copy');
  await expect(page.locator('#toast')).toHaveText('Link copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('/welcome/#token=invite-1');
});

test('an invalid email is refused on the page; an existing account is refused by the server and changes nothing', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await toggle(page).click();
  await page.fill('#new-user-email', 'nope');
  await page.click('#new-user-submit');
  await expect(page.locator('#new-user-email-err')).toBeVisible();
  expect(db.invites).toEqual([]);
  await page.fill('#new-user-email', 'ana@example.com');
  await appChoice(page, 'alpha').selectOption('admin');
  await page.click('#new-user-submit');
  await expect(page.locator('#users-error')).toContainText('This email already has an account.');
  await expect(page.locator('#access-error')).toBeHidden();
  await expect(page.locator('#invite')).toBeHidden();
  // The form stays open with its values.
  await expect(page.locator('#new-user-form')).toBeVisible();
  expect(db.accessCalls.some((c) => c.name === 'access_set_user_rule')).toBe(false);
});

test('when a permission fails, the link is still shown, the error too, and the form keeps its values', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN, rpcErrors: { access_set_user_rule: { status: 400, code: '22023', message: 'unknown_app: alpha' } } });
  await page.goto('/admin/');
  await toggle(page).click();
  await page.fill('#new-user-email', NEW);
  await appChoice(page, 'alpha').selectOption('member');
  await page.click('#new-user-submit');
  await expect(page.locator('#users-error')).toContainText('That app is not in the platform.');
  await expect(page.locator('#access-error')).toBeHidden();
  await expect(page.locator('#invite')).toBeVisible();
  await expect(page.locator('#new-user-form')).toBeVisible();
  await expect(page.locator('#new-user-email')).toHaveValue(NEW);
  await expect(appChoice(page, 'alpha')).toHaveValue('member');
  await expect(page.locator('#new-user-submit')).toBeEnabled();
});

test('the invited person chooses a password and lands signed in on the hub; opening the link alone does not use it', async ({ page }) => {
  const db = await fakeHub(page);
  await page.goto('/welcome/#token=invite-1&email=new%40example.com');
  await expect(page.locator('#w-email')).toHaveValue(NEW);
  await page.fill('#w-password', 'short');
  await page.click('#w-submit');
  await expect(page.locator('#w-password-err')).toBeVisible();
  await page.fill('#w-password', 'long-enough-1');
  await page.fill('#w-confirm', 'long-enough-2');
  await page.click('#w-submit');
  await expect(page.locator('#w-confirm-err')).toBeVisible();
  expect(db.verifies).toEqual([]);
  await page.fill('#w-confirm', 'long-enough-1');
  await page.click('#w-submit');
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.locator('#apps article.app').first()).toBeVisible();
  expect(db.verifies).toEqual([{ type: 'invite', token_hash: 'invite-1' }]);
  expect(db.passwords).toEqual(['long-enough-1']);
});

test('a password the server refuses can be changed without using the link twice', async ({ page }) => {
  const db = await fakeHub(page);
  await page.goto('/welcome/#token=invite-1');
  for (const password of ['weak-password', 'long-enough-1']) {
    await page.fill('#w-password', password);
    await page.fill('#w-confirm', password);
    await page.click('#w-submit');
    if (password === 'weak-password') await expect(page.locator('#w-error')).toContainText('too easy to guess');
  }
  await page.waitForURL((url) => url.pathname === '/');
  expect(db.verifies).toHaveLength(1);
});

test('a link without a token, or with a used one, says to ask for a new one', async ({ page }) => {
  await fakeHub(page);
  await page.goto('/welcome/');
  await expect(page.locator('#w-invalid')).toBeVisible();
  await expect(page.locator('#w-form')).toBeHidden();
  await page.goto('/welcome/#token=expired');
  await expect(page.locator('#w-form')).toBeVisible();
  await page.fill('#w-password', 'long-enough-1');
  await page.fill('#w-confirm', 'long-enough-1');
  await page.click('#w-submit');
  await expect(page.locator('#w-invalid')).toContainText('expired or was already used');
});

test('375 px wide: the add-user form (open), the link and the invitation page do not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await toggle(page).click();
  await expect(page.locator('#new-user-email')).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.fill('#new-user-email', NEW);
  await page.click('#new-user-submit');
  await expect(page.locator('#invite')).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.goto('/welcome/#token=invite-1');
  await expect(page.locator('#w-form')).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
});

test('a successful add resets the filter, so the new row is shown', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await page.fill('#users-query', 'zzz');
  await expect(page.locator('#users-empty')).toBeVisible();
  await toggle(page).click();
  await page.fill('#new-user-email', NEW);
  await page.click('#new-user-submit');
  await expect(page.locator('#invite-copy')).toBeFocused();
  await expect(page.locator('#users-query')).toHaveValue('');
  await expect(page.locator('#users-access')).toHaveValue('');
  await expect(page.locator(ROW)).toBeVisible();
});
