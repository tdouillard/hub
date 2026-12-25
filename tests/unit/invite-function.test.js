import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../../supabase/functions/access-invite-user/handler.js';

const ENV = { supabaseUrl: 'https://project.example.co', serviceKey: 'service-key' };
const HUB = 'https://hub.tdouillard.fr';
const json = (status, body) => new Response(JSON.stringify(body), { status });
const LINK = { id: 'u9', email: 'new@example.com', hashed_token: 'hash-1', action_link: 'https://x', email_otp: '123456' };

/* Answers the caller check, then generate_link; records the requests. */
function server({ check = json(200, []), link = json(200, LINK) } = {}) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ path: url.replace(ENV.supabaseUrl, ''), headers: init.headers, body: JSON.parse(init.body) });
    const answer = url.includes('/rest/v1/') ? check : link;
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { calls, fetcher };
}
const request = (body = { email: 'new@example.com' }, { method = 'POST', origin = HUB, headers = { authorization: 'Bearer admin-token', apikey: 'anon' } } = {}) => (
  new Request('https://project.example.co/functions/v1/access-invite-user', {
    method, headers: { origin, ...headers }, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  }));

test('an administrator gets the id and the token; the caller is checked with their own token before the service key is used', async () => {
  const { calls, fetcher } = server();
  const res = await handle(request({ email: ' New@Example.com ' }), ENV, fetcher);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { id: 'u9', email: 'new@example.com', token: 'hash-1' });
  assert.deepEqual(calls.map((c) => c.path), ['/rest/v1/rpc/access_list_apps', '/auth/v1/admin/generate_link']);
  assert.equal(calls[0].headers.authorization, 'Bearer admin-token');
  assert.equal(calls[1].headers.authorization, 'Bearer service-key');
  assert.deepEqual(calls[1].body, { type: 'invite', email: 'new@example.com' });
});

test('a caller the database refuses, or without a token, never reaches the service key', async () => {
  for (const [status, code] of [[403, '42501'], [401, 'unauthorized'], [500, 'unavailable']]) {
    const { calls, fetcher } = server({ check: json(status, { code: '42501', message: 'forbidden' }) });
    const res = await handle(request(), ENV, fetcher);
    assert.equal(res.status, status === 500 ? 503 : status);
    assert.equal((await res.json()).code, code);
    assert.equal(calls.length, 1);
  }
  const { calls, fetcher } = server();
  assert.equal((await handle(request(undefined, { headers: {} }), ENV, fetcher)).status, 401);
  assert.equal(calls.length, 0);
});

test('a body without a valid email is refused before any account is created', async () => {
  for (const body of ['not json', 'null', {}, { email: 5 }, { email: 'nope' }, { email: `${'a'.repeat(260)}@example.com` }]) {
    const { calls, fetcher } = server();
    const res = await handle(request(body), ENV, fetcher);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).message, 'invalid_email');
    assert.equal(calls.length, 1);
  }
});

test('failures of generate_link: an active account is email_exists; other errors do not leak details', async () => {
  const cases = [
    [json(422, { error_code: 'email_exists', msg: 'x' }), 409, 'email_exists'],
    [json(400, { error_code: 'validation_failed', msg: 'x' }), 400, 'invalid_email'],
    [json(500, { msg: 'internal detail' }), 502, 'invite_failed'],
    [json(200, { id: 'u9' }), 502, 'invite_failed'],
    [new Error('network'), 503, 'unavailable'],
  ];
  for (const [link, status, code] of cases) {
    const res = await handle(request(), ENV, server({ link }).fetcher);
    assert.equal(res.status, status);
    assert.deepEqual(await res.json(), { code, message: code });
    assert.equal(res.headers.get('access-control-allow-origin'), HUB, 'the page can read the error');
  }
});

test('CORS: the hub and local development only; the preflight allows the headers the client sends', async () => {
  const preflight = await handle(request(null, { method: 'OPTIONS' }), ENV, server().fetcher);
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-headers'), /authorization, apikey, content-type/);
  for (const [origin, allowed] of [[HUB, HUB], ['http://localhost:3020', 'http://localhost:3020'], ['https://evil.example', null], ['http://localhost.evil.example', null]]) {
    const res = await handle(request(undefined, { origin }), ENV, server().fetcher);
    assert.equal(res.headers.get('access-control-allow-origin'), allowed);
  }
});

test('another method is refused, and so is every call when the environment is incomplete', async () => {
  assert.equal((await handle(request(null, { method: 'GET' }), ENV, server().fetcher)).status, 405);
  assert.equal((await handle(request(), { ...ENV, serviceKey: '' }, server().fetcher)).status, 503);
});
