import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HubAuth, ApiError, SESSION_KEY, safeReturn, avatarProblem, AVATAR_MAX_BYTES } from '../../src/auth.js';
import { ALPHA, BETA } from '../fixtures/registry.js';

const URL_ = 'https://project.example.co';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

/* Scripted fetch: each route answers with { status, body }; every request is recorded. */
function scriptedFetch(routes) {
  const requests = [];
  const fetchFn = async (url, init = {}) => {
    const path = url.replace(URL_, '');
    requests.push({ path, method: init.method || 'GET', headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    const route = routes.find(([pattern]) => (typeof pattern === 'string' ? path.startsWith(pattern) : pattern.test(path)));
    if (!route) throw new Error(`unexpected request ${init.method} ${path}`);
    const answer = typeof route[1] === 'function' ? route[1](init) : route[1];
    const { status = 200, body = {} } = answer;
    return { ok: status >= 200 && status < 300, status, text: async () => (body === null ? '' : JSON.stringify(body)) };
  };
  return { fetchFn, requests };
}

const session = (overrides = {}) => ({
  access_token: 'access-1',
  refresh_token: 'refresh-1',
  expires_in: 900,
  user: { id: 'u1', email: 'me@example.com' },
  ...overrides,
});

test('signIn stores the session under hub.session and exposes the user', async () => {
  const storage = memoryStorage();
  const { fetchFn, requests } = scriptedFetch([['/auth/v1/token?grant_type=password', { body: session() }]]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  const user = await auth.signIn('me@example.com', 'pw');
  assert.equal(user.email, 'me@example.com');
  assert.equal(requests[0].body.email, 'me@example.com');
  assert.equal(requests[0].headers.apikey, 'anon');
  const stored = JSON.parse(storage.getItem(SESSION_KEY));
  assert.equal(stored.access_token, 'access-1');
  assert.equal(stored.expires_at, 1000 + 900);
});

test('a wrong password raises an ApiError with the error code', async () => {
  const { fetchFn } = scriptedFetch([['/auth/v1/token', { status: 400, body: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' } }]]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage: memoryStorage(), fetchFn });
  await assert.rejects(auth.signIn('a@b.fr', 'x'), (e) => e instanceof ApiError && e.status === 400 && e.code === 'invalid_credentials');
});

test('a network failure is an ApiError with status 0', async () => {
  const fetchFn = async () => { throw new TypeError('offline'); };
  const auth = new HubAuth({ url: URL_, key: 'anon', storage: memoryStorage(), fetchFn });
  await assert.rejects(auth.signIn('a@b.fr', 'x'), (e) => e instanceof ApiError && e.status === 0);
});

test('accessToken refreshes an expiring session and keeps the new one', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify({ access_token: 'old', refresh_token: 'r0', expires_at: 1000 + 30, user: {} }) });
  const { fetchFn, requests } = scriptedFetch([['/auth/v1/token?grant_type=refresh_token', { body: session({ access_token: 'fresh' }) }]]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  assert.equal(await auth.accessToken(), 'fresh');
  assert.equal(requests[0].body.refresh_token, 'r0');
});

test('a refused refresh (4xx) ends the session locally', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify({ access_token: 'old', refresh_token: 'r0', expires_at: 0, user: {} }) });
  const { fetchFn } = scriptedFetch([['/auth/v1/token', { status: 400, body: { error_code: 'refresh_token_not_found' } }]]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 5_000_000 });
  await assert.rejects(auth.accessToken(), (e) => e.status === 400);
  assert.equal(storage.getItem(SESSION_KEY), null);
  assert.equal(auth.session, null);
});

test('a network failure during refresh keeps the session (the user is not signed out offline)', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify({ access_token: 'old', refresh_token: 'r0', expires_at: 0, user: {} }) });
  const fetchFn = async () => { throw new TypeError('offline'); };
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 5_000_000 });
  await assert.rejects(auth.accessToken(), (e) => e.status === 0);
  assert.notEqual(storage.getItem(SESSION_KEY), null);
});

test('signOutEverywhere calls logout with scope=global and clears the session', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const { fetchFn, requests } = scriptedFetch([['/auth/v1/logout?scope=global', { status: 204, body: null }]]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  await auth.signOutEverywhere();
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].headers.Authorization, 'Bearer access-1');
  assert.equal(storage.getItem(SESSION_KEY), null);
});

test('signOutEverywhere clears the local session even when the server call fails, and rethrows', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const fetchFn = async () => { throw new TypeError('offline'); };
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  await assert.rejects(auth.signOutEverywhere(), (e) => e.status === 0);
  assert.equal(storage.getItem(SESSION_KEY), null);
});

test('deleteAvatar removes <uid>/avatar.jpg and ignores a missing photo', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const { fetchFn, requests } = scriptedFetch([
    ['/storage/v1/object/avatars/u1/avatar.jpg', { status: 404, body: { message: 'not found' } }],
  ]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  await auth.deleteAvatar('u1');
  assert.equal(requests[0].method, 'DELETE');
});

test('deleteAccount calls the public RPC with the public schema header', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const { fetchFn, requests } = scriptedFetch([['/rest/v1/rpc/delete_my_account', { status: 200, body: null }]]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  await auth.deleteAccount();
  assert.equal(requests[0].headers['Content-Profile'], 'public');
  assert.equal(storage.getItem(SESSION_KEY), null);
});

test('a 401 on an authorized call refreshes once and repeats the call', async () => {
  let calls = 0;
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const { fetchFn, requests } = scriptedFetch([
    ['/auth/v1/user', (init) => {
      calls += 1;
      return init.headers.Authorization === 'Bearer access-2'
        ? { body: { id: 'u1', email: 'me@example.com', factors: [] } }
        : { status: 401, body: { msg: 'JWT expired' } };
    }],
    ['/auth/v1/token?grant_type=refresh_token', { body: session({ access_token: 'access-2' }) }],
  ]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  const factor = await auth.mfaFactor();
  assert.equal(factor, null);
  assert.equal(calls, 2);
  assert.equal(requests.filter((r) => r.path.includes('refresh_token')).length, 1);
});

test('mfaFactor returns the verified TOTP factor only', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const { fetchFn } = scriptedFetch([
    ['/auth/v1/user', { body: { id: 'u1', email: 'me@example.com', factors: [{ id: 'f-unverified', factor_type: 'totp', status: 'unverified' }, { id: 'f1', factor_type: 'totp', status: 'verified' }] } }],
  ]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  assert.equal((await auth.mfaFactor()).id, 'f1');
});

const ORIGIN = 'https://hub.tdouillard.fr';
const APPS = [ALPHA, BETA];

test('safeReturn accepts a path of this site and the URL of a registered app', () => {
  assert.deepEqual(safeReturn('/', APPS, ORIGIN), { href: 'https://hub.tdouillard.fr/', appId: '' });
  assert.deepEqual(safeReturn('/admin/?x=1', APPS, ORIGIN), { href: 'https://hub.tdouillard.fr/admin/?x=1', appId: '' });
  assert.deepEqual(safeReturn(ALPHA.url, APPS, ORIGIN), { href: ALPHA.url, appId: ALPHA.id });
  assert.deepEqual(safeReturn(`${ALPHA.url}some/page?q=1`, APPS, ORIGIN), { href: `${ALPHA.url}some/page?q=1`, appId: ALPHA.id });
});

test('safeReturn ignores anything else: other hosts, protocol-relative paths, schemes, garbage, no value', () => {
  const refused = [
    'https://evil.example.test/',
    'https://alpha.example.test.evil.example/',
    'http://alpha.example.test/',
    '//evil.example.test/',
    '/\\evil.example.test/',
    'javascript:alert(1)',
    'data:text/html,hi',
    'not a url',
    'https://hub.tdouillard.fr/account/',
    '',
    null,
    undefined,
    42,
  ];
  for (const value of refused) assert.equal(safeReturn(value, APPS, ORIGIN), null, String(value));
});

test('safeReturn with no app list only accepts paths of this site', () => {
  assert.equal(safeReturn(ALPHA.url, [], ORIGIN), null);
  assert.deepEqual(safeReturn('/x', undefined, ORIGIN), { href: 'https://hub.tdouillard.fr/x', appId: '' });
});

test('avatarProblem accepts JPEG, PNG and WebP up to 2 MB and names the problem otherwise', () => {
  assert.equal(avatarProblem({ type: 'image/png', size: 10 }), '');
  assert.equal(avatarProblem({ type: 'image/webp', size: AVATAR_MAX_BYTES }), '');
  assert.equal(avatarProblem({ type: 'image/gif', size: 10 }), 'account.photoType');
  assert.equal(avatarProblem({ type: 'image/jpeg', size: AVATAR_MAX_BYTES + 1 }), 'account.photoSize');
});

test('uploadAvatar posts the Blob to <uid>/avatar.jpg with upsert', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push({ url, init });
    return { ok: true, status: 200, text: async () => '{"Key":"avatars/u1/avatar.jpg"}' };
  };
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  await auth.uploadAvatar(new Blob(['jpeg-bytes'], { type: 'image/jpeg' }));
  assert.equal(calls[0].url, `${URL_}/storage/v1/object/avatars/u1/avatar.jpg`);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['x-upsert'], 'true');
  assert.equal(calls[0].init.headers['Content-Type'], 'image/jpeg');
  assert.ok(calls[0].init.body instanceof Blob);
});

test('avatarUrl signs the photo path and returns the full URL; no photo gives an empty string', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const { fetchFn, requests } = scriptedFetch([
    ['/storage/v1/object/sign/avatars/u1/avatar.jpg', { body: { signedURL: '/object/sign/avatars/u1/avatar.jpg?token=t1' } }],
  ]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  assert.equal(await auth.avatarUrl(), `${URL_}/storage/v1/object/sign/avatars/u1/avatar.jpg?token=t1`);
  assert.deepEqual(requests[0].body, { expiresIn: 3600 });

  const none = scriptedFetch([['/storage/v1/object/sign/', { status: 400, body: { message: 'Object not found' } }]]);
  const empty = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn: none.fetchFn, now: () => 1_000_000 });
  assert.equal(await empty.avatarUrl(), '');
});

test('removeAvatar deletes the signed-in user photo', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const { fetchFn, requests } = scriptedFetch([['/storage/v1/object/avatars/u1/avatar.jpg', { status: 200, body: {} }]]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  await auth.removeAvatar();
  assert.equal(requests[0].method, 'DELETE');
  assert.equal(requests[0].path, '/storage/v1/object/avatars/u1/avatar.jpg');
});

test('reauthenticate is a GET with the user token; changeEmail sends the email and the code as nonce', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const { fetchFn, requests } = scriptedFetch([
    ['/auth/v1/reauthenticate', { status: 200, body: {} }],
    ['/auth/v1/user', { body: { id: 'u1', email: 'new@example.com' } }],
  ]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  await auth.reauthenticate();
  await auth.changeEmail('new@example.com', '654321');
  assert.equal(requests[0].method, 'GET');
  assert.equal(requests[0].headers.Authorization, 'Bearer access-1');
  assert.equal(requests[1].method, 'PUT');
  assert.deepEqual(requests[1].body, { email: 'new@example.com', nonce: '654321' });
});

test('signOutOthers ends the other sessions (scope=others) and keeps this browser signed in', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const { fetchFn, requests } = scriptedFetch([['/auth/v1/logout?scope=others', { status: 204, body: null }]]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  await auth.signOutOthers();
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].path, '/auth/v1/logout?scope=others');
  assert.notEqual(storage.getItem(SESSION_KEY), null);
});

test('resetPassword posts the email to /auth/v1/recover without a user token', async () => {
  const storage = memoryStorage();
  const { fetchFn, requests } = scriptedFetch([['/auth/v1/recover', { status: 200, body: {} }]]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn });
  await auth.resetPassword('me@example.com');
  assert.equal(requests[0].method, 'POST');
  assert.deepEqual(requests[0].body, { email: 'me@example.com' });
  assert.equal(requests[0].headers.Authorization, 'Bearer anon');
});

test('getAuthorization and consentAuthorization use the OAuth endpoints with the user token', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const { fetchFn, requests } = scriptedFetch([
    ['/auth/v1/oauth/authorizations/auth-0001-abcdef/consent', { body: { redirect_url: 'https://x' } }],
    ['/auth/v1/oauth/authorizations/auth-0001-abcdef', { body: { authorization_id: 'auth-0001-abcdef' } }],
  ]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  await auth.getAuthorization('auth-0001-abcdef');
  await auth.consentAuthorization('auth-0001-abcdef', 'approve');
  assert.equal(requests[0].method, 'GET');
  assert.equal(requests[1].method, 'POST');
  assert.deepEqual(requests[1].body, { action: 'approve' });
  assert.equal(requests[1].headers.Authorization, 'Bearer access-1');
});

test('acceptInvite exchanges the token of the link for a session, without a user token', async () => {
  const storage = memoryStorage();
  const { fetchFn, requests } = scriptedFetch([['/auth/v1/verify', { body: session() }]]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn });
  await auth.acceptInvite('hash-1');
  assert.deepEqual(requests[0].body, { type: 'invite', token_hash: 'hash-1' });
  assert.equal(requests[0].headers.Authorization, 'Bearer anon');
  assert.equal(JSON.parse(storage.getItem(SESSION_KEY)).access_token, 'access-1');
});

test('acceptInvite keeps the current session when the token is refused', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const { fetchFn } = scriptedFetch([['/auth/v1/verify', { status: 403, body: { error_code: 'otp_expired', msg: 'expired' } }]]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn });
  await assert.rejects(auth.acceptInvite('old'), { code: 'otp_expired' });
  assert.equal(auth.session.access_token, 'access-1');
});

test('invoke posts to the Edge Function with the user token', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 2_000_000 })) });
  const { fetchFn, requests } = scriptedFetch([['/functions/v1/some-function', { body: { ok: true } }]]);
  const auth = new HubAuth({ url: URL_, key: 'anon', storage, fetchFn, now: () => 1_000_000 });
  assert.deepEqual(await auth.invoke('some-function', { a: 1 }), { ok: true });
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].headers.Authorization, 'Bearer access-1');
  assert.deepEqual(requests[0].body, { a: 1 });
});

test('signOut ends this session only (the server ends all of them without a scope)', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 9e9 })) });
  const { fetchFn, requests } = scriptedFetch([['/auth/v1/logout', { status: 204, body: null }]]);
  const auth = new HubAuth({ url: URL_, key: 'k', storage, fetchFn });
  await auth.signOut();
  assert.equal(requests[0].path, '/auth/v1/logout?scope=local');
});

test('a session another tab renewed is taken, and the old refresh token is never sent', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 0 })) });
  const { fetchFn, requests } = scriptedFetch([]);
  const auth = new HubAuth({ url: URL_, key: 'k', storage, fetchFn });
  storage.setItem(SESSION_KEY, JSON.stringify(session({ access_token: 'other-tab', refresh_token: 'refresh-2', expires_at: 9e9 })));
  assert.equal(await auth.accessToken(), 'other-tab');
  assert.equal(requests.length, 0);
});

test('calls made at the same time share one refresh', async () => {
  const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session({ expires_at: 0 })) });
  const { fetchFn, requests } = scriptedFetch([['/auth/v1/token', { body: session({ access_token: 'fresh', refresh_token: 'refresh-2' }) }]]);
  const auth = new HubAuth({ url: URL_, key: 'k', storage, fetchFn });
  assert.deepEqual(await Promise.all([auth.accessToken(), auth.accessToken()]), ['fresh', 'fresh']);
  assert.equal(requests.length, 1);
});
