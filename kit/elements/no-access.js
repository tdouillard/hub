/* <hub-no-access>: the card an app shows when the signed-in user has no access to it. Light DOM, Pebble card classes,
   text set with textContent only.

   Attributes:
     hub-url    the Hub's address (default: https://hub.tdouillard.fr/)
     app-name   the app's name, put in place of {app} in the text
   Labels (property `labels`, English defaults): { title, text, back, app } where `app` is the words used in place of {app}
   when no app-name is given. */
import { DEFAULT_HUB_URL } from '../oauth.js';

const Base = globalThis.HTMLElement ?? class {};

export const DEFAULT_LABELS = Object.freeze({
  title: 'No access',
  text: 'Ask the administrator to give you access to {app}.',
  back: 'Back to the Hub',
  app: 'this app',
});

/* The labels to use: the host's strings where given, English otherwise. */
export function labelsWithDefaults(labels) {
  const given = Object.entries(labels && typeof labels === 'object' ? labels : {}).filter(([, text]) => typeof text === 'string');
  return { ...DEFAULT_LABELS, ...Object.fromEntries(given) };
}

function el(tag, className = '', attrs = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  return node;
}

export class HubNoAccess extends Base {
  #labels = labelsWithDefaults();

  static get observedAttributes() { return ['hub-url', 'app-name']; }

  get labels() { return this.#labels; }
  set labels(value) { this.#labels = labelsWithDefaults(value); this.#render(); }

  connectedCallback() {
    if (Object.prototype.hasOwnProperty.call(this, 'labels')) {
      const value = this.labels;
      delete this.labels;
      this.labels = value;
    }
    this.#render();
  }

  attributeChangedCallback() { this.#render(); }

  #render() {
    if (!this.isConnected) return;
    const L = this.#labels;
    const hubUrl = this.getAttribute('hub-url') || DEFAULT_HUB_URL;
    const appName = this.getAttribute('app-name') || L.app;

    const card = el('section', 'pb-card pb-card--pad hub-no-access');
    const title = el('h2', 'pb-card__title');
    title.textContent = L.title;
    const text = el('p');
    text.textContent = L.text.replace('{app}', appName);
    const actions = el('p', 'pb-btn-row');
    const back = el('a', 'pb-btn', { href: hubUrl });
    back.textContent = L.back;
    actions.append(back);
    card.append(title, text, actions);
    this.replaceChildren(card);
  }
}
