/* <hub-profile-menu>: the account menu of an app, in the Pebble popover style (pb-menu-wrap, pb-menu, pb-btn).
   Light DOM, no shadow root. Everything it shows is set with textContent: no data is ever parsed as HTML.

   Properties (set from JavaScript):
     auth    the object from createAuth() (kit/auth.js): who is signed in, hubUrl, accountUrl(), signIn(), signOut()
     labels  { menu, signedInAs, notSignedIn, openHub, account, language, signIn, signOut }: strings from the host app's
             translations; the English defaults fill what is missing.
   Attributes:
     settings-label  when set, an item with this text is shown; clicking it fires `hub-settings` (the app's own Settings).
   Events (bubbling, from the element): hub-signin, hub-signout, hub-language ({ lang }), hub-settings, hub-error ({ error }).
   Keyboard: the avatar opens and closes the menu (Enter or Space); Escape closes it and returns focus to the avatar; a click
   or a focus outside closes it too. The trigger carries aria-haspopup and aria-expanded. */
import { getLang, LANGS, onPrefsChange, setLang } from '../prefs.js';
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
    this.#unsubscribe = onPrefsChange(() => this.#syncLanguage());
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

  #syncLanguage() {
    if (this.#select) this.#select.value = getLang();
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

    const settingsLabel = this.getAttribute('settings-label');
    const actions = el('div', 'pb-menu__section');
    if (settingsLabel) {
      const settings = el('button', 'pb-btn pb-btn--ghost', { type: 'button' });
      settings.textContent = settingsLabel;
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
