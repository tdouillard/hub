import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS, createT } from '../../src/i18n.js';

const placeholders = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('no key is written twice in one language: a repeated key silently replaces the earlier text', () => {
  // Each language block ends with a line "  }," (or "  }"). Keys are written at four spaces of indentation,
  // bare (`title:`) or quoted when they contain a dot (`'account.title':`).
  const source = readFileSync(new URL('../../src/i18n.js', import.meta.url), 'utf8');
  const blocks = source.split(/^ {2}\},?$/m).slice(0, 3);
  assert.equal(blocks.length, 3, 'three language blocks');
  blocks.forEach((block, i) => {
    const keys = [...block.matchAll(/^ {4}'?([\w.]+)'?:/gm)].map((m) => m[1]);
    const repeated = keys.filter((key, j) => keys.indexOf(key) !== j);
    assert.deepEqual([...new Set(repeated)], [], `language block ${i}`);
  });
});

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

test('the account page strings are flat keys (account.*) with the placeholder the page fills', () => {
  const accountKeys = Object.keys(STRINGS.en).filter((key) => key.startsWith('account.'));
  assert.ok(accountKeys.length > 40, 'the account page has its strings');
  for (const lang of ['en', 'fr', 'de']) {
    for (const key of accountKeys) assert.ok(STRINGS[lang][key], `${lang}.${key}`);
  }
  assert.equal(createT('fr')('account.back', { app: 'Bêta' }), 'Retour à Bêta');
  assert.equal(createT('de')('account.codeSent', { email: 'a@b.de' }), 'Code an a@b.de gesendet.');
  assert.ok(STRINGS.en.accountSettings && STRINGS.fr.accountSettings && STRINGS.de.accountSettings, 'menu link');
});

test('createT fills placeholders and falls back to English, then to the key', () => {
  assert.equal(createT('fr')('openApp', { app: 'Bêta' }), 'Ouvrir Bêta');
  assert.equal(createT('de')('lang'), 'Sprache');
  assert.equal(createT('xx')('signin'), 'Sign in');
  assert.equal(createT('en')('does_not_exist'), 'does_not_exist');
});
