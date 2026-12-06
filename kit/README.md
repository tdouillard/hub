# Hub kit

The client code every app shares to sign in through the Hub: PKCE sign-in, the callback, the session and the Supabase client,
app access from the token, the language and theme that follow the user across the apps, and two Web Components (the account
menu and the "no access" card). Plain ES modules, no build step, no framework, no app name and no app id in the code: an app
passes its own id, client id and URLs.

## What the Hub owns, what the apps own

Account settings live on the Hub only: name, photo, password, two-factor authentication, language on the account,
sign out everywhere, and deleting the account. Apps do not build these. They link to `accountUrl()`, which opens the
Hub's account page and brings the user back afterwards.

The apps own their data and their own settings. The kit gives them who is signed in, what they may do, and the shared
language and theme.

## Install

An app that builds with a bundler or npm installs the package from the Hub repository, at a version range:

```sh
npm install github:tdouillard/hub#semver:^0.1.0
```

```js
import { SupabaseClient, createAuth, handleCallback, getLang, defineHubElements } from 'hub/kit';
```

A no-build app (plain files on GitHub Pages) vendors the folder instead. Its vendor script copies `kit/` from the installed
package (or from a checkout of this repository) into the app, for example `vendor/hub-kit/`, and the app imports
`./vendor/hub-kit/index.js`. Commit the copy. Tell the callback page where the kit is with `kitUrl` (see *The callback page*).

## Versioning

Releases are git tags on this repository: `kit-vX.Y.Z` (for example `kit-v0.1.0`). npm reads the semver at the end of a tag
name, so consumers pin a range with `#semver:` and get the newest release in it. Pushing a tag also tells the apps that a
release is out (see *Keeping apps on the latest kit and styles* in the Hub's README). Breaking changes bump the major version.
Other tags on this repository (the Hub's own releases) can match a range too: keep ranges narrow.

Within a major version, the public API below only grows.

## API

Everything is re-exported from `kit/index.js`.

### Sign-in (`oauth.js`, `pkce.js`, `callback.js`)

- `beginSignIn({ supabaseUrl, clientId, origin, base, returnTo, storage, storageKey })`: stores the PKCE verifier, the state
  and a same-site return path, and returns the authorize URL to navigate to. The verifier never leaves the browser.
- `handleCallback({ params, client, storage, redirectUri, base, storageKey })`: checks the state (a wrong or missing state is
  refused before any request), handles a refusal by the Hub (`denied`), exchanges the code with the verifier and returns
  `{ ok: true, returnTo, session, user }` or `{ ok: false, reason, returnTo, message? }`. `reason` is `state`, `denied` or `error`.
- `safeReturnTo(value, fallback)`: only same-site paths (`/…`, not `//…` nor `/\…`) are kept.
- `redirectUriFor(origin, base)`: the callback address to register on the Hub for the app.
- `DEFAULT_HUB_URL`: `https://hub.tdouillard.fr/`.

### Session and client (`client.js`)

`new SupabaseClient({ url, key, schema, oauthClientId, storageKey, storage, fetchFn, now })`

- `schema` (default `public`) is the database schema of the app's tables. `storageKey` (default `hub-kit.session`) is where
  the session is kept: give each app its own.
- `session`, `user`, `email`: the stored session and the signed-in user (`null` when signed out).
- `rest(path, init)`: PostgREST as the user, with `Accept-Profile` / `Content-Profile` set to `schema`. `init`: `{ method, headers, body, schema }`.
- `functions(name, init)`: calls `<url>/functions/v1/<name>` with the user's bearer token. `init`: `{ method, headers, body }`.
  GET without a body, POST with one; a string body is sent as it is.
- `rest` and `functions` refresh the token once after a 401. Refresh uses the app's `oauthClientId`. A refusal by the server
  ends the session.
- `accessToken()`, `exchangeCode({ code, verifier, redirectUri })`, `refresh()`, `signOut()` (ends the session here, never throws),
  `forgetSession()` (drops it without calling the server).
- Errors are `ApiError` (`status`, `code`, `message`). A network failure has the code `network`.

### App access (`access.js`)

The token carries `app_access`: one key per app the user may use, with the role. These helpers read it. They decide what to show;
the database still enforces access.

- `appAccessOf(token)`: the claim as an object (`{}` when absent).
- `hasApp(token, appId)`: true when the token lists the app.
- `roleOf(token, appId)`: the role (`member`, `admin`, …) or `''`.
- `decodeJwtPayload(token)`: the payload, or `null`.

### Auth state (`auth.js`)

`createAuth(client, { hubUrl, appId, location, sessionStore, base, oauthStorageKey })`

- `signedIn`, `user`, `email`, `displayName` (the username, else the part of the email before `@`).
- `hasAccess` (signed in AND the token lists `appId`), `role`.
- `ssoEnabled` (the app has an OAuth client id).
- `signIn()`: sends the browser to the Hub and back to the current page. `signOut()`: ends the session here, then (when the app has an OAuth client id) goes to the Hub's `/signout/` page, which shows the Hub's sign-in card and comes back to the app's start page after sign-in. The app must not redirect anywhere itself afterwards.
- `accountUrl(returnTo)`: `<hubUrl>account?return=<encoded returnTo>`. Without an argument, the current page.
- `hubUrl`: the Hub's address, with a trailing slash.

### Language and theme (`prefs.js`)

Stored on the device (localStorage, `hub.lang` and `hub.theme`) and mirrored in the cookie `hub_prefs`. The cookie is set with
`Domain=.tdouillard.fr` on every host of that domain (`Path=/`, `SameSite=Lax`, `Secure` on https), so each app follows the
choice made on another one. Reading order: the cookie, then the device, then the browser; for the language, the account's
`user_metadata.language` comes first when a user is given.

- `getLang(user?)`, `setLang(lang)`: `en`, `fr` or `de`. `getTheme()`, `setTheme(theme)`: `light` or `dark`.
- `applyTheme()` sets `data-theme` on `<html>`; `applyLang(user?)` sets `lang`.
- `onPrefsChange(callback)`: called with `{ lang, theme }` after each change in this page. Returns the function that stops it.
- `languageFromUser(user)`: the account's language, or `null`.
- `setPrefsEnvironment(...)` / `resetPrefsEnvironment()`: replace the browser globals (tests only).

```js
applyTheme();
onPrefsChange(() => applyTheme());
```

### Web Components (`elements/`)

`defineHubElements()` registers the two elements below. Safe to call twice; returns `false` outside a browser.

- `<hub-profile-menu>`: the avatar button and its menu (Pebble classes `pb-menu-wrap`, `pb-menu`, `pb-btn`). Shows who is signed in,
  an *Open Hub* link, a language select (en, fr, de), an *Account* link to `accountUrl()`, the app's own item when the attribute
  `settings-label` is set, and sign in or sign out. Set `el.auth = createAuth(...)` and optionally `el.labels = { … }`
  (strings from the app's translations; English defaults). Events, bubbling: `hub-signin`, `hub-signout`, `hub-language` (`{ lang }`),
  `hub-settings`, `hub-error` (`{ error }`). Escape and a click outside close it; it is keyboard accessible. All text is set with
  `textContent`.
- `<hub-no-access>`: the card for a user without access. Attributes `hub-url` (default the Hub) and `app-name` (put in place of
  `{app}`). Property `labels`: `{ title, text, back, app }`.

The elements use Pebble's class names. The app must load Pebble's CSS itself (from the shared style package, copied with its
own vendor script).

## The callback page

`kit/callback.html` finishes the sign-in. Copy it to `<app>/auth/callback.html` and register that address as the redirect URI
of the app's OAuth client on the Hub (`redirectUriFor(origin, base)` gives it). It reads `window.APP_CONFIG` from a classic
`config.js` next to the app's index:

```js
window.APP_CONFIG = {
  supabaseUrl: 'https://<project>.supabase.co',
  supabaseKey: '<publishable key>',
  oauthClientId: '<the app's client id on the Hub>',
  // optional:
  kitUrl: '../vendor/hub-kit/index.js',   // default ../kit/index.js
  hubUrl: 'https://hub.tdouillard.fr/',
  storageKey: 'my-app.session',
  oauthStorageKey: 'my-app.oauth',
};
```

It goes back to the page the user was on. Its texts are in English: change the `copy` object for another language.

## Using it in an app

```js
import { SupabaseClient, createAuth, beginSignIn, defineHubElements, applyTheme, onPrefsChange, getLang } from 'hub/kit';

const client = new SupabaseClient({
  url: config.supabaseUrl, key: config.supabaseKey, schema: 'my_schema',
  oauthClientId: config.oauthClientId, storageKey: 'my-app.session',
});
const auth = createAuth(client, { appId: 'my-app', hubUrl: 'https://hub.tdouillard.fr/' });

defineHubElements();
document.querySelector('hub-profile-menu').auth = auth;
document.documentElement.lang = getLang(auth.user);
applyTheme();
onPrefsChange(() => applyTheme());

if (!auth.signedIn) auth.signIn();          // from a "Sign in" button, not on page load
if (auth.signedIn && !auth.hasAccess) { /* show <hub-no-access app-name="…"> */ }
const rows = await client.rest('/items?select=*');
const report = await client.functions('weekly-report', { method: 'POST', body: { week: 12 } });
```

The Hub's `apps.json` names the app's id, its URL and its OAuth client id; the app's own code uses the same values.

## Tests

The kit is tested in Node (`npm test` at the Hub's root): `tests/unit/kit-*.test.js`, with a fake storage, a fake `fetch` and
a fake document. The Web Components are tested through their pure helpers (`initialsOf`, `labelsWithDefaults`); the DOM part
is not covered by the unit tests.

## Changing the kit

1. Change the code in `kit/`, and the tests in `tests/unit/kit-*.test.js`.
2. `npm test`.
3. Commit, then tag `kit-vX.Y.Z` on the commit (the version as the new release; a breaking change bumps the major).
4. Pushing the tag notifies every app. Each app then updates within its range by itself, once its tests pass (see the Hub's
   README). Apps move to a new major version, or to a new 0.x minor version, by hand: that range is not applied automatically.
