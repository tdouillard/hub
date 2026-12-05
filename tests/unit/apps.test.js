import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { STRINGS } from '../../src/i18n.js';
import { ICONS } from '../../src/icons.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const catalog = JSON.parse(readFileSync(join(ROOT, 'apps.json'), 'utf8'));
const KINDS = ['tool', 'game'];

test('every app has an id, an https url, a repo and a known icon', () => {
  assert.ok(catalog.apps.length >= 2);
  for (const app of catalog.apps) {
    assert.match(app.id, /^[a-z]+$/, app.id);
    assert.match(app.url, /^https:\/\/[a-z.-]+\/$/, app.url);
    assert.ok(app.repo, `repo of ${app.id}`);
    assert.ok(ICONS[app.icon], `icon of ${app.id}`);
  }
});

test('every project has id, repo, kind, icon and a url that is null or a GitHub Pages https url', () => {
  const ids = new Set();
  for (const p of catalog.projects) {
    assert.ok(p.id && p.name && p.repo, `fields of ${p.id}`);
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
  assert.deepEqual(withPages, ['anniversary-play', 'crossword-puzzle', 'food-tracking']);
  const withoutPages = catalog.projects.filter((p) => !p.url).map((p) => p.repo).sort();
  assert.deepEqual(withoutPages, ['bracket', 'escape-game-web', 'family-gift-list', 'project-dashboard', 'quizz-web-page', 'tetris-js']);
  assert.ok(!catalog.projects.some((p) => p.repo === 'svelte-test'));
});

test('every project and app has a description key in English', () => {
  for (const item of [...catalog.apps.map((a) => 'd_' + a.id), ...catalog.projects.map((p) => 'd_' + p.id)]) {
    assert.ok(STRINGS.en[item] !== undefined, `missing ${item}`);
  }
});
