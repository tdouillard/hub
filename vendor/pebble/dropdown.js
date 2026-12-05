/* Pebble dropdown: a rounded, neumorphic replacement for the list of a native <select>.

   The browser draws the list of a native <select> itself, so it cannot be rounded, themed or animated. Each enhanced
   <select> keeps living in the page (hidden, and still the source of truth: its value, its `change` event, forms,
   frameworks that bind to it, test tools). A button and a listbox are drawn on top of it.

   Plain JavaScript on purpose: no imports and no build step, so a site without a bundler can load this file as is
   (<script type="module">) after copying it from the package. Styles: pebble/src/css/dropdown.css (part of styles.css).

     import { initDropdowns } from "shared-style-lib/pebble";   // bundler
     initDropdowns();                                            // every <select class="pb-select">, now and later

   Options: { selector = "select.pb-select", variant = "well" | "raised", root = document }.
   The list is attached to <body> (or to the enclosing <dialog>, which sits in the top layer) and positioned with
   `position: fixed`, so no table, card or scroll container can clip it. Positions are set through the CSSOM
   (element.style.setProperty), which a strict Content-Security-Policy (no 'unsafe-inline' styles) allows. */

const CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const DEFAULT_SELECTOR = 'select.pb-select';
const MAX_LIST_HEIGHT = 288;

let counter = 0;
let current = null; // the open list: { select, button, list, options, active }
let started = false;

/* ---------- pure helpers (exported for tests) ---------- */

/* Next enabled index from `from`, going `step` (1 or -1). Stays at `from` when there is none. */
export function nextEnabled(disabled, from, step) {
  for (let i = from + step; i >= 0 && i < disabled.length; i += step) if (!disabled[i]) return i;
  return from;
}

/* Type-ahead: the next enabled option (after `active`, wrapping) whose label starts with `char`; -1 when none. */
export function typeAheadIndex(labels, disabled, active, char) {
  const wanted = String(char).toLowerCase();
  const n = labels.length;
  for (let k = 1; k <= n; k += 1) {
    const i = (active + k) % n;
    if (!disabled[i] && labels[i].trim().toLowerCase().startsWith(wanted)) return i;
  }
  return -1;
}

/* ---------- internals ---------- */

const labelOf = (select) => select.getAttribute('aria-label') || select.labels?.[0]?.textContent?.trim() || '';
const wrapOf = (select) => select.closest('.pb-dropdown');
const buttonOf = (select) => wrapOf(select)?.querySelector('.pb-dropdown__btn') ?? null;

/* Shows the selected option on the button; mirrors the disabled state and the accessible name. */
function sync(select) {
  const button = buttonOf(select);
  if (!button) return;
  const text = select.selectedOptions[0]?.textContent?.trim() ?? '';
  button.querySelector('.pb-dropdown__label').textContent = text;
  button.disabled = select.disabled;
  const name = labelOf(select);
  if (name) button.setAttribute('aria-label', `${name}: ${text}`);
}

/* Programmatic changes (select.value = …, a framework rebuilding the options) do not fire any event: watch for them. */
function watch(select) {
  for (const prop of ['value', 'selectedIndex']) {
    const base = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, prop);
    if (!base?.set) continue;
    Object.defineProperty(select, prop, {
      configurable: true,
      get() { return base.get.call(this); },
      set(v) { base.set.call(this, v); sync(this); },
    });
  }
  new MutationObserver(() => sync(select)).observe(select, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'selected', 'label'] });
}

export function enhanceDropdown(select, { variant = 'well' } = {}) {
  if (!select || select.dataset.pbEnhanced) return;
  select.dataset.pbEnhanced = '1';
  const wrap = document.createElement('span');
  wrap.className = `pb-dropdown${variant === 'raised' ? ' pb-dropdown--raised' : ''}`;
  select.before(wrap);
  wrap.append(select);
  select.classList.add('pb-select--native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'pb-dropdown__btn';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.innerHTML = `<span class="pb-dropdown__label"></span><span class="pb-dropdown__chevron">${CHEVRON}</span>`;
  wrap.append(button);
  watch(select);
  sync(select);
}

/* Re-reads every enhanced select under `root` (after setting values or labels from code). */
export function refreshDropdowns(root = document) {
  root.querySelectorAll('select[data-pb-enhanced]').forEach(sync);
}

function close({ focus = false } = {}) {
  if (!current) return;
  const { button, list } = current;
  list.remove();
  button.setAttribute('aria-expanded', 'false');
  button.removeAttribute('aria-activedescendant');
  button.removeAttribute('aria-controls');
  if (focus && button.isConnected) button.focus();
  current = null;
}

function setActive(index) {
  if (!current) return;
  const { options, button } = current;
  const i = Math.max(0, Math.min(options.length - 1, index));
  options.forEach((o, k) => o.el.classList.toggle('is-active', k === i));
  current.active = i;
  button.setAttribute('aria-activedescendant', options[i].el.id);
  options[i].el.scrollIntoView({ block: 'nearest' });
}

function choose(index) {
  if (!current) return;
  const { select, options } = current;
  const option = options[index];
  if (!option || option.disabled) return;
  const changed = select.value !== option.value;
  select.value = option.value;
  close({ focus: true });
  if (changed) {
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

/* Below the button by default; above it when there is not enough room below. Always inside the viewport. */
function place(button, list) {
  const rect = button.getBoundingClientRect();
  const gap = 6;
  const below = window.innerHeight - rect.bottom - gap - 8;
  const above = rect.top - gap - 8;
  const up = below < Math.min(list.scrollHeight, MAX_LIST_HEIGHT) && above > below;
  list.style.setProperty('min-width', `${Math.round(rect.width)}px`);
  list.style.setProperty('max-height', `${Math.round(Math.min(MAX_LIST_HEIGHT, Math.max(120, up ? above : below)))}px`);
  list.style.setProperty('left', `${Math.round(Math.max(8, Math.min(rect.left, window.innerWidth - list.offsetWidth - 8)))}px`);
  if (up) {
    list.style.setProperty('bottom', `${Math.round(window.innerHeight - rect.top + gap)}px`);
    list.classList.add('pb-dropdown__list--up');
  } else {
    list.style.setProperty('top', `${Math.round(rect.bottom + gap)}px`);
  }
}

function open(select) {
  const button = buttonOf(select);
  if (!button || button.disabled) return;
  if (current?.select === select) { close({ focus: true }); return; }
  close();

  const id = `pb-dd-${++counter}`;
  const list = document.createElement('ul');
  list.className = 'pb-dropdown__list';
  if (wrapOf(select).classList.contains('pb-dropdown--raised')) list.classList.add('pb-dropdown__list--raised');
  list.id = id;
  list.setAttribute('role', 'listbox');
  const name = labelOf(select);
  if (name) list.setAttribute('aria-label', name);
  const options = [...select.options].map((o, i) => {
    const el = document.createElement('li');
    el.id = `${id}-${i}`;
    el.className = 'pb-dropdown__opt';
    el.setAttribute('role', 'option');
    el.setAttribute('aria-selected', String(o.selected));
    if (o.disabled) el.setAttribute('aria-disabled', 'true');
    el.textContent = o.textContent;
    el.dataset.index = String(i);
    list.append(el);
    return { el, value: o.value, disabled: o.disabled };
  });
  /* A modal <dialog> lives in the top layer, above anything attached to <body>: the list must be inside it. */
  (select.closest('dialog') || document.body).append(list);
  button.setAttribute('aria-expanded', 'true');
  button.setAttribute('aria-controls', id);
  current = { select, button, list, options, active: 0 };
  place(button, list);
  const disabled = options.map((o) => o.disabled);
  const selected = Math.max(0, select.selectedIndex);
  setActive(disabled[selected] ? nextEnabled(disabled, selected, 1) : selected);
}

function onKeydown(event) {
  const button = event.target.closest?.('.pb-dropdown__btn');
  if (!button) return;
  const select = wrapOf(button).querySelector('select');
  const { key } = event;
  if (current?.button !== button) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) { event.preventDefault(); open(select); }
    return;
  }
  const disabled = current.options.map((o) => o.disabled);
  if (key === 'Escape') { event.preventDefault(); close({ focus: true }); }
  else if (key === 'Tab') close();
  else if (key === 'ArrowDown') { event.preventDefault(); setActive(nextEnabled(disabled, current.active, 1)); }
  else if (key === 'ArrowUp') { event.preventDefault(); setActive(nextEnabled(disabled, current.active, -1)); }
  else if (key === 'Home') { event.preventDefault(); setActive(nextEnabled(disabled, -1, 1)); }
  else if (key === 'End') { event.preventDefault(); setActive(nextEnabled(disabled, disabled.length, -1)); }
  else if (key === 'Enter' || key === ' ') { event.preventDefault(); choose(current.active); }
  else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const hit = typeAheadIndex(current.options.map((o) => o.el.textContent), disabled, current.active, key);
    if (hit >= 0) setActive(hit);
  }
}

function onClick(event) {
  const button = event.target.closest?.('.pb-dropdown__btn');
  if (button) { open(wrapOf(button).querySelector('select')); return; }
  const option = event.target.closest?.('.pb-dropdown__opt');
  if (option && current?.list.contains(option)) choose(Number(option.dataset.index));
}

function listen() {
  if (started) return;
  started = true;
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKeydown);
  /* Hovering moves the highlight; a press outside closes the list; scrolling or resizing would misplace it. */
  document.addEventListener('pointermove', (e) => {
    const option = e.target.closest?.('.pb-dropdown__opt');
    if (option && current?.list.contains(option) && option.getAttribute('aria-disabled') !== 'true') setActive(Number(option.dataset.index));
  });
  document.addEventListener('pointerdown', (e) => {
    if (current && !e.target.closest?.('.pb-dropdown__list') && !e.target.closest?.('.pb-dropdown__btn')) close();
  });
  window.addEventListener('resize', () => close());
  window.addEventListener('scroll', (e) => { if (current && !current.list.contains(e.target)) close(); }, true);
}

/* Enhances every matching <select> under `root`, and every one added later (pages that redraw their markup). */
export function initDropdowns({ selector = DEFAULT_SELECTOR, variant = 'well', root = document } = {}) {
  listen();
  const enhance = (el) => enhanceDropdown(el, { variant });
  root.querySelectorAll(selector).forEach(enhance);
  const observer = new MutationObserver((records) => {
    if (current && !current.select.isConnected) close();
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        if (node.matches?.(selector)) enhance(node);
        node.querySelectorAll?.(selector).forEach(enhance);
      });
    }
  });
  observer.observe(root === document ? document.body : root, { childList: true, subtree: true });
  return () => observer.disconnect();
}
