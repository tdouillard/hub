import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuth } from '../../kit/auth.js';
import { SupabaseClient } from '../../kit/client.js';
import { DEFAULT_HUB_URL, OAUTH_KEY } from '../../kit/oauth.js';

const memory = () => {
  const data = new Map();
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
};

const jwt = (payload) => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;
const APP = 'demo-app';

function makeClient({ session = null, oauthClientId = 'client-1' } = {}) {
  const client = new SupabaseClient({ url: 'https://p.supabase.co', key: 'pk', oauthClientId, storage: memory(), fetchFn: async () => ({ ok: true, status: 200, text: async () => '' }) });
  client.session = session;
  return client;
}

const signedIn = (appAccess, meta = {}) => ({
  access_token: jwt({ app_access: appAccess }),
  refresh_token: 'r',
  expires_at: 9e9,
  user: { id: 'u1', email: 'ada.lovelace@example.com', user_metadata: meta },
});

const fakeLocation = (overrides = {}) => ({
  origin: 'https://example.github.io',
  pathname: '/demo/',
  search: '?tab=1',
  hash: '#/weight',
  assigned: '',
  assign(url) { this.assigned = url; },
  ...overrides,
});

test('accountUrl links to the Hub account page with the return path encoded', () => {
  const auth = createAuth(makeClient(), { hubUrl: 'https://hub.tdouillard.fr', appId: APP });
  assert.equal(auth.hubUrl, 'https://hub.tdouillard.fr/');
  assert.equal(auth.accountUrl('/demo/#/a?b=1&c=2'), 'https://hub.tdouillard.fr/account?return=%2Fdemo%2F%23%2Fa%3Fb%3D1%26c%3D2');
  assert.equal(auth.accountUrl(''), 'https://hub.tdouillard.fr/account');
});

test('accountUrl returns to the current page when no path is given, and uses the default Hub otherwise', () => {
  const auth = createAuth(makeClient(), { location: fakeLocation(), appId: APP });
  assert.equal(auth.hubUrl, DEFAULT_HUB_URL);
  assert.equal(auth.accountUrl(), `${DEFAULT_HUB_URL}account?return=${encodeURIComponent('/demo/?tab=1#/weight')}`);
});

test('hasAccess and role need a signed-in user whose token lists this app', () => {
  const guest = createAuth(makeClient(), { appId: APP });
  assert.equal(guest.signedIn, false);
  assert.equal(guest.hasAccess, false);
  assert.equal(guest.role, '');

  const member = createAuth(makeClient({ session: signedIn({ [APP]: 'member', other: 'admin' }) }), { appId: APP });
  assert.equal(member.signedIn, true);
  assert.equal(member.hasAccess, true);
  assert.equal(member.role, 'member');

  const other = createAuth(makeClient({ session: signedIn({ other: 'admin' }) }), { appId: APP });
  assert.equal(other.hasAccess, false);
  assert.equal(other.role, '');

  const noAppId = createAuth(makeClient({ session: signedIn({ [APP]: 'member' }) }));
  assert.equal(noAppId.hasAccess, false, 'without an app id nothing is granted');
});

test('the display name is the username, else the part of the email before @', () => {
  assert.equal(createAuth(makeClient({ session: signedIn({}, { username: 'Ada' }) })).displayName, 'Ada');
  const plain = createAuth(makeClient({ session: signedIn({}) }));
  assert.equal(plain.displayName, 'ada.lovelace');
  assert.equal(plain.email, 'ada.lovelace@example.com');
});

test('the Hub sign-in is offered only when the app has an OAuth client id', () => {
  assert.equal(createAuth(makeClient()).ssoEnabled, true);
  assert.equal(createAuth(makeClient({ oauthClientId: '' })).ssoEnabled, false);
});

test('signIn sends the browser to the authorize endpoint and returns it to the current page afterwards', async () => {
  const storage = memory();
  const location = fakeLocation();
  const auth = createAuth(makeClient(), { location, sessionStore: storage, base: '/demo/', appId: APP });
  await auth.signIn();
  assert.match(location.assigned, /^https:\/\/p\.supabase\.co\/auth\/v1\/oauth\/authorize\?/);
  assert.equal(new URL(location.assigned).searchParams.get('redirect_uri'), 'https://example.github.io/demo/auth/callback.html');
  assert.equal(JSON.parse(storage.getItem(OAUTH_KEY)).returnTo, '/demo/?tab=1#/weight');
});

test('signIn refuses to start without an OAuth client id', async () => {
  const location = fakeLocation();
  const auth = createAuth(makeClient({ oauthClientId: '' }), { location, sessionStore: memory() });
  await assert.rejects(auth.signIn(), /no OAuth client id/);
  assert.equal(location.assigned, '');
});

test('signOut ends the client session', async () => {
  const client = makeClient({ session: signedIn({ [APP]: 'member' }) });
  const auth = createAuth(client, { appId: APP });
  await auth.signOut();
  assert.equal(auth.signedIn, false);
  assert.equal(auth.hasAccess, false);
});

test('signOut with the Hub sign-in goes to the Hub sign-out page, which continues to a new sign-in back to the app start', async () => {
  const location = fakeLocation();
  const client = makeClient({ session: signedIn({ [APP]: 'member' }) });
  const auth = createAuth(client, { hubUrl: 'https://hub.tdouillard.fr', appId: APP, location, sessionStore: memory(), base: '/demo/' });
  await auth.signOut();
  assert.equal(auth.signedIn, false);
  assert.ok(location.assigned.startsWith('https://hub.tdouillard.fr/signout/?return='));
  const authorize = new URL(new URL(location.assigned).searchParams.get('return'));
  assert.equal(authorize.origin + authorize.pathname, 'https://p.supabase.co/auth/v1/oauth/authorize');
  assert.equal(authorize.searchParams.get('client_id'), 'client-1');
  assert.equal(authorize.searchParams.get('redirect_uri'), 'https://example.github.io/demo/auth/callback.html');
});

test('signOut without an OAuth client id stays on the page', async () => {
  const location = fakeLocation();
  const auth = createAuth(makeClient({ session: signedIn({}), oauthClientId: '' }), { appId: APP, location, sessionStore: memory() });
  await auth.signOut();
  assert.equal(location.assigned, '');
});
