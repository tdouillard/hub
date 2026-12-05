/* Language and theme. Stored on this device (localStorage, origin hub.tdouillard.fr). The language is also saved
   on the account (user metadata) once signed in, so the apps can follow it. */
import { normalizeLang } from './i18n.js';
import { iconSvg } from './icons.js';
import { refreshSelects } from './dropdowns.js';

const LANG_KEY = 'hub.lang';
const THEME_KEY = 'hub.theme';

function storage() {
  try {
    const k = '__hub_probe__';
    localStorage.setItem(k, k);
    localStorage.removeItem(k);
    return localStorage;
  } catch {
    return null;
  }
}
const store = storage();

/* Language: saved choice, else the browser language when it is one we speak, else English. */
export function initialLang() {
  const saved = store?.getItem(LANG_KEY);
  if (saved) return normalizeLang(saved);
  const browser = (globalThis.navigator?.language || 'en').slice(0, 2).toLowerCase();
  return normalizeLang(browser);
}

export function initialTheme() {
  const saved = store?.getItem(THEME_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function saveLang(lang) { store?.setItem(LANG_KEY, lang); }
export function saveTheme(theme) { store?.setItem(THEME_KEY, theme); }

/* Reflects language and theme in the document and in every preference control on the page. */
export function paintPrefs({ lang, theme, t }) {
  document.documentElement.lang = lang;
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('[data-lang-select]').forEach((el) => { el.value = lang; });
  refreshSelects();
  document.querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  document.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === theme)));
  document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
    b.innerHTML = iconSvg(theme === 'dark' ? 'sun' : 'moon');
    b.setAttribute('aria-label', t(theme === 'dark' ? 'toLight' : 'toDark'));
  });
}

/* Wires the controls: callbacks receive the new value. Uses delegation, so re-rendered controls keep working. */
export function bindPrefs({ onLang, onTheme }) {
  document.addEventListener('click', (e) => {
    const lang = e.target.closest?.('[data-lang]');
    if (lang) { onLang(lang.dataset.lang); return; }
    const themeSet = e.target.closest?.('[data-theme-set]');
    if (themeSet) { onTheme(themeSet.dataset.themeSet); return; }
    const toggle = e.target.closest?.('[data-theme-toggle]');
    if (toggle) onTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  });
  document.addEventListener('change', (e) => {
    if (e.target.matches?.('[data-lang-select]')) onLang(e.target.value);
  });
}
