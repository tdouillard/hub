import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS, createT } from '../../src/i18n.js';

const placeholders = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('every English key exists in French and German', () => {
  for (const key of Object.keys(STRINGS.en)) {
    assert.ok(STRINGS.fr[key] !== undefined, `fr is missing ${key}`);
    assert.ok(STRINGS.de[key] !== undefined, `de is missing ${key}`);
  }
});

test('French and German have no key that English does not have', () => {
  for (const lang of ['fr', 'de']) {
    for (const key of Object.keys(STRINGS[lang])) {
      assert.ok(STRINGS.en[key] !== undefined, `${lang} has an extra key ${key}`);
    }
  }
});

test('placeholders are the same in every language', () => {
  for (const key of Object.keys(STRINGS.en)) {
    for (const lang of ['fr', 'de']) {
      assert.deepEqual(placeholders(STRINGS[lang][key]), placeholders(STRINGS.en[key]), `${lang}.${key}`);
    }
  }
});

test('no string is empty', () => {
  for (const lang of Object.keys(STRINGS)) {
    for (const [key, value] of Object.entries(STRINGS[lang])) {
      assert.ok(String(value).trim().length > 0, `${lang}.${key} is empty`);
    }
  }
});

test('createT fills placeholders and falls back to English, then to the key', () => {
  assert.equal(createT('fr')('openApp', { app: 'Bibliothèque' }), 'Ouvrir Bibliothèque');
  assert.equal(createT('de')('app_library'), 'Bibliothek');
  assert.equal(createT('xx')('signin'), 'Sign in');
  assert.equal(createT('en')('does_not_exist'), 'does_not_exist');
});
