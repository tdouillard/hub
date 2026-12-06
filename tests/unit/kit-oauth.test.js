import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OAUTH_KEY, DEFAULT_HUB_URL, beginSignIn, buildAuthorizeUrl, redirectUriFor, safeReturnTo,
} from '../../kit/oauth.js';
import { challengeFor } from '../../kit/pkce.js';

const memory = () => {
  const data = new Map();
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
};

const origin = 'https://example.github.io';
const base = '/my-app/';

test('the redirect URI is the callback page under the app base path', () => {
  assert.equal(redirectUriFor(origin, base), 'https://example.github.io/my-app/auth/callback.html');
  assert.equal(redirectUriFor('http://localhost:5173', '/'), 'http://localhost:5173/auth/callback.html');
});

test('the return path must be a same-site path, otherwise the base is used', () => {
  assert.equal(safeReturnTo('/my-app/#/weight', base), '/my-app/#/weight');
  for (const bad of ['https://evil.test', '//evil.test', '/\\evil.test', '', undefined, 5, null]) {
    assert.equal(safeReturnTo(bad, base), base);
  }
});

test('the authorize URL carries the PKCE challenge, the state and the redirect URI, and never the verifier', async () => {
  const storage = memory();
  const url = new URL(await beginSignIn({ supabaseUrl: 'https://p.supabase.co/', clientId: 'client-1', origin, base, returnTo: '/my-app/#/log', storage }));
  const pending = JSON.parse(storage.getItem(OAUTH_KEY));

  assert.equal(url.origin + url.pathname, 'https://p.supabase.co/auth/v1/oauth/authorize');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('client_id'), 'client-1');
  assert.equal(url.searchParams.get('redirect_uri'), redirectUriFor(origin, base));
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('state'), pending.state);
  assert.equal(url.searchParams.get('code_challenge'), await challengeFor(pending.verifier));
  assert.ok(!url.toString().includes(pending.verifier));
  assert.equal(pending.returnTo, '/my-app/#/log');
});

test('the pending sign-in is stored under the default key, or under a caller key', async () => {
  const storage = memory();
  await beginSignIn({ supabaseUrl: 'https://p.supabase.co', clientId: 'c', origin, base, storage });
  assert.ok(storage.getItem(OAUTH_KEY));

  const other = memory();
  await beginSignIn({ supabaseUrl: 'https://p.supabase.co', clientId: 'c', origin, base, storage: other, storageKey: 'custom.key' });
  assert.ok(other.getItem('custom.key'));
  assert.equal(other.getItem(OAUTH_KEY), null);
});

test('an unsafe return path is replaced by the base before it is stored', async () => {
  const storage = memory();
  await beginSignIn({ supabaseUrl: 'https://p.supabase.co', clientId: 'c', origin, base, returnTo: 'https://evil.test/', storage });
  assert.equal(JSON.parse(storage.getItem(OAUTH_KEY)).returnTo, base);
});

test('buildAuthorizeUrl tolerates a trailing slash on the Supabase URL', () => {
  const a = buildAuthorizeUrl({ supabaseUrl: 'https://p.supabase.co/', clientId: 'c', redirectUri: 'r', state: 's', challenge: 'x' });
  const b = buildAuthorizeUrl({ supabaseUrl: 'https://p.supabase.co', clientId: 'c', redirectUri: 'r', state: 's', challenge: 'x' });
  assert.equal(a, b);
});

test('the default Hub address is the production Hub', () => {
  assert.equal(DEFAULT_HUB_URL, 'https://hub.tdouillard.fr/');
});
