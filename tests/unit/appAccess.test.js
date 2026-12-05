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
  assert.deepEqual(appAccessOf(jwt({ app_access: { expenses: 'member', library: 'admin', platform: 'admin' } })), {
    expenses: 'member', library: 'admin', platform: 'admin',
  });
  assert.deepEqual(appAccessOf(jwt({ sub: 'u1' })), {});
  assert.deepEqual(appAccessOf(jwt({ app_access: ['expenses'] })), {});
  assert.deepEqual(appAccessOf(jwt({ app_access: 'expenses' })), {});
  assert.deepEqual(appAccessOf(null), {});
});

test('aalOf reads the assurance level', () => {
  assert.equal(aalOf(jwt({ aal: 'aal2' })), 'aal2');
  assert.equal(aalOf(jwt({})), '');
  assert.equal(aalOf('bad'), '');
});

test('hasApp, isAppAdmin and isPlatformAdmin', () => {
  const access = { expenses: 'member', library: 'admin', platform: 'admin' };
  assert.equal(hasApp(access, 'expenses'), true);
  assert.equal(hasApp(access, 'missing'), false);
  assert.equal(hasApp({}, 'expenses'), false);
  assert.equal(hasApp(null, 'expenses'), false);
  assert.equal(isAppAdmin(access, 'library'), true);
  assert.equal(isAppAdmin(access, 'expenses'), false);
  assert.equal(isPlatformAdmin(access), true);
  assert.equal(isPlatformAdmin({ expenses: 'member' }), false);
});
