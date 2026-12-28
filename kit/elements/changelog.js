/* <hub-changelog>: the version line of an app ("Version 0.20.0 · What's new") and its "What's new" panel, filled from the app's
   CHANGELOG.md. Light DOM, Pebble tokens with fallbacks (changelog.css), text set with textContent only.

   Attributes:
     version   the app's version, shown in the line
     app-id    the key of the "seen" memory (localStorage `hub.changelog.<app-id>`). Without it no dot is ever shown.
     src       the URL of the changelog, fetched the first time the panel opens
     lang      the language of the texts and of the entries (else <html lang>, else en)
     langs     the languages that have a translation, e.g. "fr de" (spaces or commas). The translation of a language is
               CHANGELOG.<lang>.md next to src (translationUrl), or load(lang). Without langs only the English is loaded.
   Properties (set from JavaScript):
     load      async function (lang) returning the Markdown; it wins over src. 'en' for the changelog, the language for a
               translation. For a bundler, with FILES = { en: () => import('../CHANGELOG.md?raw'), fr: () => import(...) }:
                 (lang) => FILES[lang]().then((m) => m.default)
     labels    overrides of the texts, by key: { version, whatsNew, new, fixed, showOlder, close, loading, failed, retry, dot }
     storage   the storage of the "seen" memory (tests; defaults to localStorage)
   Methods: open(), close().
   Events, bubbling from the element: hub-changelog-open, hub-changelog-close.

   Translations: the versions, their order and their dates come from the English file. A translated list replaces the English
   one when the translation has that version and that section with the same number of items (translatedSections); the rest is
   English, with lang="en" on its list. A failed translation falls back to English without a message. The list waits for the
   English and the translation, so the English never shows first.

   Only ../changelog.js is imported, so an app without the kit copies this file, changelog.js and changelog.css. */
import { changelogSections, compareVersions, parseChangelog, translatedSections, versionNumbers } from '../changelog.js';

const Base = globalThis.HTMLElement ?? class {};

/* The texts, by language. Every key exists in en, fr and de. {version} is replaced by the version. */
export const TEXTS = Object.freeze({
  en: {
    version: 'Version {version}',
    whatsNew: "What's new",
    new: 'New',
    fixed: 'Fixed',
    showOlder: 'Show older versions',
    close: 'Close',
    loading: 'Loading…',
    failed: 'The list could not be loaded.',
    retry: 'Retry',
    dot: 'new version',
  },
  fr: {
    version: 'Version {version}',
    whatsNew: 'Nouveautés',
    new: 'Nouveau',
    fixed: 'Corrigé',
    showOlder: 'Afficher les versions précédentes',
    close: 'Fermer',
    loading: 'Chargement…',
    failed: 'La liste n’a pas pu être chargée.',
    retry: 'Réessayer',
    dot: 'nouvelle version',
  },
  de: {
    version: 'Version {version}',
    whatsNew: 'Neuigkeiten',
    new: 'Neu',
    fixed: 'Behoben',
    showOlder: 'Ältere Versionen anzeigen',
    close: 'Schließen',
    loading: 'Wird geladen…',
    failed: 'Die Liste konnte nicht geladen werden.',
    retry: 'Erneut versuchen',
    dot: 'neue Version',
  },
});

const PAGE = 5;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
let instances = 0;

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const stringsOnly = (value) => Object.fromEntries(
  Object.entries(value && typeof value === 'object' ? value : {}).filter(([, text]) => typeof text === 'string'),
);

function el(tag, className = '', attrs = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    node.setAttribute(name, value === true ? '' : String(value));
  }
  return node;
}

/* The texts for a language, with the host's overrides. An unknown language uses English. */
export function textsFor(lang, labels) {
  const short = String(lang || '').slice(0, 2).toLowerCase();
  return { ...(TEXTS[short] ?? TEXTS.en), ...stringsOnly(labels) };
}

/* The language to use: the element's lang, else the page's, else English. */
export function langOf(attribute, pageLang) {
  return String(attribute || pageLang || 'en').trim() || 'en';
}

/* "Version {version}", with the version put in as it is (no replacement patterns). */
export function versionText(template, version) {
  return String(template).split('{version}').join(String(version));
}

/* A date of the changelog ("2026-12-28") in the page's language, e.g. "28 déc. 2026". The day is a UTC day, so it never shifts. */
export function dateLabel(date, lang) {
  const value = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(value.getTime())) return String(date);
  for (const locale of [lang, 'en']) {
    try {
      return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(value);
    } catch {
      // An invalid language tag: try English.
    }
  }
  return String(date);
}

/* The key of the "seen" memory of an app. */
export function seenKey(appId) {
  return `hub.changelog.${appId}`;
}

/* The storage of the "seen" memory, or null when the browser does not give one (some browsers throw when it is read). */
function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/* Whether the dot shows for `version`: true when the stored version is older. A new visitor (nothing stored) gets the current
   version stored at once and no dot. Storage that throws gives no dot. */
export function hasUnseen(storage, appId, version) {
  const current = versionNumbers(version);
  if (!storage || !appId || !current) return false;
  try {
    const key = seenKey(appId);
    const stored = storage.getItem(key);
    const seen = versionNumbers(stored);
    if (!seen) {
      storage.setItem(key, String(version).trim());
      return false;
    }
    return compareVersions(seen, current) < 0;
  } catch {
    return false;
  }
}

/* Stores `version` as seen, unless a newer one is stored already. Storage that throws is ignored. */
export function markSeen(storage, appId, version) {
  const current = versionNumbers(version);
  if (!storage || !appId || !current) return;
  try {
    const key = seenKey(appId);
    const seen = versionNumbers(storage.getItem(key));
    if (!seen || compareVersions(current, seen) > 0) storage.setItem(key, String(version).trim());
  } catch {
    // Storage is full or blocked: the dot may show again next time, nothing else breaks.
  }
}

/* The versions a changelog shows: the entries with a valid "x.y.z - date" heading, newest first. */
export function versionsOf(markdown) {
  return parseChangelog(markdown).filter((entry) => entry.numbers);
}

/* The URL of the translation of a changelog: ".<lang>" before the final ".md" of src, its ?query and #hash kept. null when src
   does not end in .md. */
export function translationUrl(src, lang) {
  const match = /^([^?#]*)\.md((?:\?[^#]*)?(?:#.*)?)$/.exec(String(src));
  return match ? `${match[1]}.${lang}.md${match[2]}` : null;
}

/* The languages of the langs attribute: two letters each, separated by spaces or commas, each once. English is not a translation. */
export function translationLangs(value) {
  const codes = String(value ?? '').toLowerCase().split(/[\s,]+/).filter((code) => /^[a-z]{2}$/.test(code) && code !== 'en');
  return [...new Set(codes)];
}

/* Private functions are arrow fields, not private methods: Safari 14 does not know those, and in an app without a build step the
   whole page would fail to load. */
export class HubChangelog extends Base {
  #load = null;
  #labels = {};
  #storage;                // undefined: the browser's localStorage
  #entries = new Map();    // lang -> its versions once loaded ('en' is the source; kept in memory)
  #pending = new Map();    // lang -> the load in flight
  #missed = new Set();     // the translations that failed: tried again the next time the panel opens
  #failed = false;         // the English load failed: the message and Retry
  #generation = 0;         // changed when the source changes: the answers of the old source are dropped
  #unseen = false;
  #built = false;
  #line = null;
  #lineText = null;
  #dot = null;
  #dotText = null;
  #backdrop = null;
  #dialog = null;
  #title = null;
  #closeButton = null;
  #body = null;
  #trigger = null;
  #shown = PAGE;
  #titleId = '';
  #pressedBackdrop = false;

  static get observedAttributes() { return ['version', 'app-id', 'src', 'lang', 'langs']; }

  get load() { return this.#load; }
  set load(value) { this.#load = typeof value === 'function' ? value : null; this.#reset(); }
  get labels() { return this.#labels; }
  set labels(value) { this.#labels = stringsOnly(value); this.#refresh(); }
  get storage() { return this.#storage; }
  set storage(value) { this.#storage = value; }

  connectedCallback() {
    // Properties set before the element was upgraded sit on the instance and would hide the setters.
    for (const key of ['load', 'labels', 'storage']) {
      if (hasOwn(this, key)) {
        const value = this[key];
        delete this[key];
        this[key] = value;
      }
    }
    if (!this.#built) this.#build();
    this.#unseen = hasUnseen(this.#store(), this.getAttribute('app-id'), this.getAttribute('version'));
    this.#refresh();
  }

  disconnectedCallback() {
    // Removed from the page while open: the panel goes with it, and no listener stays behind.
    if (this.#backdrop) this.#teardown(true);
  }

  attributeChangedCallback(name, oldValue, value) {
    if (oldValue === value) return;
    if (name === 'src') this.#reset();
    if (!this.#built) return;   // connectedCallback does the first render
    if (name === 'version' || name === 'app-id') this.#unseen = hasUnseen(this.#store(), this.getAttribute('app-id'), this.getAttribute('version'));
    this.#refresh();
  }

  /* Opens the panel: appended to <body>, focus on the close button. Storing the version removes the dot. */
  open() {
    if (this.#backdrop || !this.isConnected) return;
    this.#trigger = this.#line;
    this.#shown = PAGE;
    this.#titleId = `hub-changelog-title-${++instances}`;
    this.#buildPanel();
    const doc = this.ownerDocument;
    doc.body.append(this.#backdrop);
    doc.documentElement.classList.add('hub-changelog-open');
    const window = doc.defaultView;
    window.addEventListener('keydown', this.#onKey, true);
    window.addEventListener('focusin', this.#onFocusIn, true);

    markSeen(this.#store(), this.getAttribute('app-id'), this.getAttribute('version'));
    this.#unseen = false;
    this.#missed.clear();   // a translation that failed is tried again on each opening
    this.#refresh();   // also loads the changelog, the first time
    this.#closeButton.focus();
    this.dispatchEvent(new CustomEvent('hub-changelog-open', { bubbles: true }));
  }

  /* Closes the panel and gives the focus back to the line. */
  close() {
    if (!this.#backdrop) return;
    this.#teardown(false);
    if (this.#trigger?.isConnected) this.#trigger.focus();
    this.#trigger = null;
    this.dispatchEvent(new CustomEvent('hub-changelog-close', { bubbles: true }));
  }

  #store = () => {
    return this.#storage === undefined ? defaultStorage() : this.#storage;
  };

  #texts = () => {
    return textsFor(langOf(this.getAttribute('lang'), this.ownerDocument.documentElement.lang), this.#labels);
  };

  /* The two-letter language of the page, in lower case: "fr-CA" is "fr". */
  #shortLang = () => {
    return langOf(this.getAttribute('lang'), this.ownerDocument.documentElement.lang).slice(0, 2).toLowerCase();
  };

  /* The language whose translation is loaded, or null: English, or a language that langs does not list. */
  #translationLang = () => {
    const lang = this.#shortLang();
    return lang !== 'en' && translationLangs(this.getAttribute('langs')).includes(lang) ? lang : null;
  };

  #build = () => {
    this.#built = true;
    this.#lineText = el('span', 'hub-changelog-text');
    this.#dotText = el('span', 'hub-changelog-sr');
    this.#dot = el('span', 'hub-changelog-dot');
    this.#dot.append(this.#dotText);
    this.#line = el('button', 'hub-changelog-line', { type: 'button', 'aria-haspopup': 'dialog' });
    this.#line.append(this.#lineText, this.#dot);
    this.#line.addEventListener('click', () => this.open());
    this.replaceChildren(this.#line);
  };

  /* The panel's DOM, built once per opening. Its texts come from #refresh(). */
  #buildPanel = () => {
    this.#backdrop = el('div', 'hub-changelog-backdrop');
    this.#backdrop.addEventListener('pointerdown', (event) => {
      this.#pressedBackdrop = event.target === this.#backdrop;
    });
    this.#backdrop.addEventListener('click', (event) => {
      if (this.#pressedBackdrop && event.target === this.#backdrop) this.close();
      this.#pressedBackdrop = false;
    });
    this.#dialog = el('section', 'hub-changelog-panel', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': this.#titleId });
    const head = el('header', 'hub-changelog-head');
    this.#title = el('h2', 'hub-changelog-title', { id: this.#titleId });
    this.#closeButton = el('button', 'hub-changelog-close', { type: 'button' });
    this.#closeButton.textContent = '×';
    this.#closeButton.addEventListener('click', () => this.close());
    head.append(this.#title, this.#closeButton);
    this.#body = el('div', 'hub-changelog-body');
    this.#dialog.append(head, this.#body);
    this.#backdrop.append(this.#dialog);
  };

  #teardown = (removed) => {
    const doc = this.ownerDocument;
    const window = doc.defaultView;
    window.removeEventListener('keydown', this.#onKey, true);
    window.removeEventListener('focusin', this.#onFocusIn, true);
    doc.documentElement.classList.remove('hub-changelog-open');
    this.#backdrop?.remove();
    this.#backdrop = null;
    this.#dialog = null;
    this.#title = null;
    this.#closeButton = null;
    this.#body = null;
    if (removed) this.dispatchEvent(new CustomEvent('hub-changelog-close', { bubbles: true }));
  };

  /* Drops everything loaded (the source changed); the answers still in flight are dropped too. */
  #reset = () => {
    this.#generation++;
    this.#entries.clear();
    this.#pending.clear();
    this.#missed.clear();
    this.#failed = false;
    this.#refresh();
  };

  /* Fills the line and, when open, the panel. */
  #refresh = () => {
    if (!this.#built) return;
    const T = this.#texts();
    const version = this.getAttribute('version') || '';
    this.#lineText.textContent = version ? `${versionText(T.version, version)} · ${T.whatsNew}` : T.whatsNew;
    // The dot's text is there only while the dot is: a hidden dot leaves nothing in the line's name.
    this.#dotText.textContent = this.#unseen ? T.dot : '';
    this.#dot.hidden = !this.#unseen;
    if (!this.#backdrop) return;
    this.#title.textContent = T.whatsNew;
    this.#closeButton.setAttribute('aria-label', T.close);
    this.#renderBody();
    this.#ensure();
  };

  /* Starts the loads the panel needs, each once: the English changelog, and the translation of the page's language if it has one. */
  #ensure = () => {
    this.#want('en');
    const lang = this.#translationLang();
    if (lang) this.#want(lang);
  };

  /* Loads one changelog; a load in flight is shared. A failed English load shows the message and Retry. A failed translation is
     silent: the English shows, and it is tried again the next time the panel opens. An answer for an old source is dropped. */
  #want = (lang) => {
    if (this.#entries.has(lang) || this.#pending.has(lang)) return;
    if (lang === 'en' ? this.#failed : this.#missed.has(lang)) return;
    const generation = this.#generation;
    const current = () => generation === this.#generation;
    this.#pending.set(lang, this.#fetchText(lang)
      .then((entries) => {
        if (current()) this.#entries.set(lang, entries);
      }, () => {
        if (!current()) return;
        if (lang === 'en') this.#failed = true;
        else this.#missed.add(lang);
      })
      .finally(() => {
        if (!current()) return;
        this.#pending.delete(lang);
        this.#renderBody();
      }));
  };

  /* The versions of one changelog: 'en' from src or load('en'), a translation from its own URL or load(lang). */
  #fetchText = async (lang) => {
    let markdown;
    if (this.#load) {
      markdown = await this.#load(lang);
    } else {
      const src = this.getAttribute('src');
      const url = lang === 'en' ? src : translationUrl(src, lang);
      if (!url) throw new Error('hub-changelog: no changelog (src or load)');
      const response = await fetch(url);
      if (!response.ok) throw new Error(`hub-changelog: HTTP ${response.status}`);
      markdown = await response.text();
    }
    return versionsOf(String(markdown ?? ''));
  };

  #renderBody = () => {
    if (!this.#body) return;
    const T = this.#texts();
    const body = this.#body;
    body.replaceChildren();
    if (this.#failed) {
      const message = el('p', 'hub-changelog-message', { role: 'alert' });
      message.textContent = T.failed;
      const retry = el('button', 'hub-changelog-btn', { type: 'button' });
      retry.textContent = T.retry;
      retry.addEventListener('click', () => { this.#failed = false; this.#renderBody(); this.#ensure(); });
      body.append(message, retry);
      return;
    }
    // The list waits for English and, when the page's language has a translation, for its answer (loaded or failed).
    const translationLang = this.#translationLang();
    const waiting = !this.#entries.has('en')
      || (translationLang !== null && !this.#entries.has(translationLang) && !this.#missed.has(translationLang));
    if (waiting) {
      const loading = el('p', 'hub-changelog-message', { role: 'status' });
      loading.textContent = T.loading;
      body.append(loading);
      return;
    }
    const lang = langOf(this.getAttribute('lang'), this.ownerDocument.documentElement.lang);
    const entries = this.#entries.get('en');
    const translated = translationLang !== null && this.#entries.has(translationLang) ? this.#entries.get(translationLang) : [];
    for (const entry of entries.slice(0, this.#shown)) {
      const translatedEntry = translated.find((candidate) => candidate.version === entry.version) ?? null;
      body.append(this.#versionNode(entry, translatedEntry, T, lang, translationLang));
    }
    if (entries.length > this.#shown) {
      const more = el('button', 'hub-changelog-btn', { type: 'button' });
      more.textContent = T.showOlder;
      more.addEventListener('click', () => {
        const first = this.#shown;
        this.#shown = entries.length;
        this.#renderBody();
        // The first version shown now is the first new one: focus moves there.
        body.querySelectorAll('.hub-changelog-heading')[first]?.focus();
      });
      body.append(more);
    }
  };

  #versionNode = (entry, translatedEntry, T, lang, translationLang) => {
    const article = el('article', 'hub-changelog-version');
    const heading = el('h3', 'hub-changelog-heading', { tabindex: '-1' });
    heading.textContent = versionText(T.version, entry.version);
    const date = el('time', 'hub-changelog-date', { datetime: entry.date });
    date.textContent = dateLabel(entry.date, lang);
    heading.append(' ', date);
    article.append(heading);
    for (const section of translatedSections(entry, translatedEntry)) {
      const tag = el('h4', `hub-changelog-tag hub-changelog-tag--${section.kind}`);
      tag.textContent = section.kind === 'new' ? T.new : T.fixed;
      const items = el('ul', 'hub-changelog-items', { lang: section.translated ? translationLang : 'en' });
      for (const text of section.items) {
        const item = el('li');
        item.textContent = text;
        items.append(item);
      }
      article.append(tag, items);
    }
    return article;
  };

  /* Escape closes; Tab and Shift+Tab stay inside the panel. Capture on the window: the page's own handlers never see the keys. */
  #onKey = (event) => {
    if (!this.#dialog) return;
    if (event.key === 'Escape' || event.key === 'Esc') {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = [...this.#dialog.querySelectorAll(FOCUSABLE)];
    if (!items.length) return;
    // The focus can be on a heading ("Show older versions" puts it there), which is not one of the items: look at the order in the
    // page, not at the first and the last item only.
    const active = this.ownerDocument.activeElement;
    const inside = this.#dialog.contains(active);
    const side = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
    if (inside && items.some((item) => item !== active && active.compareDocumentPosition(item) & side)) return;
    event.preventDefault();
    items[event.shiftKey ? items.length - 1 : 0].focus();
  };

  /* Focus that lands outside the panel while it is open comes back to its close button. */
  #onFocusIn = (event) => {
    if (this.#dialog && !this.#dialog.contains(event.target)) this.#closeButton?.focus();
  };
}
