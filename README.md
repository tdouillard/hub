# Hub

The front door of the family apps at **https://hub.tdouillard.fr**:

- **Sign-in**: one email and password for every app.
- **Your apps**: every app of the registry, with what you may do in each (*Access*, *Admin*, or *No access*).
- **Other projects**: public pages and code, no sign-in.
- **Account**: sign out of all apps, delete your account everywhere, language and theme.
- **`/oauth/consent`**: the page where Supabase asks the hub to approve a sign-in into one of the apps (single sign-on).

Static site: HTML, CSS and ES modules, no build step, no framework. It is served by GitHub Pages from this repository.

## Run it locally

```sh
npm install          # dev tools: Playwright, Nunito fonts
npm run vendor       # copies Pebble CSS and the fonts into vendor/ (commit the result)
npm start            # http://localhost:3020
```

`npm run vendor` reads the Pebble styles from the sibling folder `../shared-style-lib/pebble/src/css`, as the other apps do.

## Tests

```sh
npm test             # unit tests (node --test): app access, OAuth consent logic, registry, auth client, apps.json, i18n, guard
npx playwright install chromium   # once
npm run test:e2e     # browser tests against a fake Supabase (page.route): sign-in, launcher, account, consent, layout
```

The e2e tests never reach the real project: every request to the Supabase URL is answered by `tests/e2e/fake-hub.js`. The apps and projects they show come from a fake registry (`tests/fixtures/registry.js`), not from `apps.json`.

`tests/unit/no-app-names.test.js` fails when a specific app name is written in the code, the pages, the styles, the tests or this README. The list of apps belongs in `apps.json` only.

## The registry: `apps.json`

`apps.json` is the one list of what the hub shows. Nothing else names an app or a project.

```json
{
  "apps": [
    {
      "id": "…", "kind": "app",
      "name": { "en": "…", "fr": "…", "de": "…" },
      "description": { "en": "…", "fr": "…", "de": "…" },
      "icon": "receipt",
      "url": "https://….example/",
      "repo": "…",
      "oauthClientId": "…"
    }
  ],
  "projects": [
    {
      "id": "…", "name": "…", "description": { "en": "…", "fr": "…", "de": "…" },
      "repo": "…", "url": null, "kind": "tool", "icon": "grid"
    }
  ]
}
```

- **Apps** (`kind: "app"`): `id` is the key of the app in the `app_access` claim of the token (see below). `name` and `description` are per language. `url` is the app's https address (its root, with a trailing slash): the tile opens it, and the consent page only sends the browser back to that domain. `repo` is the GitHub repository (the Code link). `oauthClientId` is the public id of the app's OAuth client. Optional `hostsAccessAdmin: true` marks the one app whose menu holds the platform's access admin: "Manage access" links to its root page.
- **Projects** (`kind`: `tool` or `game`): `name` is a string, or per-language like the apps. `url` is the GitHub Pages address, or `null`: a project with `null` shows only its Code link.
- **Icons**: `icon` is a name from `src/icons.js`. An unknown name gets the generic `app` icon.
- **Languages**: a name or description is shown in the page's language, then in English, then the id is shown.

### Adding an app

1. On the platform, create the app's production OAuth client (the `oauth:clients` step) and note its client id.
2. Add an entry to `apps.json`: `id`, `kind: "app"`, `name` and `description` in en/fr/de, `icon`, `url`, `repo`, `oauthClientId`.
3. Commit. Nothing else changes: the tile, the access badge, the consent decision and the sign-out and delete texts come from the registry. `npm test` checks the entry's shape.

Adding a project is the same, in `projects`.

## Configuration

`config.js` holds public values only (the project URL and the publishable key, which browsers may see):

| Key | Meaning |
|---|---|
| `supabaseUrl`, `supabaseKey` | The Supabase project and its publishable key |
| `devRedirectHosts` | `localhost` and `127.0.0.1`: allowed as redirect targets for development clients only (any port: the check is on the host name) |

A development client needs a development OAuth client id in the registry. A value starting with `REPLACE_` is treated as unset: the consent page then refuses every request for that app, by design.

## Deploy

1. Repository settings → Pages: deploy from branch `main`, folder `/` (root).
2. `CNAME` contains `hub.tdouillard.fr`; DNS at OVH: `hub CNAME tdouillard.github.io.`
3. Enable *Enforce HTTPS* once the certificate is issued.
4. Commit `vendor/` (Pebble and fonts). Re-run `npm run vendor` when the shared Pebble styles change.

Do not commit `docs/` (the design mockup loads Google Fonts; it is not part of the site). `.gitignore` covers `node_modules`, `.env` and the test reports.

## How sign-in works

- The session is stored in `localStorage` under `hub.session`, on `hub.tdouillard.fr` only. The apps (other origins) cannot read it.
- The access token carries `app_access` (written by the platform's token hook, for example `{"alpha":"member","beta":"admin","platform":"admin"}`): one key per app id the user may use. The hub reads it to decide what to show. The apps and the database still enforce access (RLS). The hub is only a message, not a security boundary.
- **Single sign-on**: an app sends the browser to Supabase's OAuth server, which redirects to `/oauth/consent?authorization_id=…`. The consent page:
  1. signs the user in if needed (password, then the second factor if the account has one);
  2. loads the request and refuses it unless the client is the `oauthClientId` of a registered app **and** the redirect goes to that app's own domain;
  3. if the user has no access to that app, denies the request and shows *No access* (the app then shows its own page);
  4. otherwise approves it and sends the browser back to the app with a one-time code. No token ever travels in a URL.
- **Sign out of all apps** calls `POST /auth/v1/logout?scope=global`. The apps follow within a few minutes (access tokens live up to 15 minutes).
- **Delete my account everywhere** asks for the password again (the deletion needs a sign-in from the last 10 minutes), removes the profile photo from Storage, then calls `public.delete_my_account()`.
- The language is saved on the account (`user_metadata.language`), so the apps follow it. The theme stays on the device.

## Security

- Content-Security-Policy on every page (`<meta>`, because GitHub Pages cannot send headers): scripts, styles and fonts from this site only; requests only to the Supabase project and to this site's own `apps.json`. No inline scripts or styles (`style=""` is forbidden by the policy, so custom properties are set from JavaScript).
- Clickjacking: GitHub Pages cannot send `frame-ancestors`, so `src/framebust.js` hides the page when it is framed.
- No third-party scripts, fonts, or analytics.
- The consent page is the most sensitive page: keep it free of third-party code.

## Layout

```
index.html                 home: sign-in (signed out) and launcher (signed in)
oauth/consent/index.html   consent page (same styles and sign-in card)
config.js                  public platform configuration (see above)
apps.json                  the registry: apps and projects
src/hub.js                 home page: state, rendering, menu, sign-out, delete
src/consent.js             consent page entry
src/oauthConsent.js        consent decision logic (pure, unit tested)
src/registry.js            registry helpers: names by language, lookup by id and client id, fetch
src/signinView.js          sign-in card and second-factor step (both pages)
src/session.js             what to show on load (signed out, expired, second factor, offline)
src/auth.js                Supabase client (key hub.session, schema public)
src/appAccess.js           JWT payload and app_access
src/i18n.js                generic copy in English, French, German
src/prefs.js, src/ui.js, src/icons.js
styles/hub.css, styles/fonts.css
vendor/                    Pebble tokens and Nunito (generated by npm run vendor)
scripts/serve.js           local static server (serves only what the site publishes)
scripts/vendor.js          copies Pebble and the fonts
tests/unit/                node --test
tests/e2e/                 Playwright with the fake Supabase and the fake registry
tests/fixtures/            the fake apps and projects used by the tests
```

## Known limits

- A project's Open link needs its GitHub Pages site (`url` in `apps.json`); see decision 6.3 of the platform plan.
- When Supabase reports a request as already approved, the hub returns the redirect without checking the app access again; the app then shows its own No access page.
- "Manage access" opens the root page of the app flagged `"hostsAccessAdmin": true` in `apps.json`; the Access section is reached from that app's menu. Without such an app the link is hidden.
- The "give access" admin view of the design spec is not built here.
