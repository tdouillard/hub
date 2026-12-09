import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KIT_STRINGS, kitText, resolveLabel } from '../../kit/i18n.js';
import { resetPrefsEnvironment, setPrefsEnvironment } from '../../kit/prefs.js';

const REQUIRED_KEYS = [
  'settings.title', 'settings.subtitle', 'settings.sections', 'settings.account', 'settings.accountHint',
  'settings.manageOnHub', 'settings.notSignedIn', 'settings.signIn', 'settings.signOut', 'settings.preferences',
  'settings.preferencesHint', 'settings.language', 'settings.theme', 'settings.light', 'settings.dark', 'settings.saved',
  'settings.saveFailed', 'settings.invalid', 'settings.required', 'settings.tooLong', 'settings.tooSmall', 'settings.tooBig',
  'settings.notNumber', 'settings.notColor', 'menu.theme', 'menu.settings',
];

afterEach(() => resetPrefsEnvironment());

test('every required key exists in en, fr and de', () => {
  for (const lang of ['en', 'fr', 'de']) {
    for (const key of REQUIRED_KEYS) {
      assert.equal(typeof KIT_STRINGS[lang][key], 'string', `${lang} is missing ${key}`);
      assert.notEqual(KIT_STRINGS[lang][key].trim(), '', `${lang} has an empty ${key}`);
    }
  }
});

test('the three languages have the same keys', () => {
  const en = Object.keys(KIT_STRINGS.en).sort();
  assert.deepEqual(Object.keys(KIT_STRINGS.fr).sort(), en);
  assert.deepEqual(Object.keys(KIT_STRINGS.de).sort(), en);
});

test('the placeholders of a text are the same in every language', () => {
  const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of Object.keys(KIT_STRINGS.en)) {
    for (const lang of ['fr', 'de']) {
      assert.deepEqual(placeholders(KIT_STRINGS[lang][key]), placeholders(KIT_STRINGS.en[key]), `${lang} ${key}`);
    }
  }
});

test('the source has no key written twice in one language', () => {
  const source = readFileSync(new URL('../../kit/i18n.js', import.meta.url), 'utf8');
  const blocks = source.split(/^ {2}\},?$/m).slice(0, 3);
  assert.equal(blocks.length, 3, 'three language blocks');
  blocks.forEach((block, i) => {
    const keys = [...block.matchAll(/^ {4}'([\w.]+)':/gm)].map((m) => m[1]);
    assert.ok(keys.length > 0, `language block ${i} has keys`);
    assert.deepEqual([...new Set(keys.filter((key, j) => keys.indexOf(key) !== j))], [], `language block ${i}`);
  });
});

test('kitText returns the text of the language asked for', () => {
  assert.equal(kitText('settings.title', 'en'), 'Settings');
  assert.equal(kitText('settings.title', 'fr'), 'Paramètres');
  assert.equal(kitText('settings.title', 'de'), 'Einstellungen');
});

test('kitText falls back to English for an unknown language, then to the key itself', () => {
  assert.equal(kitText('settings.title', 'es'), 'Settings');
  assert.equal(kitText('settings.title', undefined), 'Settings', 'no language given and none saved: English');
  assert.equal(kitText('no.such.key', 'fr'), 'no.such.key');
});

test('kitText uses the language of the preferences when no language is given', () => {
  setPrefsEnvironment({ storage: null, document: { cookie: 'hub_prefs=' + encodeURIComponent('{"lang":"de"}') }, navigator: { language: 'fr-FR' } });
  assert.equal(kitText('menu.settings'), 'Einstellungen');
});

test('an override wins over the language, and can be a label object', () => {
  assert.equal(kitText('settings.title', 'fr', {}, { 'settings.title': 'Réglages' }), 'Réglages');
  assert.equal(kitText('settings.title', 'fr', {}, { 'settings.title': { en: 'Prefs', de: 'Opt' } }), 'Prefs', 'no fr: English');
  assert.equal(kitText('settings.title', 'de', {}, { 'settings.title': { en: 'Prefs', de: 'Opt' } }), 'Opt');
  assert.equal(kitText('settings.title', 'en', {}, { 'settings.title': '' }), '', 'an empty override still wins');
  assert.equal(kitText('settings.title', 'en', {}, { 'settings.title': null }), 'Settings', 'a null override is ignored');
});

test('placeholders are replaced from vars, and unknown ones stay as they are', () => {
  assert.equal(kitText('settings.tooLong', 'en', { max: 40 }), 'At most 40 characters.');
  assert.equal(kitText('settings.tooLong', 'fr', { max: 0 }), 'Au maximum 0 caractères.');
  assert.equal(kitText('settings.tooSmall', 'de', { min: -3 }), 'Mindestens -3.');
  assert.equal(kitText('settings.tooBig', 'en'), 'At most {max}.');
  assert.equal(kitText('settings.tooBig', 'en', { other: 1 }), 'At most {max}.');
  assert.equal(kitText('settings.tooBig', 'en', { max: '' }), 'At most .');
});

test('an override can use placeholders too', () => {
  assert.equal(kitText('settings.tooBig', 'en', { max: 9 }, { 'settings.tooBig': 'Max {max}!' }), 'Max 9!');
});

test('resolveLabel gives a string as it is', () => {
  assert.equal(resolveLabel('Plain', 'fr'), 'Plain');
  assert.equal(resolveLabel('', 'fr'), '');
});

test('resolveLabel picks the language of a label object, then English, then the first string', () => {
  const label = { en: 'Hello', fr: 'Bonjour', de: 'Hallo' };
  assert.equal(resolveLabel(label, 'fr'), 'Bonjour');
  assert.equal(resolveLabel(label, 'de'), 'Hallo');
  assert.equal(resolveLabel({ en: 'Hello', fr: 'Bonjour' }, 'de'), 'Hello');
  assert.equal(resolveLabel({ fr: 'Bonjour', de: 'Hallo' }, 'en'), 'Bonjour');
  assert.equal(resolveLabel({}, 'en'), '');
});

test('resolveLabel gives an empty string for null or undefined, and the text of other values', () => {
  assert.equal(resolveLabel(null, 'en'), '');
  assert.equal(resolveLabel(undefined, 'en'), '');
  assert.equal(resolveLabel(42, 'en'), '42');
});
