/* Registers the kit's custom elements: <hub-profile-menu>, <hub-no-access>, <hub-app-header>, <hub-settings> and <hub-changelog>. Safe to call
   twice, and a no-op outside a browser (it returns false there). */
import { HubAppHeader } from './app-header.js';
import { HubChangelog } from './changelog.js';
import { HubNoAccess } from './no-access.js';
import { HubProfileMenu } from './profile-menu.js';
import { HubSettings } from './settings.js';

export const ELEMENTS = Object.freeze({
  'hub-profile-menu': HubProfileMenu,
  'hub-no-access': HubNoAccess,
  'hub-app-header': HubAppHeader,
  'hub-settings': HubSettings,
  'hub-changelog': HubChangelog,
});

export function defineHubElements() {
  if (typeof customElements === 'undefined') return false;
  for (const [name, ctor] of Object.entries(ELEMENTS)) {
    if (!customElements.get(name)) customElements.define(name, ctor);
  }
  return true;
}
