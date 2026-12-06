/* Language and theme, shared by the Hub and every app.
   - Stored in localStorage (per origin: `hub.lang`, `hub.theme`) AND mirrored in the cookie `hub_prefs`. The cookie has
     Domain=.tdouillard.fr on every host of that domain, so each app subdomain follows the choice made on any other one.
   - Reading order: the cookie, then localStorage, then the browser (language) or the device (theme). For the language, the
     account (user_metadata.language) comes first when a user is given (see languageFromUser).
   The module reads the browser globals at call time only, so it imports cleanly in Node. Tests inject a fake environment with
   setPrefsEnvironment(). */

export const LANGS = ['en', 'fr', 'de'];
export const THEMES = ['light', 'dark'];
export const COOKIE_NAME = 'hub_prefs';
export const LANG_KEY = 'hub.lang';
export const THEME_KEY = 'hub.theme';
const ONE_YEAR = 60 * 60 * 24 * 365;
const SHARED_DOMAIN = 'tdouillard.fr';

const listeners = new Set();
let overrides = {};

/* Replaces some of the browser globals (storage, document, location, navigator, matchMedia). Tests and unusual hosts only. */
export function setPrefsEnvironment(values = {}) { overrides = { ...overrides, ...values }; }
export function resetPrefsEnvironment() { overrides = {}; }

function usableStorage() {
  try {
    const store = globalThis.localStorage;
    if (!store) return null;
    const probe = '__hub_kit_probe__';
    store.setItem(probe, probe);
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}

function context() {
  return {
    storage: 'storage' in overrides ? overrides.storage : usableStorage(),
    doc: 'document' in overrides ? overrides.document : globalThis.document,
    location: 'location' in overrides ? overrides.location : globalThis.location,
    navigator: 'navigator' in overrides ? overrides.navigator : globalThis.navigator,
    matchMedia: 'matchMedia' in overrides ? overrides.matchMedia : globalThis.matchMedia,
  };
}

export const validLang = (value) => (LANGS.includes(value) ? value : null);
export const validTheme = (value) => (THEMES.includes(value) ? value : null);

/* The language saved on the account (user_metadata.language), or null. */
export function languageFromUser(user) {
  return validLang(user?.user_metadata?.language);
}

/* The cookie value as { lang?, theme? } (only valid entries). {} when absent or unreadable. */
export function readPrefsCookie(doc) {
  const raw = doc?.cookie;
  if (!raw) return {};
  for (const part of raw.split(';')) {
    const at = part.indexOf('=');
    if (at < 0 || part.slice(0, at).trim() !== COOKIE_NAME) continue;
    try {
      const value = JSON.parse(decodeURIComponent(part.slice(at + 1).trim()));
      const clean = {};
      if (validLang(value?.lang)) clean.lang = value.lang;
      if (validTheme(value?.theme)) clean.theme = value.theme;
      return clean;
    } catch {
      return {};
    }
  }
  return {};
}

/* The Set-Cookie line that mirrors the preferences: shared across the apps of tdouillard.fr, Secure on https. */
export function prefsCookieString(prefs, location) {
  const host = location?.hostname || '';
  const shared = host === SHARED_DOMAIN || host.endsWith('.' + SHARED_DOMAIN);
  const domain = shared ? `; Domain=.${SHARED_DOMAIN}` : '';
  const secure = location?.protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE_NAME}=${encodeURIComponent(JSON.stringify(prefs))}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax${domain}${secure}`;
}

function browserLang(navigator) {
  return validLang(String(navigator?.language || '').slice(0, 2).toLowerCase());
}

function savedValue(storage, key) {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
}

/* The language to show: the account's (when `user` is given), else the saved choice, else the browser's when it is one we
   speak, else English. */
export function getLang(user = null) {
  const c = context();
  return languageFromUser(user)
    || validLang(readPrefsCookie(c.doc).lang)
    || validLang(savedValue(c.storage, LANG_KEY))
    || browserLang(c.navigator)
    || 'en';
}

/* The theme to show: the saved choice (cookie, then localStorage), else the device's preference, else light. */
export function getTheme() {
  const c = context();
  const fromCookie = validTheme(readPrefsCookie(c.doc).theme);
  if (fromCookie) return fromCookie;
  const saved = validTheme(savedValue(c.storage, THEME_KEY));
  if (saved) return saved;
  const query = c.matchMedia ? c.matchMedia.call(globalThis, '(prefers-color-scheme: dark)') : null;
  return query?.matches ? 'dark' : 'light';
}

function persist(patch) {
  const c = context();
  try { for (const [key, value] of Object.entries(patch)) c.storage?.setItem(key === 'lang' ? LANG_KEY : THEME_KEY, value); } catch { /* storage full or blocked: the cookie still carries the choice */ }
  if (c.doc && c.location) {
    const merged = { ...readPrefsCookie(c.doc), ...patch };
    c.doc.cookie = prefsCookieString(merged, c.location);
  }
}

function notify() {
  const prefs = { lang: getLang(), theme: getTheme() };
  for (const callback of listeners) callback(prefs);
}

/* Saves the language (an unknown value falls back to English). Returns the language saved. */
export function setLang(value) {
  const lang = validLang(value) ?? 'en';
  persist({ lang });
  notify();
  return lang;
}

/* Saves the theme and applies it to the page. An unknown value is ignored. Returns the theme in effect. */
export function setTheme(value) {
  if (!validTheme(value)) return getTheme();
  persist({ theme: value });
  applyTheme();
  notify();
  return value;
}

/* Sets data-theme on <html> from the saved theme. Returns the theme. */
export function applyTheme() {
  const theme = getTheme();
  const root = context().doc?.documentElement;
  if (root) root.dataset.theme = theme;
  return theme;
}

/* Sets lang on <html> from the saved language. Returns the language. */
export function applyLang(user = null) {
  const lang = getLang(user);
  const root = context().doc?.documentElement;
  if (root) root.lang = lang;
  return lang;
}

/* Calls `callback({ lang, theme })` after every change made in this page. Returns a function that stops the calls. */
export function onPrefsChange(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}
