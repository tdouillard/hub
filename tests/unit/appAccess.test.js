import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeJwtPayload, appAccessOf, aalOf, hasApp, isAppAdmin, isPlatformAdmin } from '../../src/appAccess.js';

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const jwt = (payload) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.signature`;

test('decodeJwtPayload reads the base64url payload', () => {
  assert.deepEqual(decodeJwtPayload(jwt({ sub: 'u1', email: 'a@b.fr' })), { sub: 'u1', email: 'a@b.fr' });
});

test('decodeJwtPayload returns null for missing or malformed tokens', () => {
  assert.equal(decodeJwtPayload(undefined), null);
  assert.equal(decodeJwtPayload(''), null);
  assert.equal(decodeJwtPayload('onlyone'), null);
  assert.equal(decodeJwtPayload('a.%%%.c'), null);
  assert.equal(decodeJwtPayload(`x.${b64url('just a string')}.y`), null);
});

test('appAccessOf returns the app_access claim, or {} when absent or not an object', () => {
  assert.deepEqual(appAccessOf(jwt({ app_access: { alpha: 'member', beta: 'admin', platform: 'admin' } })), {
    alpha: 'member', beta: 'admin', platform: 'admin',
  });
  assert.deepEqual(appAccessOf(jwt({ sub: 'u1' })), {});
  assert.deepEqual(appAccessOf(jwt({ app_access: ['alpha'] })), {});
  assert.deepEqual(appAccessOf(jwt({ app_access: 'alpha' })), {});
  assert.deepEqual(appAccessOf(null), {});
});

test('aalOf reads the assurance level', () => {
  assert.equal(aalOf(jwt({ aal: 'aal2' })), 'aal2');
  assert.equal(aalOf(jwt({})), '');
  assert.equal(aalOf('bad'), '');
});

test('hasApp, isAppAdmin and isPlatformAdmin', () => {
  const access = { alpha: 'member', beta: 'admin', platform: 'admin' };
  assert.equal(hasApp(access, 'alpha'), true);
  assert.equal(hasApp(access, 'missing'), false);
  assert.equal(hasApp({}, 'alpha'), false);
  assert.equal(hasApp(null, 'alpha'), false);
  assert.equal(isAppAdmin(access, 'beta'), true);
  assert.equal(isAppAdmin(access, 'alpha'), false);
  assert.equal(isPlatformAdmin(access), true);
  assert.equal(isPlatformAdmin({ alpha: 'member' }), false);
});
