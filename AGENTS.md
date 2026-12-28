# AGENTS.md

## Commands
- Install: `npm install`
- Run: `npm start` (http://localhost:3020)
- Test: `npm test` (must pass before every commit); `npm run test:ci` also writes `lcov.info` and `junit.xml`
- Browser tests: `npx playwright install chromium` once, then `npm run test:e2e`
- Pebble styles: `npm run vendor` after updating `shared-style-lib`, and commit `vendor/`

## Stack and layout
- Static site served by GitHub Pages from `dev`: HTML, CSS, ES modules, no build step, no framework.
- `src/` pages' code, `kit/` the client library the apps import (released as `kit-vX.Y.Z` tags), `styles/`, `vendor/` (generated).
- `apps.json` is the only place that names an app or a project (`tests/unit/no-app-names.test.js` enforces it).
- `scripts/sync-projects/` daily projects sync, `scripts/shared-deps/` shared-dependency updates, `scripts/test-badges/` + `.github/actions/test-badges/` the tests and coverage badges every repo uses.
- `scripts/changelog/` + `.github/actions/changelog/`: the changelog check every repo uses (rules in the README).
- `docs/readme-template.md`: the README / AGENTS.md structure for every repo listed on the Hub.

## Conventions
- Default branch is `dev` (here and in every app and project): branch from `dev`, open PRs into `dev`. There is no `main`.
- Conventional Commits with a scope, e.g. `feat(hub): …`, `fix(kit): …`. One topic per PR.
- Text shown to users goes through i18n in en, fr and de.
- Every change users can notice adds a version at the top of `CHANGELOG.md` in the same commit or PR (feature = minor, fix = patch; docs, CI and internal changes need none) and sets it in `package.json` and `package-lock.json`.
- An app with a translated UI translates each new entry into every `CHANGELOG.<lang>.md` in the same commit or PR: the same versions, dates and sections, the same item count (the CI check reads them). The Hub shows no changelog, so it has no translations.
- No new dependency without a reason in the PR.

## Don't
- Don't put secrets in `config.js` (public values only) or anywhere in the repo.
- Don't edit `vendor/` by hand.
- Don't rename `dev` or the shared workflows' paths: other repos call `tdouillard/hub/.github/workflows/…@dev` and `tdouillard/hub/.github/actions/{test-badges,changelog}@dev`.
- Don't change the Hub badge format without updating `HUB_LINK_RE` in `scripts/sync-projects/lib.js`: the sync removes projects whose badge it no longer recognises.

## Verification
- `npm test` passes; for UI changes also `npm run test:e2e`, and refresh `screenshots/` if the look changed.
