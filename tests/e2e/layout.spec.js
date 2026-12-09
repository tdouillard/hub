import { test, expect } from '@playwright/test';
import { fakeHub, signIn } from './fake-hub.js';

const noHorizontalScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test.describe('375 px wide (phone)', () => {
  test.use({ viewport: { width: 375, height: 740 } });

  test('the sign-in screen does not scroll sideways', async ({ page }) => {
    await fakeHub(page);
    await page.goto('/');
    await expect(page.locator('#signin-slot [data-role="submit"]')).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test('the launcher does not scroll sideways, with every tile and the menu open', async ({ page }) => {
    await fakeHub(page, { access: { alpha: 'member', beta: 'admin', platform: 'admin' } });
    await page.goto('/');
    await signIn(page);
    await expect(page.locator('#apps article.app')).toHaveCount(2);
    await expect(page.locator('#projects article.project')).toHaveCount(4);
    expect(await noHorizontalScroll(page)).toBe(true);
    await page.click('#menu-btn');
    await expect(page.locator('#menu')).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test('the account page does not scroll sideways, the delete section included', async ({ page }) => {
    await fakeHub(page, { session: true, access: {} });
    await page.goto('/account/');
    const danger = page.locator('#hub-settings-danger');
    await danger.scrollIntoViewIfNeeded();
    await expect(danger).toBeVisible();
    const box = await danger.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(await noHorizontalScroll(page)).toBe(true);
  });
});

test('dark theme: the page background follows the Pebble dark token', async ({ page }) => {
  await fakeHub(page, { session: true, access: { alpha: 'member' } });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page.locator('#view-home')).toBeVisible();
  await page.click('#menu-btn');
  await page.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // --pb-bg in dark is #232a34
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(35, 42, 52)');
});

test('the theme follows the system setting until the user picks one', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await fakeHub(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('the page loads with no console error and no content-security violation', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  await fakeHub(page, { session: true, access: { alpha: 'member' } });
  await page.goto('/');
  await expect(page.locator('#view-home')).toBeVisible();
  await expect(page.locator('#apps article.app').first()).toBeVisible();
  expect(problems).toEqual([]);
});
