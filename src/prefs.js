/* Language and theme of the hub pages. The storage (localStorage, mirrored in the cookie hub_prefs so every app subdomain
   follows) lives in the shared kit (kit/prefs.js); this file keeps the hub's own page wiring: the controls it paints and binds. */
import { normalizeLang } from './i18n.js';
import { iconSvg } from './icons.js';
import { refreshSelects } from './dropdowns.js';
import { getLang, getTheme, setLang, setTheme } from '../kit/prefs.js';

/* Language: saved choice, else the browser language when it is one we speak, else English. */
export function initialLang() {
  return normalizeLang(getLang());
}

export function initialTheme() {
  return getTheme();
}

export function saveLang(lang) { setLang(lang); }
export function saveTheme(theme) { setTheme(theme); }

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
