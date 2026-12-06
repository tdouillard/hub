/* /signout/?return=<authorize URL>: an app's "Sign out" lands here. Ends the hub session on this browser, then goes on to the app's
   sign-in (the return URL, checked in oauthConsent.js). With no hub session, the hub shows its sign-in card there, and signing in
   again goes back to the app. Anything else as `return` goes to the hub's own sign-in page. Entry of signout/index.html. */
import { HubAuth } from './auth.js';
import { signOutReturn } from './oauthConsent.js';
import { fetchRegistry } from './registry.js';

const cfg = window.HUB_CONFIG;
const client = new HubAuth({ url: cfg.supabaseUrl, key: cfg.supabaseKey });

const registry = await fetchRegistry();
const target = registry
  ? signOutReturn(new URLSearchParams(location.search).get('return'), { ...cfg, apps: registry.apps })
  : '';
await client.signOut();
location.replace(target || '/');
