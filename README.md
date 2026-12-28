# Hub

[![tests](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Ftdouillard%2Fhub%2Fbadges%2Ftests.json)](https://github.com/tdouillard/hub/actions/workflows/ci.yml)
[![coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Ftdouillard%2Fhub%2Fbadges%2Fcoverage.json)](https://github.com/tdouillard/hub/actions/workflows/ci.yml)

The front door of the family apps, at **https://hub.tdouillard.fr**. Static site (HTML, CSS, ES modules; no build step, no framework) served by GitHub Pages.

| Sign in | Your apps |
|---|---|
| ![Sign-in](screenshots/signin.png) | ![Launcher](screenshots/launcher.png) |

- **Sign-in**: one email and password for every app (single sign-on).
- **Your apps**: every app of the registry with what you may do in it (*Access*, *Admin*, *No access*), plus other public projects.
- **Account** (`/account/`): name, photo, email, password, other devices, language, theme, delete the account everywhere. See below.
- **Manage access** (`/admin/`, platform administrators only): add users, and who may use which app.
- **Invitation** (`/welcome/`): the page behind an invitation link, where a new user chooses their password.
- **`/oauth/consent`**: the page where Supabase asks the Hub to approve a sign-in into an app.

## Run it

```sh
npm install        # Playwright, Nunito fonts, shared-style-lib
npm run vendor     # copies Pebble CSS and fonts into vendor/ (commit the result)
npm start          # http://localhost:3020
npm test           # unit tests (node --test)
npm run test:ci    # same, plus lcov.info and junit.xml for the badges
npx playwright install chromium   # once
npm run test:e2e   # browser tests against a fake Supabase and a fake registry
```

Pebble comes from the `shared-style-lib` dependency. To take a release: `npm update shared-style-lib && npm run vendor`, commit `vendor/` (`npm test` fails while it is out of sync). To try local style changes: `PEBBLE_DIR=../shared-style-lib/pebble/src npm run vendor`.

`config.js` holds public values only: `supabaseUrl`, `supabaseKey` (publishable) and `devRedirectHosts` (`localhost`, `127.0.0.1`, allowed as redirect targets for development clients only).

The default branch is `dev`, in this repo and in every app and project: branch from `dev`, open PRs into `dev`.

## Test badges

`.github/actions/test-badges` turns a JUnit report and an lcov file into two [shields.io endpoint](https://shields.io/badges/endpoint-badge) files, `tests.json` ("345 passed", red as soon as one test fails) and `coverage.json` (line coverage). On a push to the default branch it force-pushes them, as a single commit, to the repo's `badges` branch; on pull requests it only writes the job summary. No third-party service and no secret: the job's `GITHUB_TOKEN` is enough, with `permissions: contents: write`.

In a repo's CI, after the tests (which must write `junit.xml` and `coverage/lcov.info`, and must not stop the job before this step):

```yaml
      - uses: tdouillard/hub/.github/actions/test-badges@dev
        if: always()
        with:
          junit: junit.xml
          lcov: coverage/lcov.info
```

Reporters: vitest `--reporter=default --reporter=junit --outputFile.junit=junit.xml --coverage` (lcov reporter on); node `--test --experimental-test-coverage --test-reporter=junit --test-reporter-destination=junit.xml --test-reporter=lcov --test-reporter-destination=lcov.info` (see `npm run test:ci`). README badges, with `<repo>` replaced:

```md
[![tests](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Ftdouillard%2F<repo>%2Fbadges%2Ftests.json)](https://github.com/tdouillard/<repo>/actions/workflows/ci.yml)
[![coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Ftdouillard%2F<repo>%2Fbadges%2Fcoverage.json)](https://github.com/tdouillard/<repo>/actions/workflows/ci.yml)
```

The badges show the last run on the default branch, a few minutes late (raw.githubusercontent and shields.io caches). Until the first run they show "invalid" or "inaccessible".

## Changelog and versions

Every repo has a `CHANGELOG.md`: one version per change that users can notice, newest first, `## x.y.z - YYYY-MM-DD` with a `### Minor Changes` (feature) or `### Patch Changes` (fix) list. Documentation, CI and internal changes have no version. The version at the top is the one in `package.json`; a repo without `package.json` has it in the changelog only.

`.github/actions/changelog` checks it in CI, right after the checkout. On a pull request titled `feat` or `fix` it also asks for a new version; the `no-version` label skips that (the label counts from the next push):

```yaml
      - uses: tdouillard/hub/.github/actions/changelog@dev
        with:
          files: package.json package-lock.json   # the default; missing files are skipped
```

Locally, from a repo's folder: `node ../hub/scripts/changelog/cli.js`.

A translated app also keeps `CHANGELOG.<lang>.md` next to `CHANGELOG.md`, for each language its UI has (`CHANGELOG.fr.md`, `CHANGELOG.de.md`). Each translation has the same versions, dates and `### ... Changes` headings as `CHANGELOG.md`, and the same number of items in each section; only the item text is translated. The check reads every `CHANGELOG.<lang>.md` in the folder against `CHANGELOG.md` and reports its problems. An app with a translated UI translates each new entry into every translation in the same commit or pull request. The Hub shows no changelog, so it has no translations.

An app that shows its version shows it with `<hub-changelog>` from the kit: the version line opens a "What's new" panel that reads the app's `CHANGELOG.md`, in the page's language when the app has translations. New apps start with it. How to add it, with or without a bundler, and with translations, is in the [kit's README](kit/README.md#the-changelog-panel-elementschangelogjs). An app that does not use the kit copies `kit/changelog.js` and `kit/elements/changelog.{js,css}` into `vendor/hub-kit/`, keeping the folders, and copies them again at each kit release: the automatic update does not reach copies.

## The registry: `apps.json`

`apps.json` is the only place that names an app or a project (`tests/unit/no-app-names.test.js` enforces it).

```json
{
  "apps": [{
    "id": "…", "kind": "app",
    "name": { "en": "…", "fr": "…", "de": "…" },
    "description": { "en": "…", "fr": "…", "de": "…" },
    "icon": "receipt", "url": "https://….example/", "repo": "…", "oauthClientId": "…"
  }],
  "projects": [{
    "id": "…", "name": "…", "description": { "en": "…" },
    "repo": "…", "url": null, "kind": "tool", "icon": "grid"
  }]
}
```

- **App**: `id` is its key in the token's `app_access` claim. `url` is its root (trailing slash): the tile opens it and the consent page only redirects to that domain. `repo` feeds the Code link and the release notices. `oauthClientId` is the public id of its OAuth client; a `REPLACE_…` placeholder makes the consent page refuse the app, by design.
- **Project** (`kind`: `tool` or `game`): `url` is its GitHub Pages address, or `null` to show only the Code link. Projects are normally added by the sync (see below). A project whose repo has no Hub badge is removed by it, so a hand-added entry needs the badge too.
- `icon` is a name from `src/icons.js` (unknown names get the generic icon). Text is shown in the page language, then English, then the id.

**Adding an app**: create its production OAuth client on the platform, add the entry (name and description in en/fr/de), commit. Tile, access badge, consent decision and sign-out texts all come from the registry; `npm test` checks the entry's shape. The `apps` list can also be generated from the platform repository: `node scripts/apps.js hub-registry --hub <path to this repo>`.

## Project sync

`.github/workflows/projects-sync.yml` keeps the `projects` of `apps.json` in step with the public GitHub repos of `tdouillard`. It runs every day at 05:17 UTC and on demand (*Actions → projects sync → Run workflow*).

A repo is listed when it is public, not a fork, not archived, not the repo of an app, and its README links to the Hub. The badge:

```md
[![Hub](https://img.shields.io/badge/listed%20on-Hub-5b6cff)](https://tdouillard.github.io/hub/)
```

The badge links to the GitHub Pages address, which redirects to https://hub.tdouillard.fr through `CNAME`. Links to either address count. The README structure every listed repo follows is in [`docs/readme-template.md`](docs/readme-template.md).

A listed entry is removed when its repo is deleted, archived, made private or forked, or when the badge is gone. A renamed repo keeps its entry, with `repo` and `url` set to the new name. Only `url` and `repo` of existing entries are updated, so hand edits to name, description, kind and icon stay.

A run that would remove every project (no repo has the badge, or a README glitch) aborts instead of writing.

For a new entry, an optional comment in the README sets the fields:

```md
<!-- hub: kind=game icon=swords name="Abyssal Pantheon" en="Auto-battler in the browser" fr="Auto-battler dans le navigateur" de="Auto-Battler im Browser" -->
```

The keys are `id`, `name`, `kind` (`tool` or `game`), `icon` (a name from `src/icons.js`), `en`, `fr` and `de`. Unknown keys are ignored. For the fields the comment leaves out, the sync asks GitHub Models (free, with the job's `models: read` permission) for a name, kind, icon and one-line descriptions in en, fr and de. If that call fails, it guesses the kind and icon from keywords and copies the English GitHub description into all three languages.

The sync commits to `chore/projects-sync`, opens a PR and squash-merges it, using the `SHARED_DEPS_TOKEN` secret so the merge triggers the Pages deploy.

To add the badge to the projects already listed, run once: `node scripts/sync-projects/add-badges.js [--apply]`. It needs `GH_TOKEN` (or `GITHUB_TOKEN`). Without `--apply` it only prints the change; with it, it opens and merges one PR per repo.

## The kit (`kit/`)

The client code every app shares to sign in through the Hub: PKCE sign-in, callback page template, session and Supabase client, `app_access` from the token, language and theme that follow the user, the account menu (`<hub-profile-menu>`) and the no-access card (`<hub-no-access>`). Apps import it as `hub/kit` (`npm install github:tdouillard/hub#semver:^0.2.0`) or vendor the folder when they have no build step. Releases are tags `kit-vX.Y.Z`; API and vendoring are in [`kit/README.md`](kit/README.md).

Account settings (name, photo, password, 2FA, language, sign out everywhere, deletion) live on the Hub only; apps link to `accountUrl()`. The Hub itself is not an OAuth client: its password sign-in is `src/auth.js`.

### Keeping apps on the latest kit and styles

The kit and shared-style-lib are git dependencies of the apps at a semver range (e.g. `"hub": "github:tdouillard/hub#semver:^0.2.0"`):

1. A release tag runs `shared-deps-notify.yml`, which sends a `shared-deps-release` event to every repository in `apps.json` (`apps[].repo`) and to the Hub.
2. There, `shared-deps.yml` re-resolves the ranges, runs `npm run vendor` if present and `npm test`. If anything changed it commits to `chore/shared-deps-update`, opens a PR and squash-merges it. Failing tests merge nothing.
3. It also runs every Monday 06:00 UTC and on demand (*Actions → shared deps → Run workflow*). Its check job fails on pushes and PRs when a dependency is behind the newest release in its range.

With a 0.x version, `^0.4.0` accepts only 0.4.x: a minor bump is breaking, so bump the range by hand. 

**Setup** (the Hub, shared-style-lib and each app): create a fine-grained personal access token owned by `tdouillard` (Contents and Pull requests read/write, Metadata read), save it as secret `SHARED_DEPS_TOKEN` (the default `GITHUB_TOKEN` cannot trigger the Pages deploy or cross-repository dispatches), copy `templates/consumer-shared-deps.yml` to `.github/workflows/shared-deps.yml` in the app, and list the app in `apps.json` with its `repo`.

## How sign-in works

- The session lives in `localStorage` (`hub.session`) on the Hub origin only; apps cannot read it.
- The access token carries `app_access`, written by the platform's token hook (e.g. `{"alpha":"member","platform":"admin"}`). The Hub reads it to decide what to show; the apps and the database still enforce access (RLS). The Hub is a message, not a security boundary.
- **Single sign-on**: an app sends the browser to Supabase's OAuth server, which redirects to `/oauth/consent?authorization_id=…`. The consent page signs the user in if needed (password, then second factor), refuses the request unless the client is a registered app's `oauthClientId` **and** the redirect goes to that app's own domain, denies it if the user has no access to the app, and otherwise approves and returns to the app with a one-time code. No token ever travels in a URL.
- The token is renewed on every page load, so badges and consent follow the current rules.
- **Signing out of an app** (`auth.signOut()` in the kit) ends its session, then opens `/signout/?return=<the app's sign-in URL>`: the Hub session ends on this browser, the user sees the sign-in card and lands back on the app, never on the Hub home. `return` is only accepted for our authorize endpoint, a registered client and that app's domain.
- **Sign out of all apps** calls `POST /auth/v1/logout?scope=global`; apps follow within 15 minutes (token lifetime).
- **Delete my account** asks for the password again (a sign-in from the last 10 minutes is required), removes the photo from Storage, then calls `public.delete_my_account()`.
- The language is saved on the account (`user_metadata.language`); the theme stays on the device.

## The account page (`/account/`)

The one place where a person manages their account, for every app. It is the kit's settings page (`<hub-settings>`, see [`kit/README.md`](kit/README.md)) with three sections:

- **Profile**: photo (JPEG, PNG or WebP up to 2 MB, redrawn as a 512-pixel JPEG so no metadata is kept) and username (saved in `user_metadata.username`).
- **Security**: email change (a 6-digit code is emailed to the current address first, then the new address is set with it), a password reset link (one per minute), sign out of the other devices (`scope=others`).
- **Delete account**: asks for the password again and the typed email, then removes the photo and calls `delete_my_account`.

The language and theme sections are the shared ones. Apps link here with `accountUrl()`, which adds `?return=<the app's URL>`: a link back to the app is shown only when `return` is a path of this site or the https URL of a registered app (`safeReturn` in `src/auth.js`). Signed out, the sign-in card is shown on this page and the page opens once signed in.

## Manage access (`/admin/`)

For platform administrators (`app_access.platform = "admin"`); everyone else sees *No access* and no link. Four lists:

- **Apps**: each app's default access (allow or deny) and default role.
- **Groups**: create, rename, delete; members; per-app rules (allow or deny, with a role).
- **Users**: a table of users by apps. Each cell shows *Access* (with *Member* or *Admin*) or *Denied*, and under it where the access comes from: *Personal rule* (with its end date, if any), *Group:* and its name, or *By default*. Click a cell to set or remove the user's personal rule for that app, with an optional end date. Add a user (see below). A search by name or email, and a filter by access (only admins, or only denied, in one app or any), narrow the table.
- **Domains**: a hostname served by an app or the auth API. Adding one shows the TXT record to create (`_platform-verify.<hostname>`); *Mark as verified* confirms it (the database does not look up DNS), then run the auth-config sync in the platform repository.

### Adding a user

*Add a user* takes an email, the groups to join and one choice per app (*Default*, *Member*, *Administrator*, *No access*). The account is created, its groups and rules are written with the same RPCs as the lists, and the page shows an **invitation link** for the administrator to send: the project has no SMTP, so no email goes out. The person opens it, chooses a password on `/welcome/` and is signed in.

- The link works once and expires after the project's *Email OTP expiration* (Supabase dashboard, Authentication settings). Adding the same email again gives a new link, until the account is active; an active account is refused.
- The token is in the URL fragment and is only used when the password is submitted, so link previews do not use it up.
- Sign-up stays closed. The account is created by the Edge Function `access-invite-user` (`supabase/functions/`), which first has the database check that the caller is a platform administrator. It uses the service key Supabase gives it; there is no secret to set.

Deploy the function once, and again after changing it: `npx supabase functions deploy access-invite-user --project-ref <ref>`. Until then, adding a user shows that the invitation service cannot be reached.

### Rules

Rules apply in this order: the user's own rule, else a rule of one of their groups, else the app's default. A change reaches the user at the next sign-in or token refresh (within 15 minutes).

Every read and change is a `POST /rest/v1/rpc/access_*` with the administrator's token; the database refuses any other caller (`42501`, see `admin.sql` in the platform repository). Known errors are shown translated, others as *Action failed:* plus the server's message. Logic is in `src/accessAdmin.js` (pure, unit tested); `src/admin.js` only renders.

## Deploy and security

1. Pages: deploy from `dev`, folder `/`. `CNAME` is `hub.tdouillard.fr` (OVH DNS: `hub CNAME tdouillard.github.io.`). Enable *Enforce HTTPS* once the certificate is issued.
2. Commit `vendor/` (Pebble and fonts). Do not commit `docs/` (design mockup, loads Google Fonts).

- A Content-Security-Policy `<meta>` on every page: scripts from this site and the Stats tracker (`https://stats.tdouillard.fr`), styles and fonts from this site only, requests only to the Supabase project and this site's `apps.json`; no inline scripts or styles.
- `src/framebust.js` hides the page when framed (Pages cannot send `frame-ancestors`).
- Page views on the home, account and admin pages are counted anonymously by Stats (`https://stats.tdouillard.fr`): no cookies, no IP stored. Otherwise no third-party scripts or fonts; keep the consent, sign-out and invitation pages free of third-party code.

## Layout

```
index.html, oauth/consent/, admin/, account/, welcome/   pages: home (sign-in / launcher), consent, access admin, account settings, invitation
config.js, apps.json                 public configuration and the registry
src/                                 hub.js (home), consent.js, admin.js, accessAdmin.js, welcome.js, invite.js, oauthConsent.js,
                                     registry.js, signinView.js, session.js, auth.js, appAccess.js, i18n.js, prefs.js, ui.js, icons.js
kit/                                 the shared client for the apps (package hub/kit)
styles/, vendor/                     Hub CSS; Pebble and Nunito (generated by npm run vendor)
scripts/                             serve.js, vendor.js, shared-deps/ (update, check, notify)
supabase/                            the Edge Function access-invite-user
templates/                           consumer-shared-deps.yml
.github/workflows/                   shared-deps*.yml, kit-release.yml
tests/                               unit/ (node --test), e2e/ (Playwright), fixtures/ (fake apps)
```

## Known limits

- A project's Open link needs its GitHub Pages site (`url` in `apps.json`).
- When Supabase reports a request as already approved, the Hub returns the redirect without rechecking app access; the app then shows its own No access page.
- The "give access" view of the design spec is not built.
