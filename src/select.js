/* Rounded dropdown for every <select class="select">.
   The browser draws the list of a native <select> itself and it cannot be rounded or themed, so each one is enhanced:
   the native element stays in the page (hidden, still the source of truth: value, change event, forms, tests), and a
   button plus a Pebble-styled listbox are drawn on top of it. The list is appended to <body> and positioned with
   `position: fixed`, so no table or card can clip it. No inline style attributes: positions are set through the CSSOM,
   which the Content-Security-Policy allows. */

import { iconSvg } from './icons.js';

let counter = 0;
let current = null; // { select, button, list, options, active }

const labelOf = (select) => select.getAttribute('aria-label') || select.labels?.[0]?.textContent?.trim() || '';
const buttonOf = (select) => select.closest('.dropdown')?.querySelector('.dropdown__btn') ?? null;

/* Shows the selected option's text on the button and mirrors the disabled state and the accessible name. */
function sync(select) {
  const button = buttonOf(select);
  if (!button) return;
  button.querySelector('.dropdown__label').textContent = select.selectedOptions[0]?.textContent ?? '';
  button.disabled = select.disabled;
  const name = labelOf(select);
  if (name) button.setAttribute('aria-label', `${name}: ${select.selectedOptions[0]?.textContent ?? ''}`);
}

export function refreshSelects(root = document) {
  root.querySelectorAll('select[data-enhanced]').forEach(sync);
}

export function enhanceSelect(select) {
  if (select.dataset.enhanced) return;
  select.dataset.enhanced = '1';
  const wrap = document.createElement('span');
  wrap.className = 'dropdown';
  select.before(wrap);
  wrap.append(select);
  select.classList.add('select--native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'select dropdown__btn';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.innerHTML = `<span class="dropdown__label"></span><span class="dropdown__chevron">${iconSvg('chevron')}</span>`;
  wrap.append(button);
  sync(select);
}

function close({ focus = false } = {}) {
  if (!current) return;
  const { button, list } = current;
  list.remove();
  button.setAttribute('aria-expanded', 'false');
  button.removeAttribute('aria-activedescendant');
  if (focus && button.isConnected) button.focus();
  current = null;
}

function setActive(index) {
  if (!current) return;
  const { options, list, button } = current;
  const bounded = Math.max(0, Math.min(options.length - 1, index));
  options.forEach((o, i) => o.el.classList.toggle('is-active', i === bounded));
  current.active = bounded;
  const el = options[bounded]?.el;
  if (el) {
    button.setAttribute('aria-activedescendant', el.id);
    el.scrollIntoView({ block: 'nearest' });
  }
  void list;
}

/* Next enabled option from `from` going `step` (1 or -1); stays put at the ends. */
function move(from, step) {
  const { options } = current;
  for (let i = from + step; i >= 0 && i < options.length; i += step) if (!options[i].disabled) return i;
  return from;
}

function choose(index) {
  if (!current) return;
  const { select, options } = current;
  const option = options[index];
  if (!option || option.disabled) return;
  const changed = select.value !== option.value;
  select.value = option.value;
  sync(select);
  close({ focus: true });
  if (changed) {
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function place(button, list) {
  const rect = button.getBoundingClientRect();
  const gap = 6;
  const below = window.innerHeight - rect.bottom - gap - 8;
  const above = rect.top - gap - 8;
  const wanted = Math.min(list.scrollHeight, 288);
  const up = below < wanted && above > below;
  const room = Math.max(120, up ? above : below);
  list.style.setProperty('min-width', `${Math.round(rect.width)}px`);
  list.style.setProperty('max-height', `${Math.round(Math.min(288, room))}px`);
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - list.offsetWidth - 8));
  list.style.setProperty('left', `${Math.round(left)}px`);
  if (up) {
    list.style.setProperty('bottom', `${Math.round(window.innerHeight - rect.top + gap)}px`);
    list.classList.add('dropdown__list--up');
  } else {
    list.style.setProperty('top', `${Math.round(rect.bottom + gap)}px`);
  }
}

function open(select) {
  const button = buttonOf(select);
  if (!button || button.disabled) return;
  if (current?.select === select) { close({ focus: true }); return; }
  close();

  const id = `dd-${++counter}`;
  const list = document.createElement('ul');
  list.className = 'dropdown__list';
  list.id = id;
  list.setAttribute('role', 'listbox');
  const name = labelOf(select);
  if (name) list.setAttribute('aria-label', name);
  const options = [...select.options].map((o, i) => {
    const el = document.createElement('li');
    el.id = `${id}-${i}`;
    el.className = 'dropdown__opt';
    el.setAttribute('role', 'option');
    el.setAttribute('aria-selected', String(o.selected));
    if (o.disabled) el.setAttribute('aria-disabled', 'true');
    el.textContent = o.textContent;
    el.dataset.index = String(i);
    list.append(el);
    return { el, value: o.value, disabled: o.disabled };
  });
  document.body.append(list);
  button.setAttribute('aria-expanded', 'true');
  button.setAttribute('aria-controls', id);
  current = { select, button, list, options, active: 0 };
  place(button, list);
  const selected = Math.max(0, select.selectedIndex);
  setActive(options[selected]?.disabled ? move(selected, 1) : selected);
}

/* Type-ahead: a letter jumps to the next option starting with it. */
function typeAhead(char) {
  const { options, active } = current;
  const lower = char.toLowerCase();
  const order = [...options.keys()].map((i) => (i + active + 1) % options.length);
  const hit = order.find((i) => !options[i].disabled && options[i].el.textContent.trim().toLowerCase().startsWith(lower));
  if (hit !== undefined) setActive(hit);
}

function onKeydown(event) {
  const button = event.target.closest?.('.dropdown__btn');
  if (!button) return;
  const select = button.closest('.dropdown').querySelector('select');
  const isOpen = current?.button === button;
  const { key } = event;
  if (!isOpen) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) { event.preventDefault(); open(select); }
    return;
  }
  if (key === 'Escape') { event.preventDefault(); close({ focus: true }); }
  else if (key === 'Tab') close();
  else if (key === 'ArrowDown') { event.preventDefault(); setActive(move(current.active, 1)); }
  else if (key === 'ArrowUp') { event.preventDefault(); setActive(move(current.active, -1)); }
  else if (key === 'Home') { event.preventDefault(); setActive(move(-1, 1)); }
  else if (key === 'End') { event.preventDefault(); setActive(move(current.options.length, -1)); }
  else if (key === 'Enter' || key === ' ') { event.preventDefault(); choose(current.active); }
  else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) typeAhead(key);
}

function onClick(event) {
  const button = event.target.closest?.('.dropdown__btn');
  if (button) { open(button.closest('.dropdown').querySelector('select')); return; }
  const option = event.target.closest?.('.dropdown__opt');
  if (option && current?.list.contains(option)) choose(Number(option.dataset.index));
}

export function initSelects() {
  document.querySelectorAll('select.select').forEach(enhanceSelect);
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKeydown);
  /* Hover moves the highlight; a press outside the list closes it; moving the page under it would misplace it. */
  document.addEventListener('pointermove', (e) => {
    const option = e.target.closest?.('.dropdown__opt');
    if (option && current?.list.contains(option) && option.getAttribute('aria-disabled') !== 'true') setActive(Number(option.dataset.index));
  });
  document.addEventListener('pointerdown', (e) => {
    if (current && !e.target.closest?.('.dropdown__list') && !e.target.closest?.('.dropdown__btn')) close();
  });
  window.addEventListener('resize', () => close());
  window.addEventListener('scroll', (e) => { if (current && !current.list.contains(e.target)) close(); }, true);
  /* Selects rendered later (the admin page redraws its tables) are enhanced as they appear. */
  new MutationObserver((records) => {
    if (current && !current.select.isConnected) close();
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        if (node.matches?.('select.select')) enhanceSelect(node);
        node.querySelectorAll?.('select.select').forEach(enhanceSelect);
      });
    }
  }).observe(document.body, { childList: true, subtree: true });
}

if (typeof document !== 'undefined') initSelects();
