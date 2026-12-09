/* <hub-profile-menu>: the account menu of an app, in the Pebble popover style (pb-menu-wrap, pb-menu, pb-btn).
   Light DOM, no shadow root. Everything it shows is set with textContent: no data is ever parsed as HTML.
   The menu lists: who is signed in, the language and theme switches (shared by all apps), the links to the Hub and to the
   account page, the app's Settings item, and sign in or sign out.

   Properties (set from JavaScript):
     auth    the object from createAuth() (kit/auth.js): who is signed in, hubUrl, accountUrl(), signIn(), signOut()
     labels  { menu, signedInAs, notSignedIn, openHub, account, language, theme, light, dark, settings, signIn, signOut }:
             strings from the host app's translations; the English defaults fill what is missing.
   Attributes:
     settings-label  the text of the app's Settings item (default: labels.settings, "Settings").
     no-settings     when set, the Settings item is not shown.
   Events (bubbling, from the element): hub-signin, hub-signout, hub-language ({ lang }), hub-theme ({ theme }),
   hub-settings (clicking the Settings item), hub-error ({ error }).
   Keyboard: the avatar opens and closes the menu (Enter or Space); Escape closes it and returns focus to the avatar; a click
   or a focus outside closes it too. The trigger carries aria-haspopup and aria-expanded. */
import { getLang, getTheme, LANGS, onPrefsChange, setLang, setTheme, THEMES } from '../prefs.js';
import { DEFAULT_HUB_URL } from '../oauth.js';

const Base = globalThis.HTMLElement ?? class {};

export const DEFAULT_LABELS = Object.freeze({
  menu: 'Account menu',
  signedInAs: 'Signed in as',
  notSignedIn: 'Not signed in',
  openHub: 'Open Hub',
  account: 'Account',
  language: 'Language',
  signIn: 'Sign in',
  signOut: 'Sign out',
  theme: 'Theme',
  light: 'Light',
  dark: 'Dark',
  settings: 'Settings',
});

const LANG_NAMES = { en: 'English', fr: 'Français', de: 'Deutsch' };

const stringsOnly = (value) => Object.fromEntries(
  Object.entries(value && typeof value === 'object' ? value : {}).filter(([, text]) => typeof text === 'string'),
);

/* The labels to use: the host's strings where given, English otherwise. */
export function labelsWithDefaults(labels) {
  return { ...DEFAULT_LABELS, ...stringsOnly(labels) };
}

/* Up to two letters for a name: "Ada Lovelace" gives "AL", "alice" gives "AL", "" gives "?". */
export function initialsOf(name) {
  const words = String(name ?? '').trim().split(/[\s._@-]+/).filter(Boolean);
  if (words.length === 0) return '?';
  const letters = words.length === 1 ? [...words[0]].slice(0, 2) : [...words[0]].slice(0, 1).concat([...words[words.length - 1]].slice(0, 1));
  return letters.join('').toUpperCase();
}

function el(tag, className = '', attrs = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    node.setAttribute(name, value === true ? '' : String(value));
  }
  return node;
}

let menuCount = 0;

export class HubProfileMenu extends Base {
  #auth = null;
  #labels = labelsWithDefaults();
  #open = false;
  #menuId = `hub-profile-menu-${++menuCount}`;
  #trigger = null;
  #menu = null;
  #select = null;
  #themeButtons = [];
  #unsubscribe = null;

  set auth(value) { this.#auth = value; this.#render(); }
  get auth() { return this.#auth; }
  set labels(value) { this.#labels = labelsWithDefaults(value); this.#render(); }
  get labels() { return this.#labels; }
  get open() { return this.#open; }

  connectedCallback() {
    // Properties set before the element was upgraded sit on the instance and would hide the setters.
    for (const key of ['auth', 'labels']) {
      if (Object.prototype.hasOwnProperty.call(this, key)) {
        const value = this[key];
        delete this[key];
        this[key] = value;
      }
    }
    this.addEventListener('keydown', this.#onKeydown);
    this.addEventListener('focusout', this.#onFocusOut);
    document.addEventListener('click', this.#onDocumentClick);
    this.#unsubscribe = onPrefsChange(() => this.#syncPrefs());
    this.#render();
  }

  disconnectedCallback() {
    this.removeEventListener('keydown', this.#onKeydown);
    this.removeEventListener('focusout', this.#onFocusOut);
    document.removeEventListener('click', this.#onDocumentClick);
    this.#unsubscribe?.();
    this.#unsubscribe = null;
  }

  #onKeydown = (event) => {
    if (event.key === 'Escape' && this.#open) {
      this.#setOpen(false);
      this.#trigger?.focus();
    }
  };

  #onFocusOut = (event) => {
    if (this.#open && !this.contains(event.relatedTarget)) this.#setOpen(false);
  };

  #onDocumentClick = (event) => {
    if (this.#open && !this.contains(event.target)) this.#setOpen(false);
  };

  #setOpen(open) {
    this.#open = open;
    this.#trigger?.setAttribute('aria-expanded', String(open));
    if (this.#menu) this.#menu.hidden = !open;
  }

  /* Shows the language and theme in effect, whichever control or page changed them. */
  #syncPrefs() {
    if (this.#select) this.#select.value = getLang();
    const theme = getTheme();
    for (const button of this.#themeButtons) button.setAttribute('aria-pressed', String(button.dataset.theme === theme));
  }

  #emit(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
  }

  #render() {
    if (!this.isConnected) return;
    const auth = this.#auth;
    if (!auth) { this.replaceChildren(); return; }
    const L = this.#labels;
    const signedIn = Boolean(auth.signedIn);
    const name = signedIn ? auth.displayName || '' : '';
    const email = signedIn ? auth.email || '' : '';

    this.#trigger = el('button', 'pb-btn pb-btn--round hub-profile-menu__avatar', {
      type: 'button',
      'aria-haspopup': 'true',
      'aria-expanded': String(this.#open),
      'aria-controls': this.#menuId,
      'aria-label': L.menu,
      title: signedIn ? name : L.notSignedIn,
    });
    this.#trigger.textContent = signedIn ? initialsOf(name) : '?';
    this.#trigger.addEventListener('click', () => this.#setOpen(!this.#open));

    this.#menu = el('div', 'pb-menu', { id: this.#menuId, hidden: !this.#open });
    const items = [];

    if (signedIn) {
      const who = el('div', 'pb-menu__who');
      const label = el('span', 'pb-menu__who-label');
      label.textContent = L.signedInAs;
      const value = el('span', 'pb-menu__who-value');
      value.textContent = name;
      who.append(label, value);
      if (email) {
        const mail = el('span', 'pb-menu__who-email');
        mail.textContent = email;
        who.append(mail);
      }
      items.push(who);
    }

    const langId = `${this.#menuId}-lang`;
    const langLabel = el('span', 'pb-menu__label', { id: langId });
    langLabel.textContent = L.language;
    this.#select = el('select', 'pb-select', { 'aria-labelledby': langId });
    for (const lang of LANGS) {
      const option = el('option', '', { value: lang });
      option.textContent = LANG_NAMES[lang];
      this.#select.append(option);
    }
    this.#select.value = getLang();
    this.#select.addEventListener('change', () => {
      const lang = setLang(this.#select.value);
      this.#emit('hub-language', { lang });
    });
    const group = el('div', 'pb-menu__group', { role: 'group', 'aria-labelledby': langId });
    group.append(langLabel, this.#select);
    items.push(group);

    const themeId = `${this.#menuId}-theme`;
    const themeLabel = el('span', 'pb-menu__label', { id: themeId });
    themeLabel.textContent = L.theme;
    const current = getTheme();
    const seg = el('div', 'pb-seg', { role: 'group', 'aria-labelledby': themeId });
    this.#themeButtons = THEMES.map((theme) => {
      const button = el('button', '', { type: 'button', 'data-theme': theme, 'aria-pressed': String(theme === current) });
      button.textContent = L[theme];
      button.addEventListener('click', () => this.#emit('hub-theme', { theme: setTheme(theme) }));
      return button;
    });
    seg.append(...this.#themeButtons);
    const themeGroup = el('div', 'pb-menu__group', { role: 'group', 'aria-labelledby': themeId });
    themeGroup.append(themeLabel, seg);
    items.push(themeGroup);

    const links = el('div', 'pb-menu__section');
    const hub = el('a', 'pb-btn pb-btn--ghost', { href: auth.hubUrl || DEFAULT_HUB_URL });
    hub.textContent = L.openHub;
    links.append(hub);
    if (signedIn) {
      const account = el('a', 'pb-btn pb-btn--ghost', { href: auth.accountUrl() });
      account.textContent = L.account;
      links.append(account);
    }
    items.push(links);

    const actions = el('div', 'pb-menu__section');
    if (!this.hasAttribute('no-settings')) {
      const settings = el('button', 'pb-btn pb-btn--ghost', { type: 'button' });
      settings.textContent = this.getAttribute('settings-label') || L.settings;
      settings.addEventListener('click', () => {
        this.#setOpen(false);
        this.#emit('hub-settings', {});
      });
      actions.append(settings);
    }
    if (signedIn) {
      const out = el('button', 'pb-btn pb-btn--ghost', { type: 'button' });
      out.textContent = L.signOut;
      out.addEventListener('click', async () => {
        await auth.signOut();
        this.#setOpen(false);
        this.#emit('hub-signout', {});
        this.#render();
        this.#trigger?.focus();
      });
      actions.append(out);
    } else if (auth.ssoEnabled) {
      const into = el('button', 'pb-btn pb-btn--primary', { type: 'button' });
      into.textContent = L.signIn;
      into.addEventListener('click', () => {
        this.#emit('hub-signin', {});
        auth.signIn().catch((error) => this.#emit('hub-error', { error }));
      });
      actions.append(into);
    }
    items.push(actions);

    this.#menu.replaceChildren(...items);
    const wrap = el('div', 'pb-menu-wrap');
    wrap.append(this.#trigger, this.#menu);
    this.replaceChildren(wrap);
  }
}
