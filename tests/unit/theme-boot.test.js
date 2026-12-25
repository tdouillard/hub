import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { getTheme, resetPrefsEnvironment, setPrefsEnvironment } from '../../kit/prefs.js';

/* src/theme-boot.js sets the theme before the first paint (no light flash on a dark page). It repeats getTheme() of
   kit/prefs.js as a classic script, so both must give the same theme in every case. */

const root = new URL('../../', import.meta.url);
const BOOT = readFileSync(new URL('src/theme-boot.js', root), 'utf8');
/* The copy the kit ships for the apps (vendor/hub-kit/theme-boot.js). */
const KIT_BOOT = readFileSync(new URL('kit/theme-boot.js', root), 'utf8');

afterEach(() => resetPrefsEnvironment());

/* The code without the leading comment block. */
const codeOf = (source) => source.replace(/\r\n/g, '\n').replace(/^\s*\/\*[\s\S]*?\*\/\s*/, '').trim();

function runBoot({ cookie = '', stored = null, dark = false, storageThrows = false, noMatchMedia = false }, source = BOOT) {
  const attrs = {};
  const sandbox = {
    document: { cookie, documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } },
    localStorage: { getItem: (k) => { if (storageThrows) throw new Error('blocked'); return k === 'hub.theme' ? stored : null; } },
  };
  sandbox.window = { matchMedia: noMatchMedia ? undefined : () => ({ matches: dark }) };
  vm.runInNewContext(source, sandbox);
  return attrs['data-theme'];
}

function kitTheme({ cookie = '', stored = null, dark = false, storageThrows = false, noMatchMedia = false }) {
  const storage = storageThrows ? null : { getItem: (k) => (k === 'hub.theme' ? stored : null), setItem() {}, removeItem() {} };
  setPrefsEnvironment({
    storage,
    document: { cookie, documentElement: { dataset: {} } },
    matchMedia: noMatchMedia ? undefined : () => ({ matches: dark }),
  });
  return getTheme();
}

const cookieOf = (value) => `other=1; hub_prefs=${encodeURIComponent(JSON.stringify(value))}`;

const CASES = {
  'nothing saved, light device': {},
  'nothing saved, dark device': { dark: true },
  'no matchMedia': { noMatchMedia: true },
  'localStorage dark': { stored: 'dark' },
  'localStorage light on a dark device': { stored: 'light', dark: true },
  'localStorage invalid': { stored: 'blue', dark: true },
  'storage blocked, dark device': { storageThrows: true, dark: true },
  'cookie dark beats localStorage light': { cookie: cookieOf({ theme: 'dark', lang: 'fr' }), stored: 'light' },
  'cookie light beats a dark device': { cookie: cookieOf({ theme: 'light' }), dark: true },
  'cookie without theme falls back to localStorage': { cookie: cookieOf({ lang: 'de' }), stored: 'dark' },
  'cookie invalid theme': { cookie: cookieOf({ theme: 'blue' }), stored: 'dark' },
  'cookie unreadable': { cookie: 'hub_prefs=%7Bnot-json', dark: true },
};

for (const [name, c] of Object.entries(CASES)) {
  test(`theme-boot gives the same theme as getTheme(): ${name}`, () => {
    assert.equal(runBoot(c), kitTheme(c));
  });
  test(`the kit copy of theme-boot gives the same theme as getTheme(): ${name}`, () => {
    assert.equal(runBoot(c, KIT_BOOT), kitTheme(c));
  });
}

test('kit/theme-boot.js and src/theme-boot.js have the same code (only the comments differ)', () => {
  assert.equal(codeOf(KIT_BOOT), codeOf(BOOT));
});

test('every Hub page loads theme-boot.js synchronously, before its stylesheets and module scripts', () => {
  for (const page of ['index.html', 'admin/index.html', 'signout/index.html', 'oauth/consent/index.html', 'welcome/index.html']) {
    const html = readFileSync(new URL(page, root), 'utf8');
    const boot = html.search(/<script src="\/?src\/theme-boot\.js"><\/script>/);
    assert.ok(boot > 0, `${page} loads src/theme-boot.js as a classic script`);
    assert.ok(boot < html.indexOf('<link rel="stylesheet"'), `${page}: theme-boot before the stylesheets`);
    assert.ok(boot < html.indexOf('<script type="module"'), `${page}: theme-boot before the modules`);
  }
});
