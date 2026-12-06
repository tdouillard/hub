import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as kit from '../../kit/index.js';
import { defineHubElements, ELEMENTS } from '../../kit/elements/index.js';
import { DEFAULT_LABELS as MENU_LABELS, initialsOf, labelsWithDefaults } from '../../kit/elements/profile-menu.js';
import { DEFAULT_LABELS as ACCESS_LABELS, labelsWithDefaults as accessLabelsWithDefaults } from '../../kit/elements/no-access.js';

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

test('the element registry names the two components of the kit', () => {
  assert.deepEqual(Object.keys(ELEMENTS).sort(), ['hub-no-access', 'hub-profile-menu']);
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
