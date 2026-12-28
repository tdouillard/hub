import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/* <hub-changelog> (kit/elements/changelog.js) on a fixture page. The page and its CHANGELOG.md are served by the test
   (page.route), the kit's own files by the static server. */
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const PAGE = readFileSync(join(FIXTURES, 'changelog-page.html'), 'utf8');
const MARKDOWN = readFileSync(join(FIXTURES, 'changelog.md'), 'utf8');
const KEY = 'hub.changelog.demo-app';
const PANEL = '.hub-changelog-panel';
const LINE = '#cl .hub-changelog-line';

/* Opens the fixture. `failures`: how many requests of the changelog fail first. `stored`: the value of the seen memory
   before the page's scripts run, set only when nothing is stored yet (so a reload keeps what the page stored). */
async function openFixture(page, { failures = 0, stored = null, width = 1280, height = 800, noStorage = false } = {}) {
  const requests = { changelog: 0 };
  await page.setViewportSize({ width, height });
  await page.route('**/changelog-fixture/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/changelog-fixture/CHANGELOG.md') {
      requests.changelog++;
      if (requests.changelog <= failures) return route.fulfill({ status: 500, body: 'boom' });
      return route.fulfill({ status: 200, contentType: 'text/markdown; charset=utf-8', body: MARKDOWN });
    }
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGE });
  });
  await page.addInitScript(({ key, stored, noStorage }) => {
    if (noStorage) {
      Object.defineProperty(window, 'localStorage', { get() { throw new Error('storage blocked'); } });
      return;
    }
    if (stored !== null && localStorage.getItem(key) === null) localStorage.setItem(key, stored);
  }, { key: KEY, stored, noStorage });
  await page.goto('/changelog-fixture/');
  await expect(page.locator(LINE)).toBeVisible();
  return requests;
}

const versionHeadings = (page) => page.locator('.hub-changelog-heading').allTextContents();

/* ----- the line and the panel ----- */

test('nothing is loaded until the panel opens, then the list is loaded once and kept', async ({ page }) => {
  const requests = await openFixture(page);
  await page.waitForTimeout(300);
  expect(requests.changelog).toBe(0);
  await page.click(LINE);
  await expect(page.locator('.hub-changelog-version')).toHaveCount(5);
  expect(requests.changelog).toBe(1);
  await page.keyboard.press('Escape');
  await page.click(LINE);
  await expect(page.locator('.hub-changelog-version')).toHaveCount(5);
  expect(requests.changelog).toBe(1);
});

test('the line reads "Version … · What\'s new"; the panel shows five versions, and the older ones come with a button', async ({ page }) => {
  await openFixture(page);
  await expect(page.locator(LINE)).toHaveText(/^Version 0\.7\.0 · What's new/);
  const box = await page.locator(LINE).boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(24);
  await page.click(LINE);
  await expect(page.locator(PANEL)).toBeVisible();
  expect(await versionHeadings(page)).toEqual([
    'Version 0.7.0 Mar 7, 2026',
    'Version 0.6.1 Mar 1, 2026',
    'Version 0.6.0 Feb 20, 2026',
    'Version 0.5.0 Feb 1, 2026',
    'Version 0.4.0 Jan 15, 2026',
  ]);
  await page.getByRole('button', { name: 'Show older versions' }).click();
  await expect(page.locator('.hub-changelog-version')).toHaveCount(7);
  await expect(page.getByRole('button', { name: 'Show older versions' })).toHaveCount(0);
});

test('"Show older versions" moves the focus to the first version it shows', async ({ page }) => {
  await openFixture(page);
  await page.click(LINE);
  await page.getByRole('button', { name: 'Show older versions' }).click();
  const focused = await page.evaluate(() => document.activeElement.textContent);
  expect(focused).toMatch(/^Version 0\.3\.0/);
});

test('the list keeps its items: hashes gone, backticks gone, a wrapped item joined, the entries in English', async ({ page }) => {
  await openFixture(page);
  await page.click(LINE);
  const items = await page.locator('.hub-changelog-items li').allTextContents();
  expect(items[0]).toBe('Search: a title typed with mistakes is found');
  expect(items[1]).toBe('Shelf photos: the ordinary edition is chosen first, even when the scan is blurred');
  expect(items[2]).toBe('Export: the file keeps the date in its name');
  expect(await page.locator('.hub-changelog-items').first().getAttribute('lang')).toBe('en');
  await expect(page.locator('.hub-changelog-tag--new').first()).toHaveText('New');
  await expect(page.locator('.hub-changelog-tag--fixed').first()).toHaveText('Fixed');
});

test('in French the texts, the date and the labels are French, and the entries stay English', async ({ page }) => {
  await openFixture(page);
  await page.locator('#cl').evaluate((el) => el.setAttribute('lang', 'fr'));
  await expect(page.locator(LINE)).toHaveText('Version 0.7.0 · Nouveautés');
  await page.click(LINE);
  await expect(page.locator('.hub-changelog-heading').first()).toContainText('7 mars 2026');
  await expect(page.locator('.hub-changelog-tag--new').first()).toHaveText('Nouveau');
  await expect(page.locator('.hub-changelog-items li').first()).toHaveText('Search: a title typed with mistakes is found');
});

test('the labels property overrides the texts, and a load property replaces the src', async ({ page }) => {
  const requests = await openFixture(page);
  await page.locator('#cl').evaluate((el) => {
    el.labels = { whatsNew: 'Quoi de neuf', close: 'Fermer la fenêtre' };
    el.load = async () => '## 9.0.0 - 2026-04-01\n\n### Major Changes\n\n- A bundled list.\n';
  });
  await expect(page.locator(LINE)).toHaveText('Version 0.7.0 · Quoi de neuf');
  await page.click(LINE);
  await expect(page.getByRole('button', { name: 'Fermer la fenêtre' })).toBeVisible();
  expect(await versionHeadings(page)).toEqual(['Version 9.0.0 Apr 1, 2026']);
  expect(requests.changelog).toBe(0);
});

test('the panel has no inline style and the page gets no injected style sheet', async ({ page }) => {
  await openFixture(page);
  await page.click(LINE);
  await expect(page.locator(PANEL)).toBeVisible();
  const styled = await page.evaluate(() => [
    ...document.querySelectorAll('[style]'),
  ].map((node) => node.className || node.tagName));
  expect(styled).toEqual([]);
  expect(await page.locator('style').count()).toBe(0);
});

/* ----- failure and retry ----- */

test('a failed load shows the message and Retry, and Retry loads the list', async ({ page }) => {
  const requests = await openFixture(page, { failures: 1 });
  await page.click(LINE);
  await expect(page.getByRole('alert')).toHaveText('The list could not be loaded.');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('.hub-changelog-version')).toHaveCount(5);
  expect(requests.changelog).toBe(2);
});

/* ----- the dot of a version not seen ----- */

test('a new visitor sees no dot, and the version is stored at once', async ({ page }) => {
  await openFixture(page);
  await expect(page.locator('#cl .hub-changelog-dot')).toBeHidden();
  expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBe('0.7.0');
});

test('an older stored version shows the dot; opening the panel removes it and stores the version', async ({ page }) => {
  await openFixture(page, { stored: '0.6.0' });
  await expect(page.locator('#cl .hub-changelog-dot')).toBeVisible();
  await expect(page.locator('#cl .hub-changelog-sr')).toHaveText('new version');
  await page.click(LINE);
  await page.keyboard.press('Escape');
  await expect(page.locator('#cl .hub-changelog-dot')).toBeHidden();
  expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBe('0.7.0');
  await page.reload();
  await expect(page.locator(LINE)).toBeVisible();
  await expect(page.locator('#cl .hub-changelog-dot')).toBeHidden();
});

test('storage that throws gives no dot and nothing breaks', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openFixture(page, { noStorage: true });
  await expect(page.locator('#cl .hub-changelog-dot')).toBeHidden();
  await page.click(LINE);
  await expect(page.locator('.hub-changelog-version')).toHaveCount(5);
  expect(errors).toEqual([]);
});

/* ----- keyboard, focus and the page behind ----- */

test('Escape closes the panel, the focus goes back to the line, and the page never sees the key', async ({ page }) => {
  await openFixture(page);
  await page.evaluate(() => {
    window.events = [];
    document.addEventListener('hub-changelog-open', () => window.events.push('open'));
    document.addEventListener('hub-changelog-close', () => window.events.push('close'));
  });
  await page.click(LINE);
  await expect(page.getByRole('dialog')).toHaveAttribute('aria-labelledby', /.+/);
  await expect(page.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator(PANEL)).toHaveCount(0);
  await expect(page.locator(LINE)).toBeFocused();
  expect(await page.evaluate(() => window.pageKeys)).toEqual([]);
  expect(await page.evaluate(() => window.events)).toEqual(['open', 'close']);
});

test('Tab and Shift+Tab stay inside the panel', async ({ page }) => {
  await openFixture(page);
  await page.click(LINE);
  const inside = () => page.evaluate(() => !!document.activeElement.closest('.hub-changelog-panel'));
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    expect(await inside()).toBe(true);
  }
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await inside()).toBe(true);
  }
  await expect(page.locator('#page-button')).not.toBeFocused();
});

test('the page behind does not scroll while the panel is open', async ({ page }) => {
  await openFixture(page);
  await page.click(LINE);
  await expect(page.locator(PANEL)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.classList.contains('hub-changelog-open'))).toBe(true);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.documentElement.classList.contains('hub-changelog-open'))).toBe(false);
});

test('a click on the backdrop closes the panel; a click inside does not', async ({ page }) => {
  await openFixture(page);
  await page.click(LINE);
  const box = await page.locator(PANEL).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator(PANEL)).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(page.locator(PANEL)).toHaveCount(0);
});

test('removing the element while the panel is open closes it; hiding the element keeps it open', async ({ page }) => {
  await openFixture(page);
  await page.click(LINE);
  await page.evaluate(() => { document.getElementById('cl').hidden = true; });
  await expect(page.locator(PANEL)).toBeVisible();
  await page.evaluate(() => { document.getElementById('cl').hidden = false; });
  await page.evaluate(() => document.getElementById('cl').remove());
  await expect(page.locator('.hub-changelog-backdrop')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.classList.contains('hub-changelog-open'))).toBe(false);
});

/* ----- the layout: a centred dialog on a desktop, a sheet from the bottom on a phone ----- */

test('on a desktop the panel is centred', async ({ page }) => {
  await openFixture(page, { width: 1280, height: 800 });
  await page.click(LINE);
  const box = await page.locator(PANEL).boundingBox();
  expect(Math.abs(box.x + box.width / 2 - 640)).toBeLessThanOrEqual(2);
  expect(Math.abs(box.y + box.height / 2 - 400)).toBeLessThanOrEqual(2);
  expect(box.height).toBeLessThanOrEqual(800 * 0.85 + 1);
});

test('on a phone the panel is a sheet on the bottom edge, full width, and its list scrolls', async ({ page }) => {
  await openFixture(page, { width: 375, height: 740 });
  await page.click(LINE);
  await page.getByRole('button', { name: 'Show older versions' }).click();
  const box = await page.locator(PANEL).boundingBox();
  expect(Math.abs(box.y + box.height - 740)).toBeLessThanOrEqual(1);
  expect(box.width).toBeCloseTo(375, 0);
  expect(box.height).toBeLessThanOrEqual(740 * 0.85 + 1);
  const scrolls = await page.locator('.hub-changelog-body').evaluate((el) => getComputedStyle(el).overflowY);
  expect(scrolls).toBe('auto');
});

/* ----- inside an app with its own global styles ----- */

test('global styles of the app for buttons, headings and lists do not reach the panel', async ({ page }) => {
  await openFixture(page);
  await page.addStyleTag({ content: `
    button { text-transform: uppercase; letter-spacing: 4px; width: 200px; box-shadow: 0 0 9px red; }
    button:hover { background: red; transform: translateY(-4px); }
    h2, h3 { color: red; text-transform: uppercase; text-align: center; }
    ul, li { list-style: none; }
  ` });
  await page.click(LINE);
  await expect(page.locator('.hub-changelog-version')).toHaveCount(5);
  const style = (selector, name) => page.locator(selector).first().evaluate((node, prop) => getComputedStyle(node)[prop], name);
  expect(await style('.hub-changelog-items li', 'listStyleType')).toBe('disc');
  expect(await style('.hub-changelog-heading', 'textTransform')).toBe('none');
  expect(await style('.hub-changelog-title', 'color')).toBe(await style(PANEL, 'color'));
  expect(await style('.hub-changelog-close', 'width')).toBe('36px');
  const more = page.locator('.hub-changelog-btn');
  const before = await more.evaluate((node) => getComputedStyle(node).backgroundColor);
  await more.hover();
  expect(await more.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe(before);
  expect(await more.evaluate((node) => getComputedStyle(node).transform)).toBe('none');
  expect(await more.evaluate((node) => getComputedStyle(node).textTransform)).toBe('none');
});

test('Tab after "Show older versions" stays in the panel', async ({ page }) => {
  await openFixture(page);
  await page.click(LINE);
  await page.getByRole('button', { name: 'Show older versions' }).click();
  await expect(page.locator('.hub-changelog-heading').nth(5)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('.hub-changelog-close')).toBeFocused();
  await page.locator('.hub-changelog-heading').nth(5).focus();
  // Backwards, Chromium may stop on the list itself first (a scrolling box takes the focus): still in the panel.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate((panel) => document.querySelector(panel).contains(document.activeElement), PANEL)).toBe(true);
  }
});
