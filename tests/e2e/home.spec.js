import { test, expect } from '@playwright/test';
import { fakeHub, signIn, SUPABASE } from './fake-hub.js';

const tile = (page, name) => page.locator('article.app', { has: page.getByRole('heading', { name }) });
const projectTile = (page, name) => page.locator('article.project', { has: page.getByRole('heading', { name }) });

test('no access to either app: both tiles say No access, with no Open button but a Code link', async ({ page }) => {
  await fakeHub(page, { access: {} });
  await page.goto('/');
  await signIn(page);
  for (const name of ['Expenses', 'Library']) {
    const card = tile(page, name);
    await expect(card.locator('.badge')).toContainText('No access');
    await expect(card.locator('.app__desc')).toContainText('Ask the admin to give you access to');
    await expect(card.getByRole('link', { name: /^Open / })).toHaveCount(0);
    await expect(card.getByRole('link', { name: /Code of/ })).toBeVisible();
  }
});

test('access to expenses only: Expenses opens, Library says No access', async ({ page }) => {
  await fakeHub(page, { access: { expenses: 'member' } });
  await page.goto('/');
  await signIn(page);
  await expect(tile(page, 'Expenses').locator('.badge')).toContainText('Access');
  const open = tile(page, 'Expenses').getByRole('link', { name: 'Open Expenses' });
  await expect(open).toHaveAttribute('href', 'https://expenses.tdouillard.fr/');
  await expect(open).not.toHaveAttribute('target', '_blank');
  await expect(tile(page, 'Library').locator('.badge')).toContainText('No access');
  await expect(tile(page, 'Library').getByRole('link', { name: 'Open Library' })).toHaveCount(0);
});

test('access to both apps, Library admin: Admin badge and Open buttons', async ({ page }) => {
  await fakeHub(page, { access: { expenses: 'member', library: 'admin' } });
  await page.goto('/');
  await signIn(page);
  await expect(tile(page, 'Expenses').locator('.badge')).toContainText('Access');
  await expect(tile(page, 'Library').locator('.badge')).toContainText('Admin');
  await expect(tile(page, 'Library').getByRole('link', { name: 'Open Library' })).toHaveAttribute('href', 'https://library.tdouillard.fr/');
});

test('Manage access appears in the menu only for platform administrators', async ({ page }) => {
  await fakeHub(page, { access: { expenses: 'admin', platform: 'admin' } });
  await page.goto('/');
  await signIn(page);
  await page.click('#menu-btn');
  await expect(page.getByRole('link', { name: 'Manage access' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.reload();
  await expect(page.locator('#view-home')).toBeVisible();
  await page.click('#menu-btn');
  await expect(page.getByRole('link', { name: 'Manage access' })).toBeVisible();
});

test('a regular member does not see Manage access', async ({ page }) => {
  await fakeHub(page, { access: { expenses: 'member', library: 'member' } });
  await page.goto('/');
  await signIn(page);
  await page.click('#menu-btn');
  await expect(page.getByRole('link', { name: 'Manage access' })).toBeHidden();
});

test('projects without GitHub Pages show only the Code link', async ({ page }) => {
  await fakeHub(page, { access: {} });
  await page.goto('/');
  await signIn(page);
  for (const name of ['Tetris', 'Quiz', 'Escape game', 'NBA bracket 2025', 'Family gift list', 'Project dashboard']) {
    const card = projectTile(page, name);
    await expect(card.getByRole('link', { name: /^Open / })).toHaveCount(0);
    await expect(card.getByRole('link', { name: /Code of/ })).toBeVisible();
  }
});

test('projects with GitHub Pages show Open and Code', async ({ page }) => {
  await fakeHub(page, { access: {} });
  await page.goto('/');
  await signIn(page);
  const food = projectTile(page, 'Food tracking');
  await expect(food.getByRole('link', { name: 'Open Food tracking' })).toHaveAttribute('href', 'https://tdouillard.github.io/food-tracking/');
  await expect(food.getByRole('link', { name: 'Code of Food tracking on GitHub' })).toHaveAttribute('href', 'https://github.com/tdouillard/food-tracking');
});

test('the filter chips show tools or games, and All shows everything again', async ({ page }) => {
  await fakeHub(page, { access: {} });
  await page.goto('/');
  await signIn(page);
  const projects = page.locator('#projects article.project');
  await expect(projects).toHaveCount(9);
  await page.getByRole('button', { name: 'Games' }).click();
  await expect(page.getByRole('button', { name: 'Games' })).toHaveAttribute('aria-pressed', 'true');
  await expect(projects).toHaveCount(6);
  await expect(projects.filter({ hasText: 'Food tracking' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Tools' }).click();
  await expect(projects).toHaveCount(3);
  await page.getByRole('button', { name: 'All' }).click();
  await expect(projects).toHaveCount(9);
});

test('the account menu closes with Escape and on an outside click, and focus returns to its button', async ({ page }) => {
  await fakeHub(page, { access: {} });
  await page.goto('/');
  await signIn(page);
  await page.click('#menu-btn');
  await expect(page.locator('#menu')).toBeVisible();
  await expect(page.locator('#menu-btn')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#menu')).toBeHidden();
  await expect(page.locator('#menu-btn')).toBeFocused();

  await page.click('#menu-btn');
  await page.mouse.click(5, 400);
  await expect(page.locator('#menu')).toBeHidden();
});

test('language and theme are set from the menu; the language is saved on the account', async ({ page }) => {
  const db = await fakeHub(page, { access: {} });
  await page.goto('/');
  await signIn(page);
  await page.click('#menu-btn');
  await page.getByRole('button', { name: 'Français' }).click();
  await expect(page.locator('#view-home h1')).toHaveText('Vos applis et projets');
  await expect(page.locator('#menu')).toBeVisible();
  await page.getByRole('button', { name: 'Sombre' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(db.metadataUpdates).toEqual([{ data: { language: 'fr' } }]);
  expect(await page.evaluate(() => localStorage.getItem('hub.theme'))).toBe('dark');
});

test('sign out of all apps asks first, then calls the global logout and returns to sign-in', async ({ page }) => {
  const db = await fakeHub(page, { access: {} });
  await page.goto('/');
  await signIn(page);
  await page.click('#menu-btn');
  await page.getByRole('button', { name: 'Sign out of all apps' }).click();
  const dialog = page.locator('#dlg-signout');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('They follow within a few minutes.');
  expect(db.logouts).toEqual([]);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(db.logouts).toEqual([]);

  await page.click('#menu-btn');
  await page.getByRole('button', { name: 'Sign out of all apps' }).click();
  await page.locator('#dlg-signout').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.locator('#view-signin')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('Signed out of all apps.');
  expect(db.logouts).toEqual(['global']);
  expect(await page.evaluate(() => localStorage.getItem('hub.session'))).toBeNull();
  const logout = db.requests.find((r) => r.path === '/auth/v1/logout');
  expect(logout.search).toBe('?scope=global');
  expect(logout.headers.authorization).toMatch(/^Bearer /);
});

test('delete everywhere keeps its red button disabled until the email matches', async ({ page }) => {
  const db = await fakeHub(page, { access: {} });
  await page.goto('/');
  await signIn(page);
  await page.click('#menu-btn');
  await page.getByRole('button', { name: 'Delete my account everywhere' }).click();
  const dialog = page.locator('#dlg-delete');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Your access to Expenses');
  await expect(dialog).toContainText('Your profile photo');
  const confirm = dialog.getByRole('button', { name: 'Delete everywhere' });
  await expect(confirm).toBeDisabled();
  await page.fill('#del-email', 'me@exampl');
  await expect(confirm).toBeDisabled();
  await page.fill('#del-email', 'ME@example.com');
  await expect(confirm).toBeEnabled();
  expect(db.rpcs).toEqual([]);
});

test('delete everywhere: password again, avatar removed, account RPC called, back to sign-in', async ({ page }) => {
  const db = await fakeHub(page, { access: {} });
  await page.goto('/');
  await signIn(page);
  await page.click('#menu-btn');
  await page.getByRole('button', { name: 'Delete my account everywhere' }).click();
  const dialog = page.locator('#dlg-delete');
  await page.fill('#del-password', 'wrong-password');
  await page.fill('#del-email', 'me@example.com');
  await dialog.getByRole('button', { name: 'Delete everywhere' }).click();
  await expect(page.locator('#del-pw-err')).toContainText('The email or password is not right.');
  expect(db.rpcs).toEqual([]);

  await page.fill('#del-password', 'correct-password');
  await dialog.getByRole('button', { name: 'Delete everywhere' }).click();
  await expect(page.locator('#view-signin')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('Your account was deleted.');
  expect(db.deletes).toEqual(['/storage/v1/object/avatars/u1/avatar.jpg']);
  expect(db.rpcs).toEqual([{ path: '/rest/v1/rpc/delete_my_account', profile: 'public' }]);
  expect(await page.evaluate(() => localStorage.getItem('hub.session'))).toBeNull();
});

test('when the sign-in service cannot be reached, the launcher still shows with a notice and Retry', async ({ page }) => {
  await fakeHub(page, { session: true, access: { expenses: 'member' }, refresh: 'offline' });
  await page.goto('/');
  await expect(page.locator('#view-home')).toBeVisible();
  await expect(page.locator('#offline')).toBeVisible();
  await expect(page.locator('#offline')).toContainText("Can't reach the sign-in service.");
  await expect(tile(page, 'Expenses').getByRole('link', { name: 'Open Expenses' })).toBeVisible();
  await expect(page.locator('#projects article.project')).toHaveCount(9);
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('a stored session shows the launcher without a sign-in', async ({ page }) => {
  await fakeHub(page, { session: true, access: { library: 'admin' } });
  await page.goto('/');
  await expect(page.locator('#view-home')).toBeVisible();
  await expect(page.locator('#offline')).toBeHidden();
  await expect(tile(page, 'Library').locator('.badge')).toContainText('Admin');
});

test('the launcher only calls the auth and REST endpoints it knows (nothing unstubbed, every call carries the publishable key)', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: {} });
  await page.goto('/');
  await expect(page.locator('#view-home')).toBeVisible();
  expect(db.unknown).toEqual([]);
  expect(db.requests.length).toBeGreaterThan(0);
  for (const r of db.requests) {
    expect(r.path).toMatch(/^\/(auth|rest|storage)\//);
    expect(r.headers.apikey).toBeTruthy();
  }
  expect(SUPABASE).toContain('mjmgvomutmbvrkipszlv');
});
