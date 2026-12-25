import { test, expect } from '@playwright/test';
import { fakeHub } from './fake-hub.js';

const ADMIN = { alpha: 'member', beta: 'member', platform: 'admin' };
const APP_ACCESS = '#access-apps [data-app="alpha"] .app-access';
/* The dropdown button: the sibling right after the (hidden) native select. */
const dropdownOf = (page, selector) => page.locator(selector).locator('xpath=following-sibling::button[contains(@class,"pb-dropdown")][1]');

/* ----- account menu: every control stays inside the menu's padding, whatever the language and width ----- */

for (const [lang, width] of [['en', 1280], ['fr', 1280], ['de', 1280], ['fr', 375], ['de', 320]]) {
  test(`the account menu keeps every control inside it (${lang}, ${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript((l) => localStorage.setItem('hub.lang', l), lang);
    await fakeHub(page, { session: true, access: ADMIN });
    await page.goto('/');
    await page.click('#menu-btn');
    const box = await page.locator('#menu').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    const inside = await page.evaluate(() => {
      const menu = document.querySelector('#menu');
      const m = menu.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(menu).paddingRight);
      const bad = [];
      menu.querySelectorAll('.pb-seg, .pb-seg button, .pb-btn').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.right > m.right - pad + 0.5 || r.left < m.left + pad - 0.5) bad.push(`${el.className} ${el.textContent.trim().slice(0, 24)}`);
      });
      return { bad, scrolls: menu.scrollWidth > menu.clientWidth };
    });
    expect(inside.bad).toEqual([]);
    expect(inside.scrolls).toBe(false);
  });
}

test('the account menu scrolls instead of leaving the screen on a short viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/');
  await page.click('#menu-btn');
  const box = await page.locator('#menu').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(420);
});

/* ----- dropdown: the native list (square, drawn by the browser) is replaced by a rounded Pebble listbox ----- */

test('a select opens a rounded listbox; picking an option changes the native value and fires change', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  const button = dropdownOf(page, APP_ACCESS);
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await button.click();
  const list = page.locator('.pb-dropdown__list');
  await expect(list).toBeVisible();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(list.locator('[role=option]')).toHaveCount(2);
  const radius = await list.evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius));
  expect(radius).toBeGreaterThanOrEqual(14);
  const optionRadius = await list.locator('[role=option]').first().evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius));
  expect(optionRadius).toBeGreaterThanOrEqual(10);
  await list.getByRole('option', { name: 'Allow' }).click();
  await expect(list).toHaveCount(0);
  await expect(page.locator(APP_ACCESS)).toHaveValue('allow');
  await expect.poll(() => db.accessCalls.some((c) => c.name === 'access_set_app_default')).toBe(true);
});

test('the listbox is not clipped by the table and closes on Escape and an outside press, and follows its button when the page scrolls', async ({ page }) => {
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  const button = dropdownOf(page, APP_ACCESS);
  await button.click();
  const list = page.locator('.pb-dropdown__list');
  const parent = await list.evaluate((el) => el.parentElement.tagName);
  expect(parent).toBe('BODY');
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(button).toBeFocused();

  await button.click();
  await expect(list).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(list).toHaveCount(0);

  await button.click();
  await expect(list).toBeVisible();
  /* Scrolling the page moves the button: the list follows it instead of closing, and stays attached under it. */
  await page.mouse.wheel(0, 120);
  await expect(list).toBeVisible();
  await expect.poll(async () => {
    const [b, l] = await Promise.all([button.boundingBox(), list.boundingBox()]);
    return Math.abs(l.y - (b.y + b.height + 6));
  }).toBeLessThan(3);
});

test('keyboard: arrows move, Enter chooses, type-ahead jumps, and the native select follows', async ({ page }) => {
  const db = await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  const button = dropdownOf(page, APP_ACCESS);
  await expect(page.locator(APP_ACCESS)).toHaveValue('deny');
  await button.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.pb-dropdown__list')).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page.locator(APP_ACCESS)).toHaveValue('allow');
  await expect(page.locator('.pb-dropdown__list')).toHaveCount(0);
  // The change reloads the four lists and draws the table again: wait for the last one, or the next keys reach a removed button.
  await expect.poll(() => db.accessCalls.filter((c) => c.name === 'access_list_domains').length).toBe(2);
  await page.waitForLoadState('networkidle');
  await button.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('d');
  await page.keyboard.press('Enter');
  await expect(page.locator(APP_ACCESS)).toHaveValue('deny');
});

test('the language select on the sign-in page is a dropdown too and follows the language', async ({ page }) => {
  await fakeHub(page, { access: ADMIN });
  await page.goto('/');
  const button = dropdownOf(page, '#lang-select');
  await expect(button).toContainText('EN');
  await button.click();
  await page.locator('.pb-dropdown__list').getByRole('option', { name: 'FR' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(button).toContainText('FR');
});

test('a listbox near the bottom of the screen opens upwards and stays on screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 260 });
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  const button = dropdownOf(page, APP_ACCESS);
  await button.scrollIntoViewIfNeeded();
  await button.click();
  const box = await page.locator('.pb-dropdown__list').boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(260);
});

test('the dropdown works in the dark theme at 375px without horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.addInitScript(() => localStorage.setItem('hub.theme', 'dark'));
  await fakeHub(page, { session: true, access: ADMIN });
  await page.goto('/admin/');
  await dropdownOf(page, APP_ACCESS).click();
  const box = await page.locator('.pb-dropdown__list').boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

/* ----- no light flash: the saved theme is on <html> before the module scripts run (src/theme-boot.js) ----- */

for (const path of ['/', '/admin/', '/signout/', '/oauth/consent/']) {
  test(`the dark theme is applied before the module scripts run (${path})`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('hub.theme', 'dark'));
    await page.route(/\/src\/[a-z]+\.js(\?.*)?$/, (route) => (/(framebust|theme-boot)\.js/.test(route.request().url()) ? route.continue() : route.abort()));
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const [r, g, b] = bg.match(/\d+/g).map(Number);
    expect(r + g + b).toBeLessThan(300);
  });
}
