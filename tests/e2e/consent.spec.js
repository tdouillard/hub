import { test, expect } from '@playwright/test';
import { fakeHub, signIn, authorization, APP_EXPENSES, APP_LIBRARY } from './fake-hub.js';

const CONSENT = '/oauth/consent?authorization_id=auth-0001-abcdef';

test('no hub session: the sign-in card comes first, then the same request is approved and the browser goes back to the app', async ({ page }) => {
  const db = await fakeHub(page, { access: { expenses: 'member' }, authorization: authorization() });
  await page.goto(CONSENT);
  await expect(page.locator('#signin-slot [data-role="submit"]')).toBeVisible();
  expect(db.consents).toEqual([]);
  await signIn(page);
  await page.waitForURL(`${APP_EXPENSES}/auth/callback?code=test-code`);
  expect(db.consents).toEqual(['approve']);
});

test('a signed-in user is approved without a password, and the redirect carries the one-time code only', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: { library: 'member' }, authorization: authorization({ app: 'library', clientId: 'client-library' }) });
  await page.goto(CONSENT);
  await page.waitForURL(`${APP_LIBRARY}/auth/callback?code=test-code`);
  expect(db.consents).toEqual(['approve']);
  expect(db.requests.filter((r) => r.path.includes('/token')).length).toBe(0);
});

test('a client that is not one of ours is refused: an unknown app message, and no approve or deny call', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: { expenses: 'admin' }, authorization: authorization({ clientId: 'client-evil' }) });
  await page.goto(CONSENT);
  await expect(page.locator('#c-error')).toBeVisible();
  await expect(page.locator('#c-error-text')).toContainText('Unknown app.');
  expect(db.consents).toEqual([]);
  expect(page.url()).toContain('/oauth/consent');
});

test('a user without access is denied, sees the No access screen, and is sent back to the app only on request', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: { library: 'member' }, authorization: authorization() });
  await page.goto(CONSENT);
  await expect(page.locator('#c-noaccess')).toBeVisible();
  await expect(page.locator('#c-noaccess')).toContainText('Ask the admin to give you access to Expenses.');
  expect(db.consents).toEqual(['deny']);
  expect(page.url()).toContain('/oauth/consent');

  const back = page.getByRole('link', { name: 'Return to Expenses' });
  await expect(back).toHaveAttribute('href', `${APP_EXPENSES}/auth/callback?error=access_denied`);
  await back.click();
  await page.waitForURL(`${APP_EXPENSES}/auth/callback?error=access_denied`);
});

test('a request for an app the user already approved returns the redirect straight away', async ({ page }) => {
  const db = await fakeHub(page, {
    session: true,
    access: { expenses: 'member' },
    authorization: { details: { redirect_url: `${APP_LIBRARY}/auth/callback?code=old-code` }, redirects: {} },
  });
  await page.goto(CONSENT);
  await page.waitForURL(`${APP_LIBRARY}/auth/callback?code=old-code`);
  expect(db.consents).toEqual([]);
});

test('a link without authorization_id explains the problem and offers the hub', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: { expenses: 'member' } });
  await page.goto('/oauth/consent');
  await expect(page.locator('#c-error-text')).toContainText('This sign-in link is incomplete.');
  await expect(page.getByRole('link', { name: 'Back to the hub' })).toHaveAttribute('href', '/');
  expect(db.requests.filter((r) => r.path.includes('/oauth/')).length).toBe(0);
});

test('a wrong password on the consent page keeps the user on the page and approves nothing', async ({ page }) => {
  const db = await fakeHub(page, { access: { expenses: 'member' }, authorization: authorization() });
  await page.goto(CONSENT);
  await signIn(page, { password: 'nope' });
  await expect(page.locator('#signin-slot [data-role="pw-err"]')).toContainText('The email or password is not right.');
  expect(db.consents).toEqual([]);
  expect(page.url()).toContain('/oauth/consent');
});

test('the consent page marks itself as framed when another page embeds it (clickjacking guard)', async ({ page }) => {
  await fakeHub(page, { session: true, access: { expenses: 'member' }, authorization: authorization() });
  await page.route('**/framer-test.html', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: '<!doctype html><title>framer</title><iframe id="victim" src="/oauth/consent?authorization_id=auth-0001-abcdef"></iframe>',
  }));
  await page.goto('/framer-test.html');
  const victim = page.frameLocator('#victim');
  await expect(victim.locator('html')).toHaveAttribute('data-framed', '');
  await expect(victim.locator('#c-progress')).toBeHidden();
  await expect(victim.locator('body')).toBeHidden();
});
