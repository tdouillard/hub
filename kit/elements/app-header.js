/* <hub-app-header>: the top bar of an app. Its brand (icon and name, linking home) comes first, then the app's own buttons
   and the account menu. Light DOM, no shadow root, Pebble classes pb-appbar*. Text is set with textContent only.

   Attributes:
     app-name    the app's name, shown next to the icon
     app-icon    an emoji or short text in the icon tile (optional)
     home-href   where the brand links (default './')
   Properties (set from JavaScript):
     auth        passed to the inner <hub-profile-menu> (see profile-menu.js)
     labels      passed to the inner <hub-profile-menu>
   Children with slot="actions" are moved into the actions area on first connect, before the account menu. A child with
   slot="icon" (an SVG or an <img>) is moved into the icon tile instead of the app-icon text.
   `menu` is the inner <hub-profile-menu>. Register the elements with defineHubElements() (kit/elements/index.js). */

const Base = globalThis.HTMLElement ?? class {};

function el(tag, className = '', attrs = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    node.setAttribute(name, value === true ? '' : String(value));
  }
  return node;
}

export class HubAppHeader extends Base {
  #auth = null;
  #labels = null;
  #built = false;
  #menuEl = null;
  #brand = null;
  #icon = null;
  #name = null;
  #iconChild = null;

  static get observedAttributes() { return ['app-name', 'app-icon', 'home-href']; }

  set auth(value) { this.#auth = value; if (this.#menuEl) this.#menuEl.auth = value; }
  get auth() { return this.#auth; }
  set labels(value) { this.#labels = value; if (this.#menuEl && value) this.#menuEl.labels = value; }
  get labels() { return this.#labels; }
  get menu() { return this.#menuEl; }

  connectedCallback() {
    // Properties set before the element was upgraded sit on the instance and would hide the setters.
    for (const key of ['auth', 'labels']) {
      if (Object.prototype.hasOwnProperty.call(this, key)) {
        const value = this[key];
        delete this[key];
        this[key] = value;
      }
    }
    if (!this.#built) this.#build();
    this.#update();
  }

  attributeChangedCallback() { this.#update(); }

  #build() {
    this.#built = true;
    // The app's own buttons are moved, not copied, so their listeners stay attached.
    const moved = [...this.children].filter((child) => child.getAttribute('slot') === 'actions');
    this.#iconChild = [...this.children].find((child) => child.getAttribute('slot') === 'icon') ?? null;
    this.#brand = el('a', 'pb-appbar__brand');
    this.#icon = el('span', 'pb-appbar__icon', { 'aria-hidden': 'true' });
    if (this.#iconChild) this.#icon.append(this.#iconChild);
    this.#name = el('span', 'pb-appbar__name');
    this.#brand.append(this.#icon, this.#name);

    this.#menuEl = document.createElement('hub-profile-menu');
    this.#menuEl.auth = this.#auth;
    if (this.#labels) this.#menuEl.labels = this.#labels;

    const actions = el('div', 'pb-appbar__actions');
    actions.append(...moved, this.#menuEl);
    const inner = el('div', 'pb-appbar__inner');
    inner.append(this.#brand, actions);
    const header = el('header', 'pb-appbar');
    header.append(inner);
    this.replaceChildren(header);
  }

  #update() {
    if (!this.#built) return;
    this.#brand.setAttribute('href', this.getAttribute('home-href') || './');
    // A slotted icon (an SVG or an image) wins over the text icon.
    if (!this.#iconChild) this.#icon.textContent = this.getAttribute('app-icon') || '';
    this.#name.textContent = this.getAttribute('app-name') || '';
  }
}
