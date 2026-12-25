import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inviteLink, readInvite } from '../../src/invite.js';

test('the link carries the token and the email in the fragment only, and is read back unchanged', () => {
  const link = new URL(inviteLink('https://hub.example', { token: 'a+b/c=', email: 'ana+x@example.com' }));
  assert.equal(link.pathname + link.search, '/welcome/');
  assert.deepEqual(readInvite(link.hash), { token: 'a+b/c=', email: 'ana+x@example.com' });
});

test('a fragment without a token is not an invitation', () => {
  for (const hash of ['', '#', '#email=a@b.c', '#token=', undefined]) assert.equal(readInvite(hash), null);
});
