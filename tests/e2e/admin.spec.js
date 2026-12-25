import { test, expect } from '@playwright/test';
import { fakeHub, signIn } from './fake-hub.js';

const ADMIN = { alpha: 'member', beta: 'member', platform: 'admin' };
const ANA = '[data-user="ana@example.com"]';
const ME = '[data-user="me@example.com"]';
const noHorizontalScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/* The matrix cell of a user for an app (a td), and the button that opens the access dialog in it. */
const cell = (page, user, app) => page.locator(`${user} [data-cell="${app}"]`);
const cellButton = (page, user, app) => cell(page, user, app).locator('button[data-action="edit-access"]');
const dialog = (page) => page.locator('#dlg-access');
const accessCalls = (db) => db.accessCalls.filter((c) => ['access_set_user_rule', 'access_remove_user_rule'].includes(c.name));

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
  await expect(cell(page, ME, 'alpha')).toContainText('Access');
  await expect(cell(page, ME, 'beta')).toContainText('Member');
  await expect(cell(page, ANA, 'alpha')).toContainText('Denied');
  await expect(cell(page, ANA, 'beta')).toContainText('Access');
  await expect(page.locator('#access-domains')).toBeVisible();
  // Every call goes to the public schema, with the administrator's token.
  expect(db.accessCalls.length).toBeGreaterThan(0);
  expect(db.accessCalls.every((c) => c.contentProfile === 'public' && c.admin)).toBe(true);
});

test('the users are a matrix: one column per app, one row per user', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await expect(page.locator('#users-head th')).toHaveText(['User', 'Alpha', 'Beta', 'Delta']);
  await expect(page.locator('#access-users tbody tr[data-user]')).toHaveCount(2);
  await expect(page.locator(`#access-users tbody tr${ANA} th.access-user`)).toBeVisible();
  await expect(cell(page, ANA, 'delta')).toHaveCount(1);
});

test('the source line says where the access comes from: a group, the default, or a personal rule', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await expect(cell(page, ME, 'alpha')).toContainText('Group: family');
  await expect(cell(page, ME, 'beta')).toContainText('By default');
  await expect(cell(page, ANA, 'alpha')).toContainText('By default');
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

test('in French the column names and the tags follow the language', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await page.selectOption('#lang-select-admin', 'fr');
  await expect(page.locator('#users-head th').nth(0)).toHaveText('Utilisateur');
  await expect(page.locator('#users-head th').nth(2)).toHaveText('Bêta');
  await expect(cell(page, ANA, 'alpha')).toContainText('Refusé');
  await expect(cell(page, ANA, 'beta')).toContainText('Accès');
});

test('changing an app default is written through the RPC, and the list reloads', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await expect(cell(page, ANA, 'beta')).toContainText('Member');
  await expect(cell(page, ANA, 'alpha')).toContainText('Denied');
  await page.locator('#access-apps [data-app="alpha"] .app-access').selectOption('allow');
  await expect.poll(() => db.accessCalls.some((c) => c.name === 'access_set_app_default')).toBe(true);
  expect(db.accessCalls.find((c) => c.name === 'access_set_app_default').body).toEqual({ app_id: 'alpha', access: 'allow', role: 'member' });
  await expect(cell(page, ANA, 'alpha')).toContainText('Access');
  await expect(cell(page, ANA, 'alpha')).toContainText('By default');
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
  await expect(cell(page, ANA, 'beta')).toContainText('Denied');
  await expect(cell(page, ANA, 'beta')).toContainText('Group: guests');

  await group.locator('.rule-chip .chip-x').click();
  await expect(cell(page, ANA, 'beta')).toContainText('Access');
  await expect(cell(page, ANA, 'beta')).toContainText('By default');
  await group.locator('.group-delete').click();
  await expect(page.locator('[data-group="guests"]')).toHaveCount(0);
  expect(db.accessCalls.map((c) => c.name)).toEqual(expect.arrayContaining([
    'access_create_group', 'access_add_group_member', 'access_set_group_rule', 'access_remove_group_rule', 'access_delete_group',
  ]));
});

test('a user rule with an end date is set in the dialog, shown in the cell; removing it restores the default', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  const button = cellButton(page, ANA, 'alpha');
  await button.click();
  await expect(dialog(page)).toBeVisible();
  await expect(page.locator('#dlg-access-title')).toHaveText('Access to Alpha');
  await dialog(page).getByRole('radio', { name: 'Administrator', exact: true }).check();
  await page.fill('#access-expires', '2030-01-31');
  await page.click('#access-save');
  await expect(dialog(page)).toBeHidden();
  const c = cell(page, ANA, 'alpha');
  await expect(c).toContainText('Access');
  await expect(c).toContainText('Admin');
  await expect(c).toContainText('Personal rule · until 2030-01-31');
  const call = db.accessCalls.find((x) => x.name === 'access_set_user_rule');
  expect(call.body).toMatchObject({ user_id: 'u2', app_id: 'alpha', effect: 'allow', role: 'admin' });
  // The end of the chosen day, as a timestamp: the 31st in the reader's own time zone.
  const end = new Date(call.body.expires_at);
  expect([end.getFullYear(), end.getMonth(), end.getDate()]).toEqual([2030, 0, 31]);
  // Focus goes back to the cell that was edited.
  await expect(cellButton(page, ANA, 'alpha')).toBeFocused();

  // Reopened: the saved values are prefilled.
  await button.click();
  await expect(dialog(page).getByRole('radio', { name: 'Administrator', exact: true })).toBeChecked();
  await expect(page.locator('#access-expires')).toHaveValue('2030-01-31');
  await dialog(page).getByRole('radio', { name: 'No personal rule (group, else default)', exact: true }).check();
  await page.click('#access-save');
  await expect(dialog(page)).toBeHidden();
  await expect(c).toContainText('Denied');
  await expect(c).toContainText('By default');
  const removed = db.accessCalls.filter((x) => x.name === 'access_remove_user_rule');
  expect(removed).toHaveLength(1);
  expect(removed[0].body).toMatchObject({ user_id: 'u2', app_id: 'alpha' });
});

test('denying from the dialog sends a deny rule for the member role, and the cell shows Denied', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await expect(cell(page, ME, 'alpha')).toContainText('Access');
  await cellButton(page, ME, 'alpha').click();
  await dialog(page).getByRole('radio', { name: 'No access', exact: true }).check();
  await page.click('#access-save');
  await expect(dialog(page)).toBeHidden();
  const c = cell(page, ME, 'alpha');
  await expect(c).toContainText('Denied');
  await expect(c).toContainText('Personal rule');
  expect(db.accessCalls.find((x) => x.name === 'access_set_user_rule').body).toMatchObject({ user_id: 'u1', app_id: 'alpha', effect: 'deny', role: 'member' });
});

test('Cancel and Escape send nothing and return focus to the cell', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  const button = cellButton(page, ANA, 'beta');

  await button.click();
  await dialog(page).getByRole('radio', { name: 'No access', exact: true }).check();
  await page.locator('[data-action="close-access"]').click();
  await expect(dialog(page)).toBeHidden();
  await expect(button).toBeFocused();
  await expect(cell(page, ANA, 'beta')).toContainText('Access');

  await button.click();
  await dialog(page).getByRole('radio', { name: 'No access', exact: true }).check();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(button).toBeFocused();
  await expect(cell(page, ANA, 'beta')).toContainText('Access');

  expect(accessCalls(db)).toEqual([]);
});

test('saving "no personal rule" on a cell without a rule sends no write', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await cellButton(page, ANA, 'beta').click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole('radio', { name: 'No personal rule (group, else default)', exact: true })).toBeChecked();
  await page.click('#access-save');
  await expect(dialog(page)).toBeHidden();
  expect(accessCalls(db)).toEqual([]);
});

test('the access dialog names the app and the person', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await cellButton(page, ME, 'alpha').click();
  await expect(page.locator('#dlg-access-title')).toHaveText('Access to Alpha');
  await expect(page.locator('#dlg-access-user')).toContainText('me@example.com');
  await page.keyboard.press('Escape');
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
  await expect(cell(page, ANA, 'alpha')).toContainText('Access');
  await cellButton(page, ANA, 'alpha').click();
  await page.keyboard.press('Escape');
  expect(problems).toEqual([]);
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

test('the group rule shows as a group line in the matrix, and as a chip on the group', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await expect(page.locator('[data-group="family"] .rule-chip')).toContainText('Alpha: Allow');
  await expect(cell(page, ME, 'alpha')).toContainText('Group: family');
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

/* Sets a user's own rule for an app in the dialog: the radio's label, then Save. */
async function chooseInDialog(page, user, app, radio) {
  await cellButton(page, user, app).click();
  await dialog(page).getByRole('radio', { name: radio, exact: true }).check();
  await page.click('#access-save');
  await expect(dialog(page)).toBeHidden();
}
const usersQuery = (page) => page.locator('#users-query');
const usersAccess = (page) => page.locator('#users-access');
const usersApp = (page) => page.locator('#users-app');

test('the search finds users by name or by email, with the count; no match shows the empty text', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await expect(page.locator('#users-count')).toBeHidden();
  await usersQuery(page).fill('Ana');
  await expect(page.locator('#users-count')).toHaveText('1 of 2 users');
  await expect(page.locator(ANA)).toBeVisible();
  await expect(page.locator(ME)).toBeHidden();
  // Case-insensitive, on the email.
  await usersQuery(page).fill('ME@EXAMPLE');
  await expect(page.locator('#users-count')).toHaveText('1 of 2 users');
  await expect(page.locator(ME)).toBeVisible();
  await expect(page.locator(ANA)).toBeHidden();
  await usersQuery(page).fill('zzz');
  await expect(page.locator('#users-empty')).toHaveText('No user matches.');
  await expect(page.locator('#users-count')).toHaveText('0 of 2 users');
  await expect(page.locator('#access-users')).toBeHidden();
  await usersQuery(page).fill('');
  await expect(page.locator('#users-count')).toBeHidden();
  await expect(page.locator('#users-empty')).toBeHidden();
  await expect(page.locator(ANA)).toBeVisible();
});

test('the access and app filters: only admins, only denied, with and without an app; the app select is off without an access filter', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await chooseInDialog(page, ANA, 'alpha', 'Administrator');
  await expect(usersApp(page)).toBeDisabled();

  await usersAccess(page).selectOption('admin');
  await expect(usersApp(page)).toBeEnabled();
  await expect(page.locator('#users-count')).toHaveText('1 of 2 users');
  await expect(page.locator(ANA)).toBeVisible();
  await expect(page.locator(ME)).toBeHidden();
  await usersApp(page).selectOption('beta');
  await expect(page.locator('#users-empty')).toHaveText('No user matches.');
  await usersApp(page).selectOption('alpha');
  await expect(page.locator(ANA)).toBeVisible();

  // Denied in any app: both users are denied in Delta (default deny).
  await usersAccess(page).selectOption('denied');
  await usersApp(page).selectOption('');
  await expect(page.locator('#users-count')).toHaveText('2 of 2 users');
  // Denied in Alpha: nobody (Ana is an admin there, Me a member through the group).
  await usersApp(page).selectOption('alpha');
  await expect(page.locator('#users-empty')).toBeVisible();

  // Back to all users: the app alone does not filter, and the select is off again.
  await usersAccess(page).selectOption('');
  await expect(usersApp(page)).toBeDisabled();
  await expect(page.locator('#users-count')).toBeHidden();
  await expect(page.locator(ANA)).toBeVisible();
  await expect(page.locator(ME)).toBeVisible();
});

test('the filter survives a save and a language change', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await chooseInDialog(page, ANA, 'alpha', 'Administrator');
  await usersQuery(page).fill('ana');
  await usersAccess(page).selectOption('admin');
  await page.selectOption('#lang-select-admin', 'fr');
  await expect(usersAccess(page)).toHaveValue('admin');
  await expect(usersQuery(page)).toHaveValue('ana');
  await expect(page.locator('#users-count')).toHaveText('1 sur 2 utilisateurs');
  // Saving the same role keeps the row, and the filter.
  await cellButton(page, ANA, 'alpha').click();
  await dialog(page).getByRole('radio', { name: 'Administrateur', exact: true }).check();
  await page.click('#access-save');
  await expect(dialog(page)).toBeHidden();
  await expect(usersAccess(page)).toHaveValue('admin');
  await expect(usersQuery(page)).toHaveValue('ana');
  await expect(page.locator(ANA)).toBeVisible();
});

test('after typing in the search, one plain click on a cell opens the dialog', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await usersQuery(page).fill('ana');
  await cellButton(page, ANA, 'beta').click();
  await expect(dialog(page)).toBeVisible();
  await expect(page.locator('#dlg-access-title')).toHaveText('Access to Beta');
});

test('a failed cell save shows in the users notice, not in the access error, and in view', async ({ page }) => {
  await fakeHub(page, {
    session: true,
    access: ADMIN,
    rpcErrors: { access_set_user_rule: { status: 400, code: '22023', message: 'unknown_app: alpha' } },
  });
  await page.goto('/admin/');
  await cellButton(page, ANA, 'alpha').click();
  await dialog(page).getByRole('radio', { name: 'Administrator', exact: true }).check();
  await page.click('#access-save');
  await expect(page.locator('#users-error')).toContainText('That app is not in the platform.');
  await expect(page.locator('#access-error')).toBeHidden();
  await expect(cellButton(page, ANA, 'alpha')).toBeFocused();
  const inView = await page.locator('#users-error').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= window.innerHeight;
  });
  expect(inView).toBe(true);
});

test('a saved row that no longer matches the filter moves focus to the search field', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await chooseInDialog(page, ANA, 'alpha', 'Administrator');
  await usersAccess(page).selectOption('admin');
  await expect(page.locator(ANA)).toBeVisible();
  await chooseInDialog(page, ANA, 'alpha', 'Member');
  await expect(page.locator(ANA)).toBeHidden();
  await expect(page.locator('#users-empty')).toBeVisible();
  await expect(usersQuery(page)).toBeFocused();
});

test.describe('375 px wide (phone)', () => {
  test.use({ viewport: { width: 375, height: 740 } });

  test('the matrix stacks into rows with their labels, and nothing scrolls sideways', async ({ page }) => {
    await fakeHub(page, { session: true, access: ADMIN });
    await page.goto('/admin/');
    await expect(page.locator(ANA)).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    // The table header is hidden and each cell shows its own label instead.
    expect(await page.locator('#access-users thead').evaluate((el) => getComputedStyle(el).position)).toBe('absolute');
    const userLabel = await page.locator(`${ANA} th.access-user`).evaluate((el) => getComputedStyle(el, '::before').content);
    expect(userLabel).toContain('User');
    const appLabel = await cell(page, ANA, 'alpha').evaluate((el) => getComputedStyle(el, '::before').content);
    expect(appLabel).toContain('Alpha');
    const row = await page.locator(ANA).boundingBox();
    expect(row.x + row.width).toBeLessThanOrEqual(375);
    expect(await page.evaluate(() => [...document.querySelectorAll('.table-wrap')].every((el) => el.scrollWidth <= el.clientWidth))).toBe(true);
    await page.locator('#access-domains').scrollIntoViewIfNeeded();
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test('the access dialog fits the screen', async ({ page }) => {
    await fakeHub(page, { session: true, access: ADMIN });
    await page.goto('/admin/');
    await cellButton(page, ANA, 'alpha').click();
    await expect(dialog(page)).toBeVisible();
    const box = await dialog(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(740);
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test('a failed save far down a long list scrolls to its message, below the sticky header', async ({ page }) => {
    const db = await fakeHub(page, { session: true, access: ADMIN, rpcErrors: { access_set_user_rule: { status: 400, code: '22023', message: 'unknown_app: x' } } });
    for (let i = 0; i < 20; i += 1) db.platform.users.push({ id: `x${i}`, email: `p${i}@example.com`, name: '', rules: [] });
    await page.goto('/admin/');
    await page.locator('[data-user="p19@example.com"] [data-cell="delta"] button').click();
    await page.locator('#dlg-access input[value="admin"]').check();
    await page.click('#access-save');
    await expect(page.locator('#users-error')).toBeVisible();
    await expect.poll(async () => {
      const [notice, header] = await Promise.all([page.locator('#users-error').boundingBox(), page.locator('.admin-top').boundingBox()]);
      return notice.y >= header.y + header.height && notice.y + notice.height <= 740;
    }).toBe(true);
  });

  test('the No access screen fits too', async ({ page }) => {
    await fakeHub(page, { session: true, access: { alpha: 'member' } });
    await page.goto('/admin/');
    await expect(page.locator('#c-noaccess')).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
  });
});
