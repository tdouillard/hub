import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, SupabaseClient, profileHeaders } from '../../kit/client.js';

const URL_ = 'https://project.example.co';
const NOW = 1_000_000;

const memory = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
};

const reply = (status, body) => ({ ok: status < 400, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });

/* A client with a fake fetch: `answer(url, init)` returns a reply. Every call is recorded. */
function makeClient({ session, answer = () => reply(200, {}), storage = memory(), schema } = {}) {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push({ url, init, path: url.replace(URL_, '') });
    return answer(url, init);
  };
  const client = new SupabaseClient({
    url: URL_ + '/', key: 'publishable', oauthClientId: 'client-1', storageKey: 'app.session', storage, fetchFn, now: () => NOW,
    ...(schema ? { schema } : {}),
  });
  if (session) client.session = session;
  return { client, calls, storage };
}

const live = { access_token: 'tok-1', refresh_token: 'ref-1', expires_at: NOW / 1000 + 3600, user: { id: 'u1', email: 'a@b.fr' } };
const stale = { ...live, expires_at: NOW / 1000 + 10 };

test('the session is read from the storage key of the app, and removed from it on forgetSession', () => {
  const storage = memory({ 'app.session': JSON.stringify(live) });
  const { client } = makeClient({ storage });
  assert.equal(client.user.id, 'u1');
  assert.equal(client.email, 'a@b.fr');

  client.forgetSession();
  assert.equal(storage.getItem('app.session'), null);
});

test('exchangeCode posts the PKCE verifier with the app client id and stores an OAuth session', async () => {
  const { client, calls, storage } = makeClient({
    answer: () => reply(200, { access_token: 'a', refresh_token: 'r', expires_in: 900, user: { id: 'u2' } }),
  });
  await client.exchangeCode({ code: 'code-1', verifier: 'ver-1', redirectUri: 'https://x/auth/callback.html' });
  assert.equal(calls[0].url, `${URL_}/auth/v1/oauth/token`);
  assert.equal(calls[0].init.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls[0].init.body)), {
    grant_type: 'authorization_code', code: 'code-1', client_id: 'client-1', redirect_uri: 'https://x/auth/callback.html', code_verifier: 'ver-1',
  });
  assert.equal(client.user.id, 'u2');
  // expires_in 900 from NOW (1000 s): the stored expiry is 1900 (seconds).
  assert.deepEqual(JSON.parse(storage.getItem('app.session')), { access_token: 'a', refresh_token: 'r', expires_at: 1900, user: { id: 'u2' }, via: 'oauth' });
});

test('an expiring token is refreshed with the refresh token and the app client id', async () => {
  const { client, calls } = makeClient({
    session: stale,
    answer: () => reply(200, { access_token: 'new', refresh_token: 'ref-2', expires_in: 900 }),
  });
  assert.equal(await client.accessToken(), 'new');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls[0].init.body)), { grant_type: 'refresh_token', refresh_token: 'ref-1', client_id: 'client-1' });
  assert.equal(client.user.id, 'u1', 'the user is kept across a refresh');
});

test('a refresh the server refuses ends the session', async () => {
  const { client } = makeClient({ session: stale, answer: () => reply(400, { error_description: 'invalid grant' }) });
  await assert.rejects(client.accessToken(), (e) => e instanceof ApiError && e.message === 'invalid grant' && e.status === 400);
  assert.equal(client.user, null);
});

test('without a session, calls fail with a 401 ApiError', async () => {
  const { client, calls } = makeClient();
  await assert.rejects(client.rest('/items'), (e) => e.status === 401);
  assert.equal(calls.length, 0);
});

test('rest calls PostgREST in the app schema, and retries once after a 401 with a refreshed token', async () => {
  let first = true;
  const { client, calls } = makeClient({
    session: live,
    answer: (url) => {
      if (url.includes('/oauth/token')) return reply(200, { access_token: 'fresh', refresh_token: 'ref-2', expires_in: 900 });
      if (first) { first = false; return reply(401, { message: 'JWT expired' }); }
      return reply(200, [{ id: 'x' }]);
    },
    schema: 'app_schema',
  });
  assert.deepEqual(await client.rest('/items?select=id'), [{ id: 'x' }]);
  assert.equal(calls[0].init.headers['Accept-Profile'], 'app_schema');
  assert.equal(calls.at(-1).init.headers.Authorization, 'Bearer fresh');
  await client.rest('/items', { method: 'POST', body: [] });
  assert.equal(calls.at(-1).init.headers['Content-Profile'], 'app_schema');
});

test('the schema of one call can be overridden', async () => {
  const { client, calls } = makeClient({ session: live, answer: () => reply(200, []) });
  await client.rest('/rpc/thing', { method: 'POST', schema: 'public', body: {} });
  assert.equal(calls[0].init.headers['Content-Profile'], 'public');
});

test('profileHeaders chooses Accept-Profile for reads and Content-Profile for writes', () => {
  assert.deepEqual(profileHeaders('GET', 's'), { 'Accept-Profile': 's' });
  assert.deepEqual(profileHeaders('HEAD', 's'), { 'Accept-Profile': 's' });
  assert.deepEqual(profileHeaders('PATCH', 's'), { 'Content-Profile': 's' });
  assert.deepEqual(profileHeaders('GET', undefined), {});
});

test('functions calls <url>/functions/v1/<name> with the user bearer token and the app key', async () => {
  const { client, calls } = makeClient({ session: live, answer: () => reply(200, { ok: true }) });
  assert.deepEqual(await client.functions('send-report', { method: 'POST', body: { week: 12 }, headers: { 'X-Trace': 't1' } }), { ok: true });
  const [call] = calls;
  assert.equal(call.url, `${URL_}/functions/v1/send-report`);
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.headers.Authorization, 'Bearer tok-1');
  assert.equal(call.init.headers.apikey, 'publishable');
  assert.equal(call.init.headers['Content-Type'], 'application/json');
  assert.equal(call.init.headers['X-Trace'], 't1');
  assert.equal(call.init.body, '{"week":12}');
});

test('functions defaults to GET without a body and to POST with one, and passes string bodies as they are', async () => {
  const { client, calls } = makeClient({ session: live, answer: () => reply(200, null) });
  await client.functions('ping');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.body, undefined);
  await client.functions('raw', { body: 'plain text' });
  assert.equal(calls[1].init.method, 'POST');
  assert.equal(calls[1].init.body, 'plain text');
});

test('functions encodes the name and refuses an empty one', async () => {
  const { client, calls } = makeClient({ session: live, answer: () => reply(200, {}) });
  await client.functions(' weird name/x ');
  assert.equal(calls[0].url, `${URL_}/functions/v1/weird%20name%2Fx`);
  await assert.rejects(client.functions('  '), (e) => e instanceof ApiError);
  await assert.rejects(client.functions(undefined), (e) => e instanceof ApiError);
});

test('functions refreshes once after a 401 and keeps the server message of other errors', async () => {
  let attempts = 0;
  const { client } = makeClient({
    session: live,
    answer: (url) => {
      if (url.includes('/oauth/token')) return reply(200, { access_token: 'fresh', refresh_token: 'ref-2', expires_in: 900 });
      attempts += 1;
      return attempts === 1 ? reply(401, { msg: 'expired' }) : reply(422, { message: 'bad input' });
    },
  });
  await assert.rejects(client.functions('f', { body: {} }), (e) => e.status === 422 && e.message === 'bad input');
  assert.equal(attempts, 2);
});

test('a network failure becomes a readable error with the network code', async () => {
  const client = new SupabaseClient({ url: URL_, key: 'k', storage: memory(), fetchFn: async () => { throw new TypeError('fail'); } });
  client.session = live;
  await assert.rejects(client.functions('x'), (e) => e.code === 'network' && /network/i.test(e.message));
});

test('signOut clears the session even when the server call fails', async () => {
  const storage = memory({ 'app.session': JSON.stringify(live) });
  const { client, calls } = makeClient({ session: live, storage, answer: () => reply(500, { msg: 'down' }) });
  await client.signOut();
  assert.equal(client.user, null);
  assert.equal(storage.getItem('app.session'), null);
  assert.equal(calls[0].path, '/auth/v1/logout?scope=local');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok-1');
});

test('updateUser sends a PUT to /auth/v1/user with the bearer token and the attributes', async () => {
  const { client, calls } = makeClient({ session: live, answer: () => reply(200, { id: 'u1', email: 'a@b.fr', user_metadata: { username: 'ada' } }) });
  await client.updateUser({ data: { username: 'ada' } });
  assert.equal(calls[0].url, `${URL_}/auth/v1/user`);
  assert.equal(calls[0].init.method, 'PUT');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok-1');
  assert.equal(calls[0].init.body, '{"data":{"username":"ada"}}');
});

test('updateUser stores the user the server returns, in the session and in the storage', async () => {
  const returned = { id: 'u1', email: 'a@b.fr', user_metadata: { apps: { hub: { theme: 'dark' } } } };
  const storage = memory({ 'app.session': JSON.stringify(live) });
  const { client } = makeClient({ session: live, storage, answer: () => reply(200, returned) });
  const user = await client.updateUser({ data: { apps: { hub: { theme: 'dark' } } } });
  assert.deepEqual(user, returned);
  assert.deepEqual(client.user, returned);
  const saved = JSON.parse(storage.getItem('app.session'));
  assert.deepEqual(saved.user, returned);
  assert.equal(saved.access_token, 'tok-1', 'the tokens are kept');
  assert.equal(saved.refresh_token, 'ref-1');
});

test('updateUser refreshes an expiring token first and retries once after a 401', async () => {
  let attempts = 0;
  const { client, calls } = makeClient({
    session: stale,
    answer: (url) => {
      if (url.includes('/oauth/token')) return reply(200, { access_token: 'fresh', refresh_token: 'ref-2', expires_in: 900 });
      attempts += 1;
      return attempts === 1 ? reply(401, { msg: 'expired' }) : reply(200, { id: 'u1', email: 'new@b.fr' });
    },
  });
  const user = await client.updateUser({ email: 'new@b.fr' });
  assert.equal(user.email, 'new@b.fr');
  assert.equal(client.email, 'new@b.fr');
  assert.equal(calls.at(-1).init.headers.Authorization, 'Bearer fresh');
});

test('updateUser keeps the server message of a refused change and leaves the session as it was', async () => {
  const { client } = makeClient({ session: live, answer: () => reply(422, { msg: 'Email already used' }) });
  await assert.rejects(client.updateUser({ email: 'x@y.fr' }), (e) => e instanceof ApiError && e.status === 422 && e.message === 'Email already used');
  assert.equal(client.user.email, 'a@b.fr');
});

test('updateUser without a session fails with a 401 and calls nothing', async () => {
  const { client, calls } = makeClient();
  await assert.rejects(client.updateUser({ data: {} }), (e) => e.status === 401);
  assert.equal(calls.length, 0);
});

test('forgetSession drops the session without calling the server', () => {
  const { client, calls, storage } = makeClient({ session: live, storage: memory({ 'app.session': '{}' }) });
  client.forgetSession();
  assert.equal(client.user, null);
  assert.equal(storage.getItem('app.session'), null);
  assert.equal(calls.length, 0);
});

test('calls made at the same time share one refresh', async () => {
  const { client, calls } = makeClient({ session: stale, answer: () => reply(200, { access_token: 'new', refresh_token: 'ref-2', expires_in: 900 }) });
  assert.deepEqual(await Promise.all([client.accessToken(), client.accessToken(), client.accessToken()]), ['new', 'new', 'new']);
  assert.equal(calls.length, 1);
});

test('a session another tab renewed is taken, and the old refresh token is never sent', async () => {
  const storage = memory({ 'app.session': JSON.stringify(stale) });
  const { client, calls } = makeClient({ storage });
  storage.setItem('app.session', JSON.stringify({ ...live, access_token: 'other-tab', refresh_token: 'ref-2' }));
  assert.equal(await client.accessToken(), 'other-tab');
  assert.equal(calls.length, 0);
});

test('a refresh refused because another tab was faster keeps the session of that tab', async () => {
  const storage = memory({ 'app.session': JSON.stringify(stale) });
  const { client } = makeClient({
    storage,
    answer: () => {
      storage.setItem('app.session', JSON.stringify({ ...live, access_token: 'other-tab', refresh_token: 'ref-2' }));
      return reply(400, { error_code: 'refresh_token_already_used' });
    },
  });
  assert.equal(await client.accessToken(), 'other-tab');
});

test('too many requests does not end the session', async () => {
  const { client } = makeClient({ session: stale, answer: () => reply(429, { msg: 'slow down' }) });
  await assert.rejects(client.accessToken(), { status: 429 });
  assert.equal(client.user.id, 'u1');
});
