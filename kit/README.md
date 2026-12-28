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

`defineHubElements()` registers the five elements below. Safe to call twice; returns `false` outside a browser.

- `<hub-profile-menu>`: the avatar button and its menu (Pebble classes `pb-menu-wrap`, `pb-menu`, `pb-btn`, `pb-seg`). Shows who is
  signed in, an *Open Hub* link, a language select (en, fr, de), a theme switch (light, dark), an *Account* link to `accountUrl()`,
  the app's *Settings* item (shown by default; the attribute `settings-label` changes its text, `no-settings` hides it), and sign
  in or sign out. Set `el.auth = createAuth(...)` and optionally `el.labels = { … }` (flat keys: `menu`, `signedInAs`,
  `notSignedIn`, `openHub`, `account`, `language`, `theme`, `light`, `dark`, `settings`, `signIn`, `signOut`; English defaults).
  Events, bubbling: `hub-signin`, `hub-signout`, `hub-language` (`{ lang }`), `hub-theme` (`{ theme }`), `hub-settings`,
  `hub-error` (`{ error }`). Escape and a click outside close it; it is keyboard accessible. All text is set with `textContent`.
- `<hub-app-header>`: the top bar of an app (Pebble `pb-appbar`). Attributes `app-name`, `app-icon` (an emoji or short text,
  optional) and `home-href` (default `./`). Properties `auth` and `labels` go to its account menu, available as `el.menu`.
  Children with `slot="actions"` (the app's own buttons) are moved before the menu on first connect. A child with
  `slot="icon"` (an SVG or an `<img>`) goes in the icon tile instead of the `app-icon` text.
- `<hub-no-access>`: the card for a user without access. Attributes `hub-url` (default the Hub) and `app-name` (put in place of
  `{app}`). Property `labels`: `{ title, text, back, app }`.
- `<hub-settings>`: the settings page (see *The settings page* below).
- `<hub-changelog>`: the version line and the "What's new" panel (see *The changelog panel* below).

The elements use Pebble's class names. The app must load Pebble's CSS itself (from the shared style package, copied with its
own vendor script), including `settings.css` and `appbar.css`.

### The settings page

Every app has the same settings page. `<hub-settings>` shows, in order: an **Account** section (who is signed in, *Manage account
on Hub*, sign out; built in, unless `account: 'none'`), **Preferences** (language and theme, shared by all apps; unless
`preferences: false`), then the app's own sections from a schema. The side nav lists the sections; on a narrow screen it is a
row of tabs. The schema is checked and filled with defaults by `normalizeSchema` (`settings-schema.js`), and the values are
stored on the device by default.

```js
import { SupabaseClient, createAuth, defineHubElements, loadAppSettings } from 'hub/kit';

defineHubElements();
const settings = document.querySelector('hub-settings');
settings.auth = auth;                        // createAuth(...), or null
settings.config = {
  appId: 'my-app',                           // required: letters, digits, '_' and '-'
  title: { en: 'Settings', fr: 'Réglages', de: 'Einstellungen' },   // optional: the page title
  subtitle: 'Your preferences for this app.',                        // optional
  account: 'link',                           // 'link' (default) or 'none'
  preferences: true,                         // true (default, first), 'after' (after the app's sections, before danger ones), false
  store: 'device',                           // 'device' (default), 'account', or { load(), save(values) }
  sections: [
    {
      id: 'display', title: 'Display', icon: '🖥️', hint: 'How the app looks.',
      fields: [
        { key: 'density', type: 'segmented', label: 'Density', default: 'comfortable',
          options: [{ value: 'compact', label: 'Compact' }, { value: 'comfortable', label: 'Comfortable' }] },
        { key: 'showHints', type: 'toggle', label: 'Show hints', hint: 'Small tips next to the forms.', default: true },
      ],
    },
    {
      id: 'reports', title: 'Reports', icon: '📊',
      fields: [
        { key: 'weekStart', type: 'select', label: 'Week starts on', options: ['Monday', 'Sunday'] },
        { key: 'rowsPerPage', type: 'number', label: 'Rows per page', min: 5, max: 100, step: 5, default: 20 },
        { key: 'footer', type: 'text', label: 'Report footer', maxLength: 80, required: false,
          validate: (value) => (value.includes('<') ? 'No angle brackets.' : null) },
        { key: 'accent', type: 'color', label: 'Accent color', default: '#3366ff' },
      ],
    },
    {
      id: 'advanced', title: 'Advanced', icon: '🧪', danger: true,
      render(container, ctx) {                 // ctx: { lang, t, values, set, auth, element }
        const button = document.createElement('button');
        button.className = 'pb-btn pb-btn--ghost';
        button.type = 'button';
        button.textContent = 'Reset the report layout';
        button.addEventListener('click', () => ctx.set('footer', ''));
        container.replaceChildren(button);
        return () => button.remove();          // optional cleanup, run before a re-render and on disconnect
      },
    },
  ],
};
```

- A field's `type` is one of `toggle`, `select`, `segmented`, `number`, `text`, `color`. Its `label`, `hint` and option labels
  are strings, or `{ en, fr, de }` objects.
- A change is checked, then saved: a refused value shows its message next to the control and is not saved. The page's own
  messages (*Saved*, *Could not save. Try again.*, and the validation texts) are translated by the kit.
- Events, bubbling from the element: `hub-settings-change` (`{ key, value, values }`), `hub-settings-error` (`{ key, error }`),
  `hub-language`, `hub-theme`, `hub-error`.
- Properties: `values` (a copy of the saved values), `schema` (the normalized schema). `show(sectionId)` opens a section.
- The attribute `hash-nav` makes `#settings/<section id>` open that section, and keeps the hash up to date when the tabs are used.
- `labels` overrides the page's strings by translation key, for example `{ 'settings.title': 'Réglages' }`.
- A `store` of `'account'` keeps the values in the user's account metadata (`user_metadata.apps.<appId>`), so it needs the
  `client` property (the app's `SupabaseClient`). `loadAppSettings(config, { client })` does the same for code outside the element.
- An invalid config is logged, and the page shows the error message in place of the settings.

### The changelog panel (`elements/changelog.js`)

A line "Version 0.20.0 · What's new" where an app shows its version. Clicking it opens a panel with the app's `CHANGELOG.md`.
A dot marks a version this person has not seen. The changelog is read with the rules of the CI check: `parseChangelog`,
`compareVersions` and `changelogSections` (in `changelog.js`).

```html
<link rel="stylesheet" href="vendor/hub-kit/elements/changelog.css">
<hub-changelog version="0.20.0" app-id="my-app" src="CHANGELOG.md"></hub-changelog>
```

With a bundler, the changelog is imported as text instead of fetched:

```js
import { defineHubElements } from 'hub/kit';
defineHubElements();
document.querySelector('hub-changelog').load = () => import('../CHANGELOG.md?raw').then((m) => m.default);
```

With translations, the app lists the languages it has a `CHANGELOG.<lang>.md` for, and loads each by language:

```html
<hub-changelog version="0.20.0" app-id="my-app" src="CHANGELOG.md" langs="fr de"></hub-changelog>
```

```js
const FILES = {
  en: () => import('../CHANGELOG.md?raw'),
  fr: () => import('../CHANGELOG.fr.md?raw'),
  de: () => import('../CHANGELOG.de.md?raw'),
};
document.querySelector('hub-changelog').load = (lang) => FILES[lang]().then((m) => m.default);
```

- Attributes: `version` (shown), `app-id` (the key of the "seen" memory, `localStorage` `hub.changelog.<app-id>`; without it no
  dot is shown), `src` (the URL of the changelog, fetched the first time the panel opens), `lang` (else `<html lang>`, else
  `en`), `langs` (the languages that have a translation, e.g. `fr de`, separated by spaces or commas). A change of an attribute
  updates the line.
- Properties: `load` (an async function `(lang) => Promise<string>` returning the Markdown; `'en'` for the changelog, the
  language for its translation; it wins over `src`), `labels` (overrides of the texts, by key: `version`, `whatsNew`, `new`,
  `fixed`, `showOlder`, `close`, `loading`, `failed`, `retry`, `dot`), `storage` (tests). Methods: `open()`, `close()`.
- The texts are built in for en, fr and de; another language takes `labels`.
- Translations: the translation of a language is `CHANGELOG.<lang>.md` next to `src` (`translationUrl(src, lang)` puts `.<lang>`
  before the final `.md` and keeps the `?query` and `#hash`; exported as `changelogTranslationUrl` from the kit), or `load(lang)`.
  The versions, their order and their dates come from `CHANGELOG.md`. For each section, the translated items are shown when the
  translation has that version and that section with the same number of items (`translatedSections`); otherwise the English
  items are shown. Each list says its language (`lang="fr"`, or `lang="en"` when it is English). Without `langs`, nothing is
  translated and no translation is requested. A language that `langs` does not list is shown in English.
- Loading: nothing is loaded until the panel opens. The English changelog and the translation of the current language load
  together, and the list waits for both, so English never shows first. A failed English load shows a message and Retry. A
  failed translation is silent (English shows) and is tried again the next time the panel opens. Each language is loaded once
  and kept in memory; a change of `lang` loads that translation when it is needed. A change of `src` or `load` drops everything
  loaded, including the answers still in flight.
- The CI check reads each `CHANGELOG.<lang>.md` against `CHANGELOG.md`: the same versions, dates, order and sections, and the
  same number of items in each section (`checkTranslation` in `scripts/changelog/lib.js`).
- The rule for the apps: an app with a translated UI translates each new entry into every `CHANGELOG.<lang>.md` in the same
  commit or pull request. An app without translations has none, and `langs` is left out.
- The panel shows 5 versions; "Show older versions" shows the rest and moves the focus to the first one it shows. Each version
  has its number and its date in the page's language.
- The seen memory: no stored value (a new visitor) stores the current version and shows no dot; an older stored version shows
  the dot; opening the panel stores the version and removes the dot. Storage that throws gives no dot.
- While open, the panel is appended to `<body>` and removed when it closes, so a popover menu that hides the line does not
  hide it. Removing the element closes the panel; hiding it keeps the panel open.
- Accessibility: `role="dialog"`, `aria-modal`, labelled by its title. The focus goes to the close button; Tab and Shift+Tab
  stay inside; Escape and a click on the backdrop close it (Escape does not reach the page); the focus returns to the line.
  `prefers-reduced-motion` removes the animation. Up to 640px wide the panel is a sheet from the bottom, wider a centred
  dialog. The page behind does not scroll (a class on `<html>`: `hub-changelog-open`).
- All text is set with `textContent`. The element sets no inline style and injects no style sheet: the app links `changelog.css`.
- Events, bubbling from the element: `hub-changelog-open`, `hub-changelog-close`.

The colours are CSS variables, set on `<html>` or `<body>` (the panel lives in `<body>`). Without them the Pebble token is used
(`--pb-*`), then a built-in colour, so the panel also works in a game without Pebble.

| Variable | Used for | Pebble token |
| --- | --- | --- |
| `--hcl-bg` | the panel | `--pb-bg` |
| `--hcl-text` | the text | `--pb-text` |
| `--hcl-mute` | the line, the dates, the "Fixed" label | `--pb-mute` |
| `--hcl-accent` | the dot, the "New" label, the buttons, the focus ring | `--pb-accent` |
| `--hcl-on-accent` | the text on the accent | `--pb-on-accent` |
| `--hcl-line` | the dividers, the close button on hover | `--pb-line` |
| `--hcl-radius` | the corners of the panel (16px by default) | none |
| `--hcl-font` | the font of the texts | `--pb-font` |

A project that does not copy the whole kit copies these three files and nothing else: `kit/changelog.js`,
`kit/elements/changelog.js` and `kit/elements/changelog.css`. The CI check (`scripts/changelog/lib.js`) reads the same parser, so
a change of the format changes both at once.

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
document.querySelector('hub-app-header').auth = auth;      // the brand, the app's buttons and the account menu
document.querySelector('hub-app-header').labels = { signOut: 'Déconnexion' };   // optional, from the app's translations
document.documentElement.lang = getLang(auth.user);
applyTheme();
onPrefsChange(() => applyTheme());

if (!auth.signedIn) auth.signIn();          // from a "Sign in" button, not on page load
if (auth.signedIn && !auth.hasAccess) { /* show <hub-no-access app-name="…"> */ }
const rows = await client.rest('/items?select=*');
const report = await client.functions('weekly-report', { method: 'POST', body: { week: 12 } });
```

The page's header is one element. Its markup, for an app without a bundler:

```html
<hub-app-header app-name="My app" app-icon="📊" home-href="./">
  <button slot="actions" class="pb-btn pb-btn--ghost" type="button">New report</button>
</hub-app-header>
<hub-settings hash-nav></hub-settings>      <!-- on the settings page; its config is set from JavaScript -->
```

The Hub's `apps.json` names the app's id, its URL and its OAuth client id; the app's own code uses the same values.

## Tests

The kit is tested in Node (`npm test` at the Hub's root): `tests/unit/kit-*.test.js`, with a fake storage, a fake `fetch` and
a fake document. The Web Components are tested through their pure helpers (`initialsOf`, `labelsWithDefaults`, `navItems`,
`fieldInputId`, `sectionDomId`); the DOM part is not covered by the unit tests.

## Changing the kit

1. Change the code in `kit/`, and the tests in `tests/unit/kit-*.test.js`.
2. `npm test`.
3. Commit, then tag `kit-vX.Y.Z` on the commit (the version as the new release; a breaking change bumps the major).
4. Pushing the tag notifies every app. Each app then updates within its range by itself, once its tests pass (see the Hub's
   README). Apps move to a new major version, or to a new 0.x minor version, by hand: that range is not applied automatically.
