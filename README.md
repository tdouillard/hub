# Hub

The front door of the family apps at **https://hub.tdouillard.fr**:

- **Sign-in**: one email and password for every app.
- **Your apps**: Expenses and Library, with what you may do in each (*Access*, *Admin*, or *No access*).
- **Other projects**: public pages and code, no sign-in.
- **Account**: sign out of all apps, delete your account everywhere, language and theme.
- **`/oauth/consent`**: the page where Supabase asks the hub to approve a sign-in into Expenses or Library (single sign-on).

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
npm test             # unit tests (node --test): app access, OAuth consent logic, auth client, apps.json, i18n
npx playwright install chromium   # once
npm run test:e2e     # browser tests against a fake Supabase (page.route): sign-in, launcher, account, consent, layout
```

The e2e tests never reach the real project: every request to the Supabase URL is answered by `tests/e2e/fake-hub.js`.

## Configuration

`config.js` holds public values only (the project URL and the publishable key, which browsers may see):

| Key | Meaning |
|---|---|
| `supabaseUrl`, `supabaseKey` | Project A and its publishable key |
| `expensesUrl`, `libraryUrl` | The apps |
| `accessAdminUrl` | Where platform admins go for "Manage access" (currently the Expenses app root: it has no deep link to its Access section) |
| `oauthClients` | **OAuth client ids of the apps, by app id.** Placeholders (`REPLACE_WITH_…_CLIENT_ID`) until the platform creates the public clients (`oauth:clients`). While they are placeholders the consent page refuses every request, by design |
| `devRedirectHosts` | `localhost` and `127.0.0.1`: allowed as redirect targets for development clients only (any port: the check is on the host name). Local dev servers: Expenses on port 3003, Library on 5173 |

`apps.json` lists the tiles: apps (`id` = the key of `app_access` in the token, `url`, `repo`, `icon`) and projects (`repo`, `kind`, `icon`, `url`). A project with `"url": null` has no GitHub Pages site and shows only its Code link. The tests check that every project has the fields and that each `url` is null or the project's own GitHub Pages address. Descriptions live in `src/i18n.js` (`d_<id>`).

## Deploy

1. Repository settings → Pages: deploy from branch `main`, folder `/` (root).
2. `CNAME` contains `hub.tdouillard.fr`; DNS at OVH: `hub CNAME tdouillard.github.io.`
3. Enable *Enforce HTTPS* once the certificate is issued.
4. Commit `vendor/` (Pebble and fonts). Re-run `npm run vendor` when the shared style library changes.

Do not commit `docs/` (the design mockup loads Google Fonts; it is not part of the site). `.gitignore` covers `node_modules`, `.env` and the test reports.

## How sign-in works

- The session is stored in `localStorage` under `hub.session`, on `hub.tdouillard.fr` only. The apps (other origins) cannot read it.
- The access token carries `app_access` (written by the platform's token hook, for example `{"expenses":"member","library":"admin","platform":"admin"}`). The hub reads it to decide what to show. The apps and the database still enforce access (RLS). The hub is only a message, not a security boundary.
- **Single sign-on**: an app sends the browser to Supabase's OAuth server, which redirects to `/oauth/consent?authorization_id=…`. The consent page:
  1. signs the user in if needed (password, then the second factor if the account has one);
  2. loads the request and refuses it unless the client is one of ours **and** the redirect goes to that app's own domain;
  3. if the user has no access to that app, denies the request and shows *No access* (the app then shows its own page);
  4. otherwise approves it and sends the browser back to the app with a one-time code. No token ever travels in a URL.
- **Sign out of all apps** calls `POST /auth/v1/logout?scope=global`. The apps follow within a few minutes (access tokens live up to 15 minutes).
- **Delete my account everywhere** asks for the password again (the deletion needs a sign-in from the last 10 minutes), removes the profile photo from Storage, then calls `public.delete_my_account()`.
- The language is saved on the account (`user_metadata.language`), so the apps follow it. The theme stays on the device.

## Security

- Content-Security-Policy on every page (`<meta>`, because GitHub Pages cannot send headers): scripts, styles and fonts from this site only; requests only to the Supabase project. No inline scripts or styles (`style=""` is forbidden by the policy, so custom properties are set from JavaScript).
- Clickjacking: GitHub Pages cannot send `frame-ancestors`, so `src/framebust.js` hides the page when it is framed.
- No third-party scripts, fonts, or analytics.
- The consent page is the most sensitive page: keep it free of third-party code.

## Layout

```
index.html                 home: sign-in (signed out) and launcher (signed in)
oauth/consent/index.html   consent page (same styles and sign-in card)
config.js                  public configuration (see above)
apps.json                  tiles: apps and projects
src/hub.js                 home page: state, rendering, menu, sign-out, delete
src/consent.js             consent page entry
src/oauthConsent.js        consent decision logic (pure, unit tested)
src/signinView.js          sign-in card and second-factor step (both pages)
src/session.js             what to show on load (signed out, expired, second factor, offline)
src/auth.js                Supabase client (copy of the Expenses client, key hub.session, schema public)
src/appAccess.js           JWT payload and app_access (same logic as Library)
src/i18n.js                English, French, German
src/prefs.js, src/ui.js, src/icons.js
styles/hub.css, styles/fonts.css
vendor/                    Pebble tokens and Nunito (generated by npm run vendor)
scripts/serve.js           local static server (serves only what the site publishes)
scripts/vendor.js          copies Pebble and the fonts
tests/unit/                node --test
tests/e2e/                 Playwright with the fake Supabase
```

## Known limits

- A project's Open link needs its GitHub Pages site (`url` in `apps.json`); see decision 6.3 of the platform plan.
- When Supabase reports a request as already approved, the hub returns the redirect without checking the app access again; the app then shows its own No access page.
- "Manage access" opens the Expenses app; the Access section is reached from its menu.
- The "give access" admin view of the design spec is not built here.
