import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/* vendor/pebble is a copy of the shared style package, served by GitHub Pages. When the dependency is updated, the copy must be
   refreshed (`npm run vendor`); this test fails until it is, so the hub never ships a stale Pebble. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = join(ROOT, 'node_modules', 'shared-style-lib', 'pebble', 'src');
const OUT = join(ROOT, 'vendor', 'pebble');
const text = (file) => readFileSync(file, 'utf8').split('\r\n').join('\n');

test('vendor/pebble is the copy of the installed shared style package (run `npm run vendor` after updating it)', { skip: !existsSync(SRC) && 'shared-style-lib is not installed' }, () => {
  const files = [
    ...readdirSync(join(SRC, 'css')).filter((f) => f.endsWith('.css')).map((f) => [join(SRC, 'css', f), join(OUT, f)]),
    [join(SRC, 'dropdown.js'), join(OUT, 'dropdown.js')],
  ];
  const stale = files.filter(([from, to]) => !existsSync(to) || text(from) !== text(to)).map(([, to]) => to.slice(ROOT.length + 1));
  assert.deepEqual(stale, []);
});
