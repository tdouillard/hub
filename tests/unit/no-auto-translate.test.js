/* The pages have their own en, fr and de texts. A browser translating them on top turns the name "Hub" into "Moyeu". */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS } from '../../src/i18n.js';

const PAGES = ['index', 'account/index', 'admin/index', 'oauth/consent/index', 'signout/index', 'welcome/index', 'kit/callback'];

for (const page of PAGES) {
  test(`${page}.html opts out of the browser's translation`, () => {
    const html = readFileSync(new URL(`../../${page}.html`, import.meta.url), 'utf8');
    assert.match(html, /<html [^>]*translate="no"/);
    assert.match(html, /<meta name="google" content="notranslate">/);
  });
}

test('the Hub keeps its name in every language', () => {
  for (const lang of ['en', 'fr', 'de']) assert.equal(STRINGS[lang].title, 'Hub');
});
