import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/* Guard: the code, the pages, the styles, the tests and the README never name a specific app. The apps are data,
   listed in apps.json (the registry), which is exempt, and so is config.js. To add an app, edit apps.json only. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SELF = 'tests/unit/no-app-names.test.js';
const PATTERN = /librar|libray|expense|dépens|ausgaben|biblioth/i;
const DIRS = ['src', 'kit', 'oauth', 'admin', 'welcome', 'supabase', 'styles', 'tests'];
const FILES = ['index.html', 'README.md'];

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

test('no file of the code, the pages, the styles, the tests or the README names a specific app', () => {
  const files = [...DIRS.flatMap((d) => walk(join(ROOT, d))), ...FILES.map((f) => join(ROOT, f))]
    .filter((file) => relative(ROOT, file).split(sep).join('/') !== SELF);
  assert.ok(files.length > 20, `only ${files.length} files scanned`);

  const hits = [];
  for (const file of files) {
    readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, i) => {
      if (PATTERN.test(line)) hits.push(`${relative(ROOT, file).split(sep).join('/')}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(hits, []);
});
