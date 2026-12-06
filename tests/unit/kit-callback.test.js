import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleCallback } from '../../kit/callback.js';
import { OAUTH_KEY } from '../../kit/oauth.js';

const memory = () => {
  const data = new Map();
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
};

const base = '/my-app/';
const redirectUri = 'https://example.github.io/my-app/auth/callback.html';

/* A pending sign-in as beginSignIn leaves it, with a fake client that records exchanges. */
function pendingSignIn({ returnTo = '/my-app/#/weight', exchange } = {}) {
  const storage = memory();
  storage.setItem(OAUTH_KEY, JSON.stringify({ verifier: 'ver-1', state: 'state-1', returnTo }));
  const calls = [];
  const client = {
    session: null,
    user: null,
    async exchangeCode(args) {
      calls.push(args);
      if (exchange) return exchange(this, args);
      this.session = { access_token: 'tok', user: { id: 'u1' } };
      this.user = this.session.user;
      return this.user;
    },
  };
  return { storage, client, calls };
}

test('a matching state exchanges the code with the verifier and returns the session', async () => {
  const { storage, client, calls } = pendingSignIn();
  const result = await handleCallback({ params: new URLSearchParams({ code: 'abc', state: 'state-1' }), client, storage, redirectUri, base });
  assert.deepEqual(calls, [{ code: 'abc', verifier: 'ver-1', redirectUri }]);
  assert.equal(result.ok, true);
  assert.equal(result.returnTo, '/my-app/#/weight');
  assert.deepEqual(result.session, { access_token: 'tok', user: { id: 'u1' } });
  assert.deepEqual(result.user, { id: 'u1' });
  assert.equal(storage.getItem(OAUTH_KEY), null, 'the pending sign-in is removed once read');
});

test('a wrong or missing state is refused before the server is contacted', async () => {
  for (const params of [{ code: 'abc', state: 'forged' }, { code: 'abc' }]) {
    const { storage, client, calls } = pendingSignIn();
    const result = await handleCallback({ params: new URLSearchParams(params), client, storage, redirectUri, base });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'state');
    assert.equal(calls.length, 0);
    assert.equal(storage.getItem(OAUTH_KEY), null);
  }
});

test('no pending sign-in means a state error, even with a code', async () => {
  const storage = memory();
  const calls = [];
  const client = { exchangeCode: async (args) => calls.push(args) };
  const result = await handleCallback({ params: '?code=abc&state=anything', client, storage, redirectUri, base });
  assert.equal(result.reason, 'state');
  assert.equal(result.returnTo, base);
  assert.equal(calls.length, 0);
});

test('a saved return path that is not same-site is replaced by the base', async () => {
  for (const returnTo of ['https://evil.test/', '//evil.test/x', '/\\evil.test']) {
    const { storage, client } = pendingSignIn({ returnTo });
    const result = await handleCallback({ params: { code: 'abc', state: 'state-1' }, client, storage, redirectUri, base });
    assert.equal(result.ok, true);
    assert.equal(result.returnTo, base);
  }
});

test('a refusal by the Hub is reported as denied', async () => {
  const { storage, client, calls } = pendingSignIn();
  const result = await handleCallback({ params: new URLSearchParams({ error: 'access_denied', state: 'state-1' }), client, storage, redirectUri, base });
  assert.equal(result.reason, 'denied');
  assert.equal(calls.length, 0);
});

test('other callback errors and failed exchanges are reported with their message', async () => {
  let { storage, client } = pendingSignIn();
  let result = await handleCallback({ params: new URLSearchParams({ error: 'server_error', error_description: 'boom', state: 'state-1' }), client, storage, redirectUri, base });
  assert.deepEqual([result.reason, result.message], ['error', 'boom']);

  ({ storage, client } = pendingSignIn({ exchange: async () => { throw new Error('bad code'); } }));
  result = await handleCallback({ params: new URLSearchParams({ code: 'x', state: 'state-1' }), client, storage, redirectUri, base });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'error');
  assert.equal(result.message, 'bad code');
});

test('a callback without a code is an error', async () => {
  const { storage, client, calls } = pendingSignIn();
  const result = await handleCallback({ params: new URLSearchParams({ state: 'state-1' }), client, storage, redirectUri, base });
  assert.equal(result.reason, 'error');
  assert.equal(calls.length, 0);
});

test('a custom storage key is read instead of the default one', async () => {
  const { storage, client } = pendingSignIn();
  const custom = memory();
  custom.setItem('custom.key', storage.getItem(OAUTH_KEY));
  const result = await handleCallback({ params: { code: 'abc', state: 'state-1' }, client, storage: custom, redirectUri, base, storageKey: 'custom.key' });
  assert.equal(result.ok, true);
  assert.equal(custom.getItem('custom.key'), null);
});
