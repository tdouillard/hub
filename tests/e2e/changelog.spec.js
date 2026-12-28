import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/* <hub-changelog> (kit/elements/changelog.js) on a fixture page. The page and its CHANGELOG.md are served by the test
   (page.route), the kit's own files by the static server. */
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const PAGE = readFileSync(join(FIXTURES, 'changelog-page.html'), 'utf8');
const MARKDOWN = readFileSync(join(FIXTURES, 'changelog.md'), 'utf8');
const FRENCH = readFileSync(join(FIXTURES, 'changelog.fr.md'), 'utf8');
const KEY = 'hub.changelog.demo-app';
const PANEL = '.hub-changelog-panel';
const LINE = '#cl .hub-changelog-line';

/* Opens the fixture. `failures`: how many requests of the changelog fail first. `stored`: the value of the seen memory
   before the page's scripts run, set only when nothing is stored yet (so a reload keeps what the page stored).
   `attrs`: attributes of <hub-changelog> (langs, lang); `htmlLang`: the page's language. `tr`: the translations by language,
   { fr: { body, failures, delay } }; a language without one answers 404. `requests` counts the requests: changelog, and each
   language; `urls` holds the paths asked for. */
async function openFixture(page, {
  failures = 0, stored = null, width = 1280, height = 800, noStorage = false, attrs = {}, htmlLang = 'en', tr = {},
} = {}) {
  const requests = { changelog: 0, urls: [] };
  const extra = Object.entries(attrs).map(([name, value]) => ` ${name}="${value}"`).join('');
  await page.setViewportSize({ width, height });
  await page.route('**/changelog-fixture/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const translated = /^\/changelog-fixture\/CHANGELOG\.([a-z]{2})\.md$/.exec(path);
    if (translated) {
      const lang = translated[1];
      requests[lang] = (requests[lang] ?? 0) + 1;
      requests.urls.push(path + url.search);
      const answer = tr[lang];
      if (!answer) return route.fulfill({ status: 404, body: 'not found' });
      if (requests[lang] <= (answer.failures ?? 0)) return route.fulfill({ status: 500, body: 'boom' });
      if (answer.delay) await new Promise((resolve) => setTimeout(resolve, answer.delay));
      return route.fulfill({ status: 200, contentType: 'text/markdown; charset=utf-8', body: answer.body });
    }
    if (path === '/changelog-fixture/CHANGELOG.md') {
      requests.changelog++;
      requests.urls.push(path + url.search);
      if (requests.changelog <= failures) return route.fulfill({ status: 500, body: 'boom' });
      return route.fulfill({ status: 200, contentType: 'text/markdown; charset=utf-8', body: MARKDOWN });
    }
    const html = PAGE
      .replace('<html lang="en">', `<html lang="${htmlLang}">`)
      .replace('<hub-changelog id="cl"', `<hub-changelog id="cl"${extra}`);
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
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

/* ----- translations (langs): CHANGELOG.<lang>.md next to CHANGELOG.md ----- */

const WITHOUT_0_6_1 = FRENCH.replace(/## 0\.6\.1 [\s\S]*?(?=## 0\.6\.0)/, '');
const ONE_ITEM_LESS = FRENCH.replace(/- \*\*Export\*\* : [^\n]*\n/, '');
const FIRST_FRENCH_ITEM = 'Recherche : un titre tapé avec des fautes est trouvé';

test('with langs, the entries of the page language are shown in it, and their lists say so', async ({ page }) => {
  const requests = await openFixture(page, { attrs: { langs: 'fr de' }, htmlLang: 'fr', tr: { fr: { body: FRENCH } } });
  expect(requests.fr).toBeUndefined();
  await page.click(LINE);
  await expect(page.locator('.hub-changelog-version')).toHaveCount(5);
  await expect(page.locator(LINE)).toHaveText('Version 0.7.0 · Nouveautés');
  await expect(page.locator('.hub-changelog-heading').first()).toContainText('7 mars 2026');
  await expect(page.locator('.hub-changelog-items').first()).toHaveAttribute('lang', 'fr');
  await expect(page.locator('.hub-changelog-items li').first()).toHaveText(FIRST_FRENCH_ITEM);
  await expect(page.locator('.hub-changelog-tag--new').first()).toHaveText('Nouveau');
  expect(requests.fr).toBe(1);
  expect(requests.changelog).toBe(1);
});

test('a version the translation lacks is shown in English with lang="en"; the others are French', async ({ page }) => {
  await openFixture(page, { attrs: { langs: 'fr' }, htmlLang: 'fr', tr: { fr: { body: WITHOUT_0_6_1 } } });
  await page.click(LINE);
  const versions = page.locator('.hub-changelog-version');
  await expect(versions).toHaveCount(5);
  await expect(versions.nth(0).locator('.hub-changelog-items')).toHaveAttribute('lang', 'fr');
  await expect(versions.nth(1).locator('.hub-changelog-heading')).toContainText('Version 0.6.1');
  await expect(versions.nth(1).locator('.hub-changelog-items')).toHaveAttribute('lang', 'en');
  await expect(versions.nth(1).locator('.hub-changelog-items li')).toHaveText('The count of rows is right after a delete.');
  await expect(versions.nth(2).locator('.hub-changelog-items')).toHaveAttribute('lang', 'fr');
  await expect(versions.nth(2).locator('.hub-changelog-items li')).toHaveText('Partage : un lien peut être copié depuis la liste.');
});

test('a section with another number of items than CHANGELOG.md is shown in English', async ({ page }) => {
  await openFixture(page, { attrs: { langs: 'fr' }, htmlLang: 'fr', tr: { fr: { body: ONE_ITEM_LESS } } });
  await page.click(LINE);
  const first = page.locator('.hub-changelog-version').first();
  await expect(first.locator('.hub-changelog-items')).toHaveAttribute('lang', 'en');
  await expect(first.locator('.hub-changelog-items li')).toHaveCount(3);
  await expect(first.locator('.hub-changelog-items li').first()).toHaveText('Search: a title typed with mistakes is found');
  await expect(page.locator('.hub-changelog-version').nth(1).locator('.hub-changelog-items')).toHaveAttribute('lang', 'fr');
});

test('a translation that does not load falls back to English, without an error message', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const requests = await openFixture(page, { attrs: { langs: 'de', lang: 'de' } });
  await page.click(LINE);
  await expect(page.locator('.hub-changelog-version')).toHaveCount(5);
  await expect(page.locator('.hub-changelog-items').first()).toHaveAttribute('lang', 'en');
  await expect(page.locator('.hub-changelog-items li').first()).toHaveText('Search: a title typed with mistakes is found');
  expect(await page.getByRole('alert').count()).toBe(0);
  expect(requests.de).toBe(1);
  expect(errors).toEqual([]);
});

test('a translation that failed is tried again the next time the panel opens; the English is not loaded again', async ({ page }) => {
  const requests = await openFixture(page, { attrs: { langs: 'fr', lang: 'fr' }, tr: { fr: { body: FRENCH, failures: 1 } } });
  await page.click(LINE);
  await expect(page.locator('.hub-changelog-items').first()).toHaveAttribute('lang', 'en');
  await page.keyboard.press('Escape');
  await page.click(LINE);
  await expect(page.locator('.hub-changelog-items').first()).toHaveAttribute('lang', 'fr');
  expect(requests.fr).toBe(2);
  expect(requests.changelog).toBe(1);
});

test('without langs there is no translation request, whatever the page language', async ({ page }) => {
  const requests = await openFixture(page, { htmlLang: 'fr', tr: { fr: { body: FRENCH } } });
  await page.click(LINE);
  await expect(page.locator('.hub-changelog-version')).toHaveCount(5);
  await expect(page.locator('.hub-changelog-items').first()).toHaveAttribute('lang', 'en');
  expect(requests.fr).toBeUndefined();
});

test('changing the language while the panel is open shows that language; a language already loaded needs no request', async ({ page }) => {
  const requests = await openFixture(page, { attrs: { langs: 'fr' }, tr: { fr: { body: FRENCH } } });
  await page.click(LINE);
  const first = page.locator('.hub-changelog-items').first();
  await expect(first).toHaveAttribute('lang', 'en');
  await page.locator('#cl').evaluate((el) => el.setAttribute('lang', 'fr'));
  await expect(first).toHaveAttribute('lang', 'fr');
  await expect(page.locator('.hub-changelog-items li').first()).toHaveText(FIRST_FRENCH_ITEM);
  await page.locator('#cl').evaluate((el) => el.setAttribute('lang', 'en'));
  await expect(first).toHaveAttribute('lang', 'en');
  await page.locator('#cl').evaluate((el) => el.setAttribute('lang', 'fr'));
  await expect(first).toHaveAttribute('lang', 'fr');
  expect(requests.fr).toBe(1);
});

test('an answer for the language before a switch is not shown after it, and no English shows while the translation loads', async ({ page }) => {
  const requests = await openFixture(page, { attrs: { langs: 'fr de', lang: 'fr' }, tr: { fr: { body: FRENCH, delay: 800 } } });
  const frAnswered = page.waitForResponse((response) => response.url().endsWith('/changelog-fixture/CHANGELOG.fr.md'));
  await page.click(LINE);
  await expect(page.getByRole('status')).toHaveText('Chargement…');
  expect(await page.locator('.hub-changelog-version').count()).toBe(0);
  await page.locator('#cl').evaluate((el) => el.setAttribute('lang', 'de'));
  await expect(page.locator('.hub-changelog-items').first()).toHaveAttribute('lang', 'en');
  await frAnswered;
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
  await expect(page.locator('.hub-changelog-items').first()).toHaveAttribute('lang', 'en');
  await expect(page.locator('.hub-changelog-items li').first()).toHaveText('Search: a title typed with mistakes is found');
  await page.locator('#cl').evaluate((el) => el.setAttribute('lang', 'fr'));
  await expect(page.locator('.hub-changelog-items li').first()).toHaveText(FIRST_FRENCH_ITEM);
  expect(requests.fr).toBe(1);
});

test('load(lang) is called with en for the changelog and with the page language for its translation', async ({ page }) => {
  await openFixture(page, { attrs: { langs: 'fr', lang: 'fr' }, tr: { fr: { body: FRENCH } } });
  await page.locator('#cl').evaluate((el) => {
    window.calls = [];
    el.load = async (lang) => {
      window.calls.push(lang);
      const response = await fetch(lang === 'en' ? '/changelog-fixture/CHANGELOG.md' : `/changelog-fixture/CHANGELOG.${lang}.md`);
      return response.text();
    };
  });
  await page.click(LINE);
  await expect(page.locator('.hub-changelog-items').first()).toHaveAttribute('lang', 'fr');
  expect(await page.evaluate(() => window.calls)).toEqual(['en', 'fr']);
});

test('a failed English load shows the message and Retry, and Retry loads the translation too', async ({ page }) => {
  const requests = await openFixture(page, { failures: 1, attrs: { langs: 'fr', lang: 'fr' }, tr: { fr: { body: FRENCH } } });
  await page.click(LINE);
  await expect(page.getByRole('alert')).toHaveText('La liste n’a pas pu être chargée.');
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.locator('.hub-changelog-items').first()).toHaveAttribute('lang', 'fr');
  await expect(page.locator('.hub-changelog-items li').first()).toHaveText(FIRST_FRENCH_ITEM);
  expect(requests.changelog).toBe(2);
  expect(requests.fr).toBe(1);
});

/* ----- a source changed while a load is in flight ----- */

const NEW_EN = '## 9.0.0 - 2026-04-01\n\n### Major Changes\n\n- The new source.\n';
const NEW_FR = '## 9.0.0 - 2026-04-01\n\n### Major Changes\n\n- La nouvelle source.\n';

/* Answers the requests for one source (the query `search`, e.g. ?v=old) with their own bodies, by language; `delay` in ms.
   A language without an answer goes to the handler before (openFixture's). */
async function answerSource(page, search, answers) {
  await page.route((url) => url.pathname.startsWith('/changelog-fixture/CHANGELOG') && url.search === search, async (route) => {
    const lang = /\.([a-z]{2})\.md$/.exec(new URL(route.request().url()).pathname)?.[1] ?? 'en';
    const answer = answers[lang];
    if (!answer) return route.fallback();
    if (answer.delay) await new Promise((resolve) => setTimeout(resolve, answer.delay));
    return route.fulfill({ status: 200, contentType: 'text/markdown; charset=utf-8', body: answer.body });
  });
}

const settle = (page) => page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));

test('a slow English answer for the old src is never shown after src changes while the panel is open', async ({ page }) => {
  await openFixture(page);
  await answerSource(page, '?v=old', { en: { body: MARKDOWN, delay: 800 } });
  await answerSource(page, '?v=new', { en: { body: NEW_EN } });
  const oldAnswered = page.waitForResponse((response) => response.url().endsWith('/changelog-fixture/CHANGELOG.md?v=old'));
  await page.locator('#cl').evaluate((el) => el.setAttribute('src', '/changelog-fixture/CHANGELOG.md?v=old'));
  await page.click(LINE);
  await expect(page.getByRole('status')).toHaveText('Loading…');
  await page.locator('#cl').evaluate((el) => el.setAttribute('src', '/changelog-fixture/CHANGELOG.md?v=new'));
  await expect(page.locator('.hub-changelog-version')).toHaveCount(1);
  expect(await versionHeadings(page)).toEqual(['Version 9.0.0 Apr 1, 2026']);
  await oldAnswered;
  await settle(page);
  expect(await versionHeadings(page)).toEqual(['Version 9.0.0 Apr 1, 2026']);
  await page.keyboard.press('Escape');
  await page.click(LINE);
  expect(await versionHeadings(page)).toEqual(['Version 9.0.0 Apr 1, 2026']);
});

test('a slow French answer for the old src is never shown after src changes; the new source is translated', async ({ page }) => {
  await openFixture(page, { attrs: { langs: 'fr', lang: 'fr' } });
  await answerSource(page, '?v=old', { en: { body: MARKDOWN }, fr: { body: FRENCH, delay: 800 } });
  await answerSource(page, '?v=new', { en: { body: NEW_EN }, fr: { body: NEW_FR } });
  const oldAnswered = page.waitForResponse((response) => response.url().endsWith('/changelog-fixture/CHANGELOG.fr.md?v=old'));
  await page.locator('#cl').evaluate((el) => el.setAttribute('src', '/changelog-fixture/CHANGELOG.md?v=old'));
  await page.click(LINE);
  await expect(page.getByRole('status')).toHaveText('Chargement…');
  await page.locator('#cl').evaluate((el) => el.setAttribute('src', '/changelog-fixture/CHANGELOG.md?v=new'));
  await expect(page.locator('.hub-changelog-version')).toHaveCount(1);
  await expect(page.locator('.hub-changelog-items li')).toHaveText('La nouvelle source.');
  await expect(page.locator('.hub-changelog-items').first()).toHaveAttribute('lang', 'fr');
  await oldAnswered;
  await settle(page);
  await expect(page.locator('.hub-changelog-version')).toHaveCount(1);
  await expect(page.locator('.hub-changelog-items li')).toHaveText('La nouvelle source.');
  expect(await page.locator('.hub-changelog-items').first().getAttribute('lang')).toBe('fr');
  expect(await page.locator('.hub-changelog-body').textContent()).not.toContain('Recherche');
});

test('the translation keeps the query of src', async ({ page }) => {
  const requests = await openFixture(page, { attrs: { langs: 'fr', lang: 'fr' }, tr: { fr: { body: FRENCH } } });
  await page.locator('#cl').evaluate((el) => el.setAttribute('src', '/changelog-fixture/CHANGELOG.md?v=2'));
  await page.click(LINE);
  await expect(page.locator('.hub-changelog-items').first()).toHaveAttribute('lang', 'fr');
  expect(requests.urls).toEqual(expect.arrayContaining(['/changelog-fixture/CHANGELOG.md?v=2', '/changelog-fixture/CHANGELOG.fr.md?v=2']));
});
