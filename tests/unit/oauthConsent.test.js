import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAuthorizationId, isAllowedRedirect, validateAuthorization, runConsent, signOutReturn,
} from '../../src/oauthConsent.js';
import { ALPHA, BETA, GAMMA, TEST_CFG, registryWithApps } from '../fixtures/registry.js';

const cfg = TEST_CFG;
const cb = (app, query = '') => new URL(`/auth/callback${query}`, app.url).href;

const pending = (overrides = {}) => ({
  authorization_id: 'auth-0001-abcdef',
  redirect_uri: cb(ALPHA),
  client: { id: ALPHA.oauthClientId, name: ALPHA.id },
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

test('isAllowedRedirect: https on the app own domain only, dev hosts for development', () => {
  assert.equal(isAllowedRedirect(cb(ALPHA), 'alpha', cfg), true);
  assert.equal(isAllowedRedirect(cb(BETA), 'alpha', cfg), false, 'other app domain');
  assert.equal(isAllowedRedirect('https://evil.example/auth/callback', 'alpha', cfg), false);
  assert.equal(isAllowedRedirect('http://alpha.example.test/auth/callback', 'alpha', cfg), false, 'no plain http in production');
  assert.equal(isAllowedRedirect('http://localhost:5173/callback', 'alpha', cfg), true);
  assert.equal(isAllowedRedirect('javascript:alert(1)', 'alpha', cfg), false);
  assert.equal(isAllowedRedirect('not a url', 'alpha', cfg), false);
  assert.equal(isAllowedRedirect(cb(ALPHA), 'unknown-app', cfg), false, 'an app not in the registry');
});

test('validateAuthorization accepts a registered client on its own domain', () => {
  assert.deepEqual(validateAuthorization(pending(), cfg), { ok: true, appId: 'alpha' });
});

test('validateAuthorization refuses unknown clients, bad redirects and incomplete responses', () => {
  assert.equal(validateAuthorization(pending({ client: { id: 'client-x' } }), cfg).reason, 'unknown-client');
  assert.equal(validateAuthorization(pending({ redirect_uri: 'https://evil.example/cb' }), cfg).reason, 'bad-redirect');
  assert.equal(validateAuthorization({ client: { id: ALPHA.oauthClientId } }, cfg).reason, 'bad-response');
});

test('runConsent approves a user with access and returns the redirect', async () => {
  const api = fakeApi({ details: pending(), consent: () => ({ redirect_url: cb(ALPHA, '?code=c1') }) });
  let app = '';
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: { alpha: 'member' }, onApp: (id) => { app = id; } });
  assert.deepEqual(out, { kind: 'redirect', url: cb(ALPHA, '?code=c1') });
  assert.deepEqual(api.calls, [['get', 'auth-0001-abcdef'], ['consent', 'auth-0001-abcdef', 'approve']]);
  assert.equal(app, 'alpha');
});

test('runConsent denies a user without access and returns the no-access outcome, approving nothing', async () => {
  const api = fakeApi({
    details: pending(),
    consent: () => ({ redirect_url: cb(ALPHA, '?error=access_denied') }),
  });
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: { beta: 'member' } });
  assert.deepEqual(out, {
    kind: 'no-access',
    appId: 'alpha',
    redirectUrl: cb(ALPHA, '?error=access_denied'),
  });
  assert.deepEqual(api.calls.map((c) => c[2]), [undefined, 'deny']);
});

test('runConsent falls back to the redirect_uri when the deny response has no usable redirect', async () => {
  const api = fakeApi({ details: pending(), consent: () => ({}) });
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: {} });
  assert.equal(out.kind, 'no-access');
  assert.equal(out.redirectUrl, cb(ALPHA));
});

test('runConsent refuses an unknown client without any approve or deny call', async () => {
  const api = fakeApi({ details: pending({ client: { id: 'client-x' } }) });
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: { alpha: 'admin' } });
  assert.deepEqual(out, { kind: 'rejected', reason: 'unknown-client' });
  assert.deepEqual(api.calls, [['get', 'auth-0001-abcdef']]);
});

test('runConsent refuses an approval whose redirect is not on the app domain', async () => {
  const api = fakeApi({ details: pending(), consent: () => ({ redirect_url: 'https://evil.example/steal' }) });
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: { alpha: 'member' } });
  assert.deepEqual(out, { kind: 'rejected', reason: 'bad-redirect' });
});

test('runConsent returns an already-approved redirect as is, without consent calls', async () => {
  const api = fakeApi({ details: { redirect_url: cb(BETA, '?code=old') } });
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: {} });
  assert.deepEqual(out, { kind: 'redirect', url: cb(BETA, '?code=old') });
  assert.deepEqual(api.calls, [['get', 'auth-0001-abcdef']]);
});

test('runConsent refuses an already-approved redirect to an unknown host', async () => {
  const api = fakeApi({ details: { redirect_url: 'https://evil.example/cb?code=1' } });
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg, access: {} });
  assert.deepEqual(out, { kind: 'rejected', reason: 'bad-response' });
});

test('a third app added to the registry is accepted by the consent logic, with no code change', async () => {
  const threeApps = { apps: registryWithApps([ALPHA, BETA, GAMMA]).apps, devRedirectHosts: [] };
  const api = fakeApi({
    details: pending({ redirect_uri: cb(GAMMA), client: { id: GAMMA.oauthClientId, name: GAMMA.id } }),
    consent: () => ({ redirect_url: cb(GAMMA, '?code=g1') }),
  });
  let app = '';
  const out = await runConsent({ authorizationId: 'auth-0001-abcdef', api, cfg: threeApps, access: { gamma: 'member' }, onApp: (id) => { app = id; } });
  assert.deepEqual(out, { kind: 'redirect', url: cb(GAMMA, '?code=g1') });
  assert.equal(app, 'gamma');

  const denied = fakeApi({ details: pending({ redirect_uri: cb(GAMMA), client: { id: GAMMA.oauthClientId } }) });
  const no = await runConsent({ authorizationId: 'auth-0001-abcdef', api: denied, cfg: threeApps, access: { alpha: 'admin' } });
  assert.equal(no.kind, 'no-access');
  assert.equal(no.appId, 'gamma');
});

const SB = 'https://project.supabase.co';
const authorize = (app, redirect, base = SB) => `${base}/auth/v1/oauth/authorize?client_id=${app.oauthClientId}&redirect_uri=${encodeURIComponent(redirect)}&state=s`;

test('signOutReturn accepts only our authorize endpoint for a registered app and its own domain', () => {
  const c = { ...cfg, supabaseUrl: SB };
  const ok = authorize(ALPHA, cb(ALPHA));
  assert.equal(signOutReturn(ok, c), ok);
  assert.equal(signOutReturn(authorize(ALPHA, 'https://evil.example/cb'), c), '');
  assert.equal(signOutReturn(authorize(ALPHA, cb(ALPHA), 'https://evil.example'), c), '');
  assert.equal(signOutReturn(`${SB}/auth/v1/oauth/authorize?client_id=unknown&redirect_uri=${encodeURIComponent(cb(ALPHA))}`, c), '');
  assert.equal(signOutReturn('javascript:alert(1)', c), '');
  assert.equal(signOutReturn(null, c), '');
});
