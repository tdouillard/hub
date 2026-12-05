import { copyFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/* Copies the third-party files the site needs into vendor/ so GitHub Pages serves them itself (no CDN):
   - Pebble CSS from the shared style library (sibling folder shared-style-lib, as in the other apps),
   - Nunito and Nunito Sans (Latin subset, woff2) from the @fontsource packages.
   Run with `npm run vendor` after `npm install`. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PEBBLE_SRC = join(ROOT, '..', 'shared-style-lib', 'pebble', 'src', 'css');
const PEBBLE_OUT = join(ROOT, 'vendor', 'pebble');
const FONT_OUT = join(ROOT, 'vendor', 'fonts');

const FONTS = [
  ['nunito', 700], ['nunito', 800],
  ['nunito-sans', 400], ['nunito-sans', 600], ['nunito-sans', 700],
];

mkdirSync(PEBBLE_OUT, { recursive: true });
if (!existsSync(PEBBLE_SRC)) throw new Error(`Pebble CSS not found at ${PEBBLE_SRC}`);
for (const file of readdirSync(PEBBLE_SRC).filter((f) => f.endsWith('.css'))) {
  copyFileSync(join(PEBBLE_SRC, file), join(PEBBLE_OUT, file));
}
console.log(`vendor/pebble updated from ${PEBBLE_SRC}`);

mkdirSync(FONT_OUT, { recursive: true });
for (const [pkg, weight] of FONTS) {
  const name = `${pkg}-latin-${weight}-normal.woff2`;
  copyFileSync(join(ROOT, 'node_modules', '@fontsource', pkg, 'files', name), join(FONT_OUT, name));
}
console.log(`vendor/fonts updated (${FONTS.length} files)`);
