import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localized, appById, appByClientId, fetchRegistry } from '../../src/registry.js';
import { ALPHA, BETA, TEST_REGISTRY } from '../fixtures/registry.js';

test('localized: the requested language, then English, then the fallback (the id)', () => {
  assert.equal(localized(BETA.name, 'fr', 'beta'), 'Bêta');
  assert.equal(localized(BETA.name, 'de', 'beta'), 'Beta');
  assert.equal(localized({ en: 'Only English' }, 'fr', 'x'), 'Only English');
  assert.equal(localized({ fr: 'Seulement français' }, 'en', 'x'), 'x', 'no English: the id');
  assert.equal(localized(undefined, 'en', 'x'), 'x');
  assert.equal(localized(null, 'fr', 'x'), 'x');
});

test('localized returns a plain string (a project name) unchanged, in any language', () => {
  assert.equal(localized('Food tracking', 'fr', 'food'), 'Food tracking');
});

test('appById finds the app by id, or null', () => {
  assert.equal(appById(TEST_REGISTRY.apps, 'alpha'), ALPHA);
  assert.equal(appById(TEST_REGISTRY.apps, 'nope'), null);
  assert.equal(appById(undefined, 'alpha'), null);
});

test('appByClientId maps only configured, non-placeholder client ids', () => {
  assert.equal(appByClientId(TEST_REGISTRY.apps, 'client-beta'), BETA);
  assert.equal(appByClientId(TEST_REGISTRY.apps, 'someone-else'), null);
  assert.equal(appByClientId(TEST_REGISTRY.apps, undefined), null);
  assert.equal(appByClientId(TEST_REGISTRY.apps, 42), null);
  const placeholder = [{ id: 'alpha', oauthClientId: 'REPLACE_WITH_CLIENT_ID' }];
  assert.equal(appByClientId(placeholder, 'REPLACE_WITH_CLIENT_ID'), null);
  assert.equal(appByClientId([{ id: 'alpha' }], undefined), null, 'an app without a client id matches nothing');
});

test('fetchRegistry returns the parsed registry, and null when it cannot be used', async () => {
  const original = globalThis.fetch;
  const url = 'https://hub.example.test/apps.json';
  try {
    globalThis.fetch = async () => new Response(JSON.stringify(TEST_REGISTRY), { status: 200 });
    assert.deepEqual(await fetchRegistry(url), TEST_REGISTRY);

    globalThis.fetch = async () => new Response('nope', { status: 500 });
    assert.equal(await fetchRegistry(url), null, 'HTTP error');

    globalThis.fetch = async () => new Response(JSON.stringify({ apps: 'not a list', projects: [] }), { status: 200 });
    assert.equal(await fetchRegistry(url), null, 'malformed');

    globalThis.fetch = async () => { throw new TypeError('network down'); };
    assert.equal(await fetchRegistry(url), null, 'network error');
  } finally {
    globalThis.fetch = original;
  }
});

test('accessAdminUrl is the url of the app flagged hostsAccessAdmin, or null when none is', async () => {
  const { accessAdminUrl } = await import('../../src/registry.js');
  const { ALPHA, BETA } = await import('../fixtures/registry.js');
  assert.equal(accessAdminUrl([BETA, ALPHA]), ALPHA.url);
  assert.equal(accessAdminUrl([BETA]), null);
  assert.equal(accessAdminUrl([]), null);
});
