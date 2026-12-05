/* Pebble dropdown: a rounded, neumorphic replacement for the list of a native <select>.

   The browser draws the list of a native <select> itself, so it cannot be rounded, themed or animated. Each enhanced
   <select> stays exactly where it is (hidden, and still the source of truth: its value, its `change` event, forms,
   frameworks that bind to it, test tools); a button is inserted right after it and a listbox is drawn on demand.
   Nothing is moved or wrapped, so frameworks that own the DOM (React, Vue, Alpine) keep working when they add, move
   or remove the select: the button follows.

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
const buttonFor = new WeakMap(); // select -> its button
const selectFor = new WeakMap(); // button -> its select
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

/* The accessible name: aria-label, else the text of the <label>, leaving out the control itself when the label wraps it
   (a wrapping label's textContent would otherwise include every option). */
function labelOf(select) {
  const own = select.getAttribute('aria-label');
  if (own) return own;
  const label = select.labels?.[0];
  if (!label) return '';
  const copy = label.cloneNode(true);
  copy.querySelectorAll('select, .pb-dropdown').forEach((el) => el.remove());
  return copy.textContent.replace(/\s+/g, ' ').trim();
}
const buttonOf = (select) => buttonFor.get(select) ?? null;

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

/* Frameworks (React, Vue, Alpine) mark the chosen option with `option.selected = true`: a property write that neither fires
   an event nor changes an attribute. Reported once for the page, through the one setter every such write goes through. */
let optionHooked = false;
function hookOptionSelected() {
  if (optionHooked) return;
  optionHooked = true;
  const base = Object.getOwnPropertyDescriptor(HTMLOptionElement.prototype, 'selected');
  if (!base?.set) return;
  Object.defineProperty(HTMLOptionElement.prototype, 'selected', {
    configurable: true,
    get() { return base.get.call(this); },
    set(v) {
      base.set.call(this, v);
      const select = this.closest('select[data-pb-enhanced]');
      if (select) sync(select);
    },
  });
}

/* Programmatic changes (select.value = …, a framework rebuilding the options) do not fire any event: watch for them. */
function watch(select) {
  hookOptionSelected();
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
  /* The button takes over the select's place in the layout: full width when the select filled its container, and the
     same flex sizing inside a flex row. Measured before the select is hidden. */
  const parent = select.parentElement;
  const own = getComputedStyle(select);
  const host = getComputedStyle(parent);
  const inner = parent.clientWidth - parseFloat(host.paddingLeft || '0') - parseFloat(host.paddingRight || '0');
  const block = select.offsetWidth > 0 && Math.abs(select.offsetWidth - inner) <= 2;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = `pb-dropdown${variant === 'raised' ? ' pb-dropdown--raised' : ''}${block ? ' pb-dropdown--block' : ''}`;
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.innerHTML = `<span class="pb-dropdown__label"></span><span class="pb-dropdown__chevron">${CHEVRON}</span>`;
  if (/flex/.test(host.display) && own.flexGrow !== '0') button.style.setProperty('flex', own.flex);

  select.classList.add('pb-select--native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  select.after(button);
  buttonFor.set(select, button);
  selectFor.set(button, select);
  /* A <label for> click focuses the (hidden) select: pass the focus on to the visible control. */
  select.addEventListener('focus', () => button.focus());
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
  /* Scroll the list itself only: scrollIntoView would also scroll the page or dialog behind it, which closes the list. */
  const { list } = current;
  const el = options[i].el;
  if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop - 8;
  else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight + 8;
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

/* Below the button by default; above it when there is not enough room below. Always inside the viewport.
   `position: fixed` is relative to the screen, unless an ancestor has a transform (a dialog that is still animating
   in): the list is first put at 0,0 to find where its containing block starts, and the offset is subtracted. */
function place(button, list) {
  const rect = button.getBoundingClientRect();
  const gap = 6;
  list.style.setProperty('left', '0px');
  list.style.setProperty('top', '0px');
  const origin = list.getBoundingClientRect();
  const below = window.innerHeight - rect.bottom - gap - 8;
  const above = rect.top - gap - 8;
  const up = below < Math.min(list.scrollHeight, MAX_LIST_HEIGHT) && above > below;
  list.style.setProperty('min-width', `${Math.round(rect.width)}px`);
  list.style.setProperty('max-height', `${Math.round(Math.min(MAX_LIST_HEIGHT, Math.max(120, up ? above : below)))}px`);
  list.classList.toggle('pb-dropdown__list--up', up);
  const x = Math.max(8, Math.min(rect.left, window.innerWidth - list.offsetWidth - 8));
  const y = up ? rect.top - gap - list.offsetHeight : rect.bottom + gap;
  list.style.setProperty('left', `${Math.round(x - origin.left)}px`);
  list.style.setProperty('top', `${Math.round(y - origin.top)}px`);
}

function open(select) {
  const button = buttonOf(select);
  if (!button || button.disabled) return;
  if (current?.select === select) { close({ focus: true }); return; }
  close();
  sync(select);

  const id = `pb-dd-${++counter}`;
  const list = document.createElement('ul');
  list.className = 'pb-dropdown__list';
  if (button.classList.contains('pb-dropdown--raised')) list.classList.add('pb-dropdown__list--raised');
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
  const button = event.target.closest?.('.pb-dropdown');
  if (!button) return;
  const select = selectFor.get(button);
  if (!select) return;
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
  const button = event.target.closest?.('.pb-dropdown');
  if (button) { const select = selectFor.get(button); if (select) open(select); return; }
  const option = event.target.closest?.('.pb-dropdown__opt');
  if (option && current?.list.contains(option)) choose(Number(option.dataset.index));
}

function listen() {
  if (started) return;
  started = true;
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKeydown);
  /* Hovering moves the highlight; a press outside closes the list; resizing would misplace it. */
  document.addEventListener('pointermove', (e) => {
    const option = e.target.closest?.('.pb-dropdown__opt');
    if (option && current?.list.contains(option) && option.getAttribute('aria-disabled') !== 'true') setActive(Number(option.dataset.index));
  });
  document.addEventListener('pointerdown', (e) => {
    if (current && !e.target.closest?.('.pb-dropdown__list') && !e.target.closest?.('.pb-dropdown')) close();
  });
  window.addEventListener('resize', () => close());
  /* Scrolling that moves the button (the page, or a container holding it) moves the list with it; the list closes only
     when the button has scrolled out of view. Focus moving into a dialog can scroll it just after the list opened. */
  window.addEventListener('scroll', (e) => {
    if (!current || current.list.contains(e.target)) return;
    if (e.target !== document && !e.target.contains?.(current.button)) return;
    const r = current.button.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) close();
    else place(current.button, current.list);
  }, true);
}

/* Enhances every matching <select> under `root`, and every one added later (pages that redraw their markup). */
export function initDropdowns({ selector = DEFAULT_SELECTOR, variant = 'well', root = document } = {}) {
  listen();
  const enhance = (el) => enhanceDropdown(el, { variant });
  root.querySelectorAll(selector).forEach(enhance);
  const enhancedIn = (node) => [node, ...(node.querySelectorAll?.('select') ?? [])].filter((el) => buttonFor.has(el));
  const observer = new MutationObserver((records) => {
    if (current && !current.select.isConnected) close();
    const removed = new Set();
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        if (node.matches?.(selector)) enhance(node);
        node.querySelectorAll?.(selector).forEach(enhance);
        /* A select that was removed and put back (a framework moving it): its button comes back with it. */
        enhancedIn(node).forEach((el) => { const b = buttonFor.get(el); if (!b.isConnected) el.after(b); });
      });
      record.removedNodes.forEach((node) => { if (node.nodeType === 1) enhancedIn(node).forEach((el) => removed.add(el)); });
    }
    /* A select that is gone for good takes its button with it. */
    removed.forEach((el) => { if (!el.isConnected) buttonFor.get(el)?.remove(); });
  });
  observer.observe(root === document ? document.body : root, { childList: true, subtree: true });
  return () => observer.disconnect();
}
