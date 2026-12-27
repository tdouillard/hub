# Changelog

One version per change that users of the Hub can notice, newest first. A feature bumps the minor version (1.x.0), a fix bumps the patch version (1.x.y), and the first release is 1.0.0. Documentation, CI, tests and other internal changes have no version. The version at the top is the one in `package.json` and `package-lock.json`; the Hub does not show it.

The kit (`kit/`, the client library the apps import) has its own releases, tagged `kit-vX.Y.Z`. Its numbers are separate from these, and its changes are not listed here.

The versions were numbered afterwards from the commit history: `package.json` has said 1.0.0 since the first commit, so everything up to 2026-12-05 is the first release, 1.0.0.

## 1.8.2 - 2026-12-26

### Patch Changes

- Several open tabs share one session: renewing it in one tab no longer signs the others out. (`79d2a2a`)
- Signing out ends the session on this device only, not on the other devices. (`79d2a2a`)
- Sign-in is a real form: Safari offers to save the password, and Enter submits it. (`79d2a2a`)
- The Hub works on Safari before 15.4 and in browsers that refuse site storage. (`79d2a2a`)

## 1.8.1 - 2026-12-26

### Patch Changes

- Browsers no longer offer to translate the Hub pages, which changed the Hub's text. (`43d65f0`)

## 1.8.0 - 2026-12-25

### Minor Changes

- The access admin shows users as a table: one row per user, one column per app (Member, Admin or Denied), with where each right comes from. A cell opens a dialog to change the personal rule. Search by name or email, and filters for admins and denied users. (`a3c0824`)

## 1.7.0 - 2026-12-25

### Minor Changes

- Admins add users with their permissions through an invitation link. (`59a8eab`)

## 1.6.0 - 2026-12-21

### Minor Changes

- Visit statistics for the apps moved from the projects to the launcher, as an app that signs in through the Hub. (`ad85ad6`)

## 1.5.0 - 2026-12-19

### Minor Changes

- The projects list gains a project of daily sports and esports quiz mini-games. (`5226315`)

## 1.4.0 - 2026-12-18

### Minor Changes

- The launcher lists a new app: language learning with pixel-art mini-games, which signs in through the Hub. (`c1260c0`)

## 1.3.0 - 2026-12-14

### Minor Changes

- The projects list gains a detective game set in an isometric manor. (`d098183`)

## 1.2.0 - 2026-12-09

### Minor Changes

- Account page: change your profile photo and username, your email (with a code) and your password, sign out other devices, set your preferences, and delete your account everywhere. The account menu links to it. (`46a8eab`)

## 1.1.1 - 2026-12-09

### Patch Changes

- The saved theme is applied before the page appears, so dark mode no longer flashes white. (`a4229c3`)

## 1.1.0 - 2026-12-09

### Minor Changes

- The projects list gains an auto-battler, with a swords icon. (`69930fb`)

## 1.0.1 - 2026-12-06

### Patch Changes

- Access changes show without signing in again: the session is renewed when the page loads. (`073e8fa`)
- Signing out of an app goes through the Hub's sign-out page, then back to the Hub's sign-in. (`073e8fa`)

## 1.0.0 - 2026-12-05

### Major Changes

- Sign in with your Hub account, with email and password and a second-factor step when it is on. (`c78019e`)
- The launcher shows the apps you can use, marked Access, Admin or No access, and the projects, with filters. The language and theme are saved on your account. (`c78019e`, `6fae1fe`)
- Sign out of all apps at once, or delete your account everywhere. (`c78019e`)
- Sign-in requests from the apps are approved only for the apps you can use; the others see a No access screen. (`7721af2`)
- Platform admins open the access admin from Manage access, to see and change who can use each app, by user, group or domain. (`5a39c48`, `33618f3`, `f4d84ed`, `d03f405`)
- The language and theme menus are rounded like the rest of the Hub, and the account menu fits small screens. (`6fae1fe`, `9e65938`)
- The apps and projects come from one list; a notice with a Retry button appears when it cannot be loaded. (`094377b`, `fb34e43`)
