import { test, expect } from '@playwright/test';
import { fakeHub, signIn } from './fake-hub.js';

const ADMIN = { alpha: 'member', beta: 'member', platform: 'admin' };
const ANA = '[data-user="ana@example.com"]';
const ME = '[data-user="me@example.com"]';
const noHorizontalScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('no session: the sign-in card comes first; after sign-in a platform administrator sees the access lists', async ({ page }) => {
  const db = await fakeHub(page, { access: ADMIN });
  await page.goto('/admin/');
  await expect(page.locator('#signin-slot [data-role="submit"]')).toBeVisible();
  await expect(page.locator('#access-apps')).toBeHidden();
  expect(db.accessCalls).toEqual([]);
  await signIn(page);
  await expect(page.locator('#access-apps [data-app="alpha"]')).toBeVisible();
  expect(db.accessCalls.length).toBeGreaterThan(0);
});

test('a signed-in user who is not a platform administrator sees No access, and sends no access call', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: { alpha: 'admin', beta: 'member' } });
  await page.goto('/admin/');
  await expect(page.locator('#c-noaccess')).toBeVisible();
  await expect(page.locator('#c-noaccess')).toContainText('Only platform administrators can manage access.');
  await expect(page.locator('#view-admin')).toBeHidden();
  await expect(page.getByRole('link', { name: 'Back to the hub' })).toHaveAttribute('href', '../');
  expect(db.accessCalls).toEqual([]);
});

test('Manage access in the hub menu opens the access admin in the same tab', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/');
  await page.click('#menu-btn');
  await expect(page.locator('#manage-access')).toHaveAttribute('href', 'admin/');
  await page.click('#manage-access');
  await page.waitForURL(/\/admin\/$/);
  await expect(page.locator('#access-apps')).toBeVisible();
});

test('the Manage access link is hidden from users who are not platform administrators', async ({ page }) => {
  await fakeHub(page, { session: true, access: { alpha: 'admin' } });
  await page.goto('/');
  await page.click('#menu-btn');
  await expect(page.locator('#manage-access')).toBeHidden();
});

test('a platform administrator sees the apps, the groups, the users and the domains', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  const apps = page.locator('#access-apps');
  await expect(apps.locator('[data-app="alpha"]')).toContainText('Alpha');
  await expect(apps.locator('[data-app="delta"]')).toContainText('Delta', { timeout: 5000 });
  await expect(page.locator('[data-group="family"]')).toContainText('me@example.com');
  await expect(page.locator(`${ME} .resolved`)).toHaveText('Alpha: Member · Beta: Member');
  await expect(page.locator(`${ANA} .resolved`)).toHaveText('Beta: Member');
  await expect(page.locator('#access-domains')).toBeVisible();
  // Every call goes to the public schema, with the administrator's token.
  expect(db.accessCalls.length).toBeGreaterThan(0);
  expect(db.accessCalls.every((c) => c.contentProfile === 'public' && c.admin)).toBe(true);
});

test('the apps in the page are named from the registry in the page language, and from the database when apps.json does not list them', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await expect(page.locator('#access-apps [data-app="beta"]')).toContainText('Beta');
  await page.selectOption('#lang-select-admin', 'fr');
  await expect(page.locator('#access-apps [data-app="beta"]')).toContainText('Bêta');
  await expect(page.locator('#access-apps [data-app="delta"]')).toContainText('Delta');
  await expect(page.locator('h1.page__title')).toHaveText('Gérer les accès');
});

test('changing an app default is written through the RPC, and the list reloads', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await expect(page.locator(`${ANA} .resolved`)).toHaveText('Beta: Member');
  await page.locator('#access-apps [data-app="alpha"] .app-access').selectOption('allow');
  await expect.poll(() => db.accessCalls.some((c) => c.name === 'access_set_app_default')).toBe(true);
  expect(db.accessCalls.find((c) => c.name === 'access_set_app_default').body).toEqual({ app_id: 'alpha', access: 'allow', role: 'member' });
  await expect(page.locator(`${ANA} .resolved`)).toHaveText('Alpha: Member · Beta: Member');
});

test('groups: create one, add a member, set a rule that takes access away, remove the rule, delete the group', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: ADMIN });
  page.on('dialog', (d) => d.accept());
  await page.goto('/admin/');

  await page.fill('#access-group-form input[name=new-group]', 'guests');
  await page.click('#access-create-group');
  const group = page.locator('[data-group="guests"]');
  await expect(group).toBeVisible();
  await expect(page.locator('#access-group-form input[name=new-group]')).toHaveValue('');

  await group.locator('.member-pick').selectOption({ label: 'Ana' });
  await expect(group.locator('.member-chip')).toContainText('Ana');
  await group.locator('.rule-app').selectOption('beta');
  await group.locator('.rule-effect').selectOption('deny');
  await group.locator('.rule-set').click();
  await expect(group.locator('.rule-chip')).toContainText('Beta: Deny');
  // The group's deny wins over the default: Ana loses Beta.
  await expect(page.locator(`${ANA} .resolved`)).toHaveText('No access');

  await group.locator('.rule-chip .chip-x').click();
  await expect(page.locator(`${ANA} .resolved`)).toHaveText('Beta: Member');
  await group.locator('.group-delete').click();
  await expect(page.locator('[data-group="guests"]')).toHaveCount(0);
  expect(db.accessCalls.map((c) => c.name)).toEqual(expect.arrayContaining([
    'access_create_group', 'access_add_group_member', 'access_set_group_rule', 'access_remove_group_rule', 'access_delete_group',
  ]));
});

test('a user rule with an end date is sent and shown; removing it clears the row', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  const row = page.locator(ANA);
  await row.locator('.rule-app').selectOption('alpha');
  await row.locator('.rule-role').selectOption('admin');
  await row.locator('.rule-expires').fill('2030-01-31');
  await row.locator('.rule-set').click();
  await expect(row.locator('.rule-chip')).toContainText('Alpha: Allow (Administrator) · until 2030-01-31');
  await expect(row.locator('.resolved')).toContainText('Alpha: Administrator');
  const call = db.accessCalls.find((c) => c.name === 'access_set_user_rule');
  expect(call.body).toMatchObject({ user_id: 'u2', app_id: 'alpha', effect: 'allow', role: 'admin' });
  // The end of the chosen day, as a timestamp: the 31st in the reader's own time zone.
  const end = new Date(call.body.expires_at);
  expect([end.getFullYear(), end.getMonth(), end.getDate()]).toEqual([2030, 0, 31]);

  await row.locator('.rule-chip .chip-x').click();
  await expect(row.locator('.rule-chip')).toHaveCount(0);
  await expect(row.locator('.resolved')).toHaveText('Beta: Member');
});

test('domains: adding one shows the TXT record to create, and the domain can then be marked verified', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await page.fill('#domain-host', 'app.example.test');
  await page.selectOption('#domain-app', 'beta');
  await page.click('#access-add-domain');
  const row = page.locator('[data-domain="app.example.test"]');
  await expect(row).toContainText('Pending');
  await expect(row.locator('.txt-name')).toHaveText('_platform-verify.app.example.test');
  await expect(row.locator('.txt-value')).toHaveText('c'.repeat(64));
  await expect(page.locator('#access-txt')).toContainText('_platform-verify.app.example.test');
  await row.locator('.domain-verify').click();
  await expect(row).toContainText('Verified');
  await expect(row.locator('.domain-verify')).toHaveCount(0);
});

test('an RPC error is shown on the page, in words: a named error, then an unnamed one with the server message', async ({ page }) => {
  await fakeHub(page, {
    session: true,
    access: ADMIN,
    rpcErrors: { access_create_group: { status: 400, code: '22023', message: 'invalid_name' } },
  });
  await page.goto('/admin/');
  await page.fill('#access-group-form input[name=new-group]', 'x');
  await page.click('#access-create-group');
  await expect(page.locator('#access-error')).toBeVisible();
  await expect(page.locator('#access-error')).toContainText('Enter a name.');
  // The name is kept, so it can be corrected.
  await expect(page.locator('#access-group-form input[name=new-group]')).toHaveValue('x');
});

test('an unnamed RPC error shows the server message', async ({ page }) => {
  await fakeHub(page, {
    session: true,
    access: ADMIN,
    rpcErrors: { access_create_group: { status: 409, code: '23505', message: 'duplicate key' } },
  });
  await page.goto('/admin/');
  await page.fill('#access-group-form input[name=new-group]', 'family');
  await page.click('#access-create-group');
  await expect(page.locator('#access-error')).toContainText('Action failed: duplicate key');
});

test('the access admin marks itself as framed when another page embeds it, and shows nothing (clickjacking guard)', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.route('**/framer-test.html', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: '<!doctype html><title>framer</title><iframe id="victim" src="/admin/"></iframe>',
  }));
  await page.goto('/framer-test.html');
  const victim = page.frameLocator('#victim');
  await expect(victim.locator('html')).toHaveAttribute('data-framed', '');
  await expect(victim.locator('body')).toBeHidden();
});

test('a dark theme: the page background follows the Pebble dark token', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/admin/');
  await expect(page.locator('#view-admin')).toBeVisible();
  await page.click('#theme-btn-admin');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // --pb-bg in dark is #232a34
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(35, 42, 52)');
});

test('the page loads and changes with no console error and no content-security violation', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await expect(page.locator('#access-apps [data-app="alpha"]')).toBeVisible();
  await page.locator('#access-apps [data-app="alpha"] .app-access').selectOption('allow');
  await expect(page.locator(`${ANA} .resolved`)).toHaveText('Alpha: Member · Beta: Member');
  expect(problems).toEqual([]);
});

test.describe('375 px wide (phone)', () => {
  test.use({ viewport: { width: 375, height: 740 } });

  test('the lists stack into rows with their labels, and nothing scrolls sideways', async ({ page }) => {
    await fakeHub(page, { session: true, access: ADMIN });
    await page.goto('/admin/');
    await expect(page.locator(ANA)).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    // The table header is hidden and each cell shows its own label instead.
    expect(await page.locator('#access-users thead').evaluate((el) => getComputedStyle(el).position)).toBe('absolute');
    const label = await page.locator(`${ANA} td`).nth(1).evaluate((el) => getComputedStyle(el, '::before').content);
    expect(label).toContain('Current access');
    const row = await page.locator(ANA).boundingBox();
    expect(row.x + row.width).toBeLessThanOrEqual(375);
    expect(await page.evaluate(() => [...document.querySelectorAll('.table-wrap')].every((el) => el.scrollWidth <= el.clientWidth))).toBe(true);
    await page.locator('#access-domains').scrollIntoViewIfNeeded();
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test('the No access screen fits too', async ({ page }) => {
    await fakeHub(page, { session: true, access: { alpha: 'member' } });
    await page.goto('/admin/');
    await expect(page.locator('#c-noaccess')).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
  });
});
