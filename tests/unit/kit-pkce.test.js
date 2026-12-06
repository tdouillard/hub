import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base64url, challengeFor, createState, createVerifier } from '../../kit/pkce.js';

test('the S256 challenge matches the RFC 7636 appendix B example', async () => {
  assert.equal(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

test('base64url has no padding and uses the url-safe alphabet', () => {
  assert.equal(base64url(new Uint8Array([251, 255])), '-_8');
  assert.equal(base64url(new Uint8Array([0])), 'AA');
});

test('verifiers and states are random url-safe strings of the expected length', () => {
  assert.match(createVerifier(), /^[A-Za-z0-9_-]{86}$/);
  assert.match(createState(), /^[A-Za-z0-9_-]{22}$/);
  assert.notEqual(createVerifier(), createVerifier());
});

test('the random source can be injected', () => {
  const fixed = { getRandomValues: (bytes) => bytes.fill(7) };
  assert.equal(createState(fixed), base64url(new Uint8Array(16).fill(7)));
  assert.equal(createVerifier(fixed), base64url(new Uint8Array(64).fill(7)));
});
