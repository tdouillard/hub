# Hub

The front door of the family apps at **https://hub.tdouillard.fr**:

- **Sign-in**: one email and password for every app.
- **Your apps**: every app of the registry, with what you may do in each (*Access*, *Admin*, or *No access*).
- **Other projects**: public pages and code, no sign-in.
- **Manage access** (`/admin/`): platform administrators only. Who may use which app: the apps' defaults, groups, each user's rules (with an optional end date) and the domains. See *The access admin* below.
- **Account**: sign out of all apps, delete your account everywhere, language and theme.
- **`/oauth/consent`**: the page where Supabase asks the hub to approve a sign-in into one of the apps (single sign-on).

Static site: HTML, CSS and ES modules, no build step, no framework. It is served by GitHub Pages from this repository.

## Run it locally

```sh
npm install          # dev tools: Playwright, Nunito fonts
npm run vendor       # copies Pebble CSS and the fonts into vendor/ (commit the result)
npm start            # http://localhost:3020
```

Pebble (tokens, buttons, segmented control, dropdown, popover menu) comes from the shared style package, the `shared-style-lib` dependency. `npm run vendor` copies its CSS and `dropdown.js` into `vendor/pebble/` so GitHub Pages serves them itself. To take a new Pebble release: `npm update shared-style-lib && npm run vendor`, commit `vendor/`. `npm test` fails (`vendor-in-sync`) while `vendor/pebble` differs from the installed package. To try unreleased style changes from a local checkout, run `PEBBLE_DIR=../shared-style-lib/pebble/src npm run vendor`.

## Tests

```sh
npm test             # unit tests (node --test): app access, OAuth consent logic, access admin, registry, auth client, apps.json, i18n, guard, the shared kit (kit-*.test.js)
npx playwright install chromium   # once
npm run test:e2e     # browser tests against a fake Supabase (page.route): sign-in, launcher, account, consent, access admin, layout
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

- **Apps** (`kind: "app"`): `id` is the key of the app in the `app_access` claim of the token (see below). `name` and `description` are per language. `url` is the app's https address (its root, with a trailing slash): the tile opens it, and the consent page only sends the browser back to that domain. `repo` is the GitHub repository (the Code link). `oauthClientId` is the public id of the app's OAuth client.
- **Projects** (`kind`: `tool` or `game`): `name` is a string, or per-language like the apps. `url` is the GitHub Pages address, or `null`: a project with `null` shows only its Code link.
- **Icons**: `icon` is a name from `src/icons.js`. An unknown name gets the generic `app` icon.
- **Languages**: a name or description is shown in the page's language, then in English, then the id is shown.

### Adding an app

1. On the platform, create the app's production OAuth client (the `oauth:clients` step) and note its client id.
2. Add an entry to `apps.json`: `id`, `kind: "app"`, `name` and `description` in en/fr/de, `icon`, `url`, `repo`, `oauthClientId`. Until the client exists, `oauthClientId` is a `REPLACE_…` placeholder: the consent page then refuses the app, by design.
3. Commit. Nothing else changes: the tile, the access badge, the consent decision and the sign-out and delete texts come from the registry. `npm test` checks the entry's shape.

Adding a project is the same, in `projects`.

The `apps` list can also be generated from the platform registry, so the two do not drift: in the platform repository, run `node scripts/apps.js hub-registry --hub <path to this repository>`. Commit the regenerated `apps.json` either way.

## The kit (`kit/`)

`kit/` is the one client code every app shares to sign in through the Hub: PKCE sign-in, the callback page template, the session and Supabase client, app access from the token, the language and theme that follow the user across the apps, and the account menu (`<hub-profile-menu>`) and the no-access card (`<hub-no-access>`). Apps import it as the package `hub/kit` (`npm install github:tdouillard/hub#semver:^0.1.0`), or vendor the folder when they have no build step. Releases are tags `kit-vX.Y.Z`.

The rule the kit follows: account settings (name, photo, password, two-factor authentication, language, sign out everywhere, delete the account) live on the Hub only. Apps link to `accountUrl()`; they do not build these pages. The API, the versioning and the vendoring are in [`kit/README.md`](kit/README.md).

The hub uses the kit for its language and theme (`src/prefs.js`). It is not an OAuth client itself: its password sign-in (`src/auth.js`) stays as it is.

## Keeping apps on the latest kit and styles

The kit (`kit/`, tags `kit-vX.Y.Z`) and shared-style-lib (tags `vX.Y.Z`) are git dependencies of the apps, at a semver range
such as `"hub": "github:tdouillard/hub#semver:^0.2.0"`. The flow keeps them current:

1. A release tag runs `shared-deps-notify.yml` in the package's repository. It sends a `shared-deps-release` event to every
   repository in `apps.json` (`apps[].repo`) and to the hub.
2. In each of those repositories, `shared-deps.yml` re-resolves the git ranges (`npm install`), runs `npm run vendor` when the
   repository has it, and runs `npm test`. If anything changed, it commits to `chore/shared-deps-update`, opens a PR and
   squash-merges it. When the tests fail, nothing is merged.
3. The same workflow runs every Monday (06:00 UTC) and on demand. Its check job runs on each push to `main` and each pull
   request: it fails when a shared package is behind the newest release in its range.

**0.x caveat.** With a 0.x version, a caret range such as `^0.4.0` accepts only 0.4.x. A minor release (0.5.0) counts as
breaking, so it is **not** applied automatically: bump the range by hand in the app. Major releases work the same way.

### Setup

For the hub, shared-style-lib and each app repository:

1. Create a fine-grained personal access token owned by `tdouillard`, with access to these repositories and **Contents**
   (read and write), **Pull requests** (read and write) and **Metadata** (read).
2. Save it as the repository secret `SHARED_DEPS_TOKEN`. A personal token is needed (not the default `GITHUB_TOKEN`): the merge
   must trigger the Pages deploy, and the dispatches to other repositories must be allowed.
3. In an app, copy `templates/consumer-shared-deps.yml` to `.github/workflows/shared-deps.yml`. The file explains the secret.
4. A new app must also be listed in `apps.json`, with its `repo`, so that it receives the release notices.

### Running it by hand

In the repository: **Actions → shared deps → Run workflow**. This runs the update job. The check job runs on its own, on
each push and pull request.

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
4. Commit `vendor/` (Pebble and fonts). After a new shared-style-lib release: `npm update shared-style-lib && npm run vendor`.

Do not commit `docs/` (the design mockup loads Google Fonts; it is not part of the site). `.gitignore` covers `node_modules`, `.env` and the test reports.

## How sign-in works

- The session is stored in `localStorage` under `hub.session`, on `hub.tdouillard.fr` only. The apps (other origins) cannot read it.
- The access token carries `app_access` (written by the platform's token hook, for example `{"alpha":"member","beta":"admin","platform":"admin"}`): one key per app id the user may use. The hub reads it to decide what to show. The apps and the database still enforce access (RLS). The hub is only a message, not a security boundary.
- **Single sign-on**: an app sends the browser to Supabase's OAuth server, which redirects to `/oauth/consent?authorization_id=…`. The consent page:
  1. signs the user in if needed (password, then the second factor if the account has one);
  2. loads the request and refuses it unless the client is the `oauthClientId` of a registered app **and** the redirect goes to that app's own domain;
  3. if the user has no access to that app, denies the request and shows *No access* (the app then shows its own page);
  4. otherwise approves it and sends the browser back to the app with a one-time code. No token ever travels in a URL.
- **The token is renewed on every page load** so the badges and the consent decision follow the current rules: `app_access` is written when a token is issued, so a rule granted after sign-in would otherwise show *No access* until the token expired.
- **Signing out of an app** (`auth.signOut()` in the kit) ends the app's session, then opens `/signout/?return=<the app's sign-in URL>`. That page ends the hub session on this browser and continues to the app's sign-in, so the user sees the hub's sign-in card and, after signing in, lands back on the app, never on the hub's home. `return` is accepted only for our authorize endpoint, a registered app's client and that app's own domain. Apps take this by updating the kit and no longer redirecting to the hub themselves.
- **Sign out of all apps** calls `POST /auth/v1/logout?scope=global`. The apps follow within a few minutes (access tokens live up to 15 minutes).
- **Delete my account everywhere** asks for the password again (the deletion needs a sign-in from the last 10 minutes), removes the profile photo from Storage, then calls `public.delete_my_account()`.
- The language is saved on the account (`user_metadata.language`), so the apps follow it. The theme stays on the device.

## The access admin (`/admin/`)

Platform administrators (`app_access.platform = "admin"` in the token) manage who may use which app. The account menu's *Manage access* opens the page in the same tab; anyone else sees *No access* there, and the link is hidden from them. Without a session the page shows the sign-in card first.

Four lists:

- **Apps**: each app's default access (allow or deny) and default role. The names come from `apps.json` in the page's language; an app that `apps.json` does not list shows the name the database gives.
- **Groups**: create, rename, delete; members; per-app rules (allow or deny, with a role).
- **Users**: the access each user has now (what their next token will say), and their own rules per app, each with an optional end date (the chosen day, to 23:59 local time).
- **Domains**: a hostname served by an app or by the auth API. Adding one shows the TXT record to create at the DNS provider (`_platform-verify.<hostname>` = a token). *Mark as verified* then confirms it: the database does not look up DNS. After verifying, run the auth-config sync in the platform repository so Supabase accepts the links.

Rules apply in this order: the user's own rule, else a rule of one of the user's groups, else the app's default. A change reaches the user at the next sign-in or token refresh (within 15 minutes).

How it works:

- Every read and change is a `POST` to `/rest/v1/rpc/access_*` (the `public` schema) with the administrator's token, through the hub's auth client (token refresh, one retry on 401). The four lists are read one after the other, so a refresh token is used once. After each change the lists are read again.
- The database refuses any caller without the platform admin role (`42501`, see `admin.sql` in the platform repository). The hub hides the page from the others: a message, not a security boundary.
- Errors the database names are shown in English, French or German (for example *Enter a name.* for `invalid_name`). Any other error shows *Action failed:* with the server's message.
- Pure logic (request building, error mapping, data shaping) is in `src/accessAdmin.js` and unit tested; `src/admin.js` only renders and wires the events.

## Security

- Content-Security-Policy on every page (`<meta>`, because GitHub Pages cannot send headers): scripts, styles and fonts from this site only; requests only to the Supabase project and to this site's own `apps.json`. No inline scripts or styles (`style=""` is forbidden by the policy, so custom properties are set from JavaScript).
- Clickjacking: GitHub Pages cannot send `frame-ancestors`, so `src/framebust.js` hides the page when it is framed.
- No third-party scripts, fonts, or analytics.
- The consent page is the most sensitive page: keep it free of third-party code.

## Layout

```
index.html                 home: sign-in (signed out) and launcher (signed in)
oauth/consent/index.html   consent page (same styles and sign-in card)
admin/index.html           Manage access: the platform's access admin (platform administrators only)
config.js                  public platform configuration (see above)
apps.json                  the registry: apps and projects
src/hub.js                 home page: state, rendering, menu, sign-out, delete
src/consent.js             consent page entry
src/admin.js               access admin page: gate, lists, changes (entry of admin/index.html)
src/accessAdmin.js         access admin: RPC repository, error messages, data shaping (pure, unit tested)
src/oauthConsent.js        consent decision logic (pure, unit tested)
src/registry.js            registry helpers: names by language, lookup by id and client id, fetch
src/signinView.js          sign-in card and second-factor step (shared by the pages)
src/session.js             what to show on load (signed out, expired, second factor, offline)
src/auth.js                Supabase client (key hub.session, schema public)
src/appAccess.js           JWT payload and app_access
src/i18n.js                generic copy in English, French, German
src/prefs.js, src/ui.js, src/icons.js
kit/                       the shared client for the apps (package hub/kit): sign-in, session, access, prefs, elements; see kit/README.md
styles/hub.css, styles/admin.css, styles/fonts.css
vendor/                    Pebble tokens and Nunito (generated by npm run vendor)
scripts/serve.js           local static server (serves only what the site publishes)
scripts/vendor.js          copies Pebble and the fonts
scripts/shared-deps/       lib, update, check and notify for the shared packages (run by the reusable workflows)
.github/workflows/         shared-deps.yml (the update and check caller), kit-release.yml (notifies the apps on a kit tag), shared-deps-{update,check,notify}.yml (reusable)
tests/unit/                node --test
tests/e2e/                 Playwright with the fake Supabase and the fake registry
tests/fixtures/            the fake apps and projects used by the tests
```

## Known limits

- A project's Open link needs its GitHub Pages site (`url` in `apps.json`); see decision 6.3 of the platform plan.
- When Supabase reports a request as already approved, the hub returns the redirect without checking the app access again; the app then shows its own No access page.
- The "give access" admin view of the design spec is not built here.
