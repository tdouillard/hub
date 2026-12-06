import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLang, applyTheme, getLang, getTheme, languageFromUser, onPrefsChange, prefsCookieString, readPrefsCookie,
  resetPrefsEnvironment, setLang, setPrefsEnvironment, setTheme,
} from '../../kit/prefs.js';

afterEach(() => resetPrefsEnvironment());

const memory = () => {
  const data = new Map();
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
};

/* A document with a cookie jar: the cookie getter returns the stored pairs, the setter stores what a browser would keep. */
function fakeDocument() {
  const jar = new Map();
  const doc = {
    written: [],
    documentElement: { dataset: {}, lang: '' },
    get cookie() { return [...jar].map(([name, value]) => `${name}=${value}`).join('; '); },
    set cookie(line) {
      doc.written.push(line);
      const pair = line.split(';')[0];
      const at = pair.indexOf('=');
      jar.set(pair.slice(0, at), pair.slice(at + 1));
    },
    setRaw(name, value) { jar.set(name, value); },
  };
  return doc;
}

function environment({ host = 'hub.tdouillard.fr', protocol = 'https:', language = 'en-US', dark = false } = {}) {
  const env = {
    storage: memory(),
    document: fakeDocument(),
    location: { hostname: host, protocol },
    navigator: { language },
    matchMedia: () => ({ matches: dark }),
  };
  setPrefsEnvironment(env);
  return env;
}

test('setLang saves on this device and mirrors the choice in the shared cookie', () => {
  const env = environment();
  assert.equal(setLang('fr'), 'fr');
  assert.equal(env.storage.getItem('hub.lang'), 'fr');
  assert.equal(getLang(), 'fr');
  const line = env.document.written.at(-1);
  assert.match(line, /^hub_prefs=/);
  assert.match(line, /; Domain=\.tdouillard\.fr/);
  assert.match(line, /; Path=\/;/);
  assert.match(line, /; SameSite=Lax/);
  assert.match(line, /; Secure$/);
  assert.deepEqual(readPrefsCookie(env.document), { lang: 'fr' });
});

test('the cookie is shared across the subdomains of the domain, and only there', () => {
  assert.equal(prefsCookieString({ lang: 'de' }, { hostname: 'food.tdouillard.fr', protocol: 'https:' }),
    'hub_prefs=%7B%22lang%22%3A%22de%22%7D; Path=/; Max-Age=31536000; SameSite=Lax; Domain=.tdouillard.fr; Secure');
  assert.equal(prefsCookieString({ theme: 'dark' }, { hostname: 'tdouillard.fr', protocol: 'https:' }).includes('Domain=.tdouillard.fr'), true);
  assert.equal(prefsCookieString({ theme: 'dark' }, { hostname: 'tdouillard.fr.evil.test', protocol: 'https:' }).includes('Domain='), false);
  assert.equal(prefsCookieString({ theme: 'dark' }, { hostname: 'localhost', protocol: 'http:' }), 'hub_prefs=%7B%22theme%22%3A%22dark%22%7D; Path=/; Max-Age=31536000; SameSite=Lax');
});

test('on plain http or another host there is no Domain attribute and no Secure flag', () => {
  const env = environment({ host: 'localhost', protocol: 'http:' });
  setTheme('dark');
  const line = env.document.written.at(-1);
  assert.equal(line.includes('Domain='), false);
  assert.equal(line.includes('Secure'), false);
});

test('a choice made in another app (the cookie) is followed, before the local saved value', () => {
  const env = environment();
  env.storage.setItem('hub.lang', 'en');
  env.storage.setItem('hub.theme', 'light');
  env.document.setRaw('hub_prefs', encodeURIComponent(JSON.stringify({ lang: 'de', theme: 'dark' })));
  assert.equal(getLang(), 'de');
  assert.equal(getTheme(), 'dark');
});

test('setTheme keeps the language in the cookie, and setLang keeps the theme', () => {
  const env = environment();
  setLang('fr');
  setTheme('dark');
  assert.deepEqual(readPrefsCookie(env.document), { lang: 'fr', theme: 'dark' });
  setLang('de');
  assert.deepEqual(readPrefsCookie(env.document), { lang: 'de', theme: 'dark' });
  assert.equal(getTheme(), 'dark');
});

test('invalid values are ignored or replaced, never stored', () => {
  const env = environment();
  assert.equal(setTheme('blue'), 'light');
  assert.equal(env.storage.getItem('hub.theme'), null);
  assert.equal(setLang('es'), 'en');
  assert.equal(env.storage.getItem('hub.lang'), 'en');
});

test('readPrefsCookie ignores garbage and invalid entries', () => {
  const doc = fakeDocument();
  assert.deepEqual(readPrefsCookie(doc), {});
  doc.setRaw('hub_prefs', 'not-json');
  assert.deepEqual(readPrefsCookie(doc), {});
  doc.setRaw('hub_prefs', encodeURIComponent(JSON.stringify({ lang: 'xx', theme: 'dark' })));
  assert.deepEqual(readPrefsCookie(doc), { theme: 'dark' });
});

test('the language comes from the account when a user is signed in, and is validated', () => {
  environment({ language: 'de-DE' });
  assert.equal(getLang({ user_metadata: { language: 'fr' } }), 'fr');
  assert.equal(getLang({ user_metadata: { language: 'pt' } }), 'de');
  assert.equal(languageFromUser({ user_metadata: { language: 'de' } }), 'de');
  assert.equal(languageFromUser(null), null);
});

test('without a saved choice, the browser language is used when it is one we speak, else English', () => {
  environment({ language: 'fr-FR' });
  assert.equal(getLang(), 'fr');
  environment({ language: 'ja-JP' });
  assert.equal(getLang(), 'en');
});

test('the theme falls back to the device preference, then to light', () => {
  environment({ dark: true });
  assert.equal(getTheme(), 'dark');
  environment({ dark: false });
  assert.equal(getTheme(), 'light');
});

test('applyTheme and applyLang write data-theme and lang on the document element', () => {
  const env = environment();
  setLang('de');
  setTheme('dark');
  assert.equal(env.document.documentElement.dataset.theme, 'dark');
  assert.equal(applyTheme(), 'dark');
  assert.equal(applyLang(), 'de');
  assert.equal(env.document.documentElement.lang, 'de');
});

test('onPrefsChange is called after each change, and the returned function stops it', () => {
  environment();
  const seen = [];
  const stop = onPrefsChange((prefs) => seen.push(prefs));
  setLang('fr');
  setTheme('dark');
  stop();
  setLang('en');
  assert.deepEqual(seen, [{ lang: 'fr', theme: 'light' }, { lang: 'fr', theme: 'dark' }]);
});
