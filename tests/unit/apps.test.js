import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ICONS } from '../../src/icons.js';

/* Validates the real apps.json (the registry). It checks the shape of the data only: no app or project is named here. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const catalog = JSON.parse(readFileSync(join(ROOT, 'apps.json'), 'utf8'));
const LANGS = ['en', 'fr', 'de'];
const KINDS = ['tool', 'game'];

const hasEveryLang = (field) => LANGS.every((lang) => typeof field?.[lang] === 'string' && field[lang].trim().length > 0);

test('the registry has apps and projects, and every id is unique', () => {
  assert.ok(Array.isArray(catalog.apps) && catalog.apps.length >= 1);
  assert.ok(Array.isArray(catalog.projects));
  const appIds = catalog.apps.map((a) => a.id);
  assert.equal(new Set(appIds).size, appIds.length, 'duplicate app id');
  const clientIds = catalog.apps.map((a) => a.oauthClientId);
  assert.equal(new Set(clientIds).size, clientIds.length, 'duplicate OAuth client id');
  const projectIds = catalog.projects.map((p) => p.id);
  assert.equal(new Set(projectIds).size, projectIds.length, 'duplicate project id');
});

test('every app has an id, kind app, names and descriptions in en/fr/de, an https url, a repo, an icon and an OAuth client id', () => {
  for (const app of catalog.apps) {
    assert.match(app.id, /^[a-z]+$/, app.id);
    assert.equal(app.kind, 'app', `kind of ${app.id}`);
    assert.ok(hasEveryLang(app.name), `name of ${app.id} in en/fr/de`);
    assert.ok(hasEveryLang(app.description), `description of ${app.id} in en/fr/de`);
    assert.match(app.url, /^https:\/\/[a-z.-]+\/$/, app.url);
    assert.ok(app.repo, `repo of ${app.id}`);
    assert.ok(ICONS[app.icon], `icon of ${app.id}`);
    // A REPLACE_ placeholder is allowed: it means "not created yet" and the consent page refuses the app until it is set.
    if (!app.oauthClientId.startsWith('REPLACE_')) assert.match(app.oauthClientId, /^[0-9a-f-]{36}$/, `OAuth client id of ${app.id}`);
  }
});

test('every project has id, repo, kind, icon, a name, a description in en/fr/de and a url that is null or a GitHub Pages https url', () => {
  const ids = new Set();
  for (const p of catalog.projects) {
    assert.ok(p.id && p.repo, `fields of ${p.id}`);
    assert.ok(typeof p.name === 'string' || hasEveryLang(p.name), `name of ${p.id}: a string, or en/fr/de`);
    assert.ok(hasEveryLang(p.description), `description of ${p.id} in en/fr/de`);
    assert.ok(!ids.has(p.id), `duplicate id ${p.id}`);
    ids.add(p.id);
    assert.ok(KINDS.includes(p.kind), `kind of ${p.id}`);
    assert.ok(ICONS[p.icon], `icon of ${p.id}`);
    if (p.url !== null) {
      assert.equal(p.url, `https://tdouillard.github.io/${p.repo}/`, `url of ${p.id}`);
    }
  }
});

test('projects are the ones decided in HUB-PLAN 6.3, and svelte-test is not listed', () => {
  const withPages = catalog.projects.filter((p) => p.url).map((p) => p.repo).sort();
  assert.deepEqual(withPages, ['abyssal-pantheon', 'anniversary-play', 'crossword-puzzle', 'investigation-game', 'sports-quizz']);
  const withoutPages = catalog.projects.filter((p) => !p.url).map((p) => p.repo).sort();
  assert.deepEqual(withoutPages, ['bracket', 'escape-game-web', 'family-gift-list', 'project-dashboard', 'quizz-web-page', 'tetris-js']);
  assert.ok(!catalog.projects.some((p) => p.repo === 'svelte-test'));
});
