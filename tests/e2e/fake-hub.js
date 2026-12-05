/* In-memory fake of the Supabase endpoints the hub calls (GoTrue, OAuth server, Storage, the account RPC).
   Installed with page.route, so no request ever reaches the real project. Unknown requests get 404 and are logged.
   The real config.js is served with the placeholder OAuth client ids replaced by test ids. */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SUPABASE = 'https://mjmgvomutmbvrkipszlv.supabase.co';
export const TEST_CLIENTS = { expenses: 'client-expenses', library: 'client-library' };
export const APP_EXPENSES = 'https://expenses.tdouillard.fr';
export const APP_LIBRARY = 'https://library.tdouillard.fr';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
/* Unsigned token: the hub only reads its payload (RLS enforces access in the database). */
export const fakeToken = (payload) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.fake`;

export const PASSWORD = 'correct-password';

/* Options:
   access        app_access claim of the user's token
   email         the user
   language      user_metadata.language stored on the account
   factors       TOTP factors on the account, e.g. [{ id: 'f1', factor_type: 'totp', status: 'verified' }]
   session       true: the browser already has a hub session (stored before the page loads)
   refresh       'ok' | 'rejected' (refresh token refused) | 'offline' (network down)
   signinOffline true: the password sign-in cannot reach the server
   authorization the pending OAuth authorization for /oauth/consent (see consent.spec.js) */
export async function fakeHub(page, options = {}) {
  const {
    access = { expenses: 'member', library: 'member' },
    email = 'me@example.com',
    language,
    factors = [],
    session = false,
    refresh = 'ok',
    signinOffline = false,
    authorization = null,
  } = options;

  const db = {
    requests: [],
    logouts: [],
    consents: [],
    deletes: [],
    rpcs: [],
    metadataUpdates: [],
    challenges: 0,
    unknown: [],
    metadata: language ? { language } : {},
    factors: [...factors],
    authorization,
    mfaCode: '123456',
  };
  const user = () => ({ id: 'u1', email, user_metadata: db.metadata, factors: db.factors });
  const tokenFor = (aal) => fakeToken({ sub: 'u1', email, role: 'authenticated', aal, app_access: access });
  const sessionFor = (aal = 'aal1') => ({
    access_token: tokenFor(aal),
    refresh_token: 'refresh-1',
    expires_in: 900,
    user: user(),
  });

  /* The config served to the page: the real file, with test client ids in place of the configured ones. */
  await page.route('**/config.js', async (route) => {
    const source = readFileSync(join(ROOT, 'config.js'), 'utf8')
      .replace(/(\bexpenses:\s*)"[^"]*"/, `$1"${TEST_CLIENTS.expenses}"`)
      .replace(/(\blibrary:\s*)"[^"]*"/, `$1"${TEST_CLIENTS.library}"`);
    await route.fulfill({ status: 200, contentType: 'text/javascript', body: source });
  });

  /* Apps the consent page may send the browser to: answered by a stub, so the navigation can be asserted. */
  for (const origin of [APP_EXPENSES, APP_LIBRARY]) {
    await page.route(`${origin}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>app stub</p>' }));
  }

  if (session) {
    // A token that is still valid, unless the refresh behaviour is under test: then it must be renewed at load.
    const expiresAt = Math.floor(Date.now() / 1000) + (refresh === 'ok' ? 600 : -60);
    await page.addInitScript((stored) => {
      if (!sessionStorage.getItem('fake-session-seeded')) {
        localStorage.setItem('hub.session', JSON.stringify(stored));
        sessionStorage.setItem('fake-session-seeded', '1');
      }
    }, { ...sessionFor('aal1'), expires_at: expiresAt });
  }

  await page.route(`${SUPABASE}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: body === null ? '' : JSON.stringify(body) });
    db.requests.push({ method, path, search: url.search, headers: req.headers(), body: req.postDataJSON?.() ?? null });

    if (method === 'POST' && path === '/auth/v1/token') {
      if (url.searchParams.get('grant_type') === 'refresh_token') {
        if (refresh === 'offline') return route.abort('internetdisconnected');
        if (refresh === 'rejected') return json(400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
        return json(200, sessionFor(db.lastAal || 'aal1'));
      }
      if (signinOffline) return route.abort('internetdisconnected');
      const body = req.postDataJSON();
      if (body.password !== PASSWORD) return json(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      db.lastAal = 'aal1';
      return json(200, sessionFor('aal1'));
    }
    if (path === '/auth/v1/user' && method === 'GET') return json(200, user());
    if (path === '/auth/v1/user' && method === 'PUT') {
      const body = req.postDataJSON();
      db.metadataUpdates.push(body);
      db.metadata = { ...db.metadata, ...(body.data || {}) };
      return json(200, user());
    }
    if (path === '/auth/v1/logout' && url.searchParams.get('scope') === 'global' && method === 'POST') {
      db.logouts.push('global');
      return json(204, null);
    }
    const factorMatch = path.match(/^\/auth\/v1\/factors\/([^/]+)\/(challenge|verify)$/);
    if (factorMatch && method === 'POST') {
      if (factorMatch[2] === 'challenge') {
        db.challenges += 1;
        return json(200, { id: `challenge-${db.challenges}`, expires_at: 0 });
      }
      const body = req.postDataJSON();
      if (body.code !== db.mfaCode) return json(400, { code: 400, error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' });
      db.lastAal = 'aal2';
      return json(200, sessionFor('aal2'));
    }
    const authMatch = path.match(/^\/auth\/v1\/oauth\/authorizations\/([^/]+)(\/consent)?$/);
    if (authMatch && !authMatch[2] && method === 'GET') {
      if (!db.authorization) return json(404, { error_code: 'not_found', msg: 'Authorization not found' });
      return json(200, db.authorization.details);
    }
    if (authMatch && authMatch[2] && method === 'POST') {
      const { action } = req.postDataJSON();
      db.consents.push(action);
      const redirect = db.authorization?.redirects?.[action];
      return json(200, { redirect_url: redirect });
    }
    if (method === 'DELETE' && path.startsWith('/storage/v1/object/avatars/')) {
      db.deletes.push(path);
      return json(200, {});
    }
    if (method === 'POST' && path === '/rest/v1/rpc/delete_my_account') {
      db.rpcs.push({ path, profile: req.headers()['content-profile'] });
      return json(200, null);
    }
    db.unknown.push(`${method} ${path}`);
    return json(404, { message: 'not stubbed' });
  });

  return db;
}

/* Sign-in form filled and submitted. */
export async function signIn(page, { email = 'me@example.com', password = PASSWORD } = {}) {
  await page.fill('#signin-slot [data-role="email"]', email);
  await page.fill('#signin-slot [data-role="password"]', password);
  await page.click('#signin-slot [data-role="submit"]');
}

/* Consent-page authorization for the test clients. */
export function authorization({ clientId = 'client-expenses', app = 'expenses', id = 'auth-0001-abcdef' } = {}) {
  const redirectUri = `${app === 'library' ? APP_LIBRARY : APP_EXPENSES}/auth/callback`;
  return {
    details: {
      authorization_id: id,
      redirect_uri: redirectUri,
      client: { id: clientId, name: app, uri: redirectUri, logo_uri: '' },
      user: { id: 'u1', email: 'me@example.com' },
      scope: 'openid',
    },
    redirects: {
      approve: `${redirectUri}?code=test-code`,
      deny: `${redirectUri}?error=access_denied`,
    },
  };
}
