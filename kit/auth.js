/* Sign-in state of an app, backed by a SupabaseClient (client.js). The app works without an account (its data stays on the
   device); signing in through the Hub switches on what needs one. Nothing here names an app: `appId` is the key of the app in
   the `app_access` claim of the token (the app's id in the Hub registry). */
import { hasApp, roleOf } from './access.js';
import { DEFAULT_HUB_URL, beginSignIn, hubSignOutUrl } from './oauth.js';

const withSlash = (url) => (url.endsWith('/') ? url : url + '/');

export function createAuth(client, {
  hubUrl = DEFAULT_HUB_URL,
  appId = '',
  location = globalThis.location,
  sessionStore = globalThis.sessionStorage,
  base = '/',
  oauthStorageKey,
} = {}) {
  const hub = withSlash(hubUrl);
  const token = () => client.session?.access_token;

  /* The authorize URL of a new sign-in, coming back to `returnTo` (the current page by default). */
  const authorizeUrl = (returnTo) => beginSignIn({
    supabaseUrl: client.url,
    clientId: client.oauthClientId,
    origin: location.origin,
    base,
    returnTo: returnTo ?? location.pathname + location.search + location.hash,
    storage: sessionStore,
    ...(oauthStorageKey ? { storageKey: oauthStorageKey } : {}),
  });

  return {
    hubUrl: hub,
    appId,

    /* "Sign in with your account" is offered only when this app has an OAuth client id on the Hub. */
    get ssoEnabled() { return Boolean(client.oauthClientId); },
    get user() { return client.user; },
    get signedIn() { return Boolean(client.user); },
    get displayName() {
      const meta = client.user?.user_metadata || {};
      return meta.username || (client.user?.email || '').split('@')[0];
    },
    get email() { return client.user?.email || ''; },

    /* Signed in AND the token lists this app. Without it, the features that need an account stay off. */
    get hasAccess() { return this.signedIn && hasApp(token(), appId); },
    /* The user's role in this app ('member', 'admin', ...), or '' when none. */
    get role() { return this.signedIn ? roleOf(token(), appId) : ''; },

    /* Redirects to the Hub's sign-in (the Supabase authorize endpoint), which comes back to auth/callback.html and then to the
       page the user is on. */
    async signIn() {
      if (!this.ssoEnabled) throw new Error('This app has no OAuth client id on the Hub');
      location.assign(await authorizeUrl());
    },

    /* Ends the session here. With sign-in through the Hub, the browser then goes to the Hub's sign-out page, which ends the Hub's
       session too and shows the Hub's sign-in card; signing in again comes back to the app's start page. Never to the Hub's home. */
    async signOut() {
      await client.signOut();
      if (!this.ssoEnabled || !location) return;
      try {
        location.assign(hubSignOutUrl(hub, await authorizeUrl(base)));
      } catch { /* no way to leave: the app stays on its signed-out page */ }
    },

    /* The Hub's account page (name, photo, password, 2FA, language, sign-out everywhere, delete account). Apps link here
       instead of building account settings of their own. `returnTo` is where the Hub sends the user back afterwards. */
    accountUrl(returnTo) {
      const target = returnTo ?? (location ? location.pathname + location.search + location.hash : '');
      return target ? `${hub}account?return=${encodeURIComponent(target)}` : `${hub}account`;
    },
  };
}
