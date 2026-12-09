import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as kit from '../../kit/index.js';
import { kitText } from '../../kit/i18n.js';
import { defineHubElements, ELEMENTS } from '../../kit/elements/index.js';
import { DEFAULT_LABELS as MENU_LABELS, initialsOf, labelsWithDefaults } from '../../kit/elements/profile-menu.js';
import { DEFAULT_LABELS as ACCESS_LABELS, labelsWithDefaults as accessLabelsWithDefaults } from '../../kit/elements/no-access.js';
import { HubAppHeader } from '../../kit/elements/app-header.js';
import { HubSettings, fieldInputId, navItems, sectionDomId } from '../../kit/elements/settings.js';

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

test('the element registry names the four components of the kit', () => {
  assert.deepEqual(Object.keys(ELEMENTS).sort(), ['hub-app-header', 'hub-no-access', 'hub-profile-menu', 'hub-settings']);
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
