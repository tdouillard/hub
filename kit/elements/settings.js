/* <hub-settings>: the settings page of an app. Light DOM, no shadow root, Pebble classes pb-settings*. Text is set with
   textContent only.

   The page lists, in order: an Account section (built in, unless config.account is 'none'), a Preferences section (built
   in, unless config.preferences is false: the language and theme shared by all apps), then the app's own sections from the
   schema (see settings-schema.js). The side nav lists the sections; on a narrow screen it is a row of tabs.

   Properties (set from JavaScript):
     auth     the object from createAuth() (kit/auth.js), or null
     config   the page's schema: { appId, title?, subtitle?, account?, preferences?, store?, sections } (normalizeSchema)
     client   the kit SupabaseClient, needed when config.store is 'account'
     labels   overrides of the strings, by translation key, e.g. { 'settings.title': 'Réglages' }
     storage  the storage of the 'device' store (tests; defaults to localStorage)
   Attributes:
     hash-nav  when set, '#settings/<section id>' opens that section on load, and the tabs keep the hash up to date.
   Events (bubbling, from the element): hub-settings-change ({ key, value, values }), hub-settings-error ({ key, error }),
   hub-language ({ lang }), hub-theme ({ theme }), hub-error ({ error }).

   An app section is { id, title, icon, hint, danger, fields } (fields rendered by the kit), or with render(container, ctx)
   where ctx = { lang, t(label), values, set(key, value), auth, element }. ctx.values is a copy taken at render time; use the
   hub-settings-change event to follow later changes. set() saves like a field and resolves true when saved, false when the
   value was refused or could not be saved. A render function may return a cleanup function. */
import { kitText, resolveLabel } from '../i18n.js';
import { coerceValue, mergeDefaults, normalizeSchema, storeFor, validateField } from '../settings-schema.js';
import { getLang, getTheme, LANGS, onPrefsChange, setLang, setTheme, THEMES } from '../prefs.js';
import { initialsOf } from './profile-menu.js';

const Base = globalThis.HTMLElement ?? class {};

const LANG_NAMES = { en: 'English', fr: 'Français', de: 'Deutsch' };
const SAVED_MS = 1500;
const FAILED_MS = 4000;
const PROPS = ['auth', 'labels', 'client', 'storage', 'config'];
let instances = 0;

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

/* The id of the input of a field, unique on the page: 'hub-settings-<app>-<key>'. Characters outside [A-Za-z0-9_-] are
   replaced by '-' so the id is always valid. */
export function fieldInputId(appId, key) {
  return `hub-settings-${appId}-${String(key).replace(/[^A-Za-z0-9_-]/g, '-')}`;
}

/* The id of a section's element: 'hub-settings-<section id>'. */
export function sectionDomId(id) {
  return `hub-settings-${id}`;
}

/* The built-in sections the schema enables, in page order: { id, icon, title, hint, danger, source: null }. */
function builtInSections(schema, labels, lang) {
  const sections = [];
  if (schema.account !== 'none') {
    sections.push({
      id: 'account',
      icon: '👤',
      title: kitText('settings.account', lang, {}, labels),
      hint: kitText('settings.accountHint', lang, {}, labels),
      danger: false,
      source: null,
    });
  }
  if (schema.preferences !== false) {
    sections.push({
      id: 'preferences',
      icon: '⚙️',
      title: kitText('settings.preferences', lang, {}, labels),
      hint: kitText('settings.preferencesHint', lang, {}, labels),
      danger: false,
      source: null,
    });
  }
  return sections;
}

/* Every section of the page, built-in first, with its labels in `lang`. */
function describeSections(schema, labels, lang) {
  const app = (schema.sections ?? []).map((section) => ({
    id: section.id,
    icon: section.icon || '',
    title: resolveLabel(section.title, lang) || section.id,
    hint: resolveLabel(section.hint, lang),
    danger: Boolean(section.danger),
    source: section,
  }));
  const builtIn = builtInSections(schema, labels, lang);
  if (schema.preferences !== 'after') return [...builtIn, ...app];
  // Preferences after the app's own sections, but danger sections stay last.
  const prefs = builtIn.filter((section) => section.id === 'preferences');
  const first = builtIn.filter((section) => section.id !== 'preferences');
  return [...first, ...app.filter((s) => !s.danger), ...prefs, ...app.filter((s) => s.danger)];
}

/* The side nav of a page: [{ id, text, danger }] in page order, built-in sections included when enabled. */
export function navItems(schema, labels = {}, lang = getLang()) {
  if (!schema) return [];
  return describeSections(schema, labels, lang).map((section) => ({
    id: section.id,
    text: [section.icon, section.title].filter(Boolean).join(' '),
    danger: section.danger,
  }));
}

export class HubSettings extends Base {
  #uid = ++instances;
  #auth = null;
  #labels = {};
  #client = null;
  #storage = undefined;
  #rawConfig = null;
  #schema = null;
  #store = null;
  #values = {};
  #ready = false;
  #configError = '';
  #token = 0;
  #active = null;
  #pendingShow = null;
  #controls = new Map();
  #cleanups = [];
  #toastEl = null;
  #toastTimer = 0;
  #unsubscribe = null;

  set auth(value) { this.#auth = value; this.#render(); }
  get auth() { return this.#auth; }
  set labels(value) { this.#labels = stringsOnly(value); this.#render(); }
  get labels() { return this.#labels; }
  set client(value) { this.#client = value ?? null; this.#prepare(); }
  get client() { return this.#client; }
  set storage(value) { this.#storage = value; this.#prepare(); }
  get storage() { return this.#storage; }
  set config(value) { this.#rawConfig = value; this.#prepare(); }
  get config() { return this.#rawConfig; }
  get schema() { return this.#schema; }
  get values() { return { ...this.#values }; }

  connectedCallback() {
    // Properties set before the element was upgraded sit on the instance and would hide the setters.
    for (const key of PROPS) {
      if (Object.prototype.hasOwnProperty.call(this, key)) {
        const value = this[key];
        delete this[key];
        this[key] = value;
      }
    }
    if (this.hasAttribute('hash-nav')) {
      const match = /^#settings\/(.+)$/.exec(globalThis.location?.hash ?? '');
      if (match) {
        this.#active = match[1];
        this.#pendingShow = match[1];
      }
    }
    this.#unsubscribe = onPrefsChange(() => this.#render());
    this.#render();
  }

  disconnectedCallback() {
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    this.#runCleanups();
    clearTimeout(this.#toastTimer);
  }

  /* Opens a section: marks its tab as current and scrolls to it. Returns false when the page has no such section. */
  show(sectionId) {
    const tabs = [...this.querySelectorAll('.pb-settings__nav [data-section-id]')];
    if (!tabs.some((tab) => tab.dataset.sectionId === sectionId)) return false;
    this.#active = sectionId;
    for (const tab of tabs) {
      if (tab.dataset.sectionId === sectionId) tab.setAttribute('aria-current', 'true');
      else tab.removeAttribute('aria-current');
    }
    const panel = [...this.querySelectorAll('.pb-settings__section')].find((node) => node.id === sectionDomId(sectionId));
    panel?.scrollIntoView?.({ block: 'start' });
    return true;
  }

  /* Loads the values of the current config and renders the page once they are in. */
  async #prepare() {
    const token = ++this.#token;
    this.#ready = false;
    this.#schema = null;
    this.#store = null;
    this.#values = {};
    this.#configError = '';
    if (!this.#rawConfig) {
      this.#render();
      return;
    }
    let schema;
    let store;
    try {
      schema = normalizeSchema(this.#rawConfig);
      store = storeFor(schema, { client: this.#client, storage: this.#storage });
    } catch (error) {
      console.error('<hub-settings>: the config is not valid.', error);
      this.#configError = error?.message || 'The settings config is not valid.';
      this.#render();
      return;
    }
    let stored = null;
    try {
      stored = await store.load();
    } catch (error) {
      console.error('<hub-settings>: the settings could not be loaded.', error);
    }
    if (token !== this.#token) return;
    this.#schema = schema;
    this.#store = store;
    this.#values = mergeDefaults(schema, stored);
    this.#ready = true;
    this.#render();
  }

  #render() {
    if (!this.isConnected) return;
    if (this.#configError) {
      this.#runCleanups();
      const error = el('p', 'pb-setting__error', { role: 'alert' });
      error.textContent = this.#configError;
      this.replaceChildren(error);
      return;
    }
    if (!this.#ready) {
      this.#runCleanups();
      this.replaceChildren();
      return;
    }

    // Keep what the user is doing: the focused control, the scroll position and the open section.
    const focusKey = this.#focusedKey();
    const scroll = globalThis.scrollY ?? 0;
    this.#runCleanups();
    this.#controls.clear();

    const lang = getLang();
    const schema = this.#schema;
    const sections = describeSections(schema, this.#labels, lang);
    if (!sections.some((section) => section.id === this.#active)) this.#active = sections[0]?.id ?? null;

    const head = el('div', 'pb-settings__head');
    const title = el('h1', 'pb-settings__title');
    title.textContent = resolveLabel(schema.title, lang) || kitText('settings.title', lang, {}, this.#labels);
    const subtitle = el('p', 'pb-settings__subtitle');
    subtitle.textContent = resolveLabel(schema.subtitle, lang) || kitText('settings.subtitle', lang, {}, this.#labels);
    head.append(title, subtitle);

    const nav = el('nav', 'pb-settings__nav', { 'aria-label': kitText('settings.sections', lang, {}, this.#labels) });
    const panels = el('div', 'pb-settings__panels');
    for (const section of sections) {
      nav.append(this.#tab(section));
      panels.append(this.#panel(section, lang));
    }

    this.#toastEl = el('div', 'pb-settings__toast', { role: 'status', hidden: true });
    const root = el('div', 'pb-settings');
    root.append(head, nav, panels, this.#toastEl);
    this.replaceChildren(root);

    if (focusKey) {
      [...root.querySelectorAll('[data-focus-key]')].find((node) => node.dataset.focusKey === focusKey)?.focus();
    }
    if (scroll) globalThis.scrollTo?.(globalThis.scrollX ?? 0, scroll);
    if (this.#pendingShow) {
      const id = this.#pendingShow;
      this.#pendingShow = null;
      this.show(id);
    }
  }

  #focusedKey() {
    const active = globalThis.document?.activeElement;
    return active && this.contains(active) ? active.dataset.focusKey ?? null : null;
  }

  #runCleanups() {
    const list = this.#cleanups;
    this.#cleanups = [];
    for (const cleanup of list) {
      try {
        cleanup();
      } catch (error) {
        console.error('<hub-settings>: a section failed to clean up.', error);
      }
    }
  }

  #emit(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
  }

  #tab(section) {
    const id = section.id;
    const tab = el('button', section.danger ? 'pb-settings__tab pb-settings__tab--danger' : 'pb-settings__tab', {
      type: 'button',
      'data-section-id': id,
      'data-focus-key': `tab:${id}`,
      'aria-current': this.#active === id ? 'true' : false,
    });
    tab.textContent = [section.icon, section.title].filter(Boolean).join(' ');
    tab.addEventListener('click', () => {
      this.show(id);
      if (this.hasAttribute('hash-nav')) globalThis.history?.replaceState?.(null, '', `#settings/${id}`);
    });
    return tab;
  }

  #panel(section, lang) {
    const domId = sectionDomId(section.id);
    const titleId = `${domId}-title`;
    const panel = el('section', section.danger ? 'pb-settings__section pb-settings__section--danger' : 'pb-settings__section', {
      id: domId,
      'aria-labelledby': titleId,
    });
    const heading = el('h2', 'pb-settings__section-title', { id: titleId });
    heading.textContent = section.title;
    panel.append(heading);
    if (section.hint) {
      const hint = el('p', 'pb-settings__section-hint');
      hint.textContent = section.hint;
      panel.append(hint);
    }
    const body = el('div');
    panel.append(body);
    if (section.source) this.#buildAppSection(section.source, body, lang);
    else if (section.id === 'account') this.#buildAccount(body, lang);
    else this.#buildPreferences(body, lang);
    return panel;
  }

  #buildAccount(body, lang) {
    const L = this.#labels;
    const auth = this.#auth;
    const wrap = el('div', 'pb-settings__account');
    if (!auth?.signedIn) {
      const text = el('p');
      text.textContent = kitText('settings.notSignedIn', lang, {}, L);
      wrap.append(text);
      if (auth) {
        const into = el('button', 'pb-btn pb-btn--primary', { type: 'button' });
        into.textContent = kitText('settings.signIn', lang, {}, L);
        into.addEventListener('click', () => {
          Promise.resolve().then(() => auth.signIn()).catch((error) => this.#emit('hub-error', { error }));
        });
        wrap.append(into);
      }
      body.append(wrap);
      return;
    }

    const name = auth.displayName || '';
    const avatar = el('span', 'pb-settings__avatar', { 'aria-hidden': 'true' });
    avatar.textContent = initialsOf(name);
    const info = el('div');
    const who = el('strong');
    who.textContent = name;
    const mail = el('span', 'pb-setting__hint');
    mail.textContent = auth.email || '';
    info.append(who, mail);

    const actions = el('div', 'pb-btn-row');
    const manage = el('a', 'pb-btn', { href: auth.accountUrl() });
    manage.textContent = kitText('settings.manageOnHub', lang, {}, L);
    const out = el('button', 'pb-btn pb-btn--ghost', { type: 'button' });
    out.textContent = kitText('settings.signOut', lang, {}, L);
    out.addEventListener('click', async () => {
      try {
        await auth.signOut();
      } catch (error) {
        this.#emit('hub-error', { error });
      }
      this.#render();
    });
    actions.append(manage, out);
    wrap.append(avatar, info, actions);
    body.append(wrap);
  }

  #buildPreferences(body, lang) {
    const L = this.#labels;
    const langItems = LANGS.map((code) => ({ value: code, label: LANG_NAMES[code], key: `lang:${code}` }));
    body.append(this.#prefRow({
      labelText: kitText('settings.language', lang, {}, L),
      labelId: `hub-settings-${this.#uid}-lang-label`,
      items: langItems,
      current: getLang(),
      onPick: (code) => this.#emit('hub-language', { lang: setLang(code) }),
    }));
    const themeItems = THEMES.map((theme) => ({
      value: theme,
      label: kitText(`settings.${theme}`, lang, {}, L),
      key: `theme:${theme}`,
    }));
    body.append(this.#prefRow({
      labelText: kitText('settings.theme', lang, {}, L),
      labelId: `hub-settings-${this.#uid}-theme-label`,
      items: themeItems,
      current: getTheme(),
      onPick: (theme) => this.#emit('hub-theme', { theme: setTheme(theme) }),
    }));
  }

  /* One row of the preferences: a label and a segmented control. */
  #prefRow({ labelText, labelId, items, current, onPick }) {
    const row = el('div', 'pb-setting');
    const text = el('div');
    const label = el('span', 'pb-setting__label', { id: labelId });
    label.textContent = labelText;
    text.append(label);
    const group = el('div', 'pb-seg', { role: 'group', 'aria-labelledby': labelId });
    for (const item of items) {
      const button = el('button', '', { type: 'button', 'aria-pressed': String(item.value === current), 'data-focus-key': item.key });
      button.textContent = item.label;
      button.addEventListener('click', () => onPick(item.value));
      group.append(button);
    }
    const side = el('div', 'pb-setting__control');
    side.append(group);
    row.append(text, side);
    return row;
  }

  #buildAppSection(section, body, lang) {
    for (const field of section.fields ?? []) body.append(this.#fieldRow(field, lang));
    if (typeof section.render !== 'function') return;
    const ctx = {
      lang,
      t: (label) => resolveLabel(label, lang),
      values: { ...this.#values },
      set: (key, value) => this.#setByKey(key, value),
      auth: this.#auth,
      element: this,
    };
    try {
      const cleanup = section.render(body, ctx);
      if (typeof cleanup === 'function') this.#cleanups.push(cleanup);
    } catch (error) {
      console.error(`<hub-settings>: the section "${section.id}" could not be rendered.`, error);
    }
  }

  async #setByKey(key, value) {
    const field = this.#fieldByKey(key);
    if (!field) throw new TypeError(`Unknown setting "${key}".`);
    const result = await this.#saveField(field, value);
    return result.ok;
  }

  #fieldByKey(key) {
    for (const section of this.#schema?.sections ?? []) {
      for (const field of section.fields ?? []) {
        if (field.key === key) return field;
      }
    }
    return null;
  }

  /* The one save path: validate the raw value, then store it and tell the page. Errors show next to the control. */
  async #saveField(field, raw) {
    const lang = getLang();
    const error = validateField(field, raw, { ...this.#values });
    if (error) {
      const message = 'label' in error
        ? resolveLabel(error.label, lang)
        : kitText(error.key, lang, error.vars ?? {}, this.#labels);
      this.#showError(field.key, message || kitText('settings.invalid', lang, {}, this.#labels));
      return { ok: false, error };
    }
    this.#showError(field.key, '');

    const value = coerceValue(field, raw);
    const next = { ...this.#values, [field.key]: value };
    try {
      await this.#store.save({ ...next });
    } catch (cause) {
      console.error('<hub-settings>: the settings could not be saved.', cause);
      this.#controls.get(field.key)?.set(this.#values[field.key]);
      this.#toast(kitText('settings.saveFailed', lang, {}, this.#labels), FAILED_MS);
      this.#emit('hub-settings-error', { key: field.key, error: cause });
      return { ok: false, error: cause };
    }
    this.#values = next;
    this.#controls.get(field.key)?.set(value);
    this.#toast(kitText('settings.saved', lang, {}, this.#labels), SAVED_MS);
    this.#emit('hub-settings-change', { key: field.key, value, values: { ...next } });
    return { ok: true, value };
  }

  #showError(key, message) {
    const entry = this.#controls.get(key);
    if (!entry) return;
    entry.error.textContent = message;
    entry.error.hidden = !message;
    if (message) entry.target.setAttribute('aria-invalid', 'true');
    else entry.target.removeAttribute('aria-invalid');
  }

  #toast(message, ms) {
    const node = this.#toastEl;
    if (!node) return;
    node.textContent = message;
    node.hidden = false;
    clearTimeout(this.#toastTimer);
    this.#toastTimer = setTimeout(() => { node.hidden = true; }, ms);
  }

  /* One row of an app section: label and hint on the left, the control and its error on the right. */
  #fieldRow(field, lang) {
    const inputId = fieldInputId(this.#schema.appId, field.key);
    const labelId = `${inputId}-label`;
    const errorId = `${inputId}-error`;
    const value = this.#values[field.key];
    const row = el('div', 'pb-setting');
    const text = el('div');
    const single = field.type !== 'segmented';
    const labelEl = single
      ? el('label', 'pb-setting__label', { id: labelId, for: inputId })
      : el('span', 'pb-setting__label', { id: labelId });
    labelEl.textContent = resolveLabel(field.label, lang) || field.key;
    text.append(labelEl);

    const describedBy = [];
    const hintText = resolveLabel(field.hint, lang);
    if (hintText) {
      const hint = el('p', 'pb-setting__hint', { id: `${inputId}-hint` });
      hint.textContent = hintText;
      text.append(hint);
      describedBy.push(`${inputId}-hint`);
    }
    describedBy.push(errorId);

    const error = el('p', 'pb-setting__error', { id: errorId, role: 'alert' });
    error.hidden = true;
    const control = this.#control(field, inputId, labelId, value, lang);
    control.target.setAttribute('aria-describedby', describedBy.join(' '));
    if (field.required && single) control.target.setAttribute('aria-required', 'true');
    this.#controls.set(field.key, { target: control.target, error, set: control.set });

    const stack = el('div');
    stack.append(control.node, error);
    const side = el('div', 'pb-setting__control');
    side.append(stack);
    row.append(text, side);
    return row;
  }

  /* The input of a field: { node (what is shown), target (what takes the focus), set(value) }. */
  #control(field, inputId, labelId, value, lang) {
    switch (field.type) {
      case 'toggle': {
        const input = el('input', '', { type: 'checkbox', role: 'switch', id: inputId });
        input.checked = value === true;
        input.addEventListener('change', () => { void this.#saveField(field, input.checked); });
        const node = el('label', 'pb-switch');
        node.append(input, el('span', 'pb-switch__track'));
        return { node, target: input, set: (next) => { input.checked = next === true; } };
      }
      case 'select': {
        const select = el('select', 'pb-select', { id: inputId });
        for (const option of field.options) {
          const node = el('option', '', { value: String(option.value) });
          node.textContent = resolveLabel(option.label, lang) || String(option.value);
          select.append(node);
        }
        select.value = String(value);
        select.addEventListener('change', () => {
          const picked = field.options.find((option) => String(option.value) === select.value);
          void this.#saveField(field, picked ? picked.value : select.value);
        });
        return { node: select, target: select, set: (next) => { select.value = String(next); } };
      }
      case 'segmented': {
        const group = el('div', 'pb-seg', { role: 'group', 'aria-labelledby': labelId });
        const buttons = field.options.map((option) => {
          const button = el('button', '', { type: 'button', 'aria-pressed': String(option.value === value) });
          button.textContent = resolveLabel(option.label, lang) || String(option.value);
          button.addEventListener('click', () => { void this.#saveField(field, option.value); });
          return button;
        });
        group.append(...buttons);
        const set = (next) => {
          buttons.forEach((button, index) => {
            button.setAttribute('aria-pressed', String(field.options[index].value === next));
          });
        };
        return { node: group, target: group, set };
      }
      default: {
        // number, text and color: the value is saved when the input commits (change: blur or Enter).
        const input = el('input', field.type === 'color' ? '' : 'pb-input', {
          id: inputId,
          type: field.type,
          min: field.min,
          max: field.max,
          step: field.step,
          maxlength: field.type === 'text' ? field.maxLength : undefined,
        });
        const paint = (next) => { input.value = next === undefined || next === null ? '' : String(next); };
        paint(value);
        input.addEventListener('change', () => {
          const raw = field.type === 'number' && input.value === '' ? null : input.value;
          void this.#saveField(field, raw);
        });
        return { node: input, target: input, set: paint };
      }
    }
  }
}
