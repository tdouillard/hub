import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAuthorizationId, appIdForClient, isAllowedRedirect, validateAuthorization, runConsent,
} from '../../src/oauthConsent.js';

const cfg = {
  apps: [
    { id: 'expenses', url: 'https://expenses.tdouillard.fr/', repo: 'custom-expenses-app', icon: 'receipt' },
    { id: 'library', url: 'https://library.tdouillard.fr/', repo: 'libray-app', icon: 'book' },
  ],
  oauthClients: { expenses: 'client-expenses', library: 'client-library' },
  devRedirectHosts: ['localhost', '127.0.0.1'],
};

const pending = (overrides = {}) => ({
  authorization_id: 'auth-0001-abcdef',
  redirect_uri: 'https://expenses.tdouillard.fr/auth/callback',
  client: { id: 'client-expenses', name: 'Expenses' },
  user: { id: 'u1' },
  scope: 'openid',
  ...overrides,
});

/* A fake of the hub's auth client that records the consent decisions. */
function fakeApi({ details, consent = (id, action) => ({ redirect_url: `https://x.example/${action}` }) }) {
  const calls = [];
  return {
    calls,
    async getAuthorization(id) { calls.push(['get', id]); return details; },
    async consentAuthorization(id, action) { calls.push(['consent', id, action]); return consent(id, action); },
  };
}

test('parseAuthorizationId accepts an id and rejects missing or malformed values', () => {
  assert.equal(parseAuthorizationId('?authorization_id=auth-0001-abcdef'), 'auth-0001-abcdef');
  assert.equal(parseAuthorizationId(''), '');
  assert.equal(parseAuthorizationId('?authorization_id=ab'), '');
  assert.equal(parseAuthorizationId('?authorization_id=../../etc/passwd'), '');
});

test('appIdForClient maps only configured, non-placeholder client ids', () => {
  assert.equal(appIdForClient('client-library', cfg.oauthClients), 'library');
  assert.equal(appIdForClient('someone-else', cfg.oauthClients), null);
  assert.equal(appIdForClient(undefined, cfg.oauthClients), null);
  const placeholder = { expenses: 'REPLACE_WITH_EXPENSES_CLIENT_ID' };
  assert.equal(appIdForClient('REPLACE_WITH_EXPENSES_CLIENT_ID', placeholder), null);
});

test('isAllowedRedirect: https on the app own domain only, dev hosts for development', () => {
  assert.equal(isAllowedRedirect('https://expenses.tdouillard.fr/auth/callback', 'expenses', cfg), true);
  assert.equal(isAllowedRedirect('https://library.tdouillard.fr/auth/callback', 'expenses', cfg), false, 'other app domain');
  assert.equal(isAllowedRedirect('https://evil.example/auth/callback', 'expenses', cfg), false);
  assert.equal(isAllowedRedirect('http://expenses.tdouillard.fr/auth/callback', 'expenses', cfg), false, 'no plain http in production');
  assert.equal(isAllowedRedirect('http://localhost:5173/callback', 'expenses', cfg), true);
  assert.equal(isAllowedRedirect('javascript:alert(1)', 'expenses', cfg), false);
  assert.equal(isAllowedRedirect('not a url', 'expenses', cfg), false);
});

test('validateAuthorization accepts our client on its own domain', () => {
  assert.deepEqual(validateAuthorization(pending(), cfg), { ok: true, appId: 'expenses' });
});

test('validateAuthorization refuses unknown clients, bad redirects and incomplete responses', () => {
  assert.equal(validateAuthorization(pending({ client: { id: 'client-x' } }), cfg).reason, 'unknown-client');
  assert.equal(validateAuthorization(pending({ redirect_uri: 'https://evil.example/cb' }), cfg).reason, 'bad-redirect');
  assert.equal(validateAuthorization({ client: { id: 'client-expenses' } }, cfg).reason, 'bad-response');
});

test('runConsent approves a user with access and returns the redirect', async () => {
  const api = fakeApi({ details: pending(), consent: () => ({ redirect_url: 'https://expenses.tdouillard.fr/auth/callback?code=c1' }) });
  let app = '';
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: { expenses: 'member' }, onApp: (id) => { app = id; } });
  assert.deepEqual(out, { kind: 'redirect', url: 'https://expenses.tdouillard.fr/auth/callback?code=c1' });
  assert.deepEqual(api.calls, [['get', 'auth-0001-abcdef'], ['consent', 'auth-0001-abcdef', 'approve']]);
  assert.equal(app, 'expenses');
});

test('runConsent denies a user without access and returns the no-access outcome, approving nothing', async () => {
  const api = fakeApi({
    details: pending(),
    consent: () => ({ redirect_url: 'https://expenses.tdouillard.fr/auth/callback?error=access_denied' }),
  });
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: { library: 'member' } });
  assert.deepEqual(out, {
    kind: 'no-access',
    appId: 'expenses',
    redirectUrl: 'https://expenses.tdouillard.fr/auth/callback?error=access_denied',
  });
  assert.deepEqual(api.calls.map((c) => c[2]), [undefined, 'deny']);
});

test('runConsent falls back to the redirect_uri when the deny response has no usable redirect', async () => {
  const api = fakeApi({ details: pending(), consent: () => ({}) });
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: {} });
  assert.equal(out.kind, 'no-access');
  assert.equal(out.redirectUrl, 'https://expenses.tdouillard.fr/auth/callback');
});

test('runConsent refuses an unknown client without any approve or deny call', async () => {
  const api = fakeApi({ details: pending({ client: { id: 'client-x' } }) });
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: { expenses: 'admin' } });
  assert.deepEqual(out, { kind: 'rejected', reason: 'unknown-client' });
  assert.deepEqual(api.calls, [['get', 'auth-0001-abcdef']]);
});

test('runConsent refuses an approval whose redirect is not on the app domain', async () => {
  const api = fakeApi({ details: pending(), consent: () => ({ redirect_url: 'https://evil.example/steal' }) });
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: { expenses: 'member' } });
  assert.deepEqual(out, { kind: 'rejected', reason: 'bad-redirect' });
});

test('runConsent returns an already-approved redirect as is, without consent calls', async () => {
  const api = fakeApi({ details: { redirect_url: 'https://library.tdouillard.fr/auth/callback?code=old' } });
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: {} });
  assert.deepEqual(out, { kind: 'redirect', url: 'https://library.tdouillard.fr/auth/callback?code=old' });
  assert.deepEqual(api.calls, [['get', 'auth-0001-abcdef']]);
});

test('runConsent refuses an already-approved redirect to an unknown host', async () => {
  const api = fakeApi({ details: { redirect_url: 'https://evil.example/cb?code=1' } });
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: {} });
  assert.deepEqual(out, { kind: 'rejected', reason: 'bad-response' });
});
