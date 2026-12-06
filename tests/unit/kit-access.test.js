import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appAccessOf, decodeJwtPayload, hasApp, roleOf } from '../../kit/access.js';

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const jwt = (payload) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.signature`;

const token = jwt({ sub: 'u1', app_access: { 'demo-app': 'member', 'other-app': 'admin' } });

test('decodeJwtPayload reads the payload and returns null for anything else', () => {
  assert.deepEqual(decodeJwtPayload(jwt({ sub: 'u1' })), { sub: 'u1' });
  for (const bad of [undefined, null, '', 'one-part', 'a.%%%.c', `x.${b64url('just a string')}.y`]) {
    assert.equal(decodeJwtPayload(bad), null);
  }
});

test('appAccessOf returns the app_access claim, or {} when it is absent or not an object', () => {
  assert.deepEqual(appAccessOf(token), { 'demo-app': 'member', 'other-app': 'admin' });
  assert.deepEqual(appAccessOf(jwt({ sub: 'u1' })), {});
  assert.deepEqual(appAccessOf(jwt({ app_access: ['demo-app'] })), {});
  assert.deepEqual(appAccessOf(jwt({ app_access: 'demo-app' })), {});
  assert.deepEqual(appAccessOf(null), {});
});

test('hasApp is true only for an app the token lists', () => {
  assert.equal(hasApp(token, 'demo-app'), true);
  assert.equal(hasApp(token, 'missing-app'), false);
  assert.equal(hasApp(jwt({}), 'demo-app'), false);
  assert.equal(hasApp(token, ''), false);
  assert.equal(hasApp(token, undefined), false);
});

test('hasApp does not match inherited object properties', () => {
  assert.equal(hasApp(token, 'constructor'), false);
  assert.equal(hasApp(token, 'toString'), false);
});

test('roleOf returns the role of the app, or an empty string when the app is not listed', () => {
  assert.equal(roleOf(token, 'demo-app'), 'member');
  assert.equal(roleOf(token, 'other-app'), 'admin');
  assert.equal(roleOf(token, 'missing-app'), '');
  assert.equal(roleOf(token, 'constructor'), '');
  assert.equal(roleOf(jwt({ app_access: { 'demo-app': 3 } }), 'demo-app'), '');
});
