import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as kit from '../../kit/index.js';
import { kitText } from '../../kit/i18n.js';
import { defineHubElements, ELEMENTS } from '../../kit/elements/index.js';
import { DEFAULT_LABELS as MENU_LABELS, initialsOf, labelsWithDefaults } from '../../kit/elements/profile-menu.js';
import { DEFAULT_LABELS as ACCESS_LABELS, labelsWithDefaults as accessLabelsWithDefaults } from '../../kit/elements/no-access.js';
import { HubAppHeader } from '../../kit/elements/app-header.js';
import { HubSettings, fieldInputId, navItems, sectionDomId } from '../../kit/elements/settings.js';
import {
  HubChangelog, TEXTS as CHANGELOG_TEXTS, dateLabel, hasUnseen, langOf, markSeen, seenKey, textsFor, translationLangs, translationUrl,
  versionText, versionsOf,
} from '../../kit/elements/changelog.js';

/* jsdom is not a dependency of the hub, so the components are tested through their pure helpers. The modules themselves
   must still import cleanly without a DOM (the kit index is imported by Node-side code too). */

test('initialsOf takes the first letter of the first and the last word', () => {
  assert.equal(initialsOf('Ada Lovelace'), 'AL');
  assert.equal(initialsOf('jean-pierre dupont'), 'JD');
  assert.equal(initialsOf('  ada   king  smith '), 'AS');
});

test('initialsOf takes two letters of a single word, and ? for nothing', () => {
  assert.equal(initialsOf('alice'), 'AL');
  assert.equal(initialsOf('ada.lovelace'), 'AL');
  assert.equal(initialsOf('x'), 'X');
  assert.equal(initialsOf(''), '?');
  assert.equal(initialsOf(undefined), '?');
  assert.equal(initialsOf(null), '?');
});

test('initialsOf keeps whole characters, not UTF-16 halves', () => {
  assert.equal(initialsOf('Éloïse Ö'), 'ÉÖ');
});

test('labelsWithDefaults keeps the English defaults and takes the host strings', () => {
  const labels = labelsWithDefaults({ openHub: 'Ouvrir le hub', signOut: 'Se déconnecter' });
  assert.equal(labels.openHub, 'Ouvrir le hub');
  assert.equal(labels.signOut, 'Se déconnecter');
  assert.equal(labels.account, MENU_LABELS.account);
  assert.equal(labels.menu, 'Account menu');
});

test('labelsWithDefaults ignores values that are not strings, and missing input', () => {
  assert.deepEqual(labelsWithDefaults({ account: 42, language: null, signIn: { x: 1 } }), MENU_LABELS);
  assert.deepEqual(labelsWithDefaults(undefined), MENU_LABELS);
  assert.deepEqual(labelsWithDefaults('text'), MENU_LABELS);
});

test('the no-access card has its own defaults, with the {app} placeholder', () => {
  assert.equal(ACCESS_LABELS.text, 'Ask the administrator to give you access to {app}.');
  const labels = accessLabelsWithDefaults({ title: 'Pas d’accès', back: 'Retour' });
  assert.equal(labels.title, 'Pas d’accès');
  assert.equal(labels.back, 'Retour');
  assert.equal(labels.app, 'this app');
});

test('the default labels are frozen', () => {
  assert.equal(Object.isFrozen(MENU_LABELS), true);
  assert.equal(Object.isFrozen(ACCESS_LABELS), true);
});

test('defineHubElements does nothing and reports false outside a browser', () => {
  assert.equal(globalThis.customElements, undefined);
  assert.equal(defineHubElements(), false);
});

test('the element registry names the five components of the kit', () => {
  assert.deepEqual(Object.keys(ELEMENTS).sort(), ['hub-app-header', 'hub-changelog', 'hub-no-access', 'hub-profile-menu', 'hub-settings']);
  assert.equal(ELEMENTS['hub-changelog'], HubChangelog);
  assert.equal(ELEMENTS['hub-app-header'], HubAppHeader);
  assert.equal(ELEMENTS['hub-settings'], HubSettings);
});

test('the menu has English defaults for the theme switch and the Settings item', () => {
  assert.equal(MENU_LABELS.theme, 'Theme');
  assert.equal(MENU_LABELS.light, 'Light');
  assert.equal(MENU_LABELS.dark, 'Dark');
  assert.equal(MENU_LABELS.settings, 'Settings');
  const labels = labelsWithDefaults({ theme: 'Thème', dark: 'Sombre' });
  assert.equal(labels.theme, 'Thème');
  assert.equal(labels.dark, 'Sombre');
  assert.equal(labels.light, 'Light');
});

test('the app header names its attributes and defines no DOM at import', () => {
  assert.deepEqual(HubAppHeader.observedAttributes, ['app-name', 'app-icon', 'home-href']);
  assert.equal(typeof HubAppHeader, 'function');
});

test('fieldInputId and sectionDomId give stable ids for the page', () => {
  assert.equal(fieldInputId('my-app', 'dark_mode'), 'hub-settings-my-app-dark_mode');
  assert.equal(fieldInputId('app', 'a b.c'), 'hub-settings-app-a-b-c');
  assert.equal(sectionDomId('reports'), 'hub-settings-reports');
});

test('navItems lists the built-in sections first, then the app sections, in order', () => {
  const schema = {
    account: 'link',
    preferences: true,
    sections: [
      { id: 'alerts', title: { en: 'Alerts', fr: 'Alertes' }, icon: '🔔', danger: false, fields: [] },
      { id: 'danger', title: 'Danger', icon: '⚠️', danger: true, fields: [] },
    ],
  };
  const items = navItems(schema, {}, 'fr');
  assert.deepEqual(items.map((item) => item.id), ['account', 'preferences', 'alerts', 'danger']);
  assert.equal(items[0].text, `👤 ${kitText('settings.account', 'fr')}`);
  assert.equal(items[2].text, '🔔 Alertes');
  assert.equal(items[2].danger, false);
  assert.equal(items[3].danger, true);
});

test("navItems puts preferences: 'after' after the app sections, but before the danger sections", () => {
  const schema = {
    account: 'link',
    preferences: 'after',
    sections: [
      { id: 'danger', title: 'Danger', danger: true, fields: [] },
      { id: 'profile', title: 'Profile', danger: false, fields: [] },
      { id: 'security', title: 'Security', danger: false, fields: [] },
    ],
  };
  assert.deepEqual(navItems(schema, {}, 'en').map((item) => item.id), ['account', 'profile', 'security', 'preferences', 'danger']);
});

test('navItems leaves out the built-in sections the schema disables', () => {
  const schema = { account: 'none', preferences: false, sections: [{ id: 'only', title: 'Only', icon: '', fields: [] }] };
  assert.deepEqual(navItems(schema, {}, 'en'), [{ id: 'only', text: 'Only', danger: false }]);
  assert.deepEqual(navItems(null, {}, 'en'), []);
});

test('navItems takes the labels overrides by translation key', () => {
  const schema = { account: 'link', preferences: false, sections: [] };
  const items = navItems(schema, { 'settings.account': 'Mon compte' }, 'en');
  assert.equal(items[0].text, '👤 Mon compte');
});

test('the kit index exports the API the apps depend on', () => {
  const names = [
    'base64url', 'createVerifier', 'createState', 'challengeFor',
    'beginSignIn', 'buildAuthorizeUrl', 'redirectUriFor', 'safeReturnTo', 'OAUTH_KEY', 'DEFAULT_HUB_URL',
    'handleCallback',
    'appAccessOf', 'hasApp', 'roleOf', 'decodeJwtPayload',
    'SupabaseClient', 'ApiError',
    'createAuth',
    'getLang', 'setLang', 'getTheme', 'setTheme', 'applyTheme', 'onPrefsChange', 'languageFromUser',
    'defineHubElements',
  ];
  for (const name of names) assert.notEqual(kit[name], undefined, name);
  assert.equal(typeof kit.SupabaseClient, 'function');
});

/* ----- <hub-changelog>: the pure helpers (the DOM part is tested in the e2e suite) ----- */

/* A storage that keeps values in a Map, as localStorage does for strings. */
function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  };
}

test('the changelog texts exist in en, fr and de with the same keys', () => {
  const keys = Object.keys(CHANGELOG_TEXTS.en).sort();
  assert.deepEqual(Object.keys(CHANGELOG_TEXTS.fr).sort(), keys);
  assert.deepEqual(Object.keys(CHANGELOG_TEXTS.de).sort(), keys);
  assert.equal(CHANGELOG_TEXTS.fr.failed, 'La liste n’a pas pu être chargée.');
  assert.equal(CHANGELOG_TEXTS.de.showOlder, 'Ältere Versionen anzeigen');
});

test('textsFor picks the language by its first two letters, English for an unknown one, and takes the overrides', () => {
  assert.equal(textsFor('fr-CA', {}).whatsNew, 'Nouveautés');
  assert.equal(textsFor('DE', {}).close, 'Schließen');
  assert.equal(textsFor('es', {}).whatsNew, "What's new");
  const labels = textsFor('fr', { whatsNew: 'Quoi de neuf', retry: 42, close: null });
  assert.equal(labels.whatsNew, 'Quoi de neuf');
  assert.equal(labels.retry, 'Réessayer', 'values that are not strings are ignored');
  assert.equal(labels.close, 'Fermer');
});

test('langOf takes the element lang, then the page lang, then English', () => {
  assert.equal(langOf('de', 'fr'), 'de');
  assert.equal(langOf('', 'fr'), 'fr');
  assert.equal(langOf(null, ''), 'en');
});

test('versionText puts the version in as it is, even with $ in it', () => {
  assert.equal(versionText('Version {version}', '0.20.0'), 'Version 0.20.0');
  assert.equal(versionText('Version {version}', '$&'), 'Version $&');
});

test('dateLabel gives the date in the page language, from the UTC day', () => {
  assert.equal(dateLabel('2026-12-28', 'en'), 'Dec 28, 2026');
  assert.equal(dateLabel('2026-12-28', 'fr'), '28 déc. 2026');
  assert.equal(dateLabel('2026-01-02', 'de'), '2. Jan. 2026');
  assert.equal(dateLabel('2026-12-28', 'not a language!'), 'Dec 28, 2026', 'an invalid tag falls back to English');
  assert.equal(dateLabel('soon', 'en'), 'soon');
});

test('the seen memory is one key per app', () => {
  assert.equal(seenKey('demo-app'), 'hub.changelog.demo-app');
});

test('a new visitor gets no dot, and the current version is stored at once', () => {
  const storage = fakeStorage();
  assert.equal(hasUnseen(storage, 'demo-app', '0.20.0'), false);
  assert.equal(storage.map.get('hub.changelog.demo-app'), '0.20.0');
});

test('a stored version older than the current one shows the dot; the same or a newer one does not', () => {
  const older = fakeStorage({ 'hub.changelog.demo-app': '0.9.0' });
  assert.equal(hasUnseen(older, 'demo-app', '0.10.0'), true, 'numbers, not text');
  assert.equal(hasUnseen(fakeStorage({ 'hub.changelog.demo-app': '0.20.0' }), 'demo-app', '0.20.0'), false);
  assert.equal(hasUnseen(fakeStorage({ 'hub.changelog.demo-app': '0.21.0' }), 'demo-app', '0.20.0'), false);
});

test('a stored value that is not a version is replaced by the current one, without a dot', () => {
  const storage = fakeStorage({ 'hub.changelog.demo-app': 'banana' });
  assert.equal(hasUnseen(storage, 'demo-app', '0.20.0'), false);
  assert.equal(storage.map.get('hub.changelog.demo-app'), '0.20.0');
});

test('no dot without storage, without an app id or without a version; storage that throws gives no dot', () => {
  assert.equal(hasUnseen(null, 'demo-app', '0.20.0'), false);
  assert.equal(hasUnseen(fakeStorage({ 'hub.changelog.demo-app': '0.1.0' }), '', '0.20.0'), false);
  assert.equal(hasUnseen(fakeStorage({ 'hub.changelog.demo-app': '0.1.0' }), 'demo-app', ''), false);
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(hasUnseen(broken, 'demo-app', '0.20.0'), false);
  assert.doesNotThrow(() => markSeen(broken, 'demo-app', '0.20.0'));
});

test('markSeen stores the version, but never replaces a newer one', () => {
  const storage = fakeStorage({ 'hub.changelog.demo-app': '0.19.0' });
  markSeen(storage, 'demo-app', '0.20.0');
  assert.equal(storage.map.get('hub.changelog.demo-app'), '0.20.0');
  markSeen(storage, 'demo-app', '0.18.0');
  assert.equal(storage.map.get('hub.changelog.demo-app'), '0.20.0');
});

test('versionsOf keeps the entries with a valid heading, newest first', () => {
  const markdown = '# Changelog\n\n## 0.2.0 - 2026-02-01\n\n### Minor Changes\n\n- New.\n\n## soon\n\nNo.\n\n## 0.1.0 - 2026-01-01\n';
  assert.deepEqual(versionsOf(markdown).map((entry) => entry.version), ['0.2.0', '0.1.0']);
  assert.deepEqual(versionsOf(''), []);
});

test('translationUrl puts the language before the final .md, and keeps the query and the hash', () => {
  assert.equal(translationUrl('CHANGELOG.md', 'fr'), 'CHANGELOG.fr.md');
  assert.equal(translationUrl('CHANGELOG.md?v=2', 'fr'), 'CHANGELOG.fr.md?v=2');
  assert.equal(translationUrl('/app/CHANGELOG.md#top', 'de'), '/app/CHANGELOG.de.md#top');
  assert.equal(translationUrl('https://x.example/app/CHANGELOG.md?v=2#top', 'nl'), 'https://x.example/app/CHANGELOG.nl.md?v=2#top');
  assert.equal(translationUrl('docs.md/CHANGELOG.md', 'fr'), 'docs.md/CHANGELOG.fr.md', 'only the final .md counts');
  assert.equal(translationUrl('CHANGELOG.md?next=a.md', 'fr'), 'CHANGELOG.fr.md?next=a.md');
});

test('translationUrl is null when the path does not end in .md', () => {
  assert.equal(translationUrl('CHANGELOG.txt', 'fr'), null);
  assert.equal(translationUrl('CHANGELOG.md.html', 'fr'), null);
  assert.equal(translationUrl('CHANGELOG', 'fr'), null);
  assert.equal(translationUrl('', 'fr'), null);
  assert.equal(translationUrl(null, 'fr'), null);
});

test('translationLangs reads the two-letter codes of langs, in any order and separator, without English or repeats', () => {
  assert.deepEqual(translationLangs('fr de'), ['fr', 'de']);
  assert.deepEqual(translationLangs('fr,de , NL\tfr'), ['fr', 'de', 'nl']);
  assert.deepEqual(translationLangs('en fr'), ['fr'], 'English is never a translation');
  assert.deepEqual(translationLangs('fra french f1 d'), []);
  assert.deepEqual(translationLangs(null), []);
  assert.deepEqual(translationLangs(''), []);
});

test('the changelog element observes langs, and the kit index exports the translation helpers', () => {
  assert.ok(HubChangelog.observedAttributes.includes('langs'));
  assert.ok(HubChangelog.observedAttributes.includes('lang'));
  assert.equal(kit.changelogTranslationUrl, translationUrl);
});
